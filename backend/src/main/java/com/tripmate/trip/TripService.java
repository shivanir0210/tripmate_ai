package com.tripmate.trip;

import com.tripmate.currency.CountryCurrencyCatalog;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TripService {
    private final TripRepository trips;
    public TripService(TripRepository trips) { this.trips = trips; }

    @Transactional(readOnly = true)
    public List<TripDtos.TripResponse> list(String email) {
        return trips.findDistinctByOwnerEmailOrMembersContainingOrderByStartDateAsc(email, email)
                .stream().map(this::response).toList();
    }

    @Transactional
    public TripDtos.TripResponse create(String email, TripDtos.TripRequest request) {
        validateDates(request);
        CountryCurrencyCatalog.CountryCurrencyInfo countryInfo = CountryCurrencyCatalog.resolveCountry(request.country());
        return response(trips.save(new Trip(
                request.destination(),
                countryInfo.countryName(),
                countryInfo.currencyCode(),
                request.startDate(),
                request.endDate(),
                request.budget(),
                email
        )));
    }

    @Transactional
    public TripDtos.TripResponse update(String email, Long id, TripDtos.TripRequest request) {
        validateDates(request);
        Trip trip = owned(id, email);
        CountryCurrencyCatalog.CountryCurrencyInfo countryInfo = request.country() != null && !request.country().isBlank()
                ? CountryCurrencyCatalog.resolveCountry(request.country())
                : CountryCurrencyCatalog.resolveCountry(trip.getCountry());
        trip.update(
                request.destination(),
                countryInfo.countryName(),
                countryInfo.currencyCode(),
                request.startDate(),
                request.endDate(),
                request.budget(),
                request.status() == null || request.status().isBlank() ? "PLANNING" : request.status().toUpperCase()
        );
        return response(trips.save(trip));
    }

    @Transactional
    public void delete(String email, Long id) { trips.delete(owned(id, email)); }

    @Transactional
    public TripDtos.TripResponse addMember(String email, Long id, TripDtos.MemberRequest request) {
        Trip trip = owned(id, email);
        trip.addMember(request.email());
        return response(trips.save(trip));
    }

    public Trip accessible(String email, Long id) {
        String normalized = email == null ? "" : email.toLowerCase().trim();
        return trips.findByIdAndMembersContaining(id, normalized)
                .or(() -> trips.findByIdAndOwnerEmail(id, normalized))
                .orElseThrow(() -> {
                    if (trips.findById(id).isPresent()) {
                        return new ResponseStatusException(HttpStatus.FORBIDDEN, "You are not a member of this trip.");
                    }
                    return new ResponseStatusException(HttpStatus.NOT_FOUND, "Trip not found.");
                });
    }

    private Trip owned(Long id, String email) {
        return trips.findByIdAndOwnerEmail(id, email)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Trip not found or you do not own it."));
    }

    private void validateDates(TripDtos.TripRequest request) {
        if (request.endDate().isBefore(request.startDate()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "End date must be on or after the start date.");
    }

    private TripDtos.TripResponse response(Trip trip) {
        return new TripDtos.TripResponse(
                trip.getId(),
                trip.getDestination(),
                trip.getCountry(),
                trip.getCurrency(),
                trip.getStartDate(),
                trip.getEndDate(),
                trip.getBudget(),
                trip.getStatus(),
                SetCopy.copy(trip.getMembers())
        );
    }

    private static final class SetCopy {
        private static java.util.Set<String> copy(java.util.Set<String> values) { return java.util.Set.copyOf(values); }
    }
}
