package com.tripmate.ai;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/ai")
public class AiController {
    private final String apiKey;
    private final String baseUrl;
    private final String model;
    private final RestClient restClient;

    public AiController(@Value("${app.ai.api-key:}") String apiKey,
                        @Value("${app.ai.base-url:https://api.openai.com/v1}") String baseUrl,
                        @Value("${app.ai.model:gpt-4o-mini}") String model,
                        RestClient.Builder builder) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.baseUrl = baseUrl != null && !baseUrl.isBlank() ? baseUrl.replaceAll("/+$", "") : "https://api.openai.com/v1";
        this.model = model != null && !model.isBlank() ? model : "gpt-4o-mini";

        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory();
        factory.setReadTimeout(Duration.ofSeconds(30));
        this.restClient = builder.requestFactory(factory).build();
    }

    public record ChatRequest(String message, String tripId, TripPreferences tripPreferences) {}
    public record ChatResponse(String reply, String source) {}

    @PostMapping("/chat")
    public ChatResponse chat(@RequestBody ChatRequest request) {
        if (request == null || request.message() == null || request.message().isBlank() || request.message().length() > 2000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Message must contain 1–2000 characters.");
        }

        if (!apiKey.isEmpty()) {
            try {
                List<Map<String, String>> messages = new ArrayList<>();
                messages.add(Map.of(
                        "role", "system",
                        "content", "You are TripMate AI, an intelligent, warm, and highly practical group travel planning assistant. Provide personalized recommendations, helpful tips, and itinerary advice based on user preferences. Never invent fake live weather or fake bookings."
                ));

                StringBuilder userContent = new StringBuilder();
                if (request.tripPreferences() != null) {
                    TripPreferences p = request.tripPreferences();
                    userContent.append("[User Trip Preferences:\n");
                    if (p.destination() != null) userContent.append("- Destination: ").append(p.destination()).append("\n");
                    if (p.startingLocation() != null) userContent.append("- Starting from: ").append(p.startingLocation()).append("\n");
                    if (p.departureDate() != null) userContent.append("- Departure: ").append(p.departureDate()).append("\n");
                    if (p.returnDate() != null) userContent.append("- Return: ").append(p.returnDate()).append("\n");
                    if (p.travellers() != null) userContent.append("- Travellers: ").append(p.travellers()).append("\n");
                    if (p.travellingWith() != null) userContent.append("- Travelling with: ").append(p.travellingWith()).append("\n");
                    String cur = (p.currency() != null && !p.currency().isBlank()) ? p.currency().trim() : "INR";
                    if (p.budget() != null) userContent.append("- Budget: ").append(cur).append(" ").append(p.budget()).append("\n");
                    if (p.transport() != null) userContent.append("- Transport: ").append(p.transport()).append("\n");
                    if (p.travelStyle() != null) userContent.append("- Travel Style: ").append(p.travelStyle()).append("\n");
                    if (p.accommodation() != null) userContent.append("- Accommodation: ").append(p.accommodation()).append("\n");
                    if (p.accommodationBudget() != null) userContent.append("- Accommodation Budget: ").append(cur).append(" ").append(p.accommodationBudget()).append("/night\n");
                    if (p.foodPreference() != null) userContent.append("- Food: ").append(p.foodPreference()).append("\n");
                    if (p.activities() != null) userContent.append("- Desired Activities: ").append(p.activities()).append("\n");
                    userContent.append("]\n\n");
                }
                userContent.append("User message: ").append(request.message());

                messages.add(Map.of("role", "user", "content", userContent.toString()));

                Map<?, ?> result = restClient.post()
                        .uri(baseUrl + "/chat/completions")
                        .header("Authorization", "Bearer " + apiKey)
                        .body(Map.of(
                                "model", model,
                                "messages", messages
                        ))
                        .retrieve()
                        .body(Map.class);

                if (result != null && result.get("choices") instanceof List<?> choices && !choices.isEmpty()
                        && choices.get(0) instanceof Map<?, ?> choice && choice.get("message") instanceof Map<?, ?> msgObj
                        && msgObj.get("content") instanceof String content) {
                    return new ChatResponse(content, "llm");
                }
                throw new IllegalStateException("The configured AI provider returned an unexpected response format.");
            } catch (org.springframework.web.client.RestClientResponseException ex) {
                return new ChatResponse("AI provider is temporarily busy (HTTP " + ex.getStatusCode().value() + "). Using local smart planner:\n\n" + buildFallbackReply(request), "fallback");
            } catch (Exception ex) {
                return new ChatResponse("AI provider is temporarily unreachable. Using local smart planner:\n\n" + buildFallbackReply(request), "fallback");
            }
        }

        return new ChatResponse(buildFallbackReply(request), "local_ai");
    }

    private String buildFallbackReply(ChatRequest request) {
        if (request.tripPreferences() != null) {
            TripPreferences p = request.tripPreferences();
            String dest = p.destination() != null && !p.destination().isBlank() ? p.destination() : "your chosen destination";
            String cur = (p.currency() != null && !p.currency().isBlank()) ? p.currency().trim() : "INR";
            StringBuilder sb = new StringBuilder();
            sb.append("✨ Wonderful! I have captured your complete preferences for ").append(dest).append(".\n\n");
            if (p.startingLocation() != null) sb.append("• Starting from: ").append(p.startingLocation()).append("\n");
            if (p.departureDate() != null && p.returnDate() != null) sb.append("• Dates: ").append(p.departureDate()).append(" to ").append(p.returnDate()).append("\n");
            if (p.travellers() != null) sb.append("• Travellers: ").append(p.travellers()).append("\n");
            if (p.travellingWith() != null) sb.append("• Companions: Travelling with ").append(p.travellingWith()).append("\n");
            if (p.transport() != null) sb.append("• Mode of travel: ").append(p.transport()).append("\n");
            if (p.travelStyle() != null) sb.append("• Style: ").append(p.travelStyle()).append("\n");
            if (p.budget() != null) sb.append("• Total budget: ").append(cur).append(" ").append(p.budget()).append("\n");
            if (p.accommodation() != null) sb.append("• Accommodation: ").append(p.accommodation()).append("\n");
            if (p.accommodationBudget() != null) sb.append("• Nightly stay budget: ").append(cur).append(" ").append(p.accommodationBudget()).append("\n");
            if (p.foodPreference() != null) sb.append("• Dining: ").append(p.foodPreference()).append("\n");
            if (p.activities() != null) sb.append("• Focus activities: ").append(p.activities()).append("\n");
            sb.append("\nYou can now explore real attractions, nearby stays, and restaurants below or ask a follow-up question.");
            return sb.toString();
        }

        String text = request.message().toLowerCase();
        if (text.contains("weather")) {
            return "For live weather forecasts, I recommend checking local meteorological updates 2-3 days before departure. Always pack a light layer for unexpected evening breezes!";
        }
        return "I'm ready to help you plan your trip! Provide your destination or travel dates, and I'll tailor the itinerary, places, and budget perfectly.";
    }
}
