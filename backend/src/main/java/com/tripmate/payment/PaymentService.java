package com.tripmate.payment;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Set;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PaymentService {
    private static final Set<String> CURRENCIES = Set.of(
            "INR", "USD", "EUR", "JPY", "GBP", "CHF", "AUD", "CAD", "NZD", "SGD",
            "THB", "AED", "CNY", "KRW", "IDR", "MYR", "PHP", "VND", "MXN", "TRY",
            "BRL", "MAD", "ZAR", "NPR", "LKR", "SEK", "NOK", "DKK", "PLN", "CZK");
    private static final Set<String> ZERO_DECIMAL_CURRENCIES = Set.of("JPY", "KRW", "IDR", "VND");

    private final PaymentRepository payments;
    private final RazorpayGateway razorpay;

    public PaymentService(PaymentRepository payments, RazorpayGateway razorpay) {
        this.payments = payments;
        this.razorpay = razorpay;
    }

    public PaymentDtos.OrderResponse createOrder(String payerEmail, PaymentDtos.OrderRequest request) {
        String currency = request.currency().toUpperCase(Locale.ROOT);
        if (!CURRENCIES.contains(currency))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported payment currency.");
        int decimalPlaces = ZERO_DECIMAL_CURRENCIES.contains(currency) ? 0 : 2;
        BigDecimal normalizedAmount;
        try {
            normalizedAmount = request.amount().setScale(decimalPlaces, RoundingMode.UNNECESSARY);
        } catch (ArithmeticException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "The amount has too many decimal places for " + currency + ".");
        }
        if (normalizedAmount.signum() <= 0 || normalizedAmount.compareTo(new BigDecimal("10000000")) > 0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment amount is outside the allowed range.");
        long amountMinor = normalizedAmount.movePointRight(decimalPlaces).longValueExact();

        Payment payment = payments.saveAndFlush(new Payment(
                request.tripReference().trim(), request.settlementReference().trim(), payerEmail,
                request.recipient().trim(), normalizedAmount, currency));
        try {
            String orderId = razorpay.createOrder(amountMinor, currency, "tripmate-" + payment.getId());
            payment.setOrder(orderId);
            payment = payments.save(payment);
            return new PaymentDtos.OrderResponse(payment.getId(), razorpay.getKeyId(), orderId,
                    amountMinor, normalizedAmount, currency);
        } catch (RestClientException | IllegalStateException exception) {
            payment.markFailed("Could not create a Razorpay order. Please try again.");
            payments.save(payment);
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Could not create a Razorpay order. Please try again.");
        }
    }

    public PaymentDtos.PaymentResponse verify(String payerEmail, PaymentDtos.VerifyRequest request) {
        Payment payment = payments.findByRazorpayOrderIdAndPayerEmail(request.orderId(), payerEmail)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment order not found."));
        if ("PAID".equals(payment.getStatus())) {
            if (request.paymentId().equals(payment.getRazorpayPaymentId())) return response(payment);
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This order was verified with another payment.");
        }
        if (!Set.of("PENDING", "FAILED", "CANCELLED").contains(payment.getStatus()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This payment is no longer pending.");
        if (!validSignature(request.orderId(), request.paymentId(), request.signature()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment signature verification failed.");
        payment.markPaid(request.paymentId());
        return response(payments.save(payment));
    }

    public PaymentDtos.PaymentResponse fail(String payerEmail, Long id, String message) {
        Payment payment = ownedPayment(id, payerEmail);
        if (!"PENDING".equals(payment.getStatus()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This payment is no longer pending.");
        payment.markFailed(safeMessage(message));
        return response(payments.save(payment));
    }

    public PaymentDtos.PaymentResponse cancel(String payerEmail, Long id) {
        Payment payment = ownedPayment(id, payerEmail);
        if (!"PENDING".equals(payment.getStatus()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This payment is no longer pending.");
        payment.markCancelled();
        return response(payments.save(payment));
    }

    public java.util.List<PaymentDtos.PaymentResponse> history(String payerEmail, String tripReference) {
        return payments.findByTripReferenceAndPayerEmailOrderByCreatedAtDesc(tripReference, payerEmail)
                .stream().map(PaymentService::response).toList();
    }

    private Payment ownedPayment(Long id, String payerEmail) {
        return payments.findByIdAndPayerEmail(id, payerEmail)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment record not found."));
    }

    private boolean validSignature(String orderId, String paymentId, String signature) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(razorpay.getKeySecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] expected = java.util.HexFormat.of().formatHex(
                    mac.doFinal((orderId + "|" + paymentId).getBytes(StandardCharsets.UTF_8)))
                    .getBytes(StandardCharsets.US_ASCII);
            String normalizedSignature = signature != null ? signature.trim().toLowerCase(Locale.ROOT) : "";
            return MessageDigest.isEqual(expected, normalizedSignature.getBytes(StandardCharsets.US_ASCII));
        } catch (java.security.GeneralSecurityException exception) {
            throw new IllegalStateException("Unable to verify the Razorpay payment signature.", exception);
        }
    }

    private String safeMessage(String message) {
        if (message == null || message.isBlank()) return "Payment was not completed.";
        return message.replaceAll("[\\r\\n\\t]", " ").substring(0, Math.min(240, message.length()));
    }

    private static PaymentDtos.PaymentResponse response(Payment payment) {
        return new PaymentDtos.PaymentResponse(payment.getId(), payment.getTripReference(),
                payment.getSettlementReference(), payment.getPayerEmail(), payment.getRecipient(),
                payment.getAmount(), payment.getCurrency(), payment.getStatus(),
                payment.getRazorpayOrderId(), payment.getRazorpayPaymentId(),
                payment.getStatusMessage(), payment.getCreatedAt(), payment.getUpdatedAt());
    }
}
