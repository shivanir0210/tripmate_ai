package com.tripmate.currency;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/currency")
public class CurrencyController {
    private final ExchangeRateService exchangeRateService;

    public CurrencyController(ExchangeRateService exchangeRateService) {
        this.exchangeRateService = exchangeRateService;
    }

    public record RatePreviewResponse(
            String fromCurrency,
            String toCurrency,
            BigDecimal exchangeRate,
            java.time.Instant rateTimestamp,
            BigDecimal originalAmount,
            BigDecimal convertedInrAmount
    ) {}

    public record ConvertAndSplitRequest(
            @NotNull @DecimalMin("0.01") BigDecimal originalAmount,
            @NotBlank @Size(min = 3, max = 3) String originalCurrency,
            String splitType,
            @NotNull @Size(min = 1, max = 50) List<String> participantIds,
            Map<String, BigDecimal> customSplits,
            Map<String, BigDecimal> percentages
    ) {}

    public record BalancesRequest(
            @NotNull List<String> members,
            @NotNull List<ExchangeRateService.ExpenseLedgerItem> expenses,
            List<ExchangeRateService.SettlementTransfer> settlements
    ) {}

    @GetMapping("/countries")
    public List<CountryCurrencyCatalog.CountryCurrencyInfo> countries() {
        return CountryCurrencyCatalog.listCountries();
    }

    @GetMapping("/country")
    public CountryCurrencyCatalog.CountryCurrencyInfo resolveCountry(@RequestParam(required = false) String name) {
        return CountryCurrencyCatalog.resolveCountry(name);
    }

    @GetMapping("/rate")
    public RatePreviewResponse rate(
            @RequestParam String from,
            @RequestParam(required = false) BigDecimal amount
    ) {
        ExchangeRateService.RateQuote quote = exchangeRateService.getRateToInr(from);
        BigDecimal orig = null;
        BigDecimal converted = null;
        if (amount != null && amount.signum() > 0) {
            int digits = CountryCurrencyCatalog.currencyDecimalDigits(quote.fromCurrency());
            orig = amount.setScale(digits, RoundingMode.HALF_UP);
            converted = "INR".equals(quote.fromCurrency())
                    ? orig.setScale(2, RoundingMode.HALF_UP)
                    : orig.multiply(quote.exchangeRate()).setScale(2, RoundingMode.HALF_UP);
        }
        return new RatePreviewResponse(
                quote.fromCurrency(),
                quote.toCurrency(),
                quote.exchangeRate(),
                quote.rateTimestamp(),
                orig,
                converted
        );
    }

    @PostMapping("/convert-and-split")
    public ExchangeRateService.ConversionResult convertAndSplit(@Valid @RequestBody ConvertAndSplitRequest request) {
        return exchangeRateService.convertAndSplit(
                request.originalAmount(),
                request.originalCurrency(),
                request.splitType(),
                request.participantIds(),
                request.customSplits(),
                request.percentages()
        );
    }

    @PostMapping("/balances")
    public ExchangeRateService.BalanceSummary balances(@Valid @RequestBody BalancesRequest request) {
        return exchangeRateService.computeBalancesInr(
                request.members(),
                request.expenses(),
                request.settlements()
        );
    }
}
