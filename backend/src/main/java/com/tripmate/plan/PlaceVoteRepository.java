package com.tripmate.plan;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PlaceVoteRepository extends JpaRepository<PlaceVote, Long> {
    List<PlaceVote> findBySuggestionIdIn(Collection<Long> suggestionIds);
    Optional<PlaceVote> findBySuggestionIdAndVoterEmail(Long suggestionId, String voterEmail);
    void deleteBySuggestionId(Long suggestionId);
    void deleteBySuggestionIdInAndVoterEmail(Collection<Long> suggestionIds, String voterEmail);
}
