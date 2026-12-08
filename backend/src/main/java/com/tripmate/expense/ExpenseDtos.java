package com.tripmate.expense;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public final class ExpenseDtos {
    private ExpenseDtos() {}

    public record SplitRequest(@Email @NotBlank String email, @NotNull @DecimalMin("0.00") BigDecimal amount) {}

    public record ExpenseRequest(
            @NotBlank @Size(max = 120) String title,
            @NotBlank @Size(max = 40) String category,
            @DecimalMin("0.01") BigDecimal amount,
            @DecimalMin("0.01") BigDecimal originalAmount,
            @Size(min = 3, max = 3) String originalCurrency,
            @Email String paidBy,
            @Pattern(regexp = "EQUAL|CUSTOM|PERCENTAGE") String splitType,
            List<@Email String> participantIds,
            @Size(max = 30) List<@Valid SplitRequest> splits,
            Map<String, BigDecimal> percentages,
            LocalDate expenseDate,
            @Size(max = 80) String clientRequestId
    ) {
        public ExpenseRequest(
                String title,
                String category,
                BigDecimal amount,
                BigDecimal originalAmount,
                String originalCurrency,
                String paidBy,
                String splitType,
                List<String> participantIds,
                List<SplitRequest> splits,
                Map<String, BigDecimal> percentages
        ) {
            this(title, category, amount, originalAmount, originalCurrency, paidBy,
                    splitType, participantIds, splits, percentages, null, null);
        }
    }

    public record ExpenseResponse(
            Long id,
            Long tripId,
            String title,
            String category,
            BigDecimal amount,
            BigDecimal originalAmount,
            String originalCurrency,
            BigDecimal exchangeRate,
            BigDecimal convertedInrAmount,
            Instant rateTimestamp,
            Map<String, BigDecimal> sharesInr,
            String paidBy,
            String splitType,
            LocalDate expenseDate,
            String createdByEmail,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record SettlementRequest(
            @NotBlank @Email String fromEmail,
            @NotBlank @Email String toEmail,
            @NotNull @DecimalMin("0.01") BigDecimal amountInr,
            String razorpayPaymentId,
            @Size(max = 80) String clientRequestId
    ) {}

    public record SettlementResponse(
            Long id,
            Long tripId,
            String fromEmail,
            String toEmail,
            BigDecimal amountInr,
            String status,
            String razorpayPaymentId,
            Instant paidAt,
            Instant confirmedAt
    ) {}
}
