package com.tripmate.payment;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;

public final class PaymentDtos {
    private PaymentDtos() {}

    public record OrderRequest(
            @NotBlank @Size(max = 120) String tripReference,
            @NotBlank @Size(max = 120) String settlementReference,
            @NotBlank @Size(max = 254) String recipient,
            @NotNull @DecimalMin("0.01") @Digits(integer = 9, fraction = 3) BigDecimal amount,
            @NotBlank @Size(min = 3, max = 3) String currency) {}

    public record OrderResponse(Long paymentId, String keyId, String orderId, long amountMinor,
                                BigDecimal amount, String currency) {}
    public record VerifyRequest(@NotBlank String orderId, @NotBlank String paymentId,
                                @NotBlank String signature) {}
    public record FailureRequest(@Size(max = 240) String message) {}
    public record PaymentResponse(Long id, String tripReference, String settlementReference,
                                  String payerEmail, String recipient, BigDecimal amount,
                                  String currency, String status, String razorpayOrderId,
                                  String razorpayPaymentId, String statusMessage,
                                  Instant createdAt, Instant updatedAt) {}
}
