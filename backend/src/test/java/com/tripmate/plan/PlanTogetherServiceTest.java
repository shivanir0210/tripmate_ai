package com.tripmate.plan;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.sun.net.httpserver.HttpServer;
import com.tripmate.routing.RouteResponse;
import com.tripmate.routing.RouteService;
import com.tripmate.trip.Trip;
import com.tripmate.trip.TripRepository;
import com.tripmate.user.AppUser;
import com.tripmate.user.UserRepository;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

class PlanTogetherServiceTest {

    private static class InMemoryPlanFixture {
        final TripRepository tripRepo = mock(TripRepository.class);
        final UserRepository userRepo = mock(UserRepository.class);
        final TripInvitationRepository invRepo = mock(TripInvitationRepository.class);
        final PlaceSuggestionRepository suggRepo = mock(PlaceSuggestionRepository.class);
        final PlaceVoteRepository voteRepo = mock(PlaceVoteRepository.class);
        final ItineraryPlanRepository planRepo = mock(ItineraryPlanRepository.class);

        final Trip trip;
        final Map<Long, PlaceSuggestion> storedSuggestions = new LinkedHashMap<>();
        final List<PlaceVote> storedVotes = new ArrayList<>();
        final List<TripInvitation> storedInvs = new ArrayList<>();
        final AtomicLong seq = new AtomicLong(10);
        ItineraryPlan storedPlan = null;

        InMemoryPlanFixture() {
            trip = new Trip("Madurai", "India", "INR",
                    LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 11),
                    new BigDecimal("15000.00"), "creator@trip.com");
            ReflectionTestUtils.setField(trip, "id", 1L);

            when(tripRepo.findById(1L)).thenReturn(Optional.of(trip));
            when(tripRepo.save(any(Trip.class))).thenReturn(trip);

            when(userRepo.findByEmail("creator@trip.com")).thenReturn(Optional.of(new AppUser("creator@trip.com", "h", "Alex")));
            when(userRepo.findByEmail("friend@trip.com")).thenReturn(Optional.of(new AppUser("friend@trip.com", "h", "Jamie")));
            when(userRepo.existsByEmail("creator@trip.com")).thenReturn(true);
            when(userRepo.existsByEmail("friend@trip.com")).thenReturn(true);

            when(invRepo.findByTripIdOrderByInvitedAtAsc(1L)).thenAnswer(i -> List.copyOf(storedInvs));
            when(invRepo.findByTripIdAndInvitedEmail(any(), any())).thenAnswer(i -> {
                String e = i.getArgument(1);
                return storedInvs.stream().filter(inv -> inv.getInvitedEmail().equalsIgnoreCase(e)).findFirst();
            });
            when(invRepo.save(any(TripInvitation.class))).thenAnswer(i -> {
                TripInvitation inv = i.getArgument(0);
                if (inv.getId() == null) {
                    ReflectionTestUtils.setField(inv, "id", seq.incrementAndGet());
                    storedInvs.add(inv);
                }
                return inv;
            });

            when(suggRepo.findByTripIdOrderByCreatedAtAsc(1L)).thenAnswer(i -> List.copyOf(storedSuggestions.values()));
            when(suggRepo.findByTripIdAndStatusOrderByCreatedAtAsc(1L, "SELECTED")).thenAnswer(i ->
                    storedSuggestions.values().stream().filter(s -> "SELECTED".equals(s.getStatus())).toList());
            when(suggRepo.findByIdAndTripId(any(), any())).thenAnswer(i -> {
                Long id = i.getArgument(0);
                return Optional.ofNullable(storedSuggestions.get(id));
            });
            when(suggRepo.saveAndFlush(any(PlaceSuggestion.class))).thenAnswer(i -> {
                PlaceSuggestion s = i.getArgument(0);
                if (s.getId() == null) ReflectionTestUtils.setField(s, "id", seq.incrementAndGet());
                storedSuggestions.put(s.getId(), s);
                return s;
            });
            when(suggRepo.save(any(PlaceSuggestion.class))).thenAnswer(i -> {
                PlaceSuggestion s = i.getArgument(0);
                storedSuggestions.put(s.getId(), s);
                return s;
            });

