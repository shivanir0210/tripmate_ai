package com.tripmate.expense;

import com.tripmate.trip.Trip;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;

@Entity
@Table(
        name = "expense",
        uniqueConstraints = @UniqueConstraint(
                name = "uk_expense_trip_client_req",
                columnNames = {"trip_id", "client_request_id"}
        )
)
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
    @Column(precision = 14, scale = 2)
    private BigDecimal originalAmount;
    @Column(length = 3)
    private String originalCurrency;
    @Column(precision = 18, scale = 8)
    private BigDecimal exchangeRate;
    @Column(precision = 12, scale = 2)
    private BigDecimal convertedInrAmount;
    @Column
    private Instant rateTimestamp;
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "expense_shares", joinColumns = @JoinColumn(name = "expense_id"))
    @MapKeyColumn(name = "member_email", length = 254)
    @Column(name = "share_inr", precision = 12, scale = 2)
    private Map<String, BigDecimal> sharesInr = new LinkedHashMap<>();
    @Column(nullable = false, length = 254)
    private String paidBy;
    @Column(nullable = false, length = 20)
    private String splitType;
    @Column
    private LocalDate expenseDate;
    @Column(length = 80)
    private String clientRequestId;
    @Column(length = 254)
    private String createdByEmail;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    @Column
    private Instant updatedAt;

    protected Expense() {}

    public Expense(Trip trip, String title, String category, BigDecimal amount, String paidBy, String splitType) {
        this(trip, title, category, amount, "INR", BigDecimal.ONE.setScale(6, RoundingMode.HALF_UP), amount.setScale(2, RoundingMode.HALF_UP), Instant.now(), Map.of(), paidBy, splitType);
    }

    public Expense(
            Trip trip,
            String title,
            String category,
            BigDecimal originalAmount,
            String originalCurrency,
            BigDecimal exchangeRate,
            BigDecimal convertedInrAmount,
            Instant rateTimestamp,
            Map<String, BigDecimal> sharesInr,
            String paidBy,
            String splitType
    ) {
        this.trip = trip;
        this.title = title.trim();
        this.category = category;
        this.originalAmount = originalAmount;
        this.originalCurrency = originalCurrency != null ? originalCurrency.trim().toUpperCase() : "INR";
        this.exchangeRate = exchangeRate;
        this.convertedInrAmount = convertedInrAmount.setScale(2, RoundingMode.HALF_UP);
        this.amount = this.convertedInrAmount;
        this.rateTimestamp = rateTimestamp != null ? rateTimestamp : Instant.now();
        if (sharesInr != null) {
            this.sharesInr.putAll(sharesInr);
        }
        this.paidBy = paidBy;
        this.splitType = splitType;
        this.expenseDate = LocalDate.now();
        this.updatedAt = this.createdAt;
    }

    public Expense(
            Trip trip,
            String title,
            String category,
            BigDecimal originalAmount,
            String originalCurrency,
            BigDecimal exchangeRate,
            BigDecimal convertedInrAmount,
            Instant rateTimestamp,
            Map<String, BigDecimal> sharesInr,
            String paidBy,
            String splitType,
            LocalDate expenseDate,
            String clientRequestId,
            String createdByEmail
    ) {
        this(trip, title, category, originalAmount, originalCurrency, exchangeRate,
                convertedInrAmount, rateTimestamp, sharesInr, paidBy, splitType);
        if (expenseDate != null) {
            this.expenseDate = expenseDate;
        }
        this.clientRequestId = (clientRequestId != null && !clientRequestId.isBlank()) ? clientRequestId.trim() : null;
        this.createdByEmail = (createdByEmail != null && !createdByEmail.isBlank()) ? createdByEmail.toLowerCase().trim() : paidBy;
    }

    public void updateDetails(
            String title,
            String category,
            BigDecimal originalAmount,
            String originalCurrency,
            BigDecimal exchangeRate,
            BigDecimal convertedInrAmount,
            Instant rateTimestamp,
            Map<String, BigDecimal> sharesInr,
            String paidBy,
            String splitType,
            LocalDate expenseDate
    ) {
        this.title = title.trim();
        this.category = category;
        this.originalAmount = originalAmount;
        this.originalCurrency = originalCurrency != null ? originalCurrency.trim().toUpperCase() : "INR";
        this.exchangeRate = exchangeRate;
        this.convertedInrAmount = convertedInrAmount.setScale(2, RoundingMode.HALF_UP);
        this.amount = this.convertedInrAmount;
        this.rateTimestamp = rateTimestamp != null ? rateTimestamp : Instant.now();
        this.sharesInr.clear();
        if (sharesInr != null) {
            this.sharesInr.putAll(sharesInr);
        }
        this.paidBy = paidBy;
        this.splitType = splitType;
        if (expenseDate != null) {
            this.expenseDate = expenseDate;
        }
        this.updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public Trip getTrip() { return trip; }
    public String getTitle() { return title; }
    public String getCategory() { return category; }
    public BigDecimal getAmount() { return convertedInrAmount != null ? convertedInrAmount : amount; }
    public BigDecimal getOriginalAmount() { return originalAmount != null ? originalAmount : amount; }
    public String getOriginalCurrency() { return originalCurrency != null && !originalCurrency.isBlank() ? originalCurrency : "INR"; }
    public BigDecimal getExchangeRate() { return exchangeRate != null ? exchangeRate : BigDecimal.ONE.setScale(6, RoundingMode.HALF_UP); }
    public BigDecimal getConvertedInrAmount() { return convertedInrAmount != null ? convertedInrAmount : amount.setScale(2, RoundingMode.HALF_UP); }
    public Instant getRateTimestamp() { return rateTimestamp != null ? rateTimestamp : createdAt; }
    public Map<String, BigDecimal> getSharesInr() { return sharesInr; }
    public String getPaidBy() { return paidBy; }
    public String getSplitType() { return splitType; }
    public LocalDate getExpenseDate() { return expenseDate != null ? expenseDate : LocalDate.ofInstant(createdAt, java.time.ZoneOffset.UTC); }
    public String getClientRequestId() { return clientRequestId; }
    public String getCreatedByEmail() { return createdByEmail != null ? createdByEmail : paidBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt != null ? updatedAt : createdAt; }
}
