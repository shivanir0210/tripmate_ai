package com.tripmate.plan;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tripmate.routing.RouteRequest;
import com.tripmate.routing.RouteResponse;
import com.tripmate.routing.RouteService;
import com.tripmate.trip.Trip;
import java.time.Duration;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

@Service
public class ItineraryPlannerService {
    private final RouteService routeService;
    private final RestClient aiRestClient;
    private final String aiApiKey;
    private final String aiBaseUrl;
    private final String aiModel;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public ItineraryPlannerService(RouteService routeService) {
        this(routeService, RestClient.builder(), "", "https://api.openai.com/v1", "gpt-4o-mini");
    }

    @Autowired
    public ItineraryPlannerService(
            RouteService routeService,
            RestClient.Builder builder,
            @Value("${app.ai.api-key:}") String aiApiKey,
            @Value("${app.ai.base-url:https://api.openai.com/v1}") String aiBaseUrl,
            @Value("${app.ai.model:gpt-4o-mini}") String aiModel
    ) {
        this.routeService = routeService;
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory();
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.aiRestClient = builder.requestFactory(factory).build();
        this.aiApiKey = aiApiKey != null ? aiApiKey.trim() : "";
        this.aiBaseUrl = aiBaseUrl != null && !aiBaseUrl.isBlank() ? aiBaseUrl.replaceAll("/+$", "") : "https://api.openai.com/v1";
        this.aiModel = aiModel != null && !aiModel.isBlank() ? aiModel : "gpt-4o-mini";
    }

    public record GeneratedPlanResult(
            String generationSource,
            String summaryNote,
            List<ItineraryStop> stops
    ) {}

    public int calculateTripDays(Trip trip) {
        if (trip.getStartDate() == null || trip.getEndDate() == null) {
            return 1;
        }
        long diff = ChronoUnit.DAYS.between(trip.getStartDate(), trip.getEndDate()) + 1;
        return (int) Math.max(1, Math.min(30, diff));
    }

