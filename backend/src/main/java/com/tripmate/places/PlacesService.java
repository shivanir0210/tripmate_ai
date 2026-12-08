package com.tripmate.places;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpTimeoutException;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import static org.springframework.http.HttpStatus.BAD_GATEWAY;
import static org.springframework.http.HttpStatus.GATEWAY_TIMEOUT;

@Service
public class PlacesService {
    private static final String USER_AGENT = "TripMateAI/1.0 (OpenStreetMap destination discovery)";
    private static final int MAX_RESULTS = 100;
    private static final long CACHE_TTL_MS = Duration.ofMinutes(5).toMillis();

    private final RestClient restClient;
    private final RestClient overpassRestClient;
    private final PlaceImageService placeImageService;
    private final String overpassUrl;
    private final String nominatimUrl;
    private final int searchRadiusMeters;
    // No global semaphore — tourist/accommodation/restaurant queries run concurrently.
    private final Object geocodeLock = new Object();
    private final Map<String, CacheEntry<ResolvedDestination>> destinationCache = new ConcurrentHashMap<>();
    private final Map<String, CacheEntry<List<TouristPlace>>> placesCache = new ConcurrentHashMap<>();

    private record CacheEntry<T>(T value, long expiresAtMs) {
        boolean isValid() {
            return System.currentTimeMillis() < expiresAtMs;
        }
    }

    public PlacesService(
            RestClient.Builder builder,
            String overpassUrl,
            String nominatimUrl,
            int searchRadiusMeters
    ) {
        this(builder, overpassUrl, nominatimUrl, searchRadiusMeters, null);
    }

