package com.tripmate.places;

import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/places")
public class PlacesController {
    public record PlacesResponse(String destination, int count, List<TouristPlace> places) {}

    private final PlacesService placesService;

    public PlacesController(PlacesService placesService) {
        this.placesService = placesService;
    }

    @GetMapping("/location")
    public PlacesService.ResolvedDestination resolveDestination(
            @RequestParam(required = false) String destination,
            HttpServletResponse servletResponse
    ) {
        servletResponse.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate");
        return placesService.resolveDestination(destination);
    }

    @GetMapping("/tourist")
    public PlacesResponse touristPlaces(
            @RequestParam(required = false) String destination,
            @RequestParam(required = false) Double latitude,
            @RequestParam(required = false) Double longitude,
            @RequestParam(required = false) Integer radiusMeters,
            HttpServletResponse servletResponse
    ) {
        servletResponse.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate");
        return response(destination, placesService.findTouristPlaces(destination, latitude, longitude, radiusMeters));
    }

    @GetMapping("/accommodation")
    public PlacesResponse accommodations(
            @RequestParam(required = false) String destination,
            @RequestParam(required = false) Double latitude,
            @RequestParam(required = false) Double longitude,
            @RequestParam(required = false) Integer radiusMeters,
            HttpServletResponse servletResponse
    ) {
        servletResponse.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate");
        return response(destination, placesService.findAccommodations(destination, latitude, longitude, radiusMeters));
    }

    @GetMapping("/restaurants")
    public PlacesResponse restaurants(
            @RequestParam(required = false) String destination,
            @RequestParam(required = false) Double latitude,
            @RequestParam(required = false) Double longitude,
            @RequestParam(required = false) Integer radiusMeters,
            HttpServletResponse servletResponse
    ) {
        servletResponse.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate");
        return response(destination, placesService.findRestaurants(destination, latitude, longitude, radiusMeters));
    }

    @GetMapping("/image")
    public PlaceImageService.ImageResolution resolveImage(
            @RequestParam(required = false) String name,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) Double latitude,
            @RequestParam(required = false) Double longitude,
            @RequestParam(required = false) String image,
            @RequestParam(required = false) String wikidata,
            @RequestParam(required = false) String wikipedia,
            @RequestParam(required = false) String osmId,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String website,
            HttpServletResponse servletResponse
    ) {
        servletResponse.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate");
        return placesService.resolvePlaceImage(name, city, latitude, longitude, image, wikidata, wikipedia, osmId, category, website);
    }

    private PlacesResponse response(String destination, List<TouristPlace> places) {
        String normalizedDestination = destination != null ? destination.trim() : "";
        List<TouristPlace> safePlaces = places != null ? places : List.of();
        return new PlacesResponse(normalizedDestination, safePlaces.size(), safePlaces);
    }
}
