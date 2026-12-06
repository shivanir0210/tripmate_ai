package com.tripmate.routing;

import java.util.List;

public record RouteRequest(List<RoutePlace> places) {
    public record RoutePlace(String name, Double latitude, Double longitude) {}
}