    @Autowired
    public PlacesService(
            RestClient.Builder builder,
            @Value("${app.places.overpass-url}") String overpassUrl,
            @Value("${app.places.nominatim-url}") String nominatimUrl,
            @Value("${app.places.search-radius-meters:10000}") int searchRadiusMeters,
            PlaceImageService placeImageService
    ) {
        JdkClientHttpRequestFactory defaultFactory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
        defaultFactory.setReadTimeout(Duration.ofSeconds(20));
        this.restClient = builder.requestFactory(defaultFactory).build();

        // Dedicated failover client for Overpass mirror queries (5s connect, 14s read per mirror)
        HttpClient.Builder overpassHttpBuilder = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5));
        try {
            TrustManager[] trustAllCerts = new TrustManager[]{
                    new X509TrustManager() {
                        public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                        public void checkClientTrusted(X509Certificate[] certs, String authType) {}
                        public void checkServerTrusted(X509Certificate[] certs, String authType) {}
                    }
            };
            SSLContext sslContext = SSLContext.getInstance("TLS");
            sslContext.init(null, trustAllCerts, new SecureRandom());
            overpassHttpBuilder.sslContext(sslContext);
        } catch (Exception ignored) {}

        JdkClientHttpRequestFactory overpassFactory = new JdkClientHttpRequestFactory(overpassHttpBuilder.build());
        overpassFactory.setReadTimeout(Duration.ofSeconds(14));
        this.overpassRestClient = RestClient.builder().requestFactory(overpassFactory).build();

        this.overpassUrl = overpassUrl;
        this.nominatimUrl = nominatimUrl;
        this.searchRadiusMeters = searchRadiusMeters;
        this.placeImageService = placeImageService;
    }

    public ResolvedDestination resolveDestination(String destination) {
        String normalizedDestination = normalizeDestination(destination);
        String cacheKey = normalizedDestination.toLowerCase(Locale.ROOT);
        CacheEntry<ResolvedDestination> cached = destinationCache.get(cacheKey);
        if (cached != null && cached.isValid()) {
            return cached.value();
        }
        synchronized (geocodeLock) {
            cached = destinationCache.get(cacheKey);
            if (cached != null && cached.isValid()) {
                return cached.value();
            }
            System.out.println("[PlacesService] Resolving destination: '" + normalizedDestination + "'");
            URI requestUri = UriComponentsBuilder.fromUriString(nominatimUrl)
                    .queryParam("q", normalizedDestination)
                    .queryParam("format", "jsonv2")
                    .queryParam("limit", 5)
                    .build()
                    .encode()
                    .toUri();

            List<NominatimResult> results = null;
            try {
                results = restClient.get()
                        .uri(requestUri)
                        .header(HttpHeaders.USER_AGENT, USER_AGENT)
                        .retrieve()
                        .body(new ParameterizedTypeReference<>() {});
            } catch (Exception exception) {
                // Fallback to Photon geocoding if Nominatim rate limits (403/629) or times out
                ResolvedDestination photonFallback = resolveWithPhoton(normalizedDestination);
                if (photonFallback != null) {
                    System.out.println("[PlacesService] Photon resolved '" + normalizedDestination + "' -> (" + photonFallback.latitude() + ", " + photonFallback.longitude() + ")");
                    destinationCache.put(cacheKey, new CacheEntry<>(photonFallback, System.currentTimeMillis() + CACHE_TTL_MS));
                    return photonFallback;
                }
                if (exception instanceof ResourceAccessException rae) {
                    throw externalServiceError("Nominatim", rae);
                }
                throw new ResponseStatusException(
                        BAD_GATEWAY,
                        "The OpenStreetMap geocoding service returned an error.",
                        exception
                );
            }

            if (results == null || results.isEmpty()) {
                ResolvedDestination photonFallback = resolveWithPhoton(normalizedDestination);
                if (photonFallback != null) {
                    System.out.println("[PlacesService] Photon fallback resolved '" + normalizedDestination + "' -> (" + photonFallback.latitude() + ", " + photonFallback.longitude() + ")");
                    destinationCache.put(cacheKey, new CacheEntry<>(photonFallback, System.currentTimeMillis() + CACHE_TTL_MS));
                    return photonFallback;
                }
                throw new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "OpenStreetMap could not find the destination '" + normalizedDestination + "'."
                );
            }

            NominatimResult chosen = selectBestNominatimResult(results);
            try {
                if (chosen.lat() == null || chosen.lon() == null) {
                    throw new NumberFormatException("The geocoding result did not contain coordinates.");
                }
                double latitude = Double.parseDouble(chosen.lat());
                double longitude = Double.parseDouble(chosen.lon());
                validateCoordinates(latitude, longitude);
                System.out.println("[PlacesService] Nominatim resolved '" + normalizedDestination + "' -> (" + latitude + ", " + longitude + ")");
                ResolvedDestination resolved = new ResolvedDestination(normalizedDestination, latitude, longitude);
                destinationCache.put(cacheKey, new CacheEntry<>(resolved, System.currentTimeMillis() + CACHE_TTL_MS));
                return resolved;
            } catch (NumberFormatException exception) {
                ResolvedDestination photonFallback = resolveWithPhoton(normalizedDestination);
                if (photonFallback != null) {
                    destinationCache.put(cacheKey, new CacheEntry<>(photonFallback, System.currentTimeMillis() + CACHE_TTL_MS));
                    return photonFallback;
                }
                throw new ResponseStatusException(
                        BAD_GATEWAY,
                        "The OpenStreetMap geocoding service returned invalid coordinates.",
                        exception
                );
            }
        }
    }

    private NominatimResult selectBestNominatimResult(List<NominatimResult> results) {
        for (NominatimResult result : results) {
            String addr = result.addresstype() != null ? result.addresstype().toLowerCase(Locale.ROOT) : "";
            String type = result.type() != null ? result.type().toLowerCase(Locale.ROOT) : "";
            if (isSettlementType(addr) || isSettlementType(type)) {
                return result;
            }
        }
        return results.get(0);
    }

    private boolean isSettlementType(String value) {
        return "city".equals(value)
                || "town".equals(value)
                || "village".equals(value)
                || "municipality".equals(value)
                || "suburb".equals(value);
    }

    private ResolvedDestination resolveWithPhoton(String normalizedDestination) {
        try {
            URI photonUri = UriComponentsBuilder.fromUriString("https://photon.komoot.io/api/")
                    .queryParam("q", normalizedDestination)
                    .queryParam("limit", 1)
                    .build().encode().toUri();

            Map<String, Object> response = restClient.get()
                    .uri(photonUri)
                    .header(HttpHeaders.USER_AGENT, USER_AGENT)
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() {});

            if (response != null && response.get("features") instanceof List<?> features && !features.isEmpty()) {
                if (features.get(0) instanceof Map<?, ?> first && first.get("geometry") instanceof Map<?, ?> geometry) {
                    if (geometry.get("coordinates") instanceof List<?> coords && coords.size() >= 2) {
                        double longitude = Double.parseDouble(coords.get(0).toString());
                        double latitude = Double.parseDouble(coords.get(1).toString());
                        validateCoordinates(latitude, longitude);
                        return new ResolvedDestination(normalizedDestination, latitude, longitude);
                    }
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    public List<TouristPlace> findTouristPlaces(String destination, Double latitude, Double longitude) {
        return findTouristPlaces(destination, latitude, longitude, null);
    }

    public List<TouristPlace> findTouristPlaces(String destination, Double latitude, Double longitude, Integer radiusMeters) {
        return findPlaces(destination, latitude, longitude, radiusMeters, PlaceCategory.TOURIST);
    }

    public List<TouristPlace> findAccommodations(String destination, Double latitude, Double longitude) {
        return findAccommodations(destination, latitude, longitude, null);
    }

    public List<TouristPlace> findAccommodations(String destination, Double latitude, Double longitude, Integer radiusMeters) {
        return findPlaces(destination, latitude, longitude, radiusMeters, PlaceCategory.ACCOMMODATION);
    }

    public List<TouristPlace> findRestaurants(String destination, Double latitude, Double longitude) {
        return findRestaurants(destination, latitude, longitude, null);
    }

    public List<TouristPlace> findRestaurants(String destination, Double latitude, Double longitude, Integer radiusMeters) {
        return findPlaces(destination, latitude, longitude, radiusMeters, PlaceCategory.RESTAURANT);
    }

    private List<TouristPlace> findPlaces(
            String destination,
            Double latitude,
            Double longitude,
            Integer radiusMeters,
            PlaceCategory category
    ) {
        ResolvedDestination location;
        if (latitude == null && longitude == null) {
            location = resolveDestination(destination);
        } else {
            if (latitude == null || longitude == null) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Both latitude and longitude must be provided together."
                );
            }
            validateCoordinates(latitude, longitude);
            String resolvedLabel = (destination == null || destination.isBlank()) ? "Selected area" : destination.trim();
            location = new ResolvedDestination(resolvedLabel, latitude, longitude);
        }

        int effectiveRadius = clampRadius(radiusMeters);
        String placesCacheKey = category.name() + ":" + location.destination().toLowerCase(Locale.ROOT)
                + ":" + Math.round(location.latitude() * 10000.0) + ":" + Math.round(location.longitude() * 10000.0)
                + ":" + effectiveRadius;
        CacheEntry<List<TouristPlace>> cachedPlaces = placesCache.get(placesCacheKey);
        if (cachedPlaces != null && cachedPlaces.isValid()) {
            return cachedPlaces.value();
        }

        String query = buildQuery(category, location, effectiveRadius);
        MultiValueMap<String, String> formData = new LinkedMultiValueMap<>();
        formData.add("data", query);
        OverpassResponse response = null;

        List<String> endpoints = new ArrayList<>();
        boolean primaryIsPublicMirror = overpassUrl != null && (
                overpassUrl.contains("overpass-api.de")
                || overpassUrl.contains("maps.mail.ru")
                || overpassUrl.contains("openstreetmap.fr")
                || overpassUrl.contains("kumi.systems")
        );
        if (primaryIsPublicMirror) {
            // Prioritize fast public mirrors before overpass-api.de (often slower/504 under load)
            List<String> mirrorOrder = new ArrayList<>(List.of(
                    "https://overpass.openstreetmap.fr/api/interpreter",
                    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
                    "https://overpass-api.de/api/interpreter"
            ));
            if (overpassUrl != null && !overpassUrl.isBlank() && !overpassUrl.contains("overpass-api.de")) {
                endpoints.add(overpassUrl);
            }
            for (String mirror : mirrorOrder) {
                if (!endpoints.contains(mirror)) endpoints.add(mirror);
            }
        } else if (overpassUrl != null && !overpassUrl.isBlank()) {
            endpoints.add(overpassUrl);
        }

        Exception lastException = null;
        boolean hadProviderFailure = false;
        cachedPlaces = placesCache.get(placesCacheKey);
        if (cachedPlaces != null && cachedPlaces.isValid()) {
            return cachedPlaces.value();
        }
        System.out.println("[PlacesService] Querying " + category + " for '" + location.destination() + "' at (" + location.latitude() + ", " + location.longitude() + ")");
        for (String endpoint : endpoints) {
            OverpassResponse attempt = null;
            try {
                attempt = overpassRestClient.post()
                        .uri(endpoint)
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .accept(MediaType.APPLICATION_JSON)
                        .header(HttpHeaders.USER_AGENT, USER_AGENT)
                        .body(formData)
                        .retrieve()
                        .body(OverpassResponse.class);
                if (attempt != null && attempt.elements() != null
                        && (!attempt.elements().isEmpty() || attempt.remark() == null || attempt.remark().isBlank())) {
                    response = attempt;
                    hadProviderFailure = false;
                    break;
                }
                hadProviderFailure = true;
                System.err.println("[Overpass] Incomplete/timed-out remark from " + endpoint + ": " + (attempt != null ? attempt.remark() : "null response"));
            } catch (Exception ex) {
                lastException = ex;
                hadProviderFailure = true;
                System.err.println("[Overpass] Error on " + endpoint + ": " + ex.getClass().getSimpleName() + " - " + ex.getMessage());
            }
        }

        if (response != null && response.elements() != null) {
            System.out.println("[Overpass] Elements received for " + category + ": " + response.elements().size());
        } else {
            System.out.println("[Overpass] No elements received for " + category + ". Last exception: " + (lastException != null ? lastException.getMessage() : "none"));
        }

        if (response != null && response.elements() != null && !response.elements().isEmpty()) {
            Map<String, TouristPlace> uniquePlaces = new LinkedHashMap<>();
            Map<String, TouristPlace> byNormalizedName = new LinkedHashMap<>();
            for (OverpassElement element : response.elements()) {
                TouristPlace place = toTouristPlace(element, location);
                if (place != null) {
                    String nameKey = place.name().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
                    if (nameKey.isBlank()) {
                        nameKey = place.name().toLowerCase(Locale.ROOT).trim();
                    }
                    TouristPlace existing = byNormalizedName.get(nameKey);
                    if (existing != null && calculateDistanceKm(existing.latitude(), existing.longitude(), place.latitude(), place.longitude()) <= 1.0) {
                        // Prefer the entry that carries richer OSM metadata (image/wikipedia/wikidata/website)
                        if (touristRichnessRank(place) < touristRichnessRank(existing)) {
                            uniquePlaces.remove(existing.osmId());
                            uniquePlaces.put(place.osmId(), place);
                            byNormalizedName.put(nameKey, place);
                        }
                        continue;
                    }
                    uniquePlaces.putIfAbsent(place.osmId(), place);
                    byNormalizedName.putIfAbsent(nameKey, place);
                }
            }
            if (!uniquePlaces.isEmpty()) {
                Comparator<TouristPlace> comparator = category == PlaceCategory.TOURIST
                        ? Comparator.comparingInt(this::touristRichnessRank)
                                .thenComparing(TouristPlace::distanceKm, Comparator.nullsLast(Comparator.naturalOrder()))
                        : Comparator.comparing(TouristPlace::distanceKm, Comparator.nullsLast(Comparator.naturalOrder()));
                List<TouristPlace> result = uniquePlaces.values().stream()
                        .sorted(comparator)
                        .limit(MAX_RESULTS)
                        .toList();
                if (placeImageService != null) {
                    result = placeImageService.attachCachedImages(result, location.destination());
                }
                placesCache.put(placesCacheKey, new CacheEntry<>(result, System.currentTimeMillis() + CACHE_TTL_MS));
                return result;
            }
        }

        // Overpass mirrors failed — use Nominatim POI fallback before reporting temporary unavailability.
        if (hadProviderFailure || lastException != null) {
            System.err.println("[PlacesService] Overpass mirrors unavailable for " + category + ". Attempting Nominatim fallback.");
            List<TouristPlace> fallback = searchNominatimCategory(location, category, effectiveRadius);
            if (!fallback.isEmpty()) {
                if (placeImageService != null) {
                    fallback = placeImageService.attachCachedImages(fallback, location.destination());
                }
                placesCache.put(placesCacheKey, new CacheEntry<>(fallback, System.currentTimeMillis() + CACHE_TTL_MS));
                return fallback;
            }
            HttpStatus status = lastException instanceof ResourceAccessException rae && containsTimeout(rae)
                    ? GATEWAY_TIMEOUT
                    : HttpStatus.SERVICE_UNAVAILABLE;
            throw new ResponseStatusException(
                    status,
                    "OpenStreetMap place discovery is temporarily busy or timed out. Please retry in a moment.",
                    lastException
            );
        }

        // Overpass responded cleanly with 0 matching elements (genuine empty area).
        return List.of();
    }

    public PlaceImageService.ImageResolution resolvePlaceImage(
            String name,
            String city,
            Double latitude,
            Double longitude,
            String image,
            String wikidata,
            String wikipedia,
            String osmId,
            String category
    ) {
        return resolvePlaceImage(name, city, latitude, longitude, image, wikidata, wikipedia, osmId, category, null);
    }

    public PlaceImageService.ImageResolution resolvePlaceImage(
            String name,
            String city,
            Double latitude,
            Double longitude,
            String image,
            String wikidata,
            String wikipedia,
            String osmId,
            String category,
            String website
    ) {
        if (placeImageService == null || name == null || name.isBlank()) {
            return new PlaceImageService.ImageResolution(null, null, List.of());
        }
        TouristPlace probe = new TouristPlace(
                name, category != null ? category : "attraction",
                latitude, longitude, null, osmId,
                website, null, image, wikidata, wikipedia
        );
        return placeImageService.resolveForPlace(probe, city, true);
    }

    private int touristRichnessRank(TouristPlace place) {
        boolean hasMediaTag = place.image() != null || place.wikidata() != null || place.wikipedia() != null;
        if (hasMediaTag) return 0;
        if (!"place_of_worship".equalsIgnoreCase(place.category())) return 1;
        return 2;
    }

    private int clampRadius(Integer radiusMeters) {
        if (radiusMeters == null) {
            return searchRadiusMeters;
        }
        return Math.max(1000, Math.min(25000, radiusMeters));
    }

    private List<TouristPlace> searchNominatimCategory(ResolvedDestination location, PlaceCategory category, int effectiveRadiusMeters) {
        String destination = location.destination();
        String searchQuery = switch (category) {
            case TOURIST -> "tourist attractions in " + destination;
            case ACCOMMODATION -> "hotels in " + destination;
            case RESTAURANT -> "restaurants in " + destination;
        };

        URI uri = UriComponentsBuilder.fromUriString(nominatimUrl)
                .queryParam("q", searchQuery)
                .queryParam("format", "jsonv2")
                .queryParam("limit", 25)
                .build().encode().toUri();

        try {
            List<NominatimResult> results = restClient.get()
                    .uri(uri)
                    .header(HttpHeaders.USER_AGENT, USER_AGENT)
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() {});

            if (results == null || results.isEmpty()) return List.of();

            double maxDistanceKm = Math.max(effectiveRadiusMeters / 1000.0, 25.0);
            List<TouristPlace> fallbackPlaces = new ArrayList<>();
            for (NominatimResult res : results) {
                if (res.name() != null && !res.name().isBlank() && res.lat() != null && res.lon() != null) {
                    try {
                        double lat = Double.parseDouble(res.lat());
                        double lon = Double.parseDouble(res.lon());
                        double distanceKm = calculateDistanceKm(location.latitude(), location.longitude(), lat, lon);
                        if (distanceKm <= maxDistanceKm) {
                            fallbackPlaces.add(new TouristPlace(
                                    res.name(),
                                    category.name().toLowerCase(),
                                    lat,
                                    lon,
                                    res.displayName(),
                                    (res.osmType() != null ? res.osmType() : "node") + "/" + (res.osmId() != null ? res.osmId() : System.currentTimeMillis()),
                                    null,
                                    null,
                                    null,
                                    null,
                                    null,
                                    distanceKm,
                                    null,
                                    null,
                                    null
                            ));
                        }
                    } catch (NumberFormatException ignored) {}
                }
            }
            fallbackPlaces.sort(Comparator.comparing(TouristPlace::distanceKm, Comparator.nullsLast(Comparator.naturalOrder())));
            return fallbackPlaces;
        } catch (Exception ex) {
            return List.of();
        }
    }

    private String buildQuery(PlaceCategory category, ResolvedDestination destination, int radiusMeters) {
        String bounds = "(around:" + radiusMeters + "," + destination.latitude() + "," + destination.longitude() + ")";
        String selectors = switch (category) {
            case TOURIST -> """
                    nw["tourism"~"^(attraction|viewpoint|museum|gallery|zoo|aquarium|theme_park)$"]%s;
                    nw["leisure"~"^(park|garden|nature_reserve)$"]%s;
                    nw["historic"~"^(monument|castle|ruins|archaeological_site|memorial|fort)$"]%s;
                    nw["natural"~"^(peak|waterfall|cave|beach|hot_spring)$"]%s;
                    nw["amenity"="place_of_worship"]%s;
                    nw["man_made"="lookout"]%s;
                    """.formatted(bounds, bounds, bounds, bounds, bounds, bounds);
            case ACCOMMODATION -> """
                    nw["tourism"~"^(hotel|motel|guest_house|hostel|apartment|resort)$"]%s;
                    """.formatted(bounds);
            case RESTAURANT -> """
                    nw["amenity"~"^(restaurant|cafe|fast_food|food_court)$"]%s;
                    """.formatted(bounds);
        };
        return "[out:json][timeout:12];\n(\n" + selectors + ");\nout center tags 80;";
    }

    private TouristPlace toTouristPlace(OverpassElement element, ResolvedDestination reference) {
        if (element == null || element.tags() == null || element.id() <= 0) {
            return null;
        }

        String name = trimToNull(element.tags().get("name"));
        String englishName = trimToNull(element.tags().get("name:en"));
        if (englishName == null) {
            englishName = trimToNull(element.tags().get("int_name"));
        }
        if (englishName != null && (name == null || !name.matches(".*[A-Za-z].*"))) {
            name = englishName;
        }
        String category = findCategory(element.tags());
        Double latitude = element.lat() != null ? element.lat() : element.center() == null ? null : element.center().lat();
        Double longitude = element.lon() != null ? element.lon() : element.center() == null ? null : element.center().lon();
        if (name == null || name.isBlank() || category == null || latitude == null || longitude == null) {
            return null;
        }

        String website = trimToNull(element.tags().get("website"));
        if (website == null) {
            website = trimToNull(element.tags().get("contact:website"));
        }
        if (website == null) {
            website = trimToNull(element.tags().get("url"));
        }
        String phone = element.tags().get("phone");
        if (phone == null || phone.isBlank()) {
            phone = element.tags().get("contact:phone");
        }

        String image = element.tags().get("image");
        if (image == null || image.isBlank()) {
            image = element.tags().get("wikimedia_commons");
        }
        String wikidata = element.tags().get("wikidata");
        String wikipedia = element.tags().get("wikipedia");
        String description = trimToNull(element.tags().get("description"));
        String cuisine = trimToNull(element.tags().get("cuisine"));
        String stars = trimToNull(element.tags().get("stars"));
        double distanceKm = calculateDistanceKm(reference.latitude(), reference.longitude(), latitude, longitude);

        return new TouristPlace(
                name,
                category,
                latitude,
                longitude,
                findAddress(element.tags()),
                element.type() + "/" + element.id(),
                website,
                phone,
                image,
                wikidata,
                wikipedia,
                distanceKm,
                description,
                cuisine,
                stars
        );
    }

    private String trimToNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }

    private double calculateDistanceKm(double lat1, double lon1, double lat2, double lon2) {
        final double earthRadiusKm = 6371.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return Math.round(earthRadiusKm * c * 100.0) / 100.0;
    }

    private String findCategory(Map<String, String> tags) {
        for (String tag : List.of("tourism", "amenity", "leisure", "historic", "natural", "man_made")) {
            String category = tags.get(tag);
            if (category != null && !category.isBlank()) {
                return category;
            }
        }
        return null;
    }

    private String findAddress(Map<String, String> tags) {
        List<String> addressParts = new ArrayList<>();
        String houseNumber = tags.get("addr:housenumber");
        String street = tags.get("addr:street");
        String streetAddress = List.of(
                        houseNumber == null ? "" : houseNumber,
                        street == null ? "" : street
                ).stream()
                .filter(part -> !part.isBlank())
                .collect(java.util.stream.Collectors.joining(" "));
        if (!streetAddress.isBlank()) {
            addressParts.add(streetAddress);
        } else {
            addAddressPart(addressParts, tags.get("addr:place"));
        }

        addAddressPart(addressParts, tags.get("addr:city"));
        addAddressPart(addressParts, tags.get("addr:town"));
        addAddressPart(addressParts, tags.get("addr:village"));
        addAddressPart(addressParts, tags.get("addr:postcode"));

        return addressParts.isEmpty() ? null : String.join(", ", addressParts);
    }

    private void addAddressPart(List<String> addressParts, String value) {
        if (value != null && !value.isBlank() && !addressParts.contains(value)) {
            addressParts.add(value);
        }
    }

    private String normalizeDestination(String destination) {
        if (destination == null || destination.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The destination query parameter is required.");
        }
        return destination.trim();
    }

    private void validateCoordinates(double latitude, double longitude) {
        if (!Double.isFinite(latitude) || latitude < -90 || latitude > 90
                || !Double.isFinite(longitude) || longitude < -180 || longitude > 180) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The destination coordinates are invalid.");
        }
    }

    private ResponseStatusException externalServiceError(String serviceName, ResourceAccessException exception) {
        HttpStatus status = containsTimeout(exception) ? GATEWAY_TIMEOUT : BAD_GATEWAY;
        String message = status == GATEWAY_TIMEOUT
                ? serviceName + " timed out. Please try again shortly."
                : "Could not connect to " + serviceName + ".";
        return new ResponseStatusException(status, message, exception);
    }

    private boolean containsTimeout(Throwable exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof SocketTimeoutException || cause instanceof HttpTimeoutException) {
                return true;
            }
        }
        return false;
    }

    public record ResolvedDestination(String destination, double latitude, double longitude) {}

    private enum PlaceCategory {
        TOURIST,
        ACCOMMODATION,
        RESTAURANT
    }

    private record NominatimResult(
            String lat,
            String lon,
            String name,
            String type,
            String addresstype,
            @JsonProperty("osm_type") String osmType,
            @JsonProperty("osm_id") Long osmId,
            @JsonProperty("display_name") String displayName
    ) {}

    private record OverpassResponse(String remark, List<OverpassElement> elements) {}

    private record OverpassElement(
            String type,
            long id,
            Double lat,
            Double lon,
            OverpassCenter center,
            Map<String, String> tags
    ) {}

    private record OverpassCenter(Double lat, Double lon) {}

}
