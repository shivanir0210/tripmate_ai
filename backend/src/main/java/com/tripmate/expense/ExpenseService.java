package com.tripmate.expense;

import com.tripmate.trip.Trip;
import com.tripmate.trip.TripService;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ExpenseService {
    private final ExpenseRepository expenses;
    private final TripService trips;
    public ExpenseService(ExpenseRepository expenses, TripService trips) { this.expenses = expenses; this.trips = trips; }

    public List<ExpenseDtos.ExpenseResponse> list(String email, Long tripId) {
        trips.accessible(email, tripId);
        return expenses.findByTripIdOrderByCreatedAtDesc(tripId).stream().map(this::response).toList();
    }
    @Transactional
    public ExpenseDtos.ExpenseResponse create(String email, Long tripId, ExpenseDtos.ExpenseRequest request) {
        Trip trip = trips.accessible(email, tripId);
        if (!trip.getMembers().contains(request.paidBy().toLowerCase().trim()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The payer must be a member of this trip.");
        String splitType = request.splitType() == null ? "EQUAL" : request.splitType();
        if (request.splits() != null && !request.splits().isEmpty()) {
            BigDecimal sum = request.splits().stream().map(ExpenseDtos.SplitRequest::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
            if (sum.subtract(request.amount()).abs().compareTo(new BigDecimal("0.01")) > 0)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Custom split amounts must add up to the expense total.");
        }
        return response(expenses.save(new Expense(trip, request.title(), request.category(), request.amount(),
                request.paidBy().toLowerCase().trim(), splitType)));
    }
    @Transactional
    public void delete(String email, Long tripId, Long expenseId) {
        Trip trip = trips.accessible(email, tripId);
        if (!trip.getOwnerEmail().equals(email)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the trip owner can remove expenses.");
        Expense expense = expenses.findByIdAndTripId(expenseId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Expense not found."));
        expenses.delete(expense);
    }
    private ExpenseDtos.ExpenseResponse response(Expense e) {
        return new ExpenseDtos.ExpenseResponse(e.getId(), e.getTrip().getId(), e.getTitle(), e.getCategory(),
                e.getAmount(), e.getPaidBy(), e.getSplitType(), e.getCreatedAt());
    }
}
