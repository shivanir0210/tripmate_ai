package com.tripmate.expense;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TripSettlementRepository extends JpaRepository<TripSettlement, Long> {
    List<TripSettlement> findByTripIdOrderByPaidAtDesc(Long tripId);
    Optional<TripSettlement> findByIdAndTripId(Long id, Long tripId);
    Optional<TripSettlement> findByTripIdAndClientRequestId(Long tripId, String clientRequestId);
}
