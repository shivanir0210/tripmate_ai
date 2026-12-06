package com.tripmate.routing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

class RouteServiceTest {
    @Test
    void requestsOrderedRouteAndMapsGeoJsonDistanceAndLegs() throws IOException {
        String osrmJson = """
                {
                  "code": "Ok",
                  "routes": [{
                    "distance": 75000.4,
                    "duration": 7200,
                    "geometry": {
                      "type": "LineString",
                      "coordinates": [[76.1, 11.1], [76.15, 11.15], [76.2, 11.2]]
                    },
                    "legs": [
                      {"distance": 2500, "duration": 600},
                      {"distance": 72500.4, "duration": 6600}
                    ]
                  }]
                }
                """;
        AtomicReference<String> requestPath = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/route/v1/driving/", exchange -> {
            requestPath.set(exchange.getRequestURI().toString());
            byte[] response = osrmJson.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/route/v1/driving";
            RouteService service = new RouteService(RestClient.builder(), baseUrl);
            RouteResponse response = service.planRoute(new RouteRequest(List.of(
                    new RouteRequest.RoutePlace("First stop", 11.1, 76.1),
                    new RouteRequest.RoutePlace("Second stop", 11.2, 76.2),
                    new RouteRequest.RoutePlace("Third stop", 11.3, 76.3)
            )));

            assertTrue(requestPath.get().startsWith("/route/v1/driving/76.1,11.1;76.2,11.2;76.3,11.3?"));
            assertTrue(requestPath.get().contains("geometries=geojson"));
            assertEquals(75000, response.route().totalDistanceMeters());
            assertEquals(75.0, response.route().totalDistanceKm());
            assertEquals("2 hours", response.route().totalDurationFormatted());
            assertEquals("LineString", response.route().geometry().type());
            assertEquals(List.of(76.1, 11.1), response.route().geometry().coordinates().get(0));
            assertEquals("First stop", response.legs().get(0).from());
            assertEquals("Second stop", response.legs().get(0).to());
            assertEquals(2.5, response.legs().get(0).distanceKm());
            assertEquals("10 minutes", response.legs().get(0).durationFormatted());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsLessThanTwoPlacesAndInvalidCoordinates() {
        RouteService service = new RouteService(
                RestClient.builder(), "http://127.0.0.1:1/route/v1/driving");

        ResponseStatusException tooFewPlaces = assertThrows(
                ResponseStatusException.class,
                () -> service.planRoute(new RouteRequest(List.of(
                        new RouteRequest.RoutePlace("Only stop", 11.1, 76.1)
                )))
        );
        assertEquals(HttpStatus.BAD_REQUEST, tooFewPlaces.getStatusCode());

        ResponseStatusException invalidLatitude = assertThrows(
                ResponseStatusException.class,
                () -> service.planRoute(new RouteRequest(List.of(
                        new RouteRequest.RoutePlace("First stop", 91.0, 76.1),
                        new RouteRequest.RoutePlace("Second stop", 11.2, 76.2)
                )))
        );
        assertEquals(HttpStatus.BAD_REQUEST, invalidLatitude.getStatusCode());
    }
}
