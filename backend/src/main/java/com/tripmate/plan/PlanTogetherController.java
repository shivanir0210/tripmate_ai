package com.tripmate.plan;

import com.tripmate.trip.TripDtos;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
public class PlanTogetherController {
    private final PlanTogetherService service;

    public PlanTogetherController(PlanTogetherService service) {
        this.service = service;
    }

    @GetMapping("/api/plan/invitations/mine")
    public List<PlanTogetherDtos.PendingInvitationResponse> myInvitations(Authentication auth) {
        return service.myInvitations(auth.getName());
    }

    @GetMapping("/api/trips/{tripId}/plan")
    public PlanTogetherDtos.PlanWorkspaceResponse getWorkspace(Authentication auth, @PathVariable Long tripId) {
        return service.getWorkspace(auth.getName(), tripId);
    }

    @PostMapping("/api/trips/{tripId}/plan/members")
    public PlanTogetherDtos.PlanWorkspaceResponse inviteMember(
            Authentication auth,
            @PathVariable Long tripId,
            @Valid @RequestBody TripDtos.MemberRequest request
    ) {
        return service.inviteMember(auth.getName(), tripId, request.email());
    }

    @PostMapping("/api/trips/{tripId}/plan/invitations/accept")
    public PlanTogetherDtos.PlanWorkspaceResponse acceptInvitation(Authentication auth, @PathVariable Long tripId) {
        return service.acceptInvitation(auth.getName(), tripId);
    }

    @DeleteMapping("/api/trips/{tripId}/plan/members")
    public PlanTogetherDtos.PlanWorkspaceResponse removeMember(
            Authentication auth,
            @PathVariable Long tripId,
            @RequestParam String email
    ) {
        return service.removeMember(auth.getName(), tripId, email);
    }

    @PostMapping("/api/trips/{tripId}/plan/suggestions")
    @ResponseStatus(HttpStatus.CREATED)
    public PlanTogetherDtos.PlaceSuggestionResponse suggestPlace(
            Authentication auth,
            @PathVariable Long tripId,
            @Valid @RequestBody PlanTogetherDtos.SuggestPlaceRequest request
    ) {
        return service.suggestPlace(auth.getName(), tripId, request);
    }

    @PostMapping("/api/trips/{tripId}/plan/suggestions/{suggestionId}/vote")
    public PlanTogetherDtos.PlaceSuggestionResponse vote(
            Authentication auth,
            @PathVariable Long tripId,
            @PathVariable Long suggestionId,
            @Valid @RequestBody PlanTogetherDtos.VoteRequest request
    ) {
        return service.vote(auth.getName(), tripId, suggestionId, request);
    }

    @PatchMapping("/api/trips/{tripId}/plan/suggestions/{suggestionId}/decision")
    public PlanTogetherDtos.PlaceSuggestionResponse decide(
            Authentication auth,
            @PathVariable Long tripId,
            @PathVariable Long suggestionId,
            @Valid @RequestBody PlanTogetherDtos.DecisionRequest request
    ) {
        return service.updateDecision(auth.getName(), tripId, suggestionId, request);
    }

    @DeleteMapping("/api/trips/{tripId}/plan/suggestions/{suggestionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteSuggestion(
            Authentication auth,
            @PathVariable Long tripId,
            @PathVariable Long suggestionId
    ) {
        service.deleteSuggestion(auth.getName(), tripId, suggestionId);
    }

    @PostMapping("/api/trips/{tripId}/plan/itinerary/generate")
    public PlanTogetherDtos.ItineraryResponse generateItinerary(
            Authentication auth,
            @PathVariable Long tripId,
            @Valid @RequestBody(required = false) PlanTogetherDtos.GenerateItineraryRequest request
    ) {
        return service.generateItinerary(auth.getName(), tripId, request);
    }

    @PutMapping("/api/trips/{tripId}/plan/itinerary")
    public PlanTogetherDtos.ItineraryResponse updateItinerary(
            Authentication auth,
            @PathVariable Long tripId,
            @Valid @RequestBody PlanTogetherDtos.UpdateItineraryRequest request
    ) {
        return service.updateItinerary(auth.getName(), tripId, request);
    }

    @PostMapping("/api/trips/{tripId}/plan/itinerary/confirm")
    public PlanTogetherDtos.ItineraryResponse confirmItinerary(Authentication auth, @PathVariable Long tripId) {
        return service.confirmItinerary(auth.getName(), tripId);
    }
}
