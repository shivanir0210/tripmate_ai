package com.tripmate.routing;

import java.util.List;

public record RouteResponse(RouteSummary route, List<RouteLeg> legs) {
    public record RouteSummary(
            long totalDistanceMeters,
            double totalDistanceKm,
            long totalDurationSeconds,
            String totalDurationFormatted,
            GeoJsonGeometry geometry
    ) {}

    public record RouteLeg(
            String from,
            String to,
            long distanceMeters,
            double distanceKm,
            long durationSeconds,
            String durationFormatted
    ) {}

    public record GeoJsonGeometry(String type, List<List<Double>> coordinates) {}
}
