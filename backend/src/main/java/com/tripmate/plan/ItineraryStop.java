package com.tripmate.plan;

import jakarta.persistence.*;

@Entity
@Table(name = "itinerary_stops")
public class ItineraryStop {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "plan_id", nullable = false)
    private ItineraryPlan plan;

    @Column(nullable = false)
    private int dayNumber;

    @Column(nullable = false)
    private int stopOrder;

    private Long suggestionId;

    @Column(nullable = false, length = 160)
    private String placeName;

    @Column(length = 60)
    private String category;

    private Double latitude;
    private Double longitude;

    @Column(length = 300)
    private String address;

    @Column(length = 100)
    private String osmId;

    @Column(length = 500)
    private String notes;

    private Double travelDistanceFromPrevKm;

    @Column(length = 60)
    private String travelDurationFromPrevText;

    @Column(length = 32)
    private String distanceSource; // OSRM_DRIVING, STRAIGHT_LINE, UNAVAILABLE

    protected ItineraryStop() {}

    public ItineraryStop(
            int dayNumber,
            int stopOrder,
            Long suggestionId,
            String placeName,
            String category,
            Double latitude,
            Double longitude,
            String address,
            String osmId,
            String notes,
            Double travelDistanceFromPrevKm,
            String travelDurationFromPrevText,
            String distanceSource
    ) {
        this.dayNumber = dayNumber;
        this.stopOrder = stopOrder;
        this.suggestionId = suggestionId;
        this.placeName = placeName.trim();
        this.category = category;
        this.latitude = latitude;
        this.longitude = longitude;
        this.address = address;
        this.osmId = osmId;
        this.notes = notes;
        this.travelDistanceFromPrevKm = travelDistanceFromPrevKm;
        this.travelDurationFromPrevText = travelDurationFromPrevText;
        this.distanceSource = distanceSource;
    }

    public Long getId() { return id; }
    public ItineraryPlan getPlan() { return plan; }
    public void setPlan(ItineraryPlan plan) { this.plan = plan; }
    public int getDayNumber() { return dayNumber; }
    public int getStopOrder() { return stopOrder; }
    public Long getSuggestionId() { return suggestionId; }
    public String getPlaceName() { return placeName; }
    public String getCategory() { return category; }
    public Double getLatitude() { return latitude; }
    public Double getLongitude() { return longitude; }
    public String getAddress() { return address; }
    public String getOsmId() { return osmId; }
    public String getNotes() { return notes; }
    public Double getTravelDistanceFromPrevKm() { return travelDistanceFromPrevKm; }
    public String getTravelDurationFromPrevText() { return travelDurationFromPrevText; }
    public String getDistanceSource() { return distanceSource; }
}
