package com.tripmate.plan;

import com.tripmate.trip.Trip;
import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(
        name = "trip_invitations",
        uniqueConstraints = @UniqueConstraint(columnNames = {"trip_id", "invited_email"})
)
public class TripInvitation {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "trip_id", nullable = false)
    private Trip trip;

    @Column(name = "invited_email", nullable = false, length = 254)
    private String invitedEmail;

    @Column(nullable = false, length = 254)
    private String invitedByEmail;

    @Column(nullable = false, length = 20)
    private String status = "INVITED"; // INVITED, JOINED

    @Column(nullable = false, updatable = false)
    private Instant invitedAt = Instant.now();

    private Instant joinedAt;

    protected TripInvitation() {}

    public TripInvitation(Trip trip, String invitedEmail, String invitedByEmail, String status) {
        this.trip = trip;
        this.invitedEmail = invitedEmail.toLowerCase().trim();
        this.invitedByEmail = invitedByEmail.toLowerCase().trim();
        this.status = status;
        if ("JOINED".equals(status)) {
            this.joinedAt = Instant.now();
        }
    }

    public Long getId() { return id; }
    public Trip getTrip() { return trip; }
    public String getInvitedEmail() { return invitedEmail; }
    public String getInvitedByEmail() { return invitedByEmail; }
    public String getStatus() { return status; }
    public Instant getInvitedAt() { return invitedAt; }
    public Instant getJoinedAt() { return joinedAt; }

    public void markJoined() {
        if (!"JOINED".equals(this.status)) {
            this.status = "JOINED";
            this.joinedAt = Instant.now();
        }
    }
}
