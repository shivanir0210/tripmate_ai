package com.tripmate.plan;

import com.tripmate.trip.Trip;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(
        name = "itinerary_plans",
        uniqueConstraints = @UniqueConstraint(columnNames = "trip_id")
)
public class ItineraryPlan {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "trip_id", nullable = false, unique = true)
    private Trip trip;

    @Column(nullable = false, length = 24)
    private String status = "SUGGESTED"; // SUGGESTED, CONFIRMED

    @Column(nullable = false, length = 32)
    private String generationSource = "PROXIMITY_OSRM"; // AI_LLM, PROXIMITY_OSRM, PROXIMITY_STRAIGHT_LINE, MANUAL

    @Column(length = 1200)
    private String summaryNote;

    private Integer availableHoursPerDay;

    @Column(nullable = false)
    private boolean manuallyEdited = false;

    @Column(nullable = false)
    private Instant generatedAt = Instant.now();

    private Instant confirmedAt;

    @Column(length = 254)
    private String confirmedByEmail;

    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    @OneToMany(mappedBy = "plan", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("dayNumber ASC, stopOrder ASC, id ASC")
    private List<ItineraryStop> stops = new ArrayList<>();

    protected ItineraryPlan() {}

    public ItineraryPlan(Trip trip) {
        this.trip = trip;
    }

    public Long getId() { return id; }
    public Trip getTrip() { return trip; }
    public String getStatus() { return status; }
    public String getGenerationSource() { return generationSource; }
    public String getSummaryNote() { return summaryNote; }
    public Integer getAvailableHoursPerDay() { return availableHoursPerDay; }
    public boolean isManuallyEdited() { return manuallyEdited; }
    public Instant getGeneratedAt() { return generatedAt; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public String getConfirmedByEmail() { return confirmedByEmail; }
    public Instant getUpdatedAt() { return updatedAt; }
    public List<ItineraryStop> getStops() { return stops; }

    public void applyGeneratedSchedule(String generationSource, String summaryNote, Integer availableHoursPerDay, List<ItineraryStop> newStops) {
        this.status = "SUGGESTED";
        this.generationSource = generationSource;
        this.summaryNote = summaryNote;
        this.availableHoursPerDay = availableHoursPerDay;
        this.manuallyEdited = false;
        this.generatedAt = Instant.now();
        this.confirmedAt = null;
        this.confirmedByEmail = null;
        this.updatedAt = Instant.now();
        this.stops.clear();
        for (ItineraryStop stop : newStops) {
            stop.setPlan(this);
            this.stops.add(stop);
        }
    }

    public void replaceStopsFromManualEdit(List<ItineraryStop> newStops) {
        this.manuallyEdited = true;
        this.updatedAt = Instant.now();
        if ("CONFIRMED".equals(this.status)) {
            // Keep confirmed or revert to suggested? Editing a confirmed itinerary stays editable and updates timestamp
            this.confirmedAt = Instant.now();
        }
        this.stops.clear();
        for (ItineraryStop stop : newStops) {
            stop.setPlan(this);
            this.stops.add(stop);
        }
    }

    public void confirm(String actorEmail) {
        this.status = "CONFIRMED";
        this.confirmedAt = Instant.now();
        this.confirmedByEmail = actorEmail.toLowerCase().trim();
        this.updatedAt = Instant.now();
    }
}
