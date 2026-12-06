package com.tripmate.routing;

import java.net.SocketTimeoutException;
import java.net.http.HttpClient;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.BAD_GATEWAY;
import static org.springframework.http.HttpStatus.GATEWAY_TIMEOUT;
import static org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY;

@Service
public class RouteService {
    private final RestClient restClient;
    private final String osrmUrl;

    public RouteService(
            RestClient.Builder builder,
            @Value("${app.routing.osrm-url}") String osrmUrl
    ) {
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
        requestFactory.setReadTimeout(Duration.ofSeconds(30));
        this.restClient = builder.requestFactory(requestFactory).build();
        this.osrmUrl = osrmUrl.replaceAll("/+$", "");
    }

    public RouteResponse planRoute(RouteRequest request) {
        List<RouteRequest.RoutePlace> places = validateAndGetPlaces(request);
        String coordinates = places.stream()
                .map(place -> place.longitude() + "," + place.latitude())
                .collect(java.util.stream.Collectors.joining(";"));
        String uri = osrmUrl + "/" + coordinates + "?overview=full&geometries=geojson&steps=false";

        OsrmResponse response;
        try {
            response = restClient.get()
                    .uri(uri)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(OsrmResponse.class);
        } catch (ResourceAccessException exception) {
            HttpStatus status = containsTimeout(exception) ? GATEWAY_TIMEOUT : BAD_GATEWAY;
            String message = status == GATEWAY_TIMEOUT
                    ? "The road-routing service timed out. Please try again shortly."
                    : "Could not connect to the road-routing service.";
            throw new ResponseStatusException(status, message, exception);
        } catch (RestClientResponseException exception) {
            throw new ResponseStatusException(
                    BAD_GATEWAY,
                    "The road-routing service returned HTTP " + exception.getStatusCode().value() + ".",
                    exception
            );
        } catch (RestClientException exception) {
            throw new ResponseStatusException(
                    BAD_GATEWAY,
                    "The road-routing service response could not be read.",
                    exception
            );
        }

        if (response == null || !"Ok".equals(response.code())
                || response.routes() == null || response.routes().isEmpty()) {
            String detail = response == null || response.message() == null
                    ? "No driving route could be found for these places."
                    : response.message();
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY, detail);
        }

        OsrmRoute osrmRoute = response.routes().get(0);
        if (osrmRoute.geometry() == null || osrmRoute.geometry().coordinates() == null
                || osrmRoute.legs() == null || osrmRoute.legs().size() != places.size() - 1) {
            throw new ResponseStatusException(BAD_GATEWAY, "The road-routing service returned incomplete route data.");
        }

        List<RouteResponse.RouteLeg> legs = new ArrayList<>();
        for (int index = 0; index < osrmRoute.legs().size(); index++) {
            OsrmLeg leg = osrmRoute.legs().get(index);
            legs.add(new RouteResponse.RouteLeg(
                    places.get(index).name(),
                    places.get(index + 1).name(),
                    Math.round(leg.distance()),
                    roundKilometers(leg.distance()),
                    Math.round(leg.duration()),
                    formatDuration(leg.duration())
            ));
        }

        RouteResponse.RouteSummary route = new RouteResponse.RouteSummary(
                Math.round(osrmRoute.distance()),
                roundKilometers(osrmRoute.distance()),
                Math.round(osrmRoute.duration()),
                formatDuration(osrmRoute.duration()),
                new RouteResponse.GeoJsonGeometry(
                        osrmRoute.geometry().type(),
                        osrmRoute.geometry().coordinates()
                )
        );
        return new RouteResponse(route, List.copyOf(legs));
    }

    private List<RouteRequest.RoutePlace> validateAndGetPlaces(RouteRequest request) {
        if (request == null || request.places() == null || request.places().size() < 2) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Select at least two places to plan a route."
            );
        }

        for (RouteRequest.RoutePlace place : request.places()) {
            if (place == null || place.name() == null || place.name().isBlank()
                    || place.latitude() == null || !Double.isFinite(place.latitude())
                    || place.latitude() < -90 || place.latitude() > 90
                    || place.longitude() == null || !Double.isFinite(place.longitude())
                    || place.longitude() < -180 || place.longitude() > 180) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Each place must have a name and valid latitude and longitude."
                );
            }
        }
        return request.places();
    }

    private double roundKilometers(double meters) {
        return Math.round((meters / 1000.0) * 10.0) / 10.0;
    }

    private String formatDuration(double durationSeconds) {
        long totalMinutes = Math.round(durationSeconds / 60.0);
        long hours = totalMinutes / 60;
        long minutes = totalMinutes % 60;
        if (hours == 0) {
            return minutes + (minutes == 1 ? " minute" : " minutes");
        }
        if (minutes == 0) {
            return hours + (hours == 1 ? " hour" : " hours");
        }
        return hours + (hours == 1 ? " hour " : " hours ")
                + minutes + (minutes == 1 ? " minute" : " minutes");
    }

    private boolean containsTimeout(Throwable exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof SocketTimeoutException || cause instanceof HttpTimeoutException) {
                return true;
            }
        }
        return false;
    }

    private record OsrmResponse(String code, String message, List<OsrmRoute> routes) {}

    private record OsrmRoute(
            double distance,
            double duration,
            OsrmGeometry geometry,
            List<OsrmLeg> legs
    ) {}

    private record OsrmGeometry(String type, List<List<Double>> coordinates) {}

    private record OsrmLeg(double distance, double duration) {}
}
