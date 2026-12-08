package com.tripmate.expense;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.tripmate.currency.ExchangeRateService;
import com.tripmate.trip.Trip;
import com.tripmate.trip.TripRepository;
import com.tripmate.trip.TripService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

class ExpenseCrudAndAuthTest {
    private TripRepository tripRepo;
    private ExpenseRepository expenseRepo;
    private TripSettlementRepository settlementRepo;
    private ExpenseService service;
    private Trip sharedTrip;

    @BeforeEach
    void setUp() {
        tripRepo = mock(TripRepository.class);
        expenseRepo = mock(ExpenseRepository.class);
        settlementRepo = mock(TripSettlementRepository.class);
        TripService tripService = new TripService(tripRepo);
        ExchangeRateService rateService = new ExchangeRateService(RestClient.builder(), "http://127.0.0.1:1/latest", "");
        service = new ExpenseService(expenseRepo, settlementRepo, tripService, rateService, null);

        sharedTrip = new Trip(
                "Madurai", "India", "INR",
                LocalDate.of(2026, 12, 20), LocalDate.of(2026, 12, 22),
                new BigDecimal("25000.00"), "creator@trip.com"
        );
        sharedTrip.addMember("friend@trip.com");
        ReflectionTestUtils.setField(sharedTrip, "id", 10L);

        when(tripRepo.findByIdAndMembersContaining(10L, "creator@trip.com")).thenReturn(Optional.of(sharedTrip));
        when(tripRepo.findByIdAndMembersContaining(10L, "friend@trip.com")).thenReturn(Optional.of(sharedTrip));
        when(tripRepo.findById(10L)).thenReturn(Optional.of(sharedTrip));
        when(tripRepo.findById(999L)).thenReturn(Optional.empty());
    }

    @Test
    void enforcesMembership403AndMissingTrip404() {
        ResponseStatusException nonMember = assertThrows(ResponseStatusException.class,
                () -> service.list("outsider@trip.com", 10L));
        assertEquals(HttpStatus.FORBIDDEN, nonMember.getStatusCode());

        ResponseStatusException missingTrip = assertThrows(ResponseStatusException.class,
                () -> service.list("creator@trip.com", 999L));
        assertEquals(HttpStatus.NOT_FOUND, missingTrip.getStatusCode());

        ResponseStatusException nonMemberCreate = assertThrows(ResponseStatusException.class,
                () -> service.create("outsider@trip.com", 10L, new ExpenseDtos.ExpenseRequest(
                        "Sneaky", "Other", null, new BigDecimal("100.00"), "INR",
                        "creator@trip.com", "EQUAL", List.of("creator@trip.com"), null, null
                )));
        assertEquals(HttpStatus.FORBIDDEN, nonMemberCreate.getStatusCode());
    }

    @Test
    void rejectsUntrustedNonMemberPayerAndParticipants() {
        ResponseStatusException badPayer = assertThrows(ResponseStatusException.class,
                () -> service.create("creator@trip.com", 10L, new ExpenseDtos.ExpenseRequest(
                        "Lunch", "Food & drink", null, new BigDecimal("500.00"), "INR",
                        "stranger@evil.com", "EQUAL", List.of("creator@trip.com", "friend@trip.com"), null, null
                )));
        assertEquals(HttpStatus.BAD_REQUEST, badPayer.getStatusCode());

        ResponseStatusException badParticipant = assertThrows(ResponseStatusException.class,
                () -> service.create("creator@trip.com", 10L, new ExpenseDtos.ExpenseRequest(
                        "Lunch", "Food & drink", null, new BigDecimal("500.00"), "INR",
                        "creator@trip.com", "EQUAL", List.of("creator@trip.com", "stranger@evil.com"), null, null
                )));
        assertEquals(HttpStatus.BAD_REQUEST, badParticipant.getStatusCode());
    }

    @Test
    void supportsCrudIdempotentCreateAndBalancesAcrossMembers() {
        when(expenseRepo.save(any(Expense.class))).thenAnswer(inv -> {
            Expense e = inv.getArgument(0);
            if (e.getId() == null) ReflectionTestUtils.setField(e, "id", 55L);
            return e;
        });

        LocalDate date = LocalDate.of(2026, 12, 20);
        ExpenseDtos.ExpenseRequest req = new ExpenseDtos.ExpenseRequest(
                "Temple Dinner", "Food & drink", null, new BigDecimal("900.00"), "INR",
                "friend@trip.com", "EQUAL", List.of("creator@trip.com", "friend@trip.com"),
                null, null, date, "req-uuid-1"
        );
        ExpenseDtos.ExpenseResponse created = service.create("friend@trip.com", 10L, req);
        assertEquals(55L, created.id());
        assertEquals("friend@trip.com", created.paidBy());
        assertEquals(date, created.expenseDate());
        assertEquals(new BigDecimal("450.00"), created.sharesInr().get("creator@trip.com"));
        assertEquals(new BigDecimal("450.00"), created.sharesInr().get("friend@trip.com"));

        // Retry with same clientRequestId must return existing row without saving a duplicate
        Expense existingEntity = new Expense(
                sharedTrip, "Temple Dinner", "Food & drink",
                created.originalAmount(), "INR", created.exchangeRate(), created.convertedInrAmount(),
                created.rateTimestamp(), created.sharesInr(), "friend@trip.com", "EQUAL",
                date, "req-uuid-1", "friend@trip.com"
        );
        ReflectionTestUtils.setField(existingEntity, "id", 55L);
        when(expenseRepo.findByTripIdAndClientRequestId(10L, "req-uuid-1")).thenReturn(Optional.of(existingEntity));

        ExpenseDtos.ExpenseResponse retried = service.create("friend@trip.com", 10L, req);
        assertEquals(55L, retried.id());
        verify(expenseRepo, times(1)).save(any(Expense.class));

        // Update by another trip member (creator)
        when(expenseRepo.findByIdAndTripId(55L, 10L)).thenReturn(Optional.of(existingEntity));
        when(expenseRepo.save(existingEntity)).thenReturn(existingEntity);
        ExpenseDtos.ExpenseResponse updated = service.update("creator@trip.com", 10L, 55L, new ExpenseDtos.ExpenseRequest(
                "Temple Lunch Updated", "Food & drink", null, new BigDecimal("1000.00"), "INR",
                "creator@trip.com", "EQUAL", List.of("creator@trip.com", "friend@trip.com"),
                null, null, date, null
        ));
        assertEquals("Temple Lunch Updated", updated.title());
        assertEquals(new BigDecimal("1000.00"), updated.convertedInrAmount());
        assertEquals("creator@trip.com", updated.paidBy());

        // Settlement flow: creator (not debtor friend) cannot confirm friend->friend? Wait: friend owes creator
        TripSettlement friendPaid = new TripSettlement(
                sharedTrip, "friend@trip.com", "creator@trip.com", new BigDecimal("500.00"),
                "PAID", null, "set-req-1"
        );
        ReflectionTestUtils.setField(friendPaid, "id", 77L);
        when(settlementRepo.findByIdAndTripId(77L, 10L)).thenReturn(Optional.of(friendPaid));

        // Friend (payer, not recipient/owner) cannot confirm own payment receipt
        ResponseStatusException badConfirm = assertThrows(ResponseStatusException.class,
                () -> service.confirmSettlement("friend@trip.com", 10L, 77L));
        assertEquals(HttpStatus.FORBIDDEN, badConfirm.getStatusCode());

        // Delete
        service.delete("friend@trip.com", 10L, 55L);
        verify(expenseRepo).delete(existingEntity);
    }
}