            when(voteRepo.findBySuggestionIdAndVoterEmail(any(), any())).thenAnswer(i -> {
                Long sid = i.getArgument(0);
                String email = i.getArgument(1);
                return storedVotes.stream()
                        .filter(v -> v.getSuggestion().getId().equals(sid) && v.getVoterEmail().equalsIgnoreCase(email))
                        .findFirst();
            });
            when(voteRepo.findBySuggestionIdIn(anyCollection())).thenAnswer(i -> {
                var ids = (java.util.Collection<?>) i.getArgument(0);
                return storedVotes.stream().filter(v -> ids.contains(v.getSuggestion().getId())).toList();
            });
            when(voteRepo.save(any(PlaceVote.class))).thenAnswer(i -> i.getArgument(0));
            when(voteRepo.saveAndFlush(any(PlaceVote.class))).thenAnswer(i -> {
                PlaceVote v = i.getArgument(0);
                if (v.getId() == null) {
                    ReflectionTestUtils.setField(v, "id", seq.incrementAndGet());
                    storedVotes.add(v);
                }
                return v;
            });

            when(planRepo.findByTripId(1L)).thenAnswer(i -> Optional.ofNullable(storedPlan));
            when(planRepo.save(any(ItineraryPlan.class))).thenAnswer(i -> {
                ItineraryPlan p = i.getArgument(0);
                if (p.getId() == null) ReflectionTestUtils.setField(p, "id", seq.incrementAndGet());
                storedPlan = p;
                return p;
            });
        }
    }

    @Test
    void enforcesMembershipInvitesSuggestionsDuplicateBlockingAndVoteUpdates() {
        InMemoryPlanFixture fx = new InMemoryPlanFixture();
        RouteService routeService = mock(RouteService.class);
        PlanTogetherService service = new PlanTogetherService(
                fx.tripRepo, fx.userRepo, fx.invRepo, fx.suggRepo, fx.voteRepo, fx.planRepo,
                new ItineraryPlannerService(routeService)
        );

        // Non-member cannot read workspace
        ResponseStatusException nonMemberGet = assertThrows(
                ResponseStatusException.class,
                () -> service.getWorkspace("outsider@trip.com", 1L)
        );
        assertEquals(HttpStatus.FORBIDDEN, nonMemberGet.getStatusCode());

        // Creator invites friend -> status starts INVITED
        PlanTogetherDtos.PlanWorkspaceResponse afterInvite = service.inviteMember("creator@trip.com", 1L, "friend@trip.com");
        assertEquals(2, afterInvite.members().size());
        assertEquals("CREATOR", afterInvite.members().get(0).participationStatus());
        assertEquals("INVITED", afterInvite.members().get(1).participationStatus());

        // Non-creator member cannot invite another user
        ResponseStatusException memberInviteErr = assertThrows(
                ResponseStatusException.class,
                () -> service.inviteMember("friend@trip.com", 1L, "third@trip.com")
        );
        assertEquals(HttpStatus.FORBIDDEN, memberInviteErr.getStatusCode());

        // Friend suggests place (also auto-marks friend JOINED)
        PlanTogetherDtos.PlaceSuggestionResponse s1 = service.suggestPlace(
                "friend@trip.com", 1L,
                new PlanTogetherDtos.SuggestPlaceRequest(
                        "Meenakshi Amman Temple", "place_of_worship",
                        9.9195, 78.1193, "Madurai Main", "node/111", "Must visit at sunset"
                )
        );
        assertEquals("Jamie", s1.suggestedByName());
        assertEquals("PENDING", s1.status());

        // Duplicate suggestion by osmId or name -> 409 Conflict
        ResponseStatusException dupErr = assertThrows(
                ResponseStatusException.class,
                () -> service.suggestPlace(
                        "creator@trip.com", 1L,
                        new PlanTogetherDtos.SuggestPlaceRequest(
                                "Meenakshi Amman Temple!", "place_of_worship",
                                9.9195, 78.1193, "Madurai", "node/111", "Same spot"
                        )
                )
        );
        assertEquals(HttpStatus.CONFLICT, dupErr.getStatusCode());

        // Outsider cannot suggest or vote
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class, () ->
                service.vote("outsider@trip.com", 1L, s1.id(), new PlanTogetherDtos.VoteRequest("FOR"))
        ).getStatusCode());

        // Member votes FOR, then changes vote to AGAINST -> only 1 vote counted, totals stay consistent
        PlanTogetherDtos.PlaceSuggestionResponse v1 = service.vote(
                "creator@trip.com", 1L, s1.id(), new PlanTogetherDtos.VoteRequest("FOR"));
        assertEquals(1, v1.votesFor());
        assertEquals(0, v1.votesAgainst());
        assertEquals(1, v1.notVotedCount());
        assertEquals("FAVORED", v1.groupPreference());

        PlanTogetherDtos.PlaceSuggestionResponse v2 = service.vote(
                "creator@trip.com", 1L, s1.id(), new PlanTogetherDtos.VoteRequest("AGAINST"));
        assertEquals(0, v2.votesFor());
        assertEquals(1, v2.votesAgainst());
        assertEquals(1, v2.notVotedCount());
        assertEquals("OPPOSED", v2.groupPreference());
        assertEquals(1, fx.storedVotes.size());
    }

    @Test
    void generatesItineraryHandlesAiAndRouteFailureSafelySupportsManualEditAndProtection() throws IOException {
        InMemoryPlanFixture fx = new InMemoryPlanFixture();
        // RouteService fails transiently
        RouteService failingRouteService = mock(RouteService.class);
        when(failingRouteService.planRoute(any())).thenThrow(new ResponseStatusException(HttpStatus.BAD_GATEWAY, "OSRM down"));

        // Mock AI endpoint returning invalid JSON/outage to verify safe fallback
        HttpServer aiServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        aiServer.createContext("/v1/chat/completions", exchange -> {
            byte[] bad = "{\"choices\":[{\"message\":{\"content\":\"not valid json\"}}]}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bad.length);
            exchange.getResponseBody().write(bad);
            exchange.close();
        });
        aiServer.start();

        try {
            String aiUrl = "http://127.0.0.1:" + aiServer.getAddress().getPort() + "/v1";
            ItineraryPlannerService planner = new ItineraryPlannerService(
                    failingRouteService, RestClient.builder(), "test-key", aiUrl, "gpt-4o-mini"
            );
            PlanTogetherService service = new PlanTogetherService(
                    fx.tripRepo, fx.userRepo, fx.invRepo, fx.suggRepo, fx.voteRepo, fx.planRepo, planner
            );

            service.inviteMember("creator@trip.com", 1L, "friend@trip.com");

            // Suggest 3 places, mark 2 SELECTED and 1 REJECTED
            var p1 = service.suggestPlace("creator@trip.com", 1L,
                    new PlanTogetherDtos.SuggestPlaceRequest("Thirumalai Nayak Palace", "palace", 9.915, 78.123, null, "node/1", null));
            var p2 = service.suggestPlace("friend@trip.com", 1L,
                    new PlanTogetherDtos.SuggestPlaceRequest("Gandhi Museum", "museum", 9.930, 78.138, null, "node/2", null));
            var p3 = service.suggestPlace("friend@trip.com", 1L,
                    new PlanTogetherDtos.SuggestPlaceRequest("Excluded Spot", "park", 9.940, 78.140, null, "node/3", null));

            service.updateDecision("creator@trip.com", 1L, p1.id(), new PlanTogetherDtos.DecisionRequest("SELECTED"));
            service.updateDecision("creator@trip.com", 1L, p2.id(), new PlanTogetherDtos.DecisionRequest("SELECTED"));
            service.updateDecision("creator@trip.com", 1L, p3.id(), new PlanTogetherDtos.DecisionRequest("REJECTED"));

            // Generate itinerary -> AI invalid & OSRM down should fallback cleanly without inventing durations!
            PlanTogetherDtos.ItineraryResponse generated = service.generateItinerary(
                    "creator@trip.com", 1L, new PlanTogetherDtos.GenerateItineraryRequest(4, "Cultural stops", false));
            assertEquals("SUGGESTED", generated.status());
            assertEquals(2, generated.stops().size());
            assertTrue(generated.stops().stream().noneMatch(st -> st.placeName().equals("Excluded Spot")));
            assertTrue(generated.summaryNote().contains("Opening hours are not included"));
            assertTrue(generated.summaryNote().contains("Driving durations could not be fetched")
                    || generated.summaryNote().contains("Road travel durations are not available"));
            assertTrue(generated.stops().stream().allMatch(st -> st.travelDurationFromPrevText() == null));

            // Manual reorder + move to single Day 1 using real OSRM success
            RouteService workingRoute = mock(RouteService.class);
            when(workingRoute.planRoute(any())).thenReturn(new RouteResponse(
                    new RouteResponse.RouteSummary(2500, 2.5, 480, "8 minutes", null),
                    List.of(new RouteResponse.RouteLeg("Gandhi Museum", "Thirumalai Nayak Palace", 2500, 2.5, 480, "8 minutes"))
            ));
            PlanTogetherService serviceWithRoute = new PlanTogetherService(
                    fx.tripRepo, fx.userRepo, fx.invRepo, fx.suggRepo, fx.voteRepo, fx.planRepo,
                    new ItineraryPlannerService(workingRoute)
            );

            PlanTogetherDtos.ItineraryResponse edited = serviceWithRoute.updateItinerary("friend@trip.com", 1L,
                    new PlanTogetherDtos.UpdateItineraryRequest(List.of(
                            new PlanTogetherDtos.StopUpdateInput(1, 0, p2.id(), p2.name(), p2.category(), p2.latitude(), p2.longitude(), null, p2.osmId(), "Morning visit"),
                            new PlanTogetherDtos.StopUpdateInput(1, 1, p1.id(), p1.name(), p1.category(), p1.latitude(), p1.longitude(), null, p1.osmId(), "Afternoon")
                    )));
            assertTrue(edited.manuallyEdited());
            assertEquals("Gandhi Museum", edited.stops().get(0).placeName());
            assertEquals("8 minutes", edited.stops().get(1).travelDurationFromPrevText());
            assertEquals("OSRM_DRIVING", edited.stops().get(1).distanceSource());

            // Confirm itinerary
            PlanTogetherDtos.ItineraryResponse confirmed = serviceWithRoute.confirmItinerary("creator@trip.com", 1L);
            assertEquals("CONFIRMED", confirmed.status());
            assertEquals("creator@trip.com", confirmed.confirmedByEmail());

            // Regeneration without confirmOverwrite must NOT silently overwrite manual/confirmed edits
            ResponseStatusException conflict = assertThrows(ResponseStatusException.class, () ->
                    serviceWithRoute.generateItinerary("creator@trip.com", 1L, new PlanTogetherDtos.GenerateItineraryRequest(6, null, false)));
            assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());

            // Explicit confirmOverwrite=true regenerates
            PlanTogetherDtos.ItineraryResponse regenerated = serviceWithRoute.generateItinerary(
                    "creator@trip.com", 1L, new PlanTogetherDtos.GenerateItineraryRequest(6, null, true));
            assertEquals("SUGGESTED", regenerated.status());
            assertNull(regenerated.confirmedByEmail());
        } finally {
            aiServer.stop(0);
        }
    }
}
