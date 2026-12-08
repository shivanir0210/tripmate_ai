package com.tripmate.ai;

import java.math.BigDecimal;
import java.time.LocalDate;

public record TripPreferences(
        String destination,
        LocalDate departureDate,
        LocalDate returnDate,
        BigDecimal budget,
        Integer travellers,
        String travellingWith,
        String startingLocation,
        String transport,
        String travelStyle,
        String accommodation,
        BigDecimal accommodationBudget,
        String foodPreference,
        String activities,
        String currency
) {}
