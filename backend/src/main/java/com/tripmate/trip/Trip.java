package com.tripmate.trip;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashSet;
import java.util.Set;

@Entity
public class Trip {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 120)
    private String destination;
    @Column(length = 80)
    private String country;
    @Column(length = 3)
    private String currency;
    @Column(nullable = false)
    private LocalDate startDate;
    @Column(nullable = false)
    private LocalDate endDate;
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal budget;
    @Column(nullable = false, length = 24)
    private String status = "PLANNING";
    @Column(nullable = false, length = 254)
    private String ownerEmail;
    @ElementCollection
    @CollectionTable(name = "trip_members", joinColumns = @JoinColumn(name = "trip_id"))
    @Column(name = "member_email", nullable = false, length = 254)
    private Set<String> members = new LinkedHashSet<>();

    protected Trip() {}

    public Trip(String destination, LocalDate startDate, LocalDate endDate, BigDecimal budget, String ownerEmail) {
        this(destination, "India", "INR", startDate, endDate, budget, ownerEmail);
    }

    public Trip(String destination, String country, String currency, LocalDate startDate, LocalDate endDate, BigDecimal budget, String ownerEmail) {
        this.destination = destination.trim();
        this.country = country != null && !country.isBlank() ? country.trim() : "India";
        this.currency = currency != null && !currency.isBlank() ? currency.trim().toUpperCase() : "INR";
        this.startDate = startDate;
        this.endDate = endDate;
        this.budget = budget;
        this.ownerEmail = ownerEmail;
        this.members.add(ownerEmail);
    }

    public Long getId() { return id; }
    public String getDestination() { return destination; }
    public String getCountry() { return country != null && !country.isBlank() ? country : "India"; }
    public String getCurrency() { return currency != null && !currency.isBlank() ? currency : "INR"; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public BigDecimal getBudget() { return budget; }
    public String getStatus() { return status; }
    public String getOwnerEmail() { return ownerEmail; }
    public Set<String> getMembers() { return members; }

    public void update(String destination, LocalDate startDate, LocalDate endDate, BigDecimal budget, String status) {
        update(destination, getCountry(), getCurrency(), startDate, endDate, budget, status);
    }

    public void update(String destination, String country, String currency, LocalDate startDate, LocalDate endDate, BigDecimal budget, String status) {
        this.destination = destination.trim();
        this.country = country != null && !country.isBlank() ? country.trim() : getCountry();
        this.currency = currency != null && !currency.isBlank() ? currency.trim().toUpperCase() : getCurrency();
        this.startDate = startDate;
        this.endDate = endDate;
        this.budget = budget;
        this.status = status;
    }

    public void addMember(String email) { members.add(email.toLowerCase().trim()); }
}
