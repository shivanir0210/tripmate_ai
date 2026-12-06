package com.tripmate.expense;

import jakarta.validation.constraints.*;
import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class ExpenseDtos {
    private ExpenseDtos() {}
    public record SplitRequest(@Email @NotBlank String email, @NotNull @DecimalMin("0.00") BigDecimal amount) {}
    public record ExpenseRequest(@NotBlank @Size(max = 120) String title,
                                 @NotBlank @Size(max = 40) String category,
                                 @NotNull @DecimalMin("0.01") BigDecimal amount,
                                 @NotBlank @Email String paidBy,
                                 @Pattern(regexp = "EQUAL|CUSTOM|PERCENTAGE") String splitType,
                                 @Size(max = 30) List<@Valid SplitRequest> splits) {}
    public record ExpenseResponse(Long id, Long tripId, String title, String category,
                                  BigDecimal amount, String paidBy, String splitType, Instant createdAt) {}
}
