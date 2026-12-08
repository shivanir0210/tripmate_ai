package com.tripmate.plan;

import com.tripmate.trip.Trip;
import com.tripmate.trip.TripRepository;
import com.tripmate.user.AppUser;
import com.tripmate.user.UserRepository;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PlanTogetherService {
    private final TripRepository trips;
    private final UserRepository users;
    private final TripInvitationRepository invitations;
    private final PlaceSuggestionRepository suggestions;
    private final PlaceVoteRepository votes;
    private final ItineraryPlanRepository itineraryPlans;
    private final ItineraryPlannerService plannerService;

    public PlanTogetherService(
            TripRepository trips,
            UserRepository users,
            TripInvitationRepository invitations,
            PlaceSuggestionRepository suggestions,
            PlaceVoteRepository votes,
            ItineraryPlanRepository itineraryPlans,
            ItineraryPlannerService plannerService
    ) {
        this.trips = trips;
        this.users = users;
        this.invitations = invitations;
        this.suggestions = suggestions;
        this.votes = votes;
        this.itineraryPlans = itineraryPlans;
        this.plannerService = plannerService;
    }

    @Transactional
    public PlanTogetherDtos.PlanWorkspaceResponse getWorkspace(String callerEmail, Long tripId) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);
        return buildWorkspaceResponse(trip, email);
    }

    @Transactional(readOnly = true)
    public List<PlanTogetherDtos.PendingInvitationResponse> myInvitations(String callerEmail) {
        String email = normalizeEmail(callerEmail);
        return invitations.findByInvitedEmailAndStatusOrderByInvitedAtDesc(email, "INVITED").stream()
                .map(inv -> {
                    Trip t = inv.getTrip();
                    return new PlanTogetherDtos.PendingInvitationResponse(
                            inv.getId(),
                            t.getId(),
                            t.getDestination(),
                            t.getCountry(),
                            t.getStartDate() != null ? t.getStartDate().toString() : null,
                            t.getEndDate() != null ? t.getEndDate().toString() : null,
                            inv.getInvitedByEmail(),
                            resolveDisplayName(inv.getInvitedByEmail()),
                            inv.getInvitedAt()
                    );
                })
                .toList();
    }

    @Transactional
    public PlanTogetherDtos.PlanWorkspaceResponse inviteMember(String callerEmail, Long tripId, String rawInviteeEmail) {
        String actor = normalizeEmail(callerEmail);
        Trip trip = requireCreator(actor, tripId);
        String invitee = normalizeEmail(rawInviteeEmail);

        if (invitee.equals(trip.getOwnerEmail().toLowerCase(Locale.ROOT))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The trip creator is already a member of this trip.");
        }

        trip.addMember(invitee);
        trips.save(trip);

        Optional<TripInvitation> existing = invitations.findByTripIdAndInvitedEmail(tripId, invitee);
        if (existing.isEmpty()) {
            invitations.save(new TripInvitation(trip, invitee, actor, "INVITED"));
        }

        return buildWorkspaceResponse(trip, actor);
    }

    @Transactional
    public PlanTogetherDtos.PlanWorkspaceResponse acceptInvitation(String callerEmail, Long tripId) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        TripInvitation inv = invitations.findByTripIdAndInvitedEmail(tripId, email)
                .orElseGet(() -> new TripInvitation(trip, email, trip.getOwnerEmail(), "JOINED"));
        inv.markJoined();
        invitations.save(inv);
        return buildWorkspaceResponse(trip, email);
    }

    @Transactional
    public PlanTogetherDtos.PlanWorkspaceResponse removeMember(String callerEmail, Long tripId, String targetEmail) {
        String actor = normalizeEmail(callerEmail);
        Trip trip = requireCreator(actor, tripId);
        String victim = normalizeEmail(targetEmail);

        if (victim.equals(trip.getOwnerEmail().toLowerCase(Locale.ROOT))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The trip creator cannot be removed.");
        }
        if (!trip.getMembers().contains(victim)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Member is not part of this trip.");
        }

        trip.getMembers().remove(victim);
        trips.save(trip);
        invitations.deleteByTripIdAndInvitedEmail(tripId, victim);

        List<Long> suggestionIds = suggestions.findByTripIdOrderByCreatedAtAsc(tripId).stream()
                .map(PlaceSuggestion::getId)
                .toList();
        if (!suggestionIds.isEmpty()) {
            votes.deleteBySuggestionIdInAndVoterEmail(suggestionIds, victim);
        }

        return buildWorkspaceResponse(trip, actor);
    }

    @Transactional
    public PlanTogetherDtos.PlaceSuggestionResponse suggestPlace(
            String callerEmail,
            Long tripId,
            PlanTogetherDtos.SuggestPlaceRequest request
    ) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);

        validateCoordinates(request.latitude(), request.longitude());

        String normalizedKey = buildSuggestionNormalizedKey(request.name(), request.osmId());
        String cleanNameKey = normalizePlaceName(request.name());
        List<PlaceSuggestion> existingList = suggestions.findByTripIdOrderByCreatedAtAsc(tripId);

        for (PlaceSuggestion existing : existingList) {
            boolean keyMatch = existing.getNormalizedKey().equals(normalizedKey);
            boolean nameMatch = normalizePlaceName(existing.getName()).equals(cleanNameKey);
            if (keyMatch || nameMatch) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "This place has already been suggested for this trip."
                );
            }
        }

        PlaceSuggestion created = new PlaceSuggestion(
                trip,
                request.name(),
                request.category(),
                request.latitude(),
                request.longitude(),
                request.address(),
                request.osmId(),
                normalizedKey,
                request.note(),
                email
        );

        try {
            created = suggestions.saveAndFlush(created);
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "This place has already been suggested for this trip.",
                    ex
            );
        }

        List<PlanTogetherDtos.MemberSummary> memberList = buildMemberSummaries(trip);
        return toSuggestionResponse(created, List.of(), memberList, email);
    }

    @Transactional
    public PlanTogetherDtos.PlaceSuggestionResponse vote(
            String callerEmail,
            Long tripId,
            Long suggestionId,
            PlanTogetherDtos.VoteRequest request
    ) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);

        PlaceSuggestion suggestion = suggestions.findByIdAndTripId(suggestionId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Suggested place not found."));

        String voteType = request.vote().trim().toUpperCase(Locale.ROOT);
        Optional<PlaceVote> existingVote = votes.findBySuggestionIdAndVoterEmail(suggestionId, email);
        if (existingVote.isPresent()) {
            PlaceVote voteEntity = existingVote.get();
            voteEntity.setVoteType(voteType);
            votes.save(voteEntity);
        } else {
            try {
                votes.saveAndFlush(new PlaceVote(suggestion, email, voteType));
            } catch (DataIntegrityViolationException concurrentRace) {
                PlaceVote raced = votes.findBySuggestionIdAndVoterEmail(suggestionId, email)
                        .orElseThrow(() -> concurrentRace);
                raced.setVoteType(voteType);
                votes.save(raced);
            }
        }

        List<PlaceVote> allVotes = votes.findBySuggestionIdIn(List.of(suggestionId));
        List<PlanTogetherDtos.MemberSummary> memberList = buildMemberSummaries(trip);
        return toSuggestionResponse(suggestion, allVotes, memberList, email);
    }

    @Transactional
    public PlanTogetherDtos.PlaceSuggestionResponse updateDecision(
            String callerEmail,
            Long tripId,
            Long suggestionId,
            PlanTogetherDtos.DecisionRequest request
    ) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);

        PlaceSuggestion suggestion = suggestions.findByIdAndTripId(suggestionId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Suggested place not found."));

        String status = request.status().trim().toUpperCase(Locale.ROOT);
        suggestion.setDecision(status, email);
        suggestions.save(suggestion);

        List<PlaceVote> allVotes = votes.findBySuggestionIdIn(List.of(suggestionId));
        List<PlanTogetherDtos.MemberSummary> memberList = buildMemberSummaries(trip);
        return toSuggestionResponse(suggestion, allVotes, memberList, email);
    }

    @Transactional
    public void deleteSuggestion(String callerEmail, Long tripId, Long suggestionId) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        PlaceSuggestion suggestion = suggestions.findByIdAndTripId(suggestionId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Suggested place not found."));

        boolean isCreator = trip.getOwnerEmail().equalsIgnoreCase(email);
        boolean isAuthor = suggestion.getSuggestedByEmail().equalsIgnoreCase(email);
        if (!isCreator && !isAuthor) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the trip creator or the suggester can remove this suggestion.");
        }
        votes.deleteBySuggestionId(suggestionId);
        suggestions.delete(suggestion);
    }

    @Transactional
    public PlanTogetherDtos.ItineraryResponse generateItinerary(
            String callerEmail,
            Long tripId,
            PlanTogetherDtos.GenerateItineraryRequest request
    ) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);

        List<PlaceSuggestion> selectedPlaces = suggestions.findByTripIdAndStatusOrderByCreatedAtAsc(tripId, "SELECTED");
        if (selectedPlaces.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Mark at least one suggested place as Selected before generating an itinerary."
            );
        }

        ItineraryPlan plan = itineraryPlans.findByTripId(tripId).orElseGet(() -> new ItineraryPlan(trip));
        boolean overwriteRequested = request != null && request.confirmOverwrite();
        if (plan.getId() != null && (plan.isManuallyEdited() || "CONFIRMED".equals(plan.getStatus())) && !overwriteRequested) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "This itinerary has manual edits or group confirmation. Confirm regeneration to replace it."
            );
        }

        Integer hoursPerDay = request != null ? request.availableHoursPerDay() : null;
        String prefsNote = request != null ? request.preferencesNote() : null;

        ItineraryPlannerService.GeneratedPlanResult generated = plannerService.generateSchedule(
                trip,
                selectedPlaces,
                hoursPerDay,
                prefsNote
        );

        plan.applyGeneratedSchedule(generated.generationSource(), generated.summaryNote(), hoursPerDay, generated.stops());
        plan = itineraryPlans.save(plan);
        return toItineraryResponse(plan, trip);
    }

    @Transactional
    public PlanTogetherDtos.ItineraryResponse updateItinerary(
            String callerEmail,
            Long tripId,
            PlanTogetherDtos.UpdateItineraryRequest request
    ) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);

        if (request == null || request.stops() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Itinerary stops payload is required.");
        }
        for (PlanTogetherDtos.StopUpdateInput input : request.stops()) {
            validateCoordinates(input.latitude(), input.longitude());
        }

        ItineraryPlan plan = itineraryPlans.findByTripId(tripId).orElseGet(() -> {
            ItineraryPlan fresh = new ItineraryPlan(trip);
            fresh.applyGeneratedSchedule("MANUAL", "Custom group itinerary.", null, List.of());
            return fresh;
        });

        List<ItineraryStop> updatedStops = plannerService.buildStopsFromManualEdit(request.stops());
        plan.replaceStopsFromManualEdit(updatedStops);
        plan = itineraryPlans.save(plan);
        return toItineraryResponse(plan, trip);
    }

    @Transactional
    public PlanTogetherDtos.ItineraryResponse confirmItinerary(String callerEmail, Long tripId) {
        String email = normalizeEmail(callerEmail);
        Trip trip = requireMember(email, tripId);
        markMemberJoinedIfInvited(trip, email);

        ItineraryPlan plan = itineraryPlans.findByTripId(tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Generate or create an itinerary before confirming it."));
        if (plan.getStops().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Add at least one stop before confirming the itinerary.");
        }
        plan.confirm(email);
        plan = itineraryPlans.save(plan);
        return toItineraryResponse(plan, trip);
    }

    private Trip requireMember(String email, Long tripId) {
        Trip trip = trips.findById(tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trip not found."));
        String normalizedOwner = trip.getOwnerEmail() != null ? trip.getOwnerEmail().toLowerCase(Locale.ROOT) : "";
        boolean isMember = normalizedOwner.equals(email) || trip.getMembers().stream().anyMatch(m -> m.equalsIgnoreCase(email));
        if (!isMember) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You do not have permission to access this trip.");
        }
        return trip;
    }

    private Trip requireCreator(String email, Long tripId) {
        Trip trip = trips.findById(tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trip not found."));
        if (trip.getOwnerEmail() == null || !trip.getOwnerEmail().equalsIgnoreCase(email)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the trip creator can manage trip membership.");
        }
        return trip;
    }

    private void markMemberJoinedIfInvited(Trip trip, String email) {
        if (trip.getOwnerEmail().equalsIgnoreCase(email)) return;
        invitations.findByTripIdAndInvitedEmail(trip.getId(), email).ifPresent(inv -> {
            if (!"JOINED".equals(inv.getStatus())) {
                inv.markJoined();
                invitations.save(inv);
            }
        });
    }

    private PlanTogetherDtos.PlanWorkspaceResponse buildWorkspaceResponse(Trip trip, String viewerEmail) {
        List<PlanTogetherDtos.MemberSummary> memberSummaries = buildMemberSummaries(trip);
        List<PlaceSuggestion> suggestionList = suggestions.findByTripIdOrderByCreatedAtAsc(trip.getId());
        List<Long> suggestionIds = suggestionList.stream().map(PlaceSuggestion::getId).toList();

        Map<Long, List<PlaceVote>> votesBySuggestion = new HashMap<>();
        if (!suggestionIds.isEmpty()) {
            for (PlaceVote v : votes.findBySuggestionIdIn(suggestionIds)) {
                votesBySuggestion.computeIfAbsent(v.getSuggestion().getId(), k -> new ArrayList<>()).add(v);
            }
        }

        List<PlanTogetherDtos.PlaceSuggestionResponse> suggestionResponses = suggestionList.stream()
                .map(s -> toSuggestionResponse(
                        s,
                        votesBySuggestion.getOrDefault(s.getId(), List.of()),
                        memberSummaries,
                        viewerEmail
                ))
                .toList();

        PlanTogetherDtos.ItineraryResponse itineraryResponse = itineraryPlans.findByTripId(trip.getId())
                .map(plan -> toItineraryResponse(plan, trip))
                .orElse(null);

        return new PlanTogetherDtos.PlanWorkspaceResponse(
                trip.getId(),
                trip.getDestination(),
                trip.getCountry(),
                trip.getCurrency(),
                trip.getStartDate() != null ? trip.getStartDate().toString() : null,
                trip.getEndDate() != null ? trip.getEndDate().toString() : null,
                plannerService.calculateTripDays(trip),
                trip.getOwnerEmail().equalsIgnoreCase(viewerEmail),
                viewerEmail,
                memberSummaries,
                suggestionResponses,
                itineraryResponse
        );
    }

    private List<PlanTogetherDtos.MemberSummary> buildMemberSummaries(Trip trip) {
        Map<String, TripInvitation> inviteMap = new LinkedHashMap<>();
        for (TripInvitation inv : invitations.findByTripIdOrderByInvitedAtAsc(trip.getId())) {
            inviteMap.put(inv.getInvitedEmail().toLowerCase(Locale.ROOT), inv);
        }

        List<PlanTogetherDtos.MemberSummary> out = new ArrayList<>();
        String owner = trip.getOwnerEmail().toLowerCase(Locale.ROOT);
        out.add(toMemberSummary(owner, "CREATOR", "CREATOR", null));

        for (String member : trip.getMembers()) {
            String normalized = member.toLowerCase(Locale.ROOT);
            if (normalized.equals(owner)) continue;
            TripInvitation inv = inviteMap.get(normalized);
            String status = inv != null ? inv.getStatus() : (users.existsByEmail(normalized) ? "JOINED" : "INVITED");
            out.add(toMemberSummary(normalized, "MEMBER", status, inv));
        }
        return out;
    }

    private PlanTogetherDtos.MemberSummary toMemberSummary(String email, String role, String participationStatus, TripInvitation inv) {
        Optional<AppUser> userOpt = users.findByEmail(email);
        String displayName = userOpt.map(AppUser::getDisplayName).orElse(email);
        return new PlanTogetherDtos.MemberSummary(
                email,
                displayName,
                role,
                participationStatus,
                userOpt.isPresent(),
                inv != null ? inv.getInvitedAt() : null,
                inv != null ? inv.getJoinedAt() : null
        );
    }

    private String resolveDisplayName(String email) {
        return users.findByEmail(email.toLowerCase(Locale.ROOT)).map(AppUser::getDisplayName).orElse(email);
    }

    private PlanTogetherDtos.PlaceSuggestionResponse toSuggestionResponse(
            PlaceSuggestion s,
            List<PlaceVote> suggestionVotes,
            List<PlanTogetherDtos.MemberSummary> members,
            String viewerEmail
    ) {
        int votesFor = 0;
        int votesAgainst = 0;
        String currentUserVote = null;
        Set<String> votedEmails = new java.util.HashSet<>();

        for (PlaceVote v : suggestionVotes) {
            String voter = v.getVoterEmail().toLowerCase(Locale.ROOT);
            votedEmails.add(voter);
            if ("FOR".equals(v.getVoteType())) votesFor++;
            else if ("AGAINST".equals(v.getVoteType())) votesAgainst++;
            if (voter.equals(viewerEmail)) currentUserVote = v.getVoteType();
        }

        List<PlanTogetherDtos.MemberSummary> notVoted = members.stream()
                .filter(m -> !votedEmails.contains(m.email().toLowerCase(Locale.ROOT)))
                .toList();

        String groupPreference;
        if (votesFor == 0 && votesAgainst == 0) groupPreference = "NO_VOTES";
        else if (votesFor > votesAgainst) groupPreference = "FAVORED";
        else if (votesAgainst > votesFor) groupPreference = "OPPOSED";
        else groupPreference = "TIED";

        return new PlanTogetherDtos.PlaceSuggestionResponse(
                s.getId(),
                s.getTrip().getId(),
                s.getName(),
                s.getCategory(),
                s.getLatitude(),
                s.getLongitude(),
                s.getAddress(),
                s.getOsmId(),
                s.getNote(),
                s.getSuggestedByEmail(),
                resolveDisplayName(s.getSuggestedByEmail()),
                s.getStatus(),
                s.getDecidedByEmail(),
                s.getCreatedAt(),
                s.getDecidedAt(),
                votesFor,
                votesAgainst,
                notVoted.size(),
                notVoted,
                currentUserVote,
                groupPreference
        );
    }

    private PlanTogetherDtos.ItineraryResponse toItineraryResponse(ItineraryPlan plan, Trip trip) {
        List<PlanTogetherDtos.ItineraryStopResponse> stopResponses = plan.getStops().stream()
                .map(st -> new PlanTogetherDtos.ItineraryStopResponse(
                        st.getId(),
                        st.getDayNumber(),
                        st.getStopOrder(),
                        st.getSuggestionId(),
                        st.getPlaceName(),
                        st.getCategory(),
                        st.getLatitude(),
                        st.getLongitude(),
                        st.getAddress(),
                        st.getOsmId(),
                        st.getNotes(),
                        st.getTravelDistanceFromPrevKm(),
                        st.getTravelDurationFromPrevText(),
                        st.getDistanceSource()
                ))
                .toList();

        return new PlanTogetherDtos.ItineraryResponse(
                plan.getId(),
                trip.getId(),
                plannerService.calculateTripDays(trip),
                plan.getStatus(),
                plan.getGenerationSource(),
                plan.getSummaryNote(),
                plan.getAvailableHoursPerDay(),
                plan.isManuallyEdited(),
                plan.getGeneratedAt(),
                plan.getConfirmedAt(),
                plan.getConfirmedByEmail(),
                plan.getUpdatedAt(),
                stopResponses
        );
    }

    private void validateCoordinates(Double latitude, Double longitude) {
        if (latitude == null && longitude == null) return;
        if (latitude == null || longitude == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Latitude and longitude must both be provided together.");
        }
        if (!Double.isFinite(latitude) || latitude < -90 || latitude > 90
                || !Double.isFinite(longitude) || longitude < -180 || longitude > 180) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Place coordinates are invalid.");
        }
    }

    private String normalizeEmail(String email) {
        if (email == null || email.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Email is required.");
        }
        return email.trim().toLowerCase(Locale.ROOT);
    }

    private String buildSuggestionNormalizedKey(String name, String osmId) {
        if (osmId != null && !osmId.isBlank()) {
            return "osm:" + osmId.trim().toLowerCase(Locale.ROOT);
        }
        return "name:" + normalizePlaceName(name);
    }

    private String normalizePlaceName(String name) {
        return name == null ? "" : name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }
}
