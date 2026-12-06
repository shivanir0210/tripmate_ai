package com.tripmate.payment;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class RazorpayGateway {
    private final RestClient client;
    private final String keyId;
    private final String keySecret;

    public RazorpayGateway(RestClient.Builder builder,
                           @Value("${app.razorpay.key-id}") String keyId,
                           @Value("${app.razorpay.key-secret}") String keySecret) {
        if (keyId.isBlank() || keySecret.isBlank())
            throw new IllegalStateException("Razorpay Test Mode credentials must be configured.");
        if (!keyId.startsWith("rzp_test_"))
            throw new IllegalStateException("Razorpay must be configured with a Test Mode Key ID.");
        this.keyId = keyId;
        this.keySecret = keySecret;
        this.client = builder.baseUrl("https://api.razorpay.com/v1").build();
    }

    public String createOrder(long amountMinor, String currency, String receipt) {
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
