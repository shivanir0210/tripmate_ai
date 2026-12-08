package com.tripmate.plan;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ItineraryPlanRepository extends JpaRepository<ItineraryPlan, Long> {
    Optional<ItineraryPlan> findByTripId(Long tripId);
}
