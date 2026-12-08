package com.tripmate.expense;

import com.tripmate.trip.Trip;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Locale;

@Entity
@Table(name = "trip_settlements")
public class TripSettlement {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    private Trip trip;

    @Column(nullable = false, length = 254)
    private String fromEmail;

    @Column(nullable = false, length = 254)
    private String toEmail;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal amountInr;

    @Column(nullable = false, length = 20)
    private String status; // PAID | CONFIRMED

    @Column(length = 120)
    private String razorpayPaymentId;

    @Column(length = 80)
    private String clientRequestId;

    @Column(nullable = false)
    private Instant paidAt = Instant.now();

    @Column
    private Instant confirmedAt;

    protected TripSettlement() {}

    public TripSettlement(
            Trip trip,
            String fromEmail,
            String toEmail,
            BigDecimal amountInr,
            String status,
            String razorpayPaymentId,
            String clientRequestId
    ) {
        this.trip = trip;
        this.fromEmail = fromEmail.trim().toLowerCase(Locale.ROOT);
        this.toEmail = toEmail.trim().toLowerCase(Locale.ROOT);
        this.amountInr = amountInr.setScale(2, RoundingMode.HALF_UP);
        this.status = status;
        this.razorpayPaymentId = razorpayPaymentId;
        this.clientRequestId = clientRequestId;
        this.paidAt = Instant.now();
        if ("CONFIRMED".equals(status)) {
            this.confirmedAt = this.paidAt;
        }
    }

    public void confirm() {
        this.status = "CONFIRMED";
        if (this.confirmedAt == null) {
            this.confirmedAt = Instant.now();
        }
    }

    public Long getId() { return id; }
    public Trip getTrip() { return trip; }
    public String getFromEmail() { return fromEmail; }
    public String getToEmail() { return toEmail; }
    public BigDecimal getAmountInr() { return amountInr; }
    public String getStatus() { return status; }
    public String getRazorpayPaymentId() { return razorpayPaymentId; }
    public String getClientRequestId() { return clientRequestId; }
    public Instant getPaidAt() { return paidAt; }
    public Instant getConfirmedAt() { return confirmedAt; }
}