    public GeneratedPlanResult generateSchedule(
            Trip trip,
            List<PlaceSuggestion> selectedPlaces,
            Integer availableHoursPerDay,
            String preferencesNote
    ) {
        int totalDays = calculateTripDays(trip);
        List<PlaceSuggestion> ordered = orderByProximity(selectedPlaces);

        // Determine per-day capacity only for balanced pacing when availableHoursPerDay is provided (never invent opening hours)
        int totalStops = ordered.size();
        int activeDays = Math.min(totalDays, totalStops);
        if (availableHoursPerDay != null && availableHoursPerDay >= 1) {
            int maxStopsAtPace = Math.max(1, availableHoursPerDay / 2);
            // If tight hours fit better across more available trip days, spread across up to totalDays
            int neededDays = (int) Math.ceil((double) totalStops / maxStopsAtPace);
            activeDays = Math.min(totalDays, Math.max(activeDays, neededDays));
        }

        List<List<PlaceSuggestion>> dayBuckets = null;
        boolean usedAiOrder = false;
        boolean aiFailed = false;
        if (!aiApiKey.isEmpty()) {
            List<List<PlaceSuggestion>> aiBuckets = tryAiGrouping(trip, ordered, totalDays, availableHoursPerDay, preferencesNote);
            if (aiBuckets != null) {
                dayBuckets = aiBuckets;
                usedAiOrder = true;
            } else {
                aiFailed = true;
            }
        }
        if (dayBuckets == null) {
            dayBuckets = partitionContiguously(ordered, Math.max(1, activeDays));
        }
        List<ItineraryStop> builtStops = new ArrayList<>();
        boolean anyOsrm = false;
        boolean anyRouteFallback = false;
        boolean anyMissingCoords = false;

        for (int dayIdx = 0; dayIdx < dayBuckets.size(); dayIdx++) {
            int dayNum = dayIdx + 1;
            List<PlaceSuggestion> dayPlaces = dayBuckets.get(dayIdx);
            List<DraftStop> drafts = dayPlaces.stream()
                    .map(p -> new DraftStop(
                            dayNum,
                            p.getId(),
                            p.getName(),
                            p.getCategory(),
                            p.getLatitude(),
                            p.getLongitude(),
                            p.getAddress(),
                            p.getOsmId(),
                            p.getNote()
                    ))
                    .toList();

            LegEnrichment enrichment = enrichDayLegs(drafts);
            anyOsrm = anyOsrm || enrichment.usedOsrm();
            anyRouteFallback = anyRouteFallback || enrichment.routeFailed();
            anyMissingCoords = anyMissingCoords || enrichment.missingCoords();
            builtStops.addAll(enrichment.stops());
        }

        String source = usedAiOrder ? "AI_LLM" : (anyOsrm ? "PROXIMITY_OSRM" : "PROXIMITY_STRAIGHT_LINE");
        List<String> notes = new ArrayList<>();
        if (aiFailed) {
            notes.add("AI ordering was unavailable or could not be validated, so stops were grouped deterministically by geographic proximity.");
        }
        notes.add("Grouped " + totalStops + " selected place" + (totalStops == 1 ? "" : "s")
                + " across " + dayBuckets.size() + " of " + totalDays + " trip day" + (totalDays == 1 ? "" : "s")
                + " by coordinate proximity to minimize backtracking in " + trip.getDestination() + ".");
        if (availableHoursPerDay != null) {
            int maxAtPace = Math.max(1, availableHoursPerDay / 2);
            if (totalStops > totalDays * maxAtPace) {
                notes.add("With ~" + availableHoursPerDay + "h/day available, some days carry extra stops — feel free to trim or move stops manually.");
            } else {
                notes.add("Paced for roughly " + availableHoursPerDay + "h/day.");
            }
        }
        if (preferencesNote != null && !preferencesNote.isBlank()) {
            notes.add("Group focus: " + preferencesNote.trim() + ".");
        }
        if (anyRouteFallback) {
            notes.add("Driving durations could not be fetched from the road-routing service for all legs; straight-line distances are shown where coordinates exist.");
        } else if (!anyOsrm && totalStops >= 2) {
            notes.add("Road travel durations are not available for single-stop days or places without coordinates.");
        }
        if (anyMissingCoords) {
            notes.add("Some places lack exact coordinates, so travel distance could not be computed for those legs.");
        }
        notes.add("Opening hours are not included in OpenStreetMap data — please verify local hours before visiting.");

        return new GeneratedPlanResult(source, String.join(" ", notes), builtStops);
    }

    public List<ItineraryStop> buildStopsFromManualEdit(List<PlanTogetherDtos.StopUpdateInput> inputs) {
        Map<Integer, List<PlanTogetherDtos.StopUpdateInput>> byDay = new HashMap<>();
        for (PlanTogetherDtos.StopUpdateInput input : inputs) {
            byDay.computeIfAbsent(input.dayNumber(), k -> new ArrayList<>()).add(input);
        }

        List<Integer> sortedDays = byDay.keySet().stream().sorted().toList();
        List<ItineraryStop> out = new ArrayList<>();
        for (Integer dayNum : sortedDays) {
            List<PlanTogetherDtos.StopUpdateInput> dayInputs = byDay.get(dayNum).stream()
                    .sorted(Comparator.comparingInt(PlanTogetherDtos.StopUpdateInput::stopOrder))
                    .toList();
            List<DraftStop> drafts = dayInputs.stream()
                    .map(i -> new DraftStop(
                            dayNum,
                            i.suggestionId(),
                            i.placeName(),
                            i.category(),
                            i.latitude(),
                            i.longitude(),
                            i.address(),
                            i.osmId(),
                            i.notes()
                    ))
                    .toList();
            out.addAll(enrichDayLegs(drafts).stops());
        }
        return out;
    }

