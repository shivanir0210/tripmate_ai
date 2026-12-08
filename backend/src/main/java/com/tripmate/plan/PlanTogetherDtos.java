package com.tripmate.plan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;

public final class PlanTogetherDtos {
    private PlanTogetherDtos() {}

    public record MemberSummary(
            String email,
            String displayName,
            String role, // CREATOR, MEMBER
            String participationStatus, // CREATOR, JOINED, INVITED
            boolean registeredUser,
            Instant invitedAt,
            Instant joinedAt
    ) {}

    public record SuggestPlaceRequest(
            @NotBlank @Size(max = 160) String name,
            @Size(max = 60) String category,
            Double latitude,
            Double longitude,
            @Size(max = 300) String address,
            @Size(max = 100) String osmId,
            @Size(max = 500) String note
    ) {}

    public record VoteRequest(
            @NotBlank @Pattern(regexp = "FOR|AGAINST") String vote
    ) {}

    public record DecisionRequest(
            @NotBlank @Pattern(regexp = "SELECTED|REJECTED|PENDING") String status
    ) {}

    public record PlaceSuggestionResponse(
            Long id,
            Long tripId,
            String name,
            String category,
            Double latitude,
            Double longitude,
            String address,
            String osmId,
            String note,
            String suggestedByEmail,
            String suggestedByName,
            String status, // PENDING, SELECTED, REJECTED
            String decidedByEmail,
            Instant createdAt,
            Instant decidedAt,
            int votesFor,
            int votesAgainst,
            int notVotedCount,
            List<MemberSummary> notVotedMembers,
            String currentUserVote, // FOR, AGAINST, null
            String groupPreference // FAVORED, OPPOSED, TIED, NO_VOTES
    ) {}

    public record GenerateItineraryRequest(
            @Min(1) @Max(16) Integer availableHoursPerDay,
            @Size(max = 400) String preferencesNote,
            boolean confirmOverwrite
    ) {}

    public record StopUpdateInput(
            @NotNull @Min(1) @Max(30) Integer dayNumber,
            @NotNull @Min(0) @Max(100) Integer stopOrder,
            Long suggestionId,
            @NotBlank @Size(max = 160) String placeName,
            @Size(max = 60) String category,
            Double latitude,
            Double longitude,
            @Size(max = 300) String address,
            @Size(max = 100) String osmId,
            @Size(max = 500) String notes
    ) {}

    public record UpdateItineraryRequest(
            @NotNull @Size(max = 200) List<@Valid StopUpdateInput> stops
    ) {}

    public record ItineraryStopResponse(
            Long id,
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
    ) {}

    public record ItineraryResponse(
            Long id,
            Long tripId,
            int totalTripDays,
            String status, // SUGGESTED, CONFIRMED
            String generationSource,
            String summaryNote,
            Integer availableHoursPerDay,
            boolean manuallyEdited,
            Instant generatedAt,
            Instant confirmedAt,
            String confirmedByEmail,
            Instant updatedAt,
            List<ItineraryStopResponse> stops
    ) {}

    public record PlanWorkspaceResponse(
            Long tripId,
            String destination,
            String country,
            String currency,
            String startDate,
            String endDate,
            int totalDays,
            boolean isCreator,
            String currentUserEmail,
            List<MemberSummary> members,
            List<PlaceSuggestionResponse> suggestions,
            ItineraryResponse itinerary
    ) {}

    public record PendingInvitationResponse(
            Long invitationId,
            Long tripId,
            String destination,
            String country,
            String startDate,
            String endDate,
            String invitedByEmail,
            String invitedByName,
            Instant invitedAt
    ) {}
}
