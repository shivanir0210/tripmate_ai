package com.tripmate.places;

import java.net.URI;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

@Service
public class PlaceImageService {
    private static final String USER_AGENT = "TripMateAI/1.0 (https://tripmate.local; OpenStreetMap image discovery)";
    private static final long CACHE_TTL_MS = Duration.ofMinutes(30).toMillis();
    private static final Pattern NON_PHOTO_PATTERN = Pattern.compile(
            "\\.(svg|pdf|djvu|ogg|ogv|webm|mp3|wav)(\\?|$)|flag_of|coat_of_arms|locator_map|location_map|_map\\.|blank_map|emblem|logo|icon|symbol|coin|collage|montage|mosaic|photogrid",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern WEBSITE_EXCLUDE_IMAGE_PATTERN = Pattern.compile(
            "\\.(svg|gif|ico)(\\?|$)|logo|favicon|letter[-_]|covid|popup|offer|ribbon|badge|award|certif|sprite|pixel|blank|spinner|avatar|whatsapp|facebook|instagram|twitter|youtube|linkedin|\\bqr\\b|qrcode|footer|widget|tripadvisor|\\bmap\\b|button|\\bbtn\\b",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern WEBSITE_GOOD_IMAGE_PATTERN = Pattern.compile(
            "facade|elevation|exterior|hotel|resort|room|suite|villa|pool|lobby|header|slider|hero|gallery|courtyard|building|garden|dining|restaurant",
            Pattern.CASE_INSENSITIVE
    );
    private static final Set<String> ACCOMMODATION_CATEGORIES = Set.of(
            "hotel", "motel", "guest_house", "hostel", "apartment", "resort"
    );
    private static final Set<String> HOSPITALITY_PAGE_WORDS = Set.of(
            "hotel", "resort", "residency", "inn", "hostel", "suites", "palace",
            "lodge", "retreat", "guest house", "guesthouse", "villa", "rooms", "accommodation", "stay"
    );
    private static final Set<String> EXCLUDED_WEBSITE_HOSTS = Set.of(
            "facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "linkedin.com",
            "wa.me", "whatsapp.com", "booking.com", "tripadvisor.com", "tripadvisor.in",
            "agoda.com", "makemytrip.com", "goibibo.com", "trivago.com", "trivago.in",
            "expedia.com", "airbnb.com", "hotels.com", "oyorooms.com"
    );
    private static final Map<String, List<String>> CITY_ALIASES = Map.ofEntries(
            Map.entry("thanjavur", List.of("thanjavur", "tanjore")),
            Map.entry("tanjore", List.of("tanjore", "thanjavur")),
            Map.entry("tiruchirappalli", List.of("tiruchirappalli", "trichy")),
            Map.entry("chennai", List.of("chennai", "madras")),
            Map.entry("bengaluru", List.of("bengaluru", "bangalore")),
            Map.entry("thiruvananthapuram", List.of("thiruvananthapuram", "trivandrum")),
            Map.entry("mysuru", List.of("mysuru", "mysore")),
            Map.entry("kochi", List.of("kochi", "cochin")),
            Map.entry("puducherry", List.of("puducherry", "pondicherry")),
            Map.entry("varanasi", List.of("varanasi", "banaras", "benares")),
            Map.entry("mumbai", List.of("mumbai", "bombay")),
            Map.entry("kolkata", List.of("kolkata", "calcutta")),
            Map.entry("kozhikode", List.of("kozhikode", "calicut"))
    );
    private static final Set<String> STOP_WORDS = Set.of(
            "hotel", "hotels", "restaurant", "restaurants", "temple", "temples", "koil", "kovil",
            "resort", "resorts", "lodge", "lodging", "palace", "viewpoint", "gallery", "museum",
            "cottage", "cottages", "cafe", "inn", "suites", "park", "gardens", "garden",
            "road", "street", "bazaar", "nagar", "colony", "layout", "cross", "center", "centre",
            "main", "new", "old", "east", "west", "north", "south", "central", "hall", "point",
            "grand", "royal", "residency", "guest", "house", "hostel", "tower", "fort",
            "lake", "hill", "hills", "falls", "waterfall", "beach", "tank", "pond", "kulam",
            "holy", "shelter", "india", "tamil", "nadu", "city", "town", "village", "view",
            "the", "and", "for", "near", "in", "at", "with", "by", "of", "from", "to", "a", "an",
            "thirumigu", "tirumigu", "sri", "shri", "arulmigu",
            "bhavan", "mess", "tiffin", "foods", "food", "snacks", "bakery", "sweets", "sweet",
            "parotta", "parottas", "biryani", "chai", "coffee", "tea", "juice", "milk", "dairy",
            "fast", "corner", "stall", "shop", "store", "express", "kitchen", "dining", "dhaba",
            "international", "comfort", "stay", "stays", "home", "homes", "rooms", "villa", "villas",
            "junction", "circle", "square", "market", "crossroad",
            "church", "mosque", "chapel", "dargah", "shrine", "cathedral", "zoo", "aquarium", "statue", "memorial"
    );
    private static final Set<String> BUSINESS_CATEGORIES = Set.of(
            "restaurant", "cafe", "fast_food", "food_court", "bakery", "bar",
            "hotel", "motel", "guest_house", "hostel", "apartment", "resort"
    );
    private static final Map<String, String> TOURIST_WIKI_ALIASES = Map.of(
            "devils kitchen", "Guna Caves",
            "gunas cave viewpoint", "Guna Caves",
            "gunas cave", "Guna Caves"
    );

    public record ImageResolution(String primaryUrl, String source, List<String> candidates) {}

    private record CacheEntry(ImageResolution value, long expiresAtMs) {
        boolean isValid() {
            return System.currentTimeMillis() < expiresAtMs;
        }
    }

    private final RestClient restClient;
    private final String googlePlacesApiKey;
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();
    private final Map<String, CompletableFuture<ImageResolution>> inFlightResolutions = new ConcurrentHashMap<>();
    private final ExecutorService executor = Executors.newFixedThreadPool(12);

    public PlaceImageService(RestClient.Builder builder) {
        this(builder, "");
    }

    @Autowired
    public PlaceImageService(
            RestClient.Builder builder,
            @Value("${app.places.google-places-api-key:}") String googlePlacesApiKey
    ) {
        this.googlePlacesApiKey = googlePlacesApiKey != null ? googlePlacesApiKey.trim() : "";
        HttpClient httpClient = HttpClient.newBuilder()
                .followRedirects(HttpClient.Redirect.NORMAL)
                .connectTimeout(Duration.ofSeconds(4))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(6));
        this.restClient = builder.requestFactory(factory).build();
    }

    /**
     * Instantly attaches only previously cached image resolutions without blocking place discovery responses.
     */
    public List<TouristPlace> attachCachedImages(List<TouristPlace> places, String city) {
        if (places == null || places.isEmpty()) {
            return List.of();
        }
        List<TouristPlace> out = new ArrayList<>(places.size());
        Set<String> usedUrls = new HashSet<>();
        for (TouristPlace place : places) {
            if (place == null || place.name() == null || place.name().isBlank()) {
                out.add(place);
                continue;
            }
            String cacheKey = buildEntityCacheKey(place, city, true);
            CacheEntry cached = cache.get(cacheKey);
            if (cached != null && cached.isValid() && !cached.value().candidates().isEmpty()) {
                List<String> distinct = cached.value().candidates().stream()
                        .filter(u -> !usedUrls.contains(u))
                        .toList();
                if (!distinct.isEmpty()) {
                    usedUrls.add(distinct.get(0));
                    out.add(place.withResolvedImage(distinct.get(0), cached.value().source(), distinct));
                    continue;
                }
            }
            // Preserve raw OSM image/wikimedia tags when cache misses so /api/places/image receives them.
            out.add(place);
        }
        return out;
    }

    public List<TouristPlace> enrichPlaces(List<TouristPlace> places, String city, int maxResolveCount, boolean allowExternalSearch) {
        if (places == null || places.isEmpty()) {
            return List.of();
        }
        int resolveLimit = Math.min(places.size(), Math.max(0, maxResolveCount));
        List<CompletableFuture<ImageResolution>> futures = new ArrayList<>(resolveLimit);
        for (int i = 0; i < resolveLimit; i++) {
            TouristPlace place = places.get(i);
            futures.add(CompletableFuture.supplyAsync(() -> resolveForPlace(place, city, allowExternalSearch), executor));
        }

        List<TouristPlace> enriched = new ArrayList<>(places.size());
        Set<String> usedUrls = new HashSet<>();

        for (int i = 0; i < places.size(); i++) {
            TouristPlace place = places.get(i);
            if (i < resolveLimit) {
                ImageResolution resolution = null;
                try {
                    resolution = futures.get(i).join();
                } catch (Exception ignored) {}

                if (resolution != null && !resolution.candidates().isEmpty()) {
                    List<String> distinctForCard = new ArrayList<>();
                    for (String candidate : resolution.candidates()) {
                        if (!usedUrls.contains(candidate)) {
                            distinctForCard.add(candidate);
                        }
                    }
                    if (!distinctForCard.isEmpty()) {
                        usedUrls.add(distinctForCard.get(0));
                        enriched.add(place.withResolvedImage(distinctForCard.get(0), resolution.source(), distinctForCard));
                        continue;
                    }
                }
            }
            enriched.add(place.withResolvedImage(null, null, List.of()));
        }
        return enriched;
    }

    public String buildEntityCacheKey(TouristPlace place, String city, boolean allowExternalSearch) {
        String category = place.category() != null ? place.category().trim().toLowerCase(Locale.ROOT) : "place";
        String normalizedName = place.name().trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "_");
        String normalizedCity = city != null ? city.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "_") : "";
        String coords = place.latitude() != null && place.longitude() != null
                ? String.format(Locale.ROOT, "%.4f_%.4f", place.latitude(), place.longitude())
                : "nocoords";
        String osmId = place.osmId() != null ? place.osmId().trim().toLowerCase(Locale.ROOT) : "";
        String websiteTag = place.website() != null ? Integer.toHexString(place.website().trim().hashCode()) : "noweb";
        return category + "_" + normalizedName + "_" + normalizedCity + "_" + coords + "_" + osmId + "_" + websiteTag + "_" + allowExternalSearch;
    }

    public ImageResolution resolveForPlace(TouristPlace place, String city, boolean allowExternalSearch) {
        if (place == null || place.name() == null || place.name().isBlank()) {
            return new ImageResolution(null, null, List.of());
        }
        String cacheKey = buildEntityCacheKey(place, city, allowExternalSearch);
        CacheEntry cached = cache.get(cacheKey);
        if (cached != null && cached.isValid()) {
            return cached.value();
        }
        if (!allowExternalSearch) {
            return computeResolutionForPlace(place, city, false, cacheKey);
        }
        CompletableFuture<ImageResolution> existing = inFlightResolutions.get(cacheKey);
        if (existing != null) {
            try {
                return existing.join();
            } catch (Exception ignored) {}
        }
        CompletableFuture<ImageResolution> created = new CompletableFuture<>();
        CompletableFuture<ImageResolution> racer = inFlightResolutions.putIfAbsent(cacheKey, created);
        if (racer != null) {
            try {
                return racer.join();
            } catch (Exception ignored) {}
        }
        try {
            ImageResolution resolved = computeResolutionForPlace(place, city, true, cacheKey);
            created.complete(resolved);
            return resolved;
        } catch (Exception ex) {
            created.completeExceptionally(ex);
            return new ImageResolution(null, null, List.of());
        } finally {
            inFlightResolutions.remove(cacheKey, created);
        }
    }

    private ImageResolution computeResolutionForPlace(TouristPlace place, String city, boolean allowExternalSearch, String cacheKey) {
        Set<String> candidates = new LinkedHashSet<>();
        String source = null;
        String safeCity = city != null ? city.trim() : "";
        String catLower = place.category() != null ? place.category().trim().toLowerCase(Locale.ROOT) : "";
        boolean isAccommodation = ACCOMMODATION_CATEGORIES.contains(catLower);
        boolean isBusiness = BUSINESS_CATEGORIES.contains(catLower);
        List<String> cityVariants = getCityVariants(safeCity);
        String discoveredOfficialWebsite = null;

        // 0. Optional Priority 1: Google Places Photos API when GOOGLE_PLACES_API_KEY is configured
        if (allowExternalSearch && !googlePlacesApiKey.isBlank()) {
            List<String> gpUrls = resolveGooglePlacesPhotos(place, safeCity);
            if (!gpUrls.isEmpty()) {
                candidates.addAll(gpUrls);
                source = "Google Places";
            }
        }

        // 1. OpenStreetMap image / wikimedia_commons tag (first built-in source)
        if (place.image() != null && !place.image().isBlank()) {
            String raw = place.image().trim();
            Matcher wikiFileMatcher = Pattern.compile(
                    "^https?://(?:commons\\.wikimedia\\.org|[a-z-]+\\.wikipedia\\.org)/wiki/(File:[^?#]+)",
                    Pattern.CASE_INSENSITIVE
            ).matcher(raw);
            if (wikiFileMatcher.find()) {
                String decodedFile = java.net.URLDecoder.decode(wikiFileMatcher.group(1), java.nio.charset.StandardCharsets.UTF_8);
                String fileUrl = resolveCommonsFileThumb(decodedFile);
                if (fileUrl != null) {
                    candidates.add(fileUrl);
                    source = "OpenStreetMap";
                }
            } else if (raw.startsWith("http://") || raw.startsWith("https://")) {
                if (isPhotoUrl(raw) && validateImageUrl(raw)) {
                    candidates.add(raw);
                    source = "OpenStreetMap";
                }
            } else if (raw.regionMatches(true, 0, "Category:", 0, "Category:".length())) {
                List<String> catUrls = resolveCommonsCategory(raw);
                if (!catUrls.isEmpty()) {
                    candidates.addAll(catUrls);
                    source = "Wikimedia Commons";
                }
            } else {
                String fileTitle = raw.regionMatches(true, 0, "File:", 0, "File:".length()) ? raw : "File:" + raw;
                String fileUrl = resolveCommonsFileThumb(fileTitle);
                if (fileUrl != null) {
                    candidates.add(fileUrl);
                    source = "OpenStreetMap";
                }
            }
        }

        // 2. OSM Wikidata (P18 image + P856 official website, verified for business entities so global chains don't leak unrelated photos)
        if (place.wikidata() != null && place.wikidata().matches("(?i)Q\\d+")) {
            WikidataPropertyInfo wdInfo = resolveWikidataEntityInfo(place.wikidata(), place, safeCity, cityVariants, isBusiness);
            if (wdInfo != null) {
                if (candidates.isEmpty() && wdInfo.imageUrl() != null) {
                    candidates.add(wdInfo.imageUrl());
                    source = "Wikidata";
                }
                if (wdInfo.officialWebsite() != null) {
                    discoveredOfficialWebsite = wdInfo.officialWebsite();
                }
            }
        }

        // 3. Wikipedia tag lead image
        if (candidates.isEmpty() && place.wikipedia() != null && !place.wikipedia().isBlank()) {
            String wpThumb = resolveWikipediaLeadImage(place.wikipedia());
            if (wpThumb != null) {
                candidates.add(wpThumb);
                source = "Wikipedia";
            }
        }

        // 4. External verified property resolution (only when OSM / Wikidata / Wikipedia yielded no photo yet)
        if (allowExternalSearch && candidates.isEmpty()) {
            List<String> keywords = extractKeywords(place.name(), safeCity);

            // 4a. Accommodation-specific exact-entity lookup: Wikidata (when website missing) -> Official Website -> parallel Commons + Openverse
            if (isAccommodation) {
                if (firstNonBlank(place.website(), discoveredOfficialWebsite) == null
                        && !safeCity.isBlank() && !keywords.isEmpty()) {
                    WikidataPropertyInfo searchedWd = searchAccommodationWikidata(place, safeCity, cityVariants, keywords);
                    if (searchedWd != null) {
                        if (searchedWd.imageUrl() != null) {
                            candidates.add(searchedWd.imageUrl());
                            if (source == null) source = "Wikidata";
                        }
                        if (searchedWd.officialWebsite() != null) {
                            discoveredOfficialWebsite = searchedWd.officialWebsite();
                        }
                    }
                }

                String websiteCandidate = firstNonBlank(place.website(), discoveredOfficialWebsite);
                if (candidates.isEmpty() && websiteCandidate != null && !keywords.isEmpty()) {
                    List<String> officialPhotos = resolveWebsiteImages(websiteCandidate, place.name(), safeCity, cityVariants, keywords);
                    if (!officialPhotos.isEmpty()) {
                        candidates.addAll(officialPhotos);
                        if (source == null) source = "Official Website";
                    }
                }

                if (candidates.isEmpty() && !keywords.isEmpty() && !safeCity.isBlank()) {
                    CompletableFuture<List<String>> commonsFut = CompletableFuture.supplyAsync(
                            () -> searchCommonsByName(place.name(), safeCity, cityVariants, keywords, true), executor);
                    CompletableFuture<List<String>> openverseFut = CompletableFuture.supplyAsync(
                            () -> searchOpenverseByName(place.name(), safeCity, cityVariants, keywords, true, catLower), executor);
                    CompletableFuture<List<String>> geoFut = (place.latitude() != null && place.longitude() != null)
                            ? CompletableFuture.supplyAsync(() -> searchCommonsGeo(place, safeCity, keywords, true), executor)
                            : CompletableFuture.completedFuture(List.of());

                    List<String> commonsRes = safeJoin(commonsFut);
                    List<String> openverseRes = safeJoin(openverseFut);
                    List<String> geoRes = safeJoin(geoFut);
                    if (!commonsRes.isEmpty()) {
                        candidates.addAll(commonsRes);
                        if (source == null) source = "Wikimedia Commons";
                    } else if (!openverseRes.isEmpty()) {
                        candidates.addAll(openverseRes);
                        if (source == null) source = "Openverse";
                    } else if (!geoRes.isEmpty()) {
                        candidates.addAll(geoRes);
                        if (source == null) source = "Wikimedia Commons";
                    }
                }
            } else if (place.latitude() != null && place.longitude() != null) {
                // Tourist spots and dining places
                if (!isBusiness) {
                    String aliasKey = place.name().toLowerCase(Locale.ROOT).replaceAll("['’]", "").replaceAll("[^a-z0-9]+", " ").trim();
                    String aliasTitle = TOURIST_WIKI_ALIASES.get(aliasKey);
                    if (aliasTitle != null) {
                        String aliasThumb = resolveWikipediaLeadImage(aliasTitle);
                        if (aliasThumb != null) {
                            candidates.add(aliasThumb);
                            source = "Wikipedia";
                        }
                    }
                }

                if (candidates.isEmpty() && !keywords.isEmpty()) {
                    CompletableFuture<List<String>> wpGeoFut = !isBusiness
                            ? CompletableFuture.supplyAsync(() -> searchWikipediaGeo(place, safeCity, keywords), executor)
                            : CompletableFuture.completedFuture(List.of());
                    CompletableFuture<List<String>> commonsGeoFut = CompletableFuture.supplyAsync(
                            () -> searchCommonsGeo(place, safeCity, keywords, isBusiness), executor);

                    List<String> wpGeo = safeJoin(wpGeoFut);
                    List<String> commonsGeo = safeJoin(commonsGeoFut);
                    if (!wpGeo.isEmpty()) {
                        candidates.addAll(wpGeo);
                        if (source == null) source = "Wikipedia";
                    }
                    if (!commonsGeo.isEmpty()) {
                        candidates.addAll(commonsGeo);
                        if (source == null) source = "Wikimedia Commons";
                    }
                }

                if (candidates.isEmpty() && !keywords.isEmpty() && !safeCity.isBlank()) {
                    CompletableFuture<List<String>> wpSearchFut = !isBusiness
                            ? CompletableFuture.supplyAsync(() -> searchWikipediaByName(place, safeCity, keywords, false), executor)
                            : CompletableFuture.completedFuture(List.of());
                    CompletableFuture<List<String>> commonsSearchFut = CompletableFuture.supplyAsync(
                            () -> searchCommonsByName(place.name(), safeCity, cityVariants, keywords, isBusiness), executor);
                    CompletableFuture<List<String>> openverseSearchFut = CompletableFuture.supplyAsync(
                            () -> searchOpenverseByName(place.name(), safeCity, cityVariants, keywords, isBusiness, catLower), executor);

                    List<String> wpSearch = safeJoin(wpSearchFut);
                    List<String> commonsSearch = safeJoin(commonsSearchFut);
                    List<String> openverseSearch = safeJoin(openverseSearchFut);
                    if (!wpSearch.isEmpty()) {
                        candidates.addAll(wpSearch);
                        if (source == null) source = "Wikipedia";
                    } else if (!commonsSearch.isEmpty()) {
                        candidates.addAll(commonsSearch);
                        if (source == null) source = "Wikimedia Commons";
                    } else if (!openverseSearch.isEmpty()) {
                        candidates.addAll(openverseSearch);
                        if (source == null) source = "Openverse";
                    }
                }
            }
        }

        List<String> limited = candidates.stream().limit(4).toList();
        ImageResolution resolution = new ImageResolution(
                limited.isEmpty() ? null : limited.get(0),
                limited.isEmpty() ? null : source,
                limited
        );
        long ttl = limited.isEmpty() ? Duration.ofMinutes(5).toMillis() : CACHE_TTL_MS;
        cache.put(cacheKey, new CacheEntry(resolution, System.currentTimeMillis() + ttl));
        return resolution;
    }

    private List<String> resolveGooglePlacesPhotos(TouristPlace place, String city) {
        try {
            String query = (place.name() + (city != null && !city.isBlank() ? " " + city : "")).trim();
            UriComponentsBuilder b = UriComponentsBuilder.fromUriString("https://maps.googleapis.com/maps/api/place/textsearch/json")
                    .queryParam("query", query)
                    .queryParam("key", googlePlacesApiKey);
            if (place.latitude() != null && place.longitude() != null) {
                b.queryParam("location", place.latitude() + "," + place.longitude()).queryParam("radius", 3000);
            }
            Map<String, Object> json = fetchJson(b.build().encode().toUri());
            if (json == null || !(json.get("results") instanceof List<?> results) || results.isEmpty()) {
                return List.of();
            }
            List<String> urls = new ArrayList<>();
            List<String> kws = extractKeywords(place.name(), city != null ? city : "");
            for (Object item : results) {
                if (!(item instanceof Map<?, ?> row)) continue;
                String candidateName = row.get("name") != null ? String.valueOf(row.get("name")) : "";
                if (!kws.isEmpty() && !matchesAnyKeyword(candidateName, kws)) continue;
                if (row.get("photos") instanceof List<?> photos) {
                    for (Object p : photos) {
                        if (p instanceof Map<?, ?> pm && pm.get("photo_reference") instanceof String ref && !ref.isBlank()) {
                            String photoUrl = UriComponentsBuilder.fromUriString("https://maps.googleapis.com/maps/api/place/photo")
                                    .queryParam("maxwidth", 900)
                                    .queryParam("photo_reference", ref)
                                    .queryParam("key", googlePlacesApiKey)
                                    .build().encode().toUriString();
                            urls.add(photoUrl);
                            if (urls.size() >= 3) return urls;
                        }
                    }
                }
            }
            return urls;
        } catch (Exception ex) {
            return List.of();
        }
    }

    private boolean validateImageUrl(String url) {
        return validateImageContentLength(url) >= 0;
    }

    private long validateImageContentLength(String url) {
        if (!isPhotoUrl(url)) return -1;
        try {
            ResponseEntity<Void> response = restClient.head()
                    .uri(URI.create(url))
                    .header(HttpHeaders.USER_AGENT, USER_AGENT)
                    .retrieve()
                    .toBodilessEntity();
            if (isValidImageResponse(response, false)) {
                return Math.max(0, response.getHeaders().getContentLength());
            }
        } catch (Exception ignored) {}

        // Fallback for CDNs/servers that reject HEAD (403/405): light range GET
        try {
            ResponseEntity<Void> rangeResp = restClient.get()
                    .uri(URI.create(url))
                    .header(HttpHeaders.USER_AGENT, USER_AGENT)
                    .header(HttpHeaders.RANGE, "bytes=0-0")
                    .retrieve()
                    .toBodilessEntity();
            return isValidImageResponse(rangeResp, true) ? 0 : -1;
        } catch (Exception ex) {
            return -1;
        }
    }

    private boolean isValidImageResponse(ResponseEntity<Void> response, boolean isRangeRequest) {
        if (response == null || !response.getStatusCode().is2xxSuccessful()) {
            return false;
        }
        MediaType contentType = response.getHeaders().getContentType();
        if (contentType != null) {
            if (!"image".equalsIgnoreCase(contentType.getType())) {
                return false;
            }
            if (contentType.getSubtype() != null && contentType.getSubtype().toLowerCase(Locale.ROOT).contains("svg")) {
                return false;
            }
        }
        if (!isRangeRequest) {
            long contentLength = response.getHeaders().getContentLength();
            if (contentLength > 0 && contentLength < 4000) {
                return false;
            }
        }
        return true;
    }

    private List<String> resolveCommonsCategory(String categoryTitle) {
        String normalized = categoryTitle.regionMatches(true, 0, "Category:", 0, 9)
                ? categoryTitle : "Category:" + categoryTitle;
        URI uri = UriComponentsBuilder.fromUriString("https://commons.wikimedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("generator", "categorymembers")
                .queryParam("gcmtitle", normalized)
                .queryParam("gcmtype", "file")
                .queryParam("gcmlimit", 6)
                .queryParam("prop", "imageinfo")
                .queryParam("iiprop", "url|mime")
                .queryParam("iiurlwidth", 500)
                .queryParam("format", "json")
                .build().encode().toUri();
        return extractCommonsThumbs(fetchJson(uri), null);
    }

    private String resolveCommonsFileThumb(String fileTitle) {
        URI uri = UriComponentsBuilder.fromUriString("https://commons.wikimedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("titles", fileTitle)
                .queryParam("prop", "imageinfo")
                .queryParam("iiprop", "url|mime")
                .queryParam("iiurlwidth", 500)
                .queryParam("format", "json")
                .build().encode().toUri();
        List<String> urls = extractCommonsThumbs(fetchJson(uri), null);
        return urls.isEmpty() ? null : urls.get(0);
    }

    private record WikidataPropertyInfo(String imageUrl, String officialWebsite) {}

    private record ScoredImage(String url, int score) {}

    private WikidataPropertyInfo resolveWikidataEntityInfo(
            String entityId,
            TouristPlace place,
            String city,
            List<String> cityVariants,
            boolean isBusiness
    ) {
        try {
            String normalizedId = entityId.trim().toUpperCase(Locale.ROOT);
            URI uri = UriComponentsBuilder.fromUriString("https://www.wikidata.org/w/api.php")
                    .queryParam("action", "wbgetentities")
                    .queryParam("ids", normalizedId)
                    .queryParam("props", "claims|labels|descriptions")
                    .queryParam("languages", "en")
                    .queryParam("format", "json")
                    .build().encode().toUri();
            Map<String, Object> json = fetchJson(uri);
            if (json == null || !(json.get("entities") instanceof Map<?, ?> entities)
                    || !(entities.get(normalizedId) instanceof Map<?, ?> entity)) {
                return null;
            }
            String label = extractLangValue(entity.get("labels"));
            String desc = extractLangValue(entity.get("descriptions"));
            Map<?, ?> claims = entity.get("claims") instanceof Map<?, ?> c ? c : Map.of();

            String p18Filename = extractClaimString(claims, "P18");
            String p856Website = extractClaimString(claims, "P856");
            double[] p625Coords = extractWikidataCoords(claims);

            if (isBusiness) {
                boolean nearPlace = p625Coords != null && place.latitude() != null && place.longitude() != null
                        && distanceKm(place.latitude(), place.longitude(), p625Coords[0], p625Coords[1]) <= 25.0;
                String metaText = (label + " " + desc + " " + (p18Filename != null ? p18Filename : "")).toLowerCase(Locale.ROOT);
                boolean cityMatched = matchesAnyCityVariant(metaText, cityVariants);
                if (!nearPlace && !cityMatched) {
                    // Reject parent chain entities (e.g. Marriott/Taj chain QIDs pointing to unrelated properties)
                    return null;
                }
            }

            String imageUrl = (p18Filename != null && isPhotoUrl(p18Filename))
                    ? resolveCommonsFileThumb("File:" + p18Filename)
                    : null;
            return new WikidataPropertyInfo(imageUrl, p856Website);
        } catch (Exception ignored) {
            return null;
        }
    }

    private WikidataPropertyInfo searchAccommodationWikidata(
            TouristPlace place,
            String city,
            List<String> cityVariants,
            List<String> keywords
    ) {
        String cleanName = place.name().replaceAll("\\s*\\([^)]*\\)", "").replaceAll("['’]s\\b", "").trim();
        String query = cleanName + " " + city;
        URI uri = UriComponentsBuilder.fromUriString("https://www.wikidata.org/w/api.php")
                .queryParam("action", "wbsearchentities")
                .queryParam("search", query)
                .queryParam("language", "en")
                .queryParam("limit", 4)
                .queryParam("format", "json")
                .build().encode().toUri();
        Map<String, Object> json = fetchJson(uri);
        if (json == null || !(json.get("search") instanceof List<?> results)) return null;
        for (Object item : results) {
            if (!(item instanceof Map<?, ?> entry)) continue;
            String id = entry.get("id") != null ? String.valueOf(entry.get("id")) : "";
            String label = entry.get("label") != null ? String.valueOf(entry.get("label")) : "";
            String desc = entry.get("description") != null ? String.valueOf(entry.get("description")) : "";
            if (!id.matches("(?i)Q\\d+")) continue;
            if (!matchesAnyKeyword(label, keywords)) continue;
            WikidataPropertyInfo info = resolveWikidataEntityInfo(id, place, city, cityVariants, true);
            if (info != null && (info.imageUrl() != null || info.officialWebsite() != null || matchesAnyCityVariant(label + " " + desc, cityVariants))) {
                return info;
            }
        }
        return null;
    }

    private List<String> safeJoin(CompletableFuture<List<String>> future) {
        try {
            List<String> res = future.join();
            return res != null ? res : List.of();
        } catch (Exception ex) {
            return List.of();
        }
    }

    private String extractLangValue(Object langMapObj) {
        if (langMapObj instanceof Map<?, ?> langMap && langMap.get("en") instanceof Map<?, ?> en && en.get("value") instanceof String v) {
            return v;
        }
        return "";
    }

    private String extractClaimString(Map<?, ?> claims, String propId) {
        if (claims.get(propId) instanceof List<?> list && !list.isEmpty()
                && list.get(0) instanceof Map<?, ?> first
                && first.get("mainsnak") instanceof Map<?, ?> snak
                && snak.get("datavalue") instanceof Map<?, ?> dv
                && dv.get("value") instanceof String val && !val.isBlank()) {
            return val.trim();
        }
        return null;
    }

    private double[] extractWikidataCoords(Map<?, ?> claims) {
        if (claims.get("P625") instanceof List<?> list && !list.isEmpty()
                && list.get(0) instanceof Map<?, ?> first
                && first.get("mainsnak") instanceof Map<?, ?> snak
                && snak.get("datavalue") instanceof Map<?, ?> dv
                && dv.get("value") instanceof Map<?, ?> val
                && val.get("latitude") != null && val.get("longitude") != null) {
            try {
                return new double[]{
                        Double.parseDouble(val.get("latitude").toString()),
                        Double.parseDouble(val.get("longitude").toString())
                };
            } catch (NumberFormatException ignored) {}
        }
        return null;
    }

    private List<String> resolveWebsiteImages(
            String rawWebsite,
            String placeName,
            String city,
            List<String> cityVariants,
            List<String> keywords
    ) {
        URI siteUri = normalizeOfficialWebsiteUrl(rawWebsite);
        if (siteUri == null) {
            return List.of();
        }
        HtmlFetchResult homepage = fetchHtml(siteUri);
        if (homepage == null || !isRelevantHotelWebsite(homepage.html(), homepage.finalUri(), placeName, cityVariants, keywords)) {
            return List.of();
        }

        List<ScoredImage> scored = new ArrayList<>(extractWebsiteImageCandidates(homepage.html(), homepage.finalUri(), cityVariants, keywords));
        List<String> validated = validateTopScoredImages(scored);
        if (validated.isEmpty()) {
            URI galleryUri = findSameOriginGalleryUrl(homepage.html(), homepage.finalUri());
            if (galleryUri != null) {
                HtmlFetchResult galleryPage = fetchHtml(galleryUri);
                if (galleryPage != null) {
                    validated = validateTopScoredImages(
                            extractWebsiteImageCandidates(galleryPage.html(), galleryPage.finalUri(), cityVariants, keywords)
                    );
                }
            }
        }
        return validated;
    }

    private List<String> validateTopScoredImages(List<ScoredImage> scored) {
        scored.sort(Comparator.comparingInt(ScoredImage::score).reversed());
        List<ScoredImage> topCandidates = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (ScoredImage candidate : scored) {
            if (seen.add(candidate.url())) {
                topCandidates.add(candidate);
                if (topCandidates.size() >= 8) break;
            }
        }
        List<CompletableFuture<ScoredImage>> checks = topCandidates.stream()
                .map(candidate -> CompletableFuture.supplyAsync(() -> {
                    long sizeBytes = validateImageContentLength(candidate.url());
                    if (sizeBytes < 0) return null;
                    int finalScore = candidate.score() + (sizeBytes >= 60_000 ? 50 : (sizeBytes > 0 && sizeBytes < 25_000 ? -25 : 0));
                    return new ScoredImage(candidate.url(), finalScore);
                }, executor))
                .toList();

        List<ScoredImage> verified = new ArrayList<>();
        for (CompletableFuture<ScoredImage> f : checks) {
            try {
                ScoredImage item = f.join();
                if (item != null) verified.add(item);
            } catch (Exception ignored) {}
        }
        verified.sort(Comparator.comparingInt(ScoredImage::score).reversed());
        return verified.stream().map(ScoredImage::url).limit(4).toList();
    }

    private URI normalizeOfficialWebsiteUrl(String rawWebsite) {
        if (rawWebsite == null || rawWebsite.isBlank()) return null;
        for (String part : rawWebsite.split("[;,]")) {
            String candidate = part.trim();
            if (candidate.isBlank()) continue;
            if (!candidate.matches("(?i)^https?://.*")) {
                candidate = "https://" + candidate.replaceFirst("^/+", "");
            }
            try {
                URI uri = URI.create(candidate);
                String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "") : "";
                if (host.isBlank()) continue;
                boolean excluded = false;
                for (String bad : EXCLUDED_WEBSITE_HOSTS) {
                    if (host.equals(bad) || host.endsWith("." + bad)) {
                        excluded = true;
                        break;
                    }
                }
                if (!excluded) return uri;
            } catch (Exception ignored) {}
        }
        return null;
    }

    private record HtmlFetchResult(URI finalUri, String html) {}

    private HtmlFetchResult fetchHtml(URI uri) {
        try {
            ResponseEntity<String> resp = restClient.get()
                    .uri(uri)
                    .header(HttpHeaders.USER_AGENT, USER_AGENT)
                    .header(HttpHeaders.ACCEPT, "text/html,application/xhtml+xml")
                    .retrieve()
                    .toEntity(String.class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                return null;
            }
            MediaType ct = resp.getHeaders().getContentType();
            if (ct != null && !ct.toString().toLowerCase(Locale.ROOT).contains("html")) {
                return null;
            }
            URI finalUri = resp.getHeaders().getLocation() != null ? resp.getHeaders().getLocation() : uri;
            String body = resp.getBody();
            if (body.length() > 350_000) {
                body = body.substring(0, 350_000);
            }
            return new HtmlFetchResult(finalUri, body);
        } catch (Exception ex) {
            return null;
        }
    }

    private boolean isRelevantHotelWebsite(
            String html,
            URI uri,
            String placeName,
            List<String> cityVariants,
            List<String> keywords
    ) {
        StringBuilder identityText = new StringBuilder();
        if (uri != null && uri.getHost() != null) {
            identityText.append(uri.getHost()).append(' ');
        }
        Matcher titleM = Pattern.compile("<title[^>]*>([\\s\\S]*?)</title>", Pattern.CASE_INSENSITIVE).matcher(html);
        if (titleM.find()) identityText.append(stripTags(titleM.group(1))).append(' ');
        Matcher h1M = Pattern.compile("<h1[^>]*>([\\s\\S]*?)</h1>", Pattern.CASE_INSENSITIVE).matcher(html);
        if (h1M.find()) identityText.append(stripTags(h1M.group(1))).append(' ');
        for (String metaVal : extractMetaValues(html, "og:title", "og:site_name", "description")) {
            identityText.append(metaVal).append(' ');
        }

        String normalized = identityText.toString().toLowerCase(Locale.ROOT);
        String host = uri != null && uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        boolean hostMatchesKeyword = keywords.stream().anyMatch(k -> k.length() >= 4 && host.contains(k));
        boolean matchesName = matchesAnyKeyword(normalized, keywords)
                || hostMatchesKeyword
                || normalized.contains(placeName.toLowerCase(Locale.ROOT));
        boolean hasHospitalityContext = HOSPITALITY_PAGE_WORDS.stream().anyMatch(normalized::contains)
                || html.toLowerCase(Locale.ROOT).contains("\"@type\" : \"hotel\"")
                || html.toLowerCase(Locale.ROOT).contains("\"@type\":\"hotel\"")
                || html.toLowerCase(Locale.ROOT).contains("lodgingbusiness")
                || html.toLowerCase(Locale.ROOT).contains("\"resort\"");
        boolean hasCity = matchesAnyCityVariant(normalized, cityVariants);

        return (matchesName && (hasHospitalityContext || hasCity))
                || (hasHospitalityContext && hasCity);
    }

    private List<ScoredImage> extractWebsiteImageCandidates(
            String html,
            URI baseUri,
            List<String> cityVariants,
            List<String> keywords
    ) {
        List<ScoredImage> candidates = new ArrayList<>();

        // 1. JSON-LD image URLs from schema.org Hotel/Resort/LodgingBusiness
        Matcher ldM = Pattern.compile(
                "<script[^>]+type\\s*=\\s*(?:\"application/ld\\+json\"|'application/ld\\+json')[^>]*>([\\s\\S]*?)</script>",
                Pattern.CASE_INSENSITIVE
        ).matcher(html);
        while (ldM.find()) {
            String ldBody = ldM.group(1);
            if (!ldBody.toLowerCase(Locale.ROOT).matches("(?s).*(hotel|resort|lodgingbusiness|hostel).*")) continue;
            Matcher imgJson = Pattern.compile("\"(?:image|url)\"\\s*:\\s*\"(https?://[^\"]+)\"", Pattern.CASE_INSENSITIVE).matcher(ldBody);
            while (imgJson.find()) {
                addScoredWebsiteImage(candidates, baseUri, imgJson.group(1), "", 95, cityVariants, keywords);
            }
        }

        // 2. OpenGraph / Twitter image metadata
        for (String ogUrl : extractMetaValues(html, "og:image", "og:image:secure_url", "twitter:image")) {
            addScoredWebsiteImage(candidates, baseUri, ogUrl, "hero", 90, cityVariants, keywords);
        }

        // 3. Property gallery / hero <img> tags
        Matcher imgTagM = Pattern.compile("<img\\b[^>]*>", Pattern.CASE_INSENSITIVE).matcher(html);
        int count = 0;
        while (imgTagM.find() && count < 60) {
            count++;
            String tag = imgTagM.group(0);
            String src = extractHtmlAttr(tag, "data-src");
            if (src == null) src = extractHtmlAttr(tag, "data-lazy-src");
            if (src == null) src = extractHtmlAttr(tag, "data-original");
            if (src == null) src = extractHtmlAttr(tag, "src");
            if (src == null || src.isBlank() || src.startsWith("data:")) continue;

            if (isTooSmallImgTag(tag, src)) continue;
            String alt = extractHtmlAttr(tag, "alt");
            addScoredWebsiteImage(candidates, baseUri, src, alt != null ? alt : "", 55, cityVariants, keywords);
        }

        return candidates;
    }

    private void addScoredWebsiteImage(
            List<ScoredImage> list,
            URI baseUri,
            String rawSrc,
            String alt,
            int baseScore,
            List<String> cityVariants,
            List<String> keywords
    ) {
        if (rawSrc == null || rawSrc.isBlank()) return;
        String resolved;
        try {
            resolved = baseUri.resolve(rawSrc.trim().replace(" ", "%20")).toString();
        } catch (Exception ex) {
            return;
        }
        if (!resolved.startsWith("http://") && !resolved.startsWith("https://")) return;
        String combined = (resolved + " " + alt).toLowerCase(Locale.ROOT);
        if (NON_PHOTO_PATTERN.matcher(resolved).find() || WEBSITE_EXCLUDE_IMAGE_PATTERN.matcher(combined).find()) {
            return;
        }

        int score = baseScore;
        if (matchesAnyCityVariant(combined, cityVariants)) score += 25;
        if (matchesAnyKeyword(combined, keywords)) score += 15;
        if (WEBSITE_GOOD_IMAGE_PATTERN.matcher(combined).find()) score += 25;
        if (combined.matches(".*(facade|elevation|header|slider|hero|exterior).*")) score += 35;
        if (resolved.toLowerCase(Locale.ROOT).matches(".*\\.(jpe?g|webp)(\\?.*|$)")) score += 15;
        if (combined.contains("-in-") || combined.contains("best-hotel")) score -= 25;

        list.add(new ScoredImage(resolved, score));
    }

    private URI findSameOriginGalleryUrl(String html, URI baseUri) {
        String baseHost = baseUri.getHost() != null ? baseUri.getHost().toLowerCase(Locale.ROOT) : "";
        Matcher linkM = Pattern.compile("<a\\b[^>]*>", Pattern.CASE_INSENSITIVE).matcher(html);
        while (linkM.find()) {
            String tag = linkM.group(0);
            String href = extractHtmlAttr(tag, "href");
            if (href == null || href.isBlank() || href.startsWith("#") || href.startsWith("javascript:")) continue;
            String lower = href.toLowerCase(Locale.ROOT);
            if (!lower.contains("gallery") && !lower.contains("photos") && !lower.contains("rooms")) continue;
            try {
                URI resolved = baseUri.resolve(href.trim());
                if (resolved.getHost() != null && resolved.getHost().toLowerCase(Locale.ROOT).equals(baseHost)) {
                    return resolved;
                }
            } catch (Exception ignored) {}
        }
        return null;
    }

    private boolean isTooSmallImgTag(String tag, String src) {
        if (src.matches("(?i).*(\\b|_)(w_\\d{1,2}|w_1\\d\\d|w_2[0-3]\\d|1[0-4]\\d|50x50|100x100|150x150)(\\b|_|\\.).*")) {
            return true;
        }
        String widthStr = extractHtmlAttr(tag, "width");
        String heightStr = extractHtmlAttr(tag, "height");
        try {
            if (widthStr != null && widthStr.matches("\\d+") && Integer.parseInt(widthStr) < 200) return true;
            if (heightStr != null && heightStr.matches("\\d+") && Integer.parseInt(heightStr) < 140) return true;
        } catch (NumberFormatException ignored) {}
        return false;
    }

    private List<String> extractMetaValues(String html, String... names) {
        List<String> values = new ArrayList<>();
        Set<String> targetNames = new HashSet<>();
        for (String n : names) targetNames.add(n.toLowerCase(Locale.ROOT));
        Matcher metaM = Pattern.compile("<meta\\b[^>]*>", Pattern.CASE_INSENSITIVE).matcher(html);
        while (metaM.find()) {
            String tag = metaM.group(0);
            String prop = extractHtmlAttr(tag, "property");
            if (prop == null) prop = extractHtmlAttr(tag, "name");
            if (prop != null && targetNames.contains(prop.toLowerCase(Locale.ROOT))) {
                String content = extractHtmlAttr(tag, "content");
                if (content != null && !content.isBlank()) values.add(content.trim());
            }
        }
        return values;
    }

    private String extractHtmlAttr(String tag, String attrName) {
        Pattern p = Pattern.compile("\\b" + Pattern.quote(attrName) + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", Pattern.CASE_INSENSITIVE);
        Matcher m = p.matcher(tag);
        if (m.find()) {
            return m.group(1) != null ? m.group(1) : m.group(2);
        }
        return null;
    }

    private String stripTags(String text) {
        return text != null ? text.replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim() : "";
    }

    private List<String> searchOpenverseByName(
            String rawName,
            String city,
            List<String> cityVariants,
            List<String> keywords,
            boolean isBusiness,
            String category
    ) {
        String cleanName = rawName.replaceAll("\\s*\\([^)]*\\)", "").replaceAll("['’]s\\b", "").trim();
        String query = cleanName + " " + city;
        URI uri = UriComponentsBuilder.fromUriString("https://api.openverse.org/v1/images/")
                .queryParam("q", query)
                .queryParam("page_size", 6)
                .build().encode().toUri();
        Map<String, Object> json = fetchJson(uri);
        if (json == null || !(json.get("results") instanceof List<?> results)) {
            return List.of();
        }
        List<String> validated = new ArrayList<>();
        for (Object item : results) {
            if (!(item instanceof Map<?, ?> row)) continue;
            String url = row.get("url") != null ? String.valueOf(row.get("url")) : null;
            String title = row.get("title") != null ? String.valueOf(row.get("title")) : "";
            String landing = row.get("foreign_landing_url") != null ? String.valueOf(row.get("foreign_landing_url")) : "";
            if (url == null || !isPhotoUrl(url)) continue;

            if (row.get("width") instanceof Number w && w.intValue() < 350) continue;
            if (row.get("height") instanceof Number h && h.intValue() < 200) continue;

            StringBuilder tagsText = new StringBuilder();
            if (row.get("tags") instanceof List<?> tagList) {
                for (Object t : tagList) {
                    if (t instanceof Map<?, ?> tm && tm.get("name") != null) {
                        tagsText.append(tm.get("name")).append(' ');
                    }
                }
            }

            String titleLower = title.trim().toLowerCase(Locale.ROOT);
            String tagsLower = tagsText.toString().toLowerCase(Locale.ROOT);
            if (titleLower.startsWith("near ") || titleLower.startsWith("outside ")
                    || tagsLower.matches(".*\\b(child|children|girl|boy|women|portrait|crowd|traffic)\\b.*")) {
                continue;
            }
            if (!matchesAnyKeyword(title, keywords)) {
                continue;
            }
            if (isBusiness && !matchesEntityStem(title, title + " " + tagsText, cleanName, city)) {
                continue;
            }
            String locationContext = (title + " " + tagsText + " " + landing).toLowerCase(Locale.ROOT);
            if (!matchesAnyCityVariant(locationContext, cityVariants)) {
                continue;
            }
            if (validateImageUrl(url)) {
                validated.add(url);
                if (validated.size() >= 3) return validated;
            }
        }
        return validated;
    }

    private List<String> getCityVariants(String city) {
        if (city == null || city.isBlank()) return List.of();
        String c = city.trim().toLowerCase(Locale.ROOT);
        List<String> variants = CITY_ALIASES.get(c);
        return variants != null ? variants : List.of(c);
    }

    private boolean matchesAnyCityVariant(String text, List<String> cityVariants) {
        if (text == null || cityVariants == null || cityVariants.isEmpty()) return false;
        String lower = text.toLowerCase(Locale.ROOT);
        for (String cityVar : cityVariants) {
            if (Pattern.compile("\\b" + Pattern.quote(cityVar) + "\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                return true;
            }
        }
        return false;
    }

    private String firstNonBlank(String a, String b) {
        if (a != null && !a.isBlank()) return a.trim();
        if (b != null && !b.isBlank()) return b.trim();
        return null;
    }

    private String resolveWikipediaLeadImage(String wikiTag) {
        String raw = wikiTag != null ? wikiTag.trim() : "";
        String lang = "en";
        String title = raw;
        int colon = raw.indexOf(':');
        if (colon > 0 && colon <= 8) {
            String prefix = raw.substring(0, colon).toLowerCase(Locale.ROOT);
            if (prefix.matches("^[a-z-]+$")) {
                lang = prefix;
                title = raw.substring(colon + 1).trim();
            }
        }
        if (title.isBlank()) return null;
        URI uri = UriComponentsBuilder.fromUriString("https://" + lang + ".wikipedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("titles", title)
                .queryParam("prop", "pageimages")
                .queryParam("pithumbsize", 500)
                .queryParam("redirects", 1)
                .queryParam("format", "json")
                .build().encode().toUri();
        Map<String, Object> json = fetchJson(uri);
        for (Map<?, ?> page : extractPages(json)) {
            String thumb = extractThumbnail(page);
            if (thumb != null) return thumb;
        }
        return null;
    }

    private boolean isGenericCityOrRegionTitle(String title, String city) {
        if (title == null || city == null) return false;
        String t = title.trim().toLowerCase(Locale.ROOT);
        String c = city.trim().toLowerCase(Locale.ROOT);
        return t.equals(c) || t.equals(c + " district") || t.equals(c + " taluk");
    }

    private boolean isMismatchedObservatoryArticle(String placeName, String articleTitle) {
        if (placeName == null || articleTitle == null) return false;
        String pLower = placeName.toLowerCase(Locale.ROOT);
        String tLower = articleTitle.toLowerCase(Locale.ROOT);
        return tLower.contains("radio") && !pLower.contains("radio");
    }

    private List<String> searchWikipediaGeo(TouristPlace place, String city, List<String> keywords) {
        URI uri = UriComponentsBuilder.fromUriString("https://en.wikipedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("generator", "geosearch")
                .queryParam("ggscoord", place.latitude() + "|" + place.longitude())
                .queryParam("ggsradius", 1500)
                .queryParam("ggslimit", 10)
                .queryParam("prop", "pageimages|coordinates")
                .queryParam("pithumbsize", 500)
                .queryParam("format", "json")
                .build().encode().toUri();
        List<String> matches = new ArrayList<>();
        for (Map<?, ?> page : extractPages(fetchJson(uri))) {
            String thumb = extractThumbnail(page);
            if (thumb == null) continue;
            String title = String.valueOf(page.get("title"));
            if (isMismatchedObservatoryArticle(place.name(), title)) continue;
            // Require keyword overlap on the article title (never match city/district collage to an unrelated place)
            boolean cityPage = isGenericCityOrRegionTitle(title, city);
            if (matchesAnyKeyword(title, keywords) && !cityPage) {
                matches.add(thumb);
            } else if (!cityPage && matchesAnyKeyword(thumb, keywords)) {
                matches.add(thumb);
            } else if (cityPage && matchesAnyKeyword(thumb, keywords)) {
                // Only allow a city-article image (e.g. Boating_in_Kodaikanal_Lake_with_Mist for Boat House) when thumb explicitly matches the spot keyword
                matches.add(thumb);
            }
        }
        return matches;
    }

    private List<String> searchCommonsGeo(TouristPlace place, String city, List<String> keywords, boolean isBusiness) {
        if (keywords.isEmpty()) return List.of();
        int radius = isBusiness ? 250 : 800;
        URI uri = UriComponentsBuilder.fromUriString("https://commons.wikimedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("generator", "geosearch")
                .queryParam("ggscoord", place.latitude() + "|" + place.longitude())
                .queryParam("ggsradius", radius)
                .queryParam("ggslimit", 15)
                .queryParam("ggsnamespace", 6)
                .queryParam("prop", "imageinfo|categories")
                .queryParam("iiprop", "url|mime|extmetadata")
                .queryParam("iiurlwidth", 500)
                .queryParam("cllimit", 12)
                .queryParam("format", "json")
                .build().encode().toUri();
        if (!isBusiness) {
            boolean secularPlace = place.name() != null
                    && !place.name().toLowerCase(Locale.ROOT).matches(".*\\b(temple|kovil|koil|church|mosque)\\b.*")
                    && place.category() != null
                    && !place.category().equalsIgnoreCase("place_of_worship");
            List<String> results = new ArrayList<>();
            for (String url : extractCommonsThumbs(fetchJson(uri), keywords)) {
                if (secularPlace && url.toLowerCase(Locale.ROOT).matches(".*(temple|kovil|koil|church|mosque).*")) {
                    continue;
                }
                results.add(url);
            }
            return results;
        }
        List<String> results = new ArrayList<>();
        for (Map<?, ?> page : extractPages(fetchJson(uri))) {
            String title = page.get("title") != null ? String.valueOf(page.get("title")) : "";
            String metaContext = extractCommonsLocationContext(page, title);
            if (!matchesAnyKeyword(title, keywords) || !matchesEntityStem(title, metaContext, place.name(), city)) {
                continue;
            }
            String thumb = extractCommonsThumbFromPage(page);
            if (thumb != null) results.add(thumb);
        }
        return results;
    }

    private List<String> searchWikipediaByName(TouristPlace place, String city, List<String> keywords, boolean isBusiness) {
        String cleanName = place.name().replaceAll("\\s*\\([^)]*\\)", "").replaceAll("['’]s\\b", "").trim();
        String query = cleanName + " " + city;
        URI uri = UriComponentsBuilder.fromUriString("https://en.wikipedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("generator", "search")
                .queryParam("gsrsearch", query)
                .queryParam("gsrlimit", 4)
                .queryParam("prop", "pageimages|description|coordinates")
                .queryParam("pithumbsize", 500)
                .queryParam("format", "json")
                .build().encode().toUri();
        List<String> matches = new ArrayList<>();
        String cityLower = city.toLowerCase(Locale.ROOT);
        for (Map<?, ?> page : extractPages(fetchJson(uri))) {
            String thumb = extractThumbnail(page);
            if (thumb == null) continue;
            String title = String.valueOf(page.get("title"));
            if (isGenericCityOrRegionTitle(title, city) || isMismatchedObservatoryArticle(place.name(), title)) continue;
            String desc = page.get("description") != null ? String.valueOf(page.get("description")) : "";
            String combined = title + " " + desc;
            // Require title itself to match the entity's distinctive keyword so unrelated articles mentioning a keyword in passing are rejected
            if (!matchesAnyKeyword(title, keywords)) continue;
            if (isBusiness && !combined.toLowerCase(Locale.ROOT).contains(cityLower)) {
                continue;
            }
            double[] coords = extractPageCoords(page);
            boolean nearby = coords != null
                    ? distanceKm(place.latitude(), place.longitude(), coords[0], coords[1]) <= 25.0
                    : combined.toLowerCase(Locale.ROOT).contains(cityLower);
            if (nearby) {
                matches.add(thumb);
            }
        }
        return matches;
    }

    private List<String> searchCommonsByName(
            String rawName,
            String city,
            List<String> cityVariants,
            List<String> keywords,
            boolean isBusiness
    ) {
        String cleanName = rawName.replaceAll("\\s*\\([^)]*\\)", "").replaceAll("['’]s\\b", "").trim();
        String query = cleanName + " " + city;
        URI uri = UriComponentsBuilder.fromUriString("https://commons.wikimedia.org/w/api.php")
                .queryParam("action", "query")
                .queryParam("generator", "search")
                .queryParam("gsrsearch", query)
                .queryParam("gsrnamespace", 6)
                .queryParam("gsrlimit", 6)
                .queryParam("prop", "imageinfo|categories")
                .queryParam("iiprop", "url|mime|extmetadata")
                .queryParam("iiurlwidth", 500)
                .queryParam("cllimit", 12)
                .queryParam("format", "json")
                .build().encode().toUri();
        List<String> thumbs = new ArrayList<>();
        for (Map<?, ?> page : extractPages(fetchJson(uri))) {
            String title = String.valueOf(page.get("title"));
            String metaContext = extractCommonsLocationContext(page, title);
            if (!matchesAnyKeyword(title, keywords) || !matchesAnyCityVariant(metaContext, cityVariants)) {
                continue;
            }
            if (isBusiness && !matchesEntityStem(title, metaContext, cleanName, city)) {
                continue;
            }
            String thumb = extractCommonsThumbFromPage(page);
            if (thumb != null) thumbs.add(thumb);
        }
        return thumbs;
    }

    private String extractCommonsLocationContext(Map<?, ?> page, String title) {
        StringBuilder sb = new StringBuilder(title != null ? title : "").append(' ');
        if (page.get("categories") instanceof List<?> cats) {
            for (Object c : cats) {
                if (c instanceof Map<?, ?> cm && cm.get("title") != null) {
                    sb.append(cm.get("title")).append(' ');
                }
            }
        }
        if (page.get("imageinfo") instanceof List<?> infoList && !infoList.isEmpty()
                && infoList.get(0) instanceof Map<?, ?> info
                && info.get("extmetadata") instanceof Map<?, ?> ext
                && ext.get("ImageDescription") instanceof Map<?, ?> descMap
                && descMap.get("value") instanceof String descVal) {
            sb.append(stripTags(descVal)).append(' ');
        }
        return sb.toString();
    }

    private boolean matchesEntityStem(String candidateTitle, String candidateContext, String rawName, String city) {
        List<String> kws = extractKeywords(rawName, city);
        if (kws.isEmpty()) return false;
        String lower = candidateTitle.toLowerCase(Locale.ROOT);
        // Reject generic city street/temple/railway photos for a restaurant/hotel unless the actual business name appears
        if ((lower.contains("temple") && !rawName.toLowerCase(Locale.ROOT).contains("temple"))
                || lower.matches(".*(?:^|[^a-z0-9])(railway|station|train|locomotive|junction)(?:[^a-z0-9]|$).*")) {
            return false;
        }
        if (!matchesAnyKeyword(candidateTitle, kws)) {
            return false;
        }
        String titleLower = candidateTitle.toLowerCase(Locale.ROOT);
        String ctxLower = (candidateTitle + " " + (candidateContext != null ? candidateContext : "")).toLowerCase(Locale.ROOT);
        boolean hasBusinessContext = HOSPITALITY_PAGE_WORDS.stream().anyMatch(titleLower::contains)
                || titleLower.contains("restaurant")
                || titleLower.contains("cafe")
                || ctxLower.contains("category:buildings in");
        String cleanPhrase = rawName.toLowerCase(Locale.ROOT)
                .replaceAll("\\b(hotel|resort|residency|guest house|lodge|inn|hostel|restaurant|cafe)\\b", "")
                .replaceAll("[^a-z0-9]+", " ")
                .trim();
        boolean exactPhraseMatch = cleanPhrase.length() >= 4 && titleLower.replaceAll("[^a-z0-9]+", " ").contains(cleanPhrase);
        return hasBusinessContext || exactPhraseMatch;
    }

    private Map<String, Object> fetchJson(URI uri) {
        try {
            return restClient.get()
                    .uri(uri)
                    .header(HttpHeaders.USER_AGENT, USER_AGENT)
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() {});
        } catch (Exception ex) {
            return null;
        }
    }

    private List<Map<?, ?>> extractPages(Map<String, Object> json) {
        if (json == null || !(json.get("query") instanceof Map<?, ?> query)
                || !(query.get("pages") instanceof Map<?, ?> pagesMap)) {
            return List.of();
        }
        List<Map<?, ?>> pages = new ArrayList<>();
        for (Object val : pagesMap.values()) {
            if (val instanceof Map<?, ?> page) {
                pages.add(page);
            }
        }
        return pages;
    }

    private String extractThumbnail(Map<?, ?> page) {
        if (page.get("thumbnail") instanceof Map<?, ?> thumb && thumb.get("source") instanceof String src) {
            return isPhotoUrl(src) ? src : null;
        }
        return null;
    }

    private double[] extractPageCoords(Map<?, ?> page) {
        if (page.get("coordinates") instanceof List<?> coords && !coords.isEmpty()
                && coords.get(0) instanceof Map<?, ?> c
                && c.get("lat") != null && c.get("lon") != null) {
            try {
                return new double[]{Double.parseDouble(c.get("lat").toString()), Double.parseDouble(c.get("lon").toString())};
            } catch (NumberFormatException ignored) {}
        }
        return null;
    }

    private List<String> extractCommonsThumbs(Map<String, Object> json, List<String> requiredKeywords) {
        List<String> results = new ArrayList<>();
        for (Map<?, ?> page : extractPages(json)) {
            String title = page.get("title") != null ? String.valueOf(page.get("title")) : "";
            if (requiredKeywords != null && !matchesAnyKeyword(title, requiredKeywords)) {
                continue;
            }
            String thumb = extractCommonsThumbFromPage(page);
            if (thumb != null) {
                results.add(thumb);
            }
        }
        return results;
    }

    private String extractCommonsThumbFromPage(Map<?, ?> page) {
        String title = page.get("title") != null ? String.valueOf(page.get("title")) : "";
        if (!isPhotoUrl(title)) return null;
        if (page.get("imageinfo") instanceof List<?> infoList && !infoList.isEmpty()
                && infoList.get(0) instanceof Map<?, ?> info) {
            String mime = info.get("mime") != null ? String.valueOf(info.get("mime")) : "";
            if (!mime.matches("(?i)image/(jpeg|jpg|png|webp)")) {
                return null;
            }
            Object thumbObj = info.get("thumburl") != null ? info.get("thumburl") : info.get("url");
            if (thumbObj instanceof String url && isPhotoUrl(url)) {
                return url;
            }
        }
        return null;
    }

    private boolean isPhotoUrl(String value) {
        return value != null && !value.isBlank() && !NON_PHOTO_PATTERN.matcher(value).find();
    }

    private List<String> extractKeywords(String name, String city) {
        Set<String> cityTokens = new HashSet<>();
        for (String token : city.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) {
            if (token.length() >= 2) cityTokens.add(token);
        }
        String clean = name.replaceAll("\\s*\\([^)]*\\)", "")
                .replaceAll("['’]s\\b", "")
                .replaceAll("[–—\\-]", " ")
                .toLowerCase(Locale.ROOT);
        Set<String> out = new LinkedHashSet<>();
        for (String w : clean.split("[^a-z0-9]+")) {
            if (w.length() < 3 || STOP_WORDS.contains(w) || cityTokens.contains(w)) continue;
            out.add(w);
            String reduced = w.replace("aa", "a").replace("ee", "e").replace("oo", "o");
            out.add(reduced);
            if (w.contains("pillar")) out.add("piller");
            if (w.endsWith("warar")) out.add(w.substring(0, w.length() - 5) + "vara");
            if (w.endsWith("eswarar")) out.add(w.substring(0, w.length() - 7) + "esvara");
            if (w.startsWith("thiru") && w.length() > 5) out.add("tiru" + w.substring(5));
        }
        return List.copyOf(out);
    }

    private boolean matchesAnyKeyword(String text, List<String> keywords) {
        if (text == null || keywords == null || keywords.isEmpty()) return false;
        String lower = text.toLowerCase(Locale.ROOT);
        for (String k : keywords) {
            if (Pattern.compile("\\b" + Pattern.quote(k), Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                return true;
            }
        }
        return false;
    }

    private double distanceKm(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 6371.0 * 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
    }
}
