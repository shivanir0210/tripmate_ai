package com.tripmate.plan;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TripInvitationRepository extends JpaRepository<TripInvitation, Long> {
    List<TripInvitation> findByTripIdOrderByInvitedAtAsc(Long tripId);
    Optional<TripInvitation> findByTripIdAndInvitedEmail(Long tripId, String invitedEmail);
    List<TripInvitation> findByInvitedEmailAndStatusOrderByInvitedAtDesc(String invitedEmail, String status);
    void deleteByTripIdAndInvitedEmail(Long tripId, String invitedEmail);
}
