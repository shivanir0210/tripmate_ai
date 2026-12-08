package com.tripmate.plan;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PlaceSuggestionRepository extends JpaRepository<PlaceSuggestion, Long> {
    List<PlaceSuggestion> findByTripIdOrderByCreatedAtAsc(Long tripId);
    Optional<PlaceSuggestion> findByIdAndTripId(Long id, Long tripId);
    Optional<PlaceSuggestion> findByTripIdAndNormalizedKey(Long tripId, String normalizedKey);
    List<PlaceSuggestion> findByTripIdAndStatusOrderByCreatedAtAsc(Long tripId, String status);
}
