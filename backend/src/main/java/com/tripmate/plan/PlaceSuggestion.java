package com.tripmate.plan;

import com.tripmate.trip.Trip;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(
        name = "place_suggestions",
        uniqueConstraints = @UniqueConstraint(columnNames = {"trip_id", "normalized_key"})
)
public class PlaceSuggestion {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "trip_id", nullable = false)
    private Trip trip;

    @Column(nullable = false, length = 160)
    private String name;

    @Column(length = 60)
    private String category;

    private Double latitude;
    private Double longitude;

    @Column(length = 300)
    private String address;

    @Column(length = 100)
    private String osmId;

    @Column(name = "normalized_key", nullable = false, length = 200)
    private String normalizedKey;

    @Column(length = 500)
    private String note;

    @Column(nullable = false, length = 254)
    private String suggestedByEmail;

    @Column(nullable = false, length = 20)
    private String status = "PENDING"; // PENDING, SELECTED, REJECTED

    @Column(length = 254)
    private String decidedByEmail;

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    private Instant decidedAt;

    protected PlaceSuggestion() {}

    public PlaceSuggestion(
            Trip trip,
            String name,
            String category,
            Double latitude,
            Double longitude,
            String address,
            String osmId,
            String normalizedKey,
            String note,
            String suggestedByEmail
    ) {
        this.trip = trip;
        this.name = name.trim();
        this.category = category != null ? category.trim() : null;
        this.latitude = latitude;
        this.longitude = longitude;
        this.address = address != null ? address.trim() : null;
        this.osmId = osmId != null && !osmId.isBlank() ? osmId.trim() : null;
        this.normalizedKey = normalizedKey;
        this.note = note != null && !note.isBlank() ? note.trim() : null;
        this.suggestedByEmail = suggestedByEmail.toLowerCase().trim();
    }

    public Long getId() { return id; }
    public Trip getTrip() { return trip; }
    public String getName() { return name; }
    public String getCategory() { return category; }
    public Double getLatitude() { return latitude; }
    public Double getLongitude() { return longitude; }
    public String getAddress() { return address; }
    public String getOsmId() { return osmId; }
    public String getNormalizedKey() { return normalizedKey; }
    public String getNote() { return note; }
    public String getSuggestedByEmail() { return suggestedByEmail; }
    public String getStatus() { return status; }
    public String getDecidedByEmail() { return decidedByEmail; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getDecidedAt() { return decidedAt; }

    public void setDecision(String status, String actorEmail) {
        this.status = status;
        this.decidedByEmail = "PENDING".equals(status) ? null : actorEmail.toLowerCase().trim();
        this.decidedAt = "PENDING".equals(status) ? null : Instant.now();
    }
}
