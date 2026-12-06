package com.tripmate.payment;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/payments")
public class PaymentController {
    private static final String LOCAL_DEV_PAYER = "local-dev@tripmate.local";
    private final PaymentService payments;

    public PaymentController(PaymentService payments) { this.payments = payments; }

    @PostMapping("/orders")
    @ResponseStatus(HttpStatus.CREATED)
    public PaymentDtos.OrderResponse createOrder(Authentication authentication,
                                                  @Valid @RequestBody PaymentDtos.OrderRequest request) {
        return payments.createOrder(payerEmail(authentication), request);
    }

    @PostMapping("/verify")
    public PaymentDtos.PaymentResponse verify(Authentication authentication,
                                               @Valid @RequestBody PaymentDtos.VerifyRequest request) {
        return payments.verify(payerEmail(authentication), request);
    }

    @PostMapping("/{paymentId}/failure")
    public PaymentDtos.PaymentResponse fail(Authentication authentication, @PathVariable Long paymentId,
                                             @Valid @RequestBody PaymentDtos.FailureRequest request) {
        return payments.fail(payerEmail(authentication), paymentId, request.message());
    }

    @PostMapping("/{paymentId}/cancel")
    public PaymentDtos.PaymentResponse cancel(Authentication authentication, @PathVariable Long paymentId) {
        return payments.cancel(payerEmail(authentication), paymentId);
    }

    @GetMapping
    public List<PaymentDtos.PaymentResponse> history(Authentication authentication,
                                                      @RequestParam String tripReference) {
        return payments.history(payerEmail(authentication), tripReference);
    }

    private String payerEmail(Authentication authentication) {
        if (authentication == null || authentication instanceof AnonymousAuthenticationToken) {
            return LOCAL_DEV_PAYER;
        }
        return authentication.getName();
    }
}
