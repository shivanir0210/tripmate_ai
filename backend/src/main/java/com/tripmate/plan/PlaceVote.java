package com.tripmate.plan;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(
        name = "place_votes",
        uniqueConstraints = @UniqueConstraint(columnNames = {"suggestion_id", "voter_email"})
)
public class PlaceVote {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "suggestion_id", nullable = false)
    private PlaceSuggestion suggestion;

    @Column(name = "voter_email", nullable = false, length = 254)
    private String voterEmail;

    @Column(nullable = false, length = 16)
    private String voteType; // FOR, AGAINST

    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    protected PlaceVote() {}

    public PlaceVote(PlaceSuggestion suggestion, String voterEmail, String voteType) {
        this.suggestion = suggestion;
        this.voterEmail = voterEmail.toLowerCase().trim();
        this.voteType = voteType;
    }

    public Long getId() { return id; }
    public PlaceSuggestion getSuggestion() { return suggestion; }
    public String getVoterEmail() { return voterEmail; }
    public String getVoteType() { return voteType; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void setVoteType(String voteType) {
        this.voteType = voteType;
        this.updatedAt = Instant.now();
    }
}
