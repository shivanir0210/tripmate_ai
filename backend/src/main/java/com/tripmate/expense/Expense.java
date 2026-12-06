package com.tripmate.expense;

import com.tripmate.trip.Trip;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
public class Expense {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    private Trip trip;
    @Column(nullable = false, length = 120)
    private String title;
    @Column(nullable = false, length = 40)
    private String category;
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal amount;
    @Column(nullable = false, length = 254)
    private String paidBy;
    @Column(nullable = false, length = 20)
    private String splitType;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    protected Expense() {}
    public Expense(Trip trip, String title, String category, BigDecimal amount, String paidBy, String splitType) {
        this.trip = trip; this.title = title.trim(); this.category = category;
        this.amount = amount; this.paidBy = paidBy; this.splitType = splitType;
    }
    public Long getId() { return id; }
    public Trip getTrip() { return trip; }
    public String getTitle() { return title; }
    public String getCategory() { return category; }
    public BigDecimal getAmount() { return amount; }
    public String getPaidBy() { return paidBy; }
    public String getSplitType() { return splitType; }
    public Instant getCreatedAt() { return createdAt; }
}
