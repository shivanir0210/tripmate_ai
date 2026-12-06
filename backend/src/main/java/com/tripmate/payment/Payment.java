package com.tripmate.payment;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "payments", uniqueConstraints = {
        @UniqueConstraint(columnNames = "razorpay_order_id"),
        @UniqueConstraint(columnNames = "razorpay_payment_id")
})
public class Payment {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 120)
    private String tripReference;
    @Column(nullable = false, length = 120)
    private String settlementReference;
    @Column(nullable = false, length = 254)
    private String payerEmail;
    @Column(nullable = false, length = 254)
    private String recipient;
    @Column(nullable = false, precision = 12, scale = 3)
    private BigDecimal amount;
    @Column(nullable = false, length = 3)
    private String currency;
    @Column(nullable = false, length = 20)
    private String status;
    @Column(name = "razorpay_order_id", unique = true, length = 64)
    private String razorpayOrderId;
    @Column(name = "razorpay_payment_id", unique = true, length = 64)
    private String razorpayPaymentId;
    @Column(length = 240)
    private String statusMessage;
    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    protected Payment() {}

    public Payment(String tripReference, String settlementReference, String payerEmail,
                   String recipient, BigDecimal amount, String currency) {
        this.tripReference = tripReference;
        this.settlementReference = settlementReference;
        this.payerEmail = payerEmail;
        this.recipient = recipient;
        this.amount = amount;
        this.currency = currency;
        this.status = "CREATING";
    }

    public Long getId() { return id; }
    public String getTripReference() { return tripReference; }
    public String getSettlementReference() { return settlementReference; }
    public String getPayerEmail() { return payerEmail; }
    public String getRecipient() { return recipient; }
    public BigDecimal getAmount() { return amount; }
    public String getCurrency() { return currency; }
    public String getStatus() { return status; }
    public String getRazorpayOrderId() { return razorpayOrderId; }
    public String getRazorpayPaymentId() { return razorpayPaymentId; }
    public String getStatusMessage() { return statusMessage; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void setOrder(String orderId) {
        this.razorpayOrderId = orderId;
        this.status = "PENDING";
        this.statusMessage = null;
        this.updatedAt = Instant.now();
    }

    public void markPaid(String paymentId) {
        this.razorpayPaymentId = paymentId;
        this.status = "PAID";
        this.statusMessage = null;
        this.updatedAt = Instant.now();
    }

    public void markFailed(String message) {
        if (!"PAID".equals(this.status)) {
            this.status = "FAILED";
            this.statusMessage = message;
            this.updatedAt = Instant.now();
        }
    }

    public void markCancelled() {
        if (!"PAID".equals(this.status)) {
            this.status = "CANCELLED";
            this.statusMessage = "Checkout was closed before payment completed.";
            this.updatedAt = Instant.now();
        }
    }
}
