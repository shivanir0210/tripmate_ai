package com.tripmate.payment;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class PaymentServiceTest {
    private PaymentRepository payments;
    private RazorpayGateway razorpay;
    private PaymentService service;

    @BeforeEach
    void setUp() {
        payments = mock(PaymentRepository.class);
        razorpay = mock(RazorpayGateway.class);
        service = new PaymentService(payments, razorpay);
        when(razorpay.getKeySecret()).thenReturn("test-secret");
    }

    @Test
    void createsOrderUsingValidatedMinorUnits() {
        when(payments.saveAndFlush(any(Payment.class))).thenAnswer(call -> call.getArgument(0));
        when(payments.save(any(Payment.class))).thenAnswer(call -> call.getArgument(0));
        when(razorpay.getKeyId()).thenReturn("rzp_test_key");
        when(razorpay.createOrder(eq(12345L), eq("INR"), anyString())).thenReturn("order_test");

        PaymentDtos.OrderResponse response = service.createOrder("payer@example.com",
                new PaymentDtos.OrderRequest("trip-1", "settlement-1", "JL",
                        new BigDecimal("123.45"), "inr"));

        assertEquals(12345L, response.amountMinor());
        assertEquals("INR", response.currency());
        assertEquals("order_test", response.orderId());
        verify(razorpay).createOrder(eq(12345L), eq("INR"), startsWith("tripmate-"));
    }

    @Test
    void rejectsAmountsWithUnsupportedPrecisionBeforeCreatingAnOrder() {
        assertThrows(ResponseStatusException.class, () -> service.createOrder("payer@example.com",
                new PaymentDtos.OrderRequest("trip-1", "settlement-1", "JL",
                        new BigDecimal("12.345"), "INR")));
        verifyNoInteractions(payments, razorpay);
    }

    @Test
    void marksPaymentPaidOnlyAfterValidSignature() throws Exception {
        Payment payment = new Payment("trip-1", "settlement-1", "payer@example.com",
                "JL", new BigDecimal("12.34"), "INR");
        payment.setOrder("order_test");
        when(payments.findByRazorpayOrderIdAndPayerEmail("order_test", "payer@example.com"))
                .thenReturn(java.util.Optional.of(payment));
        when(payments.save(payment)).thenReturn(payment);
        String signature = signature("order_test", "pay_test", "test-secret");

        PaymentDtos.PaymentResponse response = service.verify("payer@example.com",
                new PaymentDtos.VerifyRequest("order_test", "pay_test", signature));

        assertEquals("PAID", response.status());
        assertEquals("pay_test", response.razorpayPaymentId());
    }

    @Test
    void invalidSignatureCannotMarkPaymentPaid() {
        Payment payment = new Payment("trip-1", "settlement-1", "payer@example.com",
                "JL", new BigDecimal("12.34"), "INR");
        payment.setOrder("order_test");
        when(payments.findByRazorpayOrderIdAndPayerEmail("order_test", "payer@example.com"))
                .thenReturn(java.util.Optional.of(payment));

        assertThrows(ResponseStatusException.class, () -> service.verify("payer@example.com",
                new PaymentDtos.VerifyRequest("order_test", "pay_test", "invalid")));

        assertEquals("PENDING", payment.getStatus());
        verify(payments, never()).save(any(Payment.class));
    }

    @Test
    void validSignatureCanRecoverPaymentAfterCheckoutWasDismissed() throws Exception {
        Payment payment = new Payment("trip-1", "settlement-1", "payer@example.com",
                "JL", new BigDecimal("12.34"), "INR");
        payment.setOrder("order_test");
        payment.markCancelled();
        when(payments.findByRazorpayOrderIdAndPayerEmail("order_test", "payer@example.com"))
                .thenReturn(java.util.Optional.of(payment));
        when(payments.save(payment)).thenReturn(payment);

        PaymentDtos.PaymentResponse response = service.verify("payer@example.com",
                new PaymentDtos.VerifyRequest("order_test", "pay_test",
                        signature("order_test", "pay_test", "test-secret")));

        assertEquals("PAID", response.status());
    }

    private static String signature(String orderId, String paymentId, String secret) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return java.util.HexFormat.of().formatHex(
                mac.doFinal((orderId + "|" + paymentId).getBytes(StandardCharsets.UTF_8)));
    }
}
