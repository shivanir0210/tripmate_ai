package com.tripmate.payment;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentRepository extends JpaRepository<Payment, Long> {
    Optional<Payment> findByRazorpayOrderIdAndPayerEmail(String orderId, String payerEmail);
    Optional<Payment> findByIdAndPayerEmail(Long id, String payerEmail);
    List<Payment> findByTripReferenceAndPayerEmailOrderByCreatedAtDesc(String tripReference, String payerEmail);
}
