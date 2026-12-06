package com.tripmate.places;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record TouristPlace(
        String name,
        String category,
        Double latitude,
        Double longitude,
        String address,
        String osmId,
        String website,
        String phone,
        String image,
        String wikidata,
        String wikipedia,
        Double distanceKm,
        String description,
        String cuisine,
        String stars,
        String imageSource,
        List<String> imageCandidates
) {
    public TouristPlace(String name, String category, Double latitude, Double longitude, String address, String osmId) {
        this(name, category, latitude, longitude, address, osmId, null, null, null, null, null, null, null, null, null, null, List.of());
    }

    public TouristPlace(String name, String category, Double latitude, Double longitude, String address, String osmId, String website, String phone) {
        this(name, category, latitude, longitude, address, osmId, website, phone, null, null, null, null, null, null, null, null, List.of());
    }

    public TouristPlace(
            String name, String category, Double latitude, Double longitude, String address, String osmId,
            String website, String phone, String image, String wikidata, String wikipedia
    ) {
        this(name, category, latitude, longitude, address, osmId, website, phone, image, wikidata, wikipedia, null, null, null, null, null, List.of());
    }

    public TouristPlace(
            String name, String category, Double latitude, Double longitude, String address, String osmId,
            String website, String phone, String image, String wikidata, String wikipedia,
            Double distanceKm, String description, String cuisine, String stars
    ) {
        this(name, category, latitude, longitude, address, osmId, website, phone, image, wikidata, wikipedia, distanceKm, description, cuisine, stars, null, List.of());
    }

    public TouristPlace withResolvedImage(String resolvedImage, String source, List<String> candidates) {
        return new TouristPlace(
                name, category, latitude, longitude, address, osmId, website, phone,
                resolvedImage, wikidata, wikipedia, distanceKm, description, cuisine, stars,
                source, candidates != null ? candidates : List.of()
        );
    }
}