    private List<PlaceSuggestion> orderByProximity(List<PlaceSuggestion> places) {
        List<PlaceSuggestion> withCoords = new ArrayList<>();
        List<PlaceSuggestion> withoutCoords = new ArrayList<>();
        for (PlaceSuggestion p : places) {
            if (hasValidCoords(p.getLatitude(), p.getLongitude())) {
                withCoords.add(p);
            } else {
                withoutCoords.add(p);
            }
        }
        if (withCoords.size() <= 1) {
            List<PlaceSuggestion> combined = new ArrayList<>(withCoords);
            combined.addAll(withoutCoords);
            return combined;
        }

        // Start from the northernmost/westernmost stop so nearest-neighbor sweeps cleanly across the area
        PlaceSuggestion start = withCoords.stream()
                .max(Comparator.comparingDouble((PlaceSuggestion p) -> p.getLatitude())
                        .thenComparingDouble(p -> -p.getLongitude()))
                .orElse(withCoords.get(0));

        List<PlaceSuggestion> ordered = new ArrayList<>(places.size());
        Set<Long> visited = new HashSet<>();
        PlaceSuggestion current = start;
        ordered.add(current);
        visited.add(current.getId());

        while (ordered.size() < withCoords.size()) {
            PlaceSuggestion anchor = current;
            PlaceSuggestion next = withCoords.stream()
                    .filter(candidate -> !visited.contains(candidate.getId()))
                    .min(Comparator.comparingDouble(c -> haversineKm(
                            anchor.getLatitude(), anchor.getLongitude(),
                            c.getLatitude(), c.getLongitude()
                    )))
                    .orElse(null);
            if (next == null) break;
            ordered.add(next);
            visited.add(next.getId());
            current = next;
        }

        ordered.addAll(withoutCoords);
        return ordered;
    }

    private List<List<PlaceSuggestion>> partitionContiguously(List<PlaceSuggestion> ordered, int bucketCount) {
        List<List<PlaceSuggestion>> buckets = new ArrayList<>(bucketCount);
        int n = ordered.size();
        int base = n / bucketCount;
        int extra = n % bucketCount;
        int cursor = 0;
        for (int i = 0; i < bucketCount; i++) {
            int size = base + (i < extra ? 1 : 0);
            buckets.add(new ArrayList<>(ordered.subList(cursor, cursor + size)));
            cursor += size;
        }
        return buckets;
    }

    private record DraftStop(
            int dayNumber,
            Long suggestionId,
            String placeName,
            String category,
            Double latitude,
            Double longitude,
            String address,
            String osmId,
            String notes
    ) {}

    private record LegEnrichment(
            List<ItineraryStop> stops,
            boolean usedOsrm,
            boolean routeFailed,
            boolean missingCoords
    ) {}

    private LegEnrichment enrichDayLegs(List<DraftStop> drafts) {
        boolean allHaveCoords = drafts.stream().allMatch(d -> hasValidCoords(d.latitude(), d.longitude()));
        boolean missingCoords = drafts.stream().anyMatch(d -> !hasValidCoords(d.latitude(), d.longitude()));
        List<RouteResponse.RouteLeg> osrmLegs = null;
        boolean routeFailed = false;

        if (drafts.size() >= 2 && allHaveCoords) {
            try {
                List<RouteRequest.RoutePlace> routePlaces = drafts.stream()
                        .map(d -> new RouteRequest.RoutePlace(d.placeName(), d.latitude(), d.longitude()))
                        .toList();
                RouteResponse res = routeService.planRoute(new RouteRequest(routePlaces));
                if (res != null && res.legs() != null && res.legs().size() == drafts.size() - 1) {
                    osrmLegs = res.legs();
                } else {
                    routeFailed = true;
                }
            } catch (Exception ex) {
                routeFailed = true;
            }
        }

        List<ItineraryStop> stops = new ArrayList<>(drafts.size());
        for (int i = 0; i < drafts.size(); i++) {
            DraftStop d = drafts.get(i);
            Double distKm = null;
            String durationText = null;
            String distSource = i == 0 ? null : "UNAVAILABLE";

            if (i > 0) {
                DraftStop prev = drafts.get(i - 1);
                if (osrmLegs != null) {
                    RouteResponse.RouteLeg leg = osrmLegs.get(i - 1);
                    distKm = leg.distanceKm();
                    durationText = leg.durationFormatted();
                    distSource = "OSRM_DRIVING";
                } else if (hasValidCoords(prev.latitude(), prev.longitude()) && hasValidCoords(d.latitude(), d.longitude())) {
                    distKm = round1Decimal(haversineKm(prev.latitude(), prev.longitude(), d.latitude(), d.longitude()));
                    durationText = null; // Never invent driving durations when OSRM fails
                    distSource = "STRAIGHT_LINE";
                }
            }

            stops.add(new ItineraryStop(
                    d.dayNumber(),
                    i,
                    d.suggestionId(),
                    d.placeName(),
                    d.category(),
                    d.latitude(),
                    d.longitude(),
                    d.address(),
                    d.osmId(),
                    d.notes(),
                    distKm,
                    durationText,
                    distSource
            ));
        }
        return new LegEnrichment(stops, osrmLegs != null, routeFailed, missingCoords);
    }

