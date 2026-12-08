package com.tripmate.trip;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Set;

public final class TripDtos {
    private TripDtos() {}
    public record TripRequest(@NotBlank @Size(max = 120) String destination,
                              @Size(max = 80) String country,
                              @NotNull LocalDate startDate, @NotNull LocalDate endDate,
                              @NotNull @DecimalMin("0.01") BigDecimal budget,
                              @Size(max = 24) String status) {}
    public record TripResponse(Long id, String destination, String country, String currency,
                               LocalDate startDate, LocalDate endDate,
                               BigDecimal budget, String status, Set<String> members) {}
    public record MemberRequest(@Email @NotBlank String email) {}
}
