package com.tripmate.expense;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ExpenseRepository extends JpaRepository<Expense, Long> {
    List<Expense> findByTripIdOrderByCreatedAtDesc(Long tripId);
    Optional<Expense> findByIdAndTripId(Long id, Long tripId);
    Optional<Expense> findByTripIdAndClientRequestId(Long tripId, String clientRequestId);
}