    private boolean hasValidCoords(Double lat, Double lon) {
        return lat != null && lon != null && Double.isFinite(lat) && Double.isFinite(lon)
                && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
    }

    private double haversineKm(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 6371.0 * 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
    }

    private double round1Decimal(double km) {
        return Math.round(km * 10.0) / 10.0;
    }

    private List<List<PlaceSuggestion>> tryAiGrouping(
            Trip trip,
            List<PlaceSuggestion> orderedPlaces,
            int totalDays,
            Integer availableHoursPerDay,
            String preferencesNote
    ) {
        try {
            Map<Long, PlaceSuggestion> byId = new LinkedHashMap<>();
            StringBuilder placeSummary = new StringBuilder();
            for (PlaceSuggestion p : orderedPlaces) {
                if (p.getId() == null) return null;
                byId.put(p.getId(), p);
                placeSummary.append("- id=").append(p.getId())
                        .append(", name=").append(p.getName())
                        .append(", lat=").append(p.getLatitude())
                        .append(", lon=").append(p.getLongitude())
                        .append("\n");
            }

            String prompt = "Group ONLY these selected place IDs across 1.." + totalDays + " days in geographic order to avoid backtracking. "
                    + (availableHoursPerDay != null ? "Available hours/day: " + availableHoursPerDay + ". " : "")
                    + (preferencesNote != null && !preferencesNote.isBlank() ? "Preferences: " + preferencesNote + ". " : "")
                    + "Return strict JSON {\"days\":[{\"dayNumber\":1,\"suggestionIds\":[...]}]}. Do not invent IDs or omit any ID.\n"
                    + placeSummary;

            Map<?, ?> result = aiRestClient.post()
                    .uri(aiBaseUrl + "/chat/completions")
                    .header("Authorization", "Bearer " + aiApiKey)
                    .body(Map.of(
                            "model", aiModel,
                            "messages", List.of(
                                    Map.of("role", "system", "content", "Return valid JSON only."),
                                    Map.of("role", "user", "content", prompt)
                            )
                    ))
                    .retrieve()
                    .body(Map.class);

            if (result == null || !(result.get("choices") instanceof List<?> choices) || choices.isEmpty()
                    || !(choices.get(0) instanceof Map<?, ?> choice)
                    || !(choice.get("message") instanceof Map<?, ?> msgObj)
                    || !(msgObj.get("content") instanceof String rawContent)) {
                return null;
            }

            String jsonText = rawContent.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            JsonNode root = objectMapper.readTree(jsonText);
            JsonNode daysNode = root.get("days");
            if (daysNode == null || !daysNode.isArray() || daysNode.isEmpty()) return null;

            Set<Long> seen = new HashSet<>();
            List<List<PlaceSuggestion>> buckets = new ArrayList<>();
            for (JsonNode dNode : daysNode) {
                int dayNum = dNode.path("dayNumber").asInt(-1);
                if (dayNum < 1 || dayNum > totalDays) return null;
                JsonNode idsNode = dNode.path("suggestionIds");
                if (!idsNode.isArray()) return null;
                List<PlaceSuggestion> bucket = new ArrayList<>();
                for (JsonNode idNode : idsNode) {
                    long id = idNode.asLong(-1);
                    PlaceSuggestion matched = byId.get(id);
                    if (matched == null || !seen.add(id)) return null;
                    bucket.add(matched);
                }
                if (!bucket.isEmpty()) buckets.add(bucket);
            }
            if (seen.size() != byId.size() || buckets.isEmpty()) return null;
            return buckets;
        } catch (Exception ex) {
            return null;
        }
    }
}
