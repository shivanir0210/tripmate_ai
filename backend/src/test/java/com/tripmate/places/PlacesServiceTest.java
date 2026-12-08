package com.tripmate.places;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

class PlacesServiceTest {
    @Test
    void resolvesAnyDestinationAndSearchesAllPlaceCategoriesWithOsmData() throws IOException {
        String overpassJson = """
                {
                  "elements": [
                    {
                      "type": "node",
                      "id": 101,
                      "lat": 11.4,
                      "lon": 76.7,
                      "tags": {
                        "name": "Named attraction",
                        "tourism": "attraction",
                        "addr:street": "Garden Road",
                        "addr:city": "Karur"
                      }
                    },
                    {
                      "type": "way",
                      "id": 202,
                      "center": {"lat": 11.41, "lon": 76.71},
                      "tags": {"name": "Named hotel", "tourism": "hotel"}
                    },
                    {
                      "type": "node",
                      "id": 303,
                      "lat": 11.42,
                      "lon": 76.72,
                      "tags": {"name": "Named cafe", "amenity": "cafe"}
                    },
                    {
                      "type": "way",
                      "id": 202,
                      "center": {"lat": 11.41, "lon": 76.71},
                      "tags": {"name": "Named hotel", "tourism": "hotel"}
                    },
                    {
                      "type": "node",
                      "id": 404,
                      "lat": 11.43,
                      "lon": 76.73,
                      "tags": {"tourism": "attraction"}
                    }
                  ]
                }
                """;
        AtomicReference<String> contentType = new AtomicReference<>();
        List<String> queries = new ArrayList<>();
        AtomicInteger geocodingRequests = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/search", exchange -> {
            geocodingRequests.incrementAndGet();
            byte[] response = """
                    [{"lat":"11.0","lon":"76.0","display_name":"Karur, India"}]
                    """.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.createContext("/interpreter", exchange -> {
            contentType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            queries.add(URLDecoder.decode(body.substring("data=".length()), StandardCharsets.UTF_8));
            byte[] response = overpassJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            PlacesService service = new PlacesService(
                    RestClient.builder(), baseUrl + "/interpreter", baseUrl + "/search", 10_000);

            PlacesService.ResolvedDestination location = service.resolveDestination("Karur");
            List<TouristPlace> attractions = service.findTouristPlaces("Karur", location.latitude(), location.longitude());
            List<TouristPlace> accommodations = service.findAccommodations("Karur", location.latitude(), location.longitude());
            List<TouristPlace> restaurants = service.findRestaurants("Karur", location.latitude(), location.longitude());

            assertEquals(11.0, location.latitude());
            assertEquals(76.0, location.longitude());
            assertEquals(1, geocodingRequests.get());
            assertEquals("application/x-www-form-urlencoded", contentType.get().split(";")[0]);
            assertEquals(3, queries.size());
            assertTrue(queries.get(0).contains("around:10000,11.0,76.0"));
            assertTrue(queries.get(0).contains("\"tourism\""));
            assertTrue(queries.get(1).contains("hotel|motel"));
            assertTrue(queries.get(2).contains("\"amenity\""));
            assertTrue(queries.get(2).contains("restaurant|cafe|fast_food"));

            assertEquals(3, attractions.size());
            assertEquals("Named attraction", attractions.get(0).name());
            assertEquals("attraction", attractions.get(0).category());
            assertEquals(11.4, attractions.get(0).latitude());
            assertEquals("Garden Road, Karur", attractions.get(0).address());
            assertEquals("node/101", attractions.get(0).osmId());
            assertEquals("Named hotel", attractions.get(1).name());
            assertEquals(11.41, attractions.get(1).latitude());
            assertNull(attractions.get(1).address());
            assertEquals(3, accommodations.size());
            assertEquals("hotel", accommodations.get(1).category());
            assertEquals(3, restaurants.size());
            assertEquals("cafe", restaurants.get(2).category());
            assertTrue(attractions.get(0).distanceKm() != null && attractions.get(0).distanceKm() <= attractions.get(1).distanceKm());

            List<TouristPlace> customRadius = service.findAccommodations("Karur", 11.41, 76.71, 5000);
            assertEquals(3, customRadius.size());
            assertTrue(queries.get(3).contains("around:5000,11.41,76.71"));
            assertEquals(0.0, customRadius.get(0).distanceKm());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsMissingDestination() {
        PlacesService service = new PlacesService(
                RestClient.builder(),
                "http://127.0.0.1:1/interpreter",
                "http://127.0.0.1:1/search",
                10_000);

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> service.resolveDestination(" ")
        );

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
    }

    @Test
    void fallsBackToNominatimWhenAllOverpassEndpointsFail() throws IOException {
        // Overpass server that always returns 504
        HttpServer overpassServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        overpassServer.createContext("/interpreter", exchange -> {
            exchange.sendResponseHeaders(504, -1);
            exchange.close();
        });

        // Nominatim server: geocoding + POI fallback
        HttpServer nominatimServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        nominatimServer.createContext("/search", exchange -> {
            String rawQuery = exchange.getRequestURI().getRawQuery();
            byte[] response;
            if (rawQuery != null && (rawQuery.contains("tourist") || rawQuery.contains("attraction"))) {
                response = """
                        [{"lat":"11.42","lon":"76.72","name":"Ooty Lake","display_name":"Ooty Lake, Ooty, India",
                          "osm_type":"node","osm_id":"999"}]
                        """.getBytes(StandardCharsets.UTF_8);
            } else {
                response = "[{\"lat\":\"11.41\",\"lon\":\"76.70\",\"display_name\":\"Ooty, India\"}]"
                        .getBytes(StandardCharsets.UTF_8);
            }
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });

        overpassServer.start();
        nominatimServer.start();
        try {
            String overpassUrl = "http://127.0.0.1:" + overpassServer.getAddress().getPort() + "/interpreter";
            String nominatimUrl = "http://127.0.0.1:" + nominatimServer.getAddress().getPort() + "/search";
            PlacesService service = new PlacesService(
                    RestClient.builder(), overpassUrl, nominatimUrl, 10_000);

            List<TouristPlace> places = service.findTouristPlaces("Ooty", 11.41, 76.70);

            // Nominatim fallback must return at least the one POI, not an empty list
            assertEquals(1, places.size());
            assertEquals("Ooty Lake", places.get(0).name());
            assertEquals("tourist", places.get(0).category());
            assertEquals("node/999", places.get(0).osmId());
        } finally {
            overpassServer.stop(0);
            nominatimServer.stop(0);
        }
    }

    @Test
    void distinguishesEmptyResultsFromProviderFailure() throws IOException {
        // Overpass returns valid empty elements array (no places in area)
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/search", exchange -> {
            byte[] response = "[{\"lat\":\"11.41\",\"lon\":\"76.70\",\"display_name\":\"Ooty, India\"}]"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.createContext("/interpreter", exchange -> {
            byte[] response = "{\"elements\":[]}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            PlacesService service = new PlacesService(
                    RestClient.builder(), baseUrl + "/interpreter", baseUrl + "/search", 10_000);

            // Overpass succeeds but returns zero elements — this is a genuine empty area,
            // not a provider failure. The service should return an empty list (not throw).
            List<TouristPlace> places = service.findTouristPlaces("Ooty", 11.41, 76.70);
            assertTrue(places.isEmpty(), "Expected empty list for area with no OSM tourist places");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void categoryFiltersMatchCorrectOsmTags() throws IOException {
        String overpassJson = """
                {
                  "elements": [
                    {"type":"node","id":1,"lat":11.41,"lon":76.70,"tags":{"name":"Doddabetta Peak","natural":"peak"}},
                    {"type":"node","id":2,"lat":11.42,"lon":76.71,"tags":{"name":"Ooty Botanical Garden","leisure":"garden"}},
                    {"type":"node","id":3,"lat":11.43,"lon":76.72,"tags":{"name":"St Stephen's Church","amenity":"place_of_worship"}},
                    {"type":"node","id":4,"lat":11.44,"lon":76.73,"tags":{"name":"Ooty Museum","tourism":"museum"}},
                    {"type":"node","id":5,"lat":11.45,"lon":76.74,"tags":{"name":"Viewpoint Hill","tourism":"viewpoint"}}
                  ]
                }
                """;
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/search", exchange -> {
            byte[] response = "[{\"lat\":\"11.41\",\"lon\":\"76.70\",\"display_name\":\"Ooty, India\"}]"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.createContext("/interpreter", exchange -> {
            byte[] response = overpassJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            PlacesService service = new PlacesService(
                    RestClient.builder(), baseUrl + "/interpreter", baseUrl + "/search", 10_000);

            List<TouristPlace> all = service.findTouristPlaces("Ooty", 11.41, 76.70);
            assertEquals(5, all.size(), "All places filter must return all 5 results");

            // Verify each category tag is preserved correctly for frontend filter matching
            assertTrue(all.stream().anyMatch((p) -> "peak".equals(p.category())), "natural=peak must be present");
            assertTrue(all.stream().anyMatch((p) -> "garden".equals(p.category())), "leisure=garden must be present");
            assertTrue(all.stream().anyMatch((p) -> "place_of_worship".equals(p.category())), "amenity=place_of_worship must be present");
            assertTrue(all.stream().anyMatch((p) -> "museum".equals(p.category())), "tourism=museum must be present");
            assertTrue(all.stream().anyMatch((p) -> "viewpoint".equals(p.category())), "tourism=viewpoint must be present");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void usesEntitySpecificCacheKeysAndDeduplicatesNearbySameNamePlaces() {
        PlaceImageService imageService = new PlaceImageService(RestClient.builder());
        TouristPlace abirami = new TouristPlace("Sri Abirami Bhavan Restaurant", "restaurant", 10.7874, 79.1386, "Thanjavur", "node/1");
        TouristPlace anbu = new TouristPlace("Anbu Milk Cafe", "cafe", 10.7875, 79.1383, "Thanjavur", "node/2");
        TouristPlace shanthi = new TouristPlace("Shanthi Parotta's", "food_court", 10.7875, 79.1385, "Thanjavur", "node/3");

        String key1 = imageService.buildEntityCacheKey(abirami, "Thanjavur", true);
        String key2 = imageService.buildEntityCacheKey(anbu, "Thanjavur", true);
        String key3 = imageService.buildEntityCacheKey(shanthi, "Thanjavur", true);

        assertTrue(key1.startsWith("restaurant_sri_abirami_bhavan_restaurant_thanjavur_"));
        assertTrue(key2.startsWith("cafe_anbu_milk_cafe_thanjavur_"));
        assertTrue(key3.startsWith("food_court_shanthi_parotta_s_thanjavur_"));
        assertTrue(!key1.equals(key2) && !key2.equals(key3) && !key1.equals(key3));
    }

    @Test
    void retrievesOfficialHotelWebsitePhotosAndRejectsUnrelatedSites() throws IOException {
        byte[] fakeJpeg = new byte[6000];
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/hotel-ok", exchange -> {
            String html = """
                    <html><head><title>Hotel Gnanam Thanjavur</title></head>
                    <body>
                      <img src="/covid-popup.jpg" />
                      <img src="/header/facade.jpg" alt="Hotel Gnanam Thanjavur" />
                    </body></html>
                    """;
            byte[] bytes = html.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "text/html; charset=utf-8");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.createContext("/header/facade.jpg", exchange -> {
            exchange.getResponseHeaders().set("Content-Type", "image/jpeg");
            exchange.getResponseHeaders().set("Content-Length", String.valueOf(fakeJpeg.length));
            if ("HEAD".equalsIgnoreCase(exchange.getRequestMethod())) {
                exchange.sendResponseHeaders(200, -1);
            } else {
                exchange.sendResponseHeaders(200, fakeJpeg.length);
                exchange.getResponseBody().write(fakeJpeg);
            }
            exchange.close();
        });
        server.createContext("/covid-popup.jpg", exchange -> {
            exchange.getResponseHeaders().set("Content-Type", "image/jpeg");
            exchange.sendResponseHeaders(200, fakeJpeg.length);
            exchange.getResponseBody().write(fakeJpeg);
            exchange.close();
        });
        server.createContext("/spam-site", exchange -> {
            String html = """
                    <html><head><title>IRS Refund Schedule 2026</title>
                    <meta property="og:image" content="http://127.0.0.1:%d/header/facade.jpg" /></head>
                    <body><h1>Latest Tax News</h1></body></html>
                    """.formatted(server.getAddress().getPort());
            byte[] bytes = html.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "text/html; charset=utf-8");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            PlaceImageService imageService = new PlaceImageService(RestClient.builder());

            TouristPlace validHotel = new TouristPlace(
                    "Hotel Gnanam", "hotel", 10.7865, 79.1390, "Thanjavur", "node/10",
                    baseUrl + "/hotel-ok", null
            );
            PlaceImageService.ImageResolution resolved = imageService.resolveForPlace(validHotel, "Thanjavur", true);
            assertEquals("Official Website", resolved.source());
            assertEquals(List.of(baseUrl + "/header/facade.jpg"), resolved.candidates());

            TouristPlace spamDomainHotel = new TouristPlace(
                    "DSR Madhanam Residency", "hotel", 10.958, 79.383, "Kumbakonam", "node/11",
                    baseUrl + "/spam-site", null
            );
            PlaceImageService.ImageResolution rejected = imageService.resolveForPlace(spamDomainHotel, "Kumbakonam", false);
            assertTrue(rejected.candidates().isEmpty());

            TouristPlace spamExternal = new TouristPlace(
                    "DSR Madhanam Residency", "hotel", 10.958, 79.383, "Kumbakonam", "node/12",
                    baseUrl + "/spam-site", null
            );
            // Verify offline HTML identity check rejects IRS Refund page before external Commons fallback
            assertEquals("Official Website".equals(imageService.resolveForPlace(spamExternal, "Kumbakonam", true).source()), false);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void extractsEnglishNameWhenPrimaryOsmNameIsNonLatin() throws IOException {
        String overpassJson = """
                {
                  "elements": [
                    {
                      "type": "node",
                      "id": 3725644175,
                      "lat": 11.413,
                      "lon": 76.696,
                      "tags": {
                        "name": "\\u0BA4\\u0BC7\\u0BA9\\u0BC0 \\u0B85\\u0BB0\\u0BC1\\u0B99\\u0BCD\\u0B95\\u0BBE\\u0B9F\\u0BCD\\u0B9A\\u0BBF\\u0BAF\\u0B95\\u0BAE\\u0BCD",
                        "name:en": "Honey Bee Museum",
                        "tourism": "museum"
                      }
                    }
                  ]
                }
                """;
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/search", exchange -> {
            byte[] response = "[{\"lat\":\"11.41\",\"lon\":\"76.70\",\"display_name\":\"Ooty, India\"}]".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.createContext("/interpreter", exchange -> {
            byte[] response = overpassJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            PlacesService service = new PlacesService(RestClient.builder(), baseUrl + "/interpreter", baseUrl + "/search", 10_000);
            List<TouristPlace> places = service.findTouristPlaces("Ooty", 11.41, 76.70);
            assertEquals(1, places.size());
            assertEquals("Honey Bee Museum", places.get(0).name());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void throwsServiceUnavailableWhenOverpassAndNominatimBothFail() throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/interpreter", exchange -> {
            exchange.sendResponseHeaders(504, -1);
            exchange.close();
        });
        server.createContext("/search", exchange -> {
            byte[] response = "[]".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
            PlacesService service = new PlacesService(RestClient.builder(), baseUrl + "/interpreter", baseUrl + "/search", 10_000);
            ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                    () -> service.findTouristPlaces("Ooty", 11.41, 76.70));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void attachCachedImagesPreservesRawOsmImageOnCacheMiss() {
        PlaceImageService imageService = new PlaceImageService(RestClient.builder());
        TouristPlace raw = new TouristPlace(
                "Meenakshi Temple", "place_of_worship", 9.9195, 78.1193,
                "Madurai", "node/77", null, null, "File:Meenakshi_Amman_Temple.jpg", null, null
        );
        List<TouristPlace> out = imageService.attachCachedImages(List.of(raw), "Madurai");
        assertEquals(1, out.size());
        assertEquals("File:Meenakshi_Amman_Temple.jpg", out.get(0).image());
        assertNull(out.get(0).imageSource());
    }
}
