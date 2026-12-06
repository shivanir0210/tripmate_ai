package com.tripmate.trip;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TripRepository extends JpaRepository<Trip, Long> {
    List<Trip> findDistinctByOwnerEmailOrMembersContainingOrderByStartDateAsc(String ownerEmail, String memberEmail);
    Optional<Trip> findByIdAndOwnerEmail(Long id, String ownerEmail);
    Optional<Trip> findByIdAndMembersContaining(Long id, String memberEmail);
}
