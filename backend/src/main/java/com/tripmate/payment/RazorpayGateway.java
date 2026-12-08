package com.tripmate.payment;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class RazorpayGateway {
    private final RestClient client;
    private final String keyId;
    private final String keySecret;
    private final boolean configured;

    public RazorpayGateway(RestClient.Builder builder,
                           @Value("${app.razorpay.key-id:}") String keyId,
                           @Value("${app.razorpay.key-secret:}") String keySecret) {
        this.keyId = keyId != null ? keyId.trim() : "";
        this.keySecret = keySecret != null ? keySecret.trim() : "";
        this.configured = !this.keyId.isBlank()
                && !this.keySecret.isBlank()
                && this.keyId.startsWith("rzp_test_");
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(6))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.client = builder.requestFactory(factory).baseUrl("https://api.razorpay.com/v1").build();
    }

    public boolean isConfigured() {
        return configured;
    }

    public String createOrder(long amountMinor, String currency, String receipt) {
        if (!configured) {
            throw new IllegalStateException("Razorpay Test Mode credentials are not configured.");
        }
        JsonNode response = client.post().uri("/orders")
                .headers(headers -> headers.setBasicAuth(keyId, keySecret))
                .body(Map.of("amount", amountMinor, "currency", currency, "receipt", receipt))
                .retrieve().body(JsonNode.class);
        if (response == null || !response.hasNonNull("id"))
            throw new IllegalStateException("Razorpay returned an invalid order response.");
        return response.get("id").asText();
    }

    public String getKeyId() { return keyId; }
    public String getKeySecret() { return keySecret; }
}
