package com.tripmate.currency;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ExchangeRateService {
    private static final BigDecimal HUNDRED = new BigDecimal("100");
    private static final BigDecimal INR_PAISE_FACTOR = new BigDecimal("100");

    public record RateQuote(
            String fromCurrency,
            String toCurrency,
            BigDecimal exchangeRate,
            Instant rateTimestamp
    ) {}

    public record ConversionResult(
            BigDecimal originalAmount,
            String originalCurrency,
            BigDecimal exchangeRate,
            BigDecimal convertedInrAmount,
            Instant rateTimestamp,
            Map<String, BigDecimal> sharesInr
    ) {}

    public record SettlementSuggestion(
            String key,
            String from,
            String to,
            BigDecimal amountInr
    ) {}

    public record BalanceSummary(
            String currency,
            Map<String, BigDecimal> memberBalancesInr,
            List<SettlementSuggestion> settlementSuggestions
    ) {}

    private record CachedQuote(RateQuote quote, long expiresAtMs) {}
    private static final long RATE_CACHE_TTL_MS = Duration.ofMinutes(5).toMillis();

    private final RestClient restClient;
    private final String exchangeRateApiUrl;
    private final String exchangeRateApiKey;
    private final Map<String, CachedQuote> rateCache = new ConcurrentHashMap<>();

    @Autowired
    public ExchangeRateService(
            RestClient.Builder builder,
            @Value("${app.currency.exchange-rate-api-url:https://open.er-api.com/v6/latest}") String exchangeRateApiUrl,
            @Value("${app.currency.exchange-rate-api-key:}") String exchangeRateApiKey
    ) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(6))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.restClient = builder.requestFactory(factory).build();
        this.exchangeRateApiUrl = normalizeBaseUrl(exchangeRateApiUrl);
        this.exchangeRateApiKey = exchangeRateApiKey != null ? exchangeRateApiKey.trim() : "";
    }

    private String normalizeBaseUrl(String url) {
        String value = (url == null || url.isBlank())
                ? "https://open.er-api.com/v6/latest"
                : url.trim().replaceAll("/+$", "");
        return value;
    }

    /**
     * Fetches the live exchange rate from the given ISO-4217 currency to INR.
     * Never falls back to a fixed/hardcoded rate when the API is unavailable.
     */
    public RateQuote getRateToInr(String rawCurrency) {
        String fromCurrency = CountryCurrencyCatalog.normalizeAndValidateCurrency(rawCurrency);
        if ("INR".equals(fromCurrency)) {
            return new RateQuote("INR", "INR", BigDecimal.ONE.setScale(6, RoundingMode.HALF_UP), Instant.now());
        }

        boolean cacheable = !exchangeRateApiUrl.contains("127.0.0.1") && !exchangeRateApiUrl.contains("localhost");
        if (cacheable) {
            CachedQuote cached = rateCache.get(fromCurrency);
            if (cached != null && System.currentTimeMillis() < cached.expiresAtMs()) {
                return cached.quote();
            }
        }

        URI requestUri = buildRateUri(fromCurrency);
        Map<String, Object> body;
        try {
            body = restClient.get()
                    .uri(requestUri)
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() {});
        } catch (Exception ex) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to fetch live exchange rate for " + fromCurrency + " to INR. Please try again.",
                    ex
            );
        }

        if (body == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Exchange-rate service returned an empty response for " + fromCurrency + "."
            );
        }

        Object resultFlag = body.get("result");
        if (resultFlag != null && !"success".equalsIgnoreCase(String.valueOf(resultFlag))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Exchange-rate service could not provide a rate for " + fromCurrency + "."
            );
        }

        Object ratesObj = body.get("rates");
        if (!(ratesObj instanceof Map<?, ?> ratesMap) || ratesMap.get("INR") == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Exchange-rate response did not include an INR conversion rate for " + fromCurrency + "."
            );
        }

        BigDecimal rate;
        try {
            rate = new BigDecimal(String.valueOf(ratesMap.get("INR")).trim());
        } catch (NumberFormatException ex) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Exchange-rate response returned an invalid INR rate format."
            );
        }

        if (rate.signum() <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Exchange-rate service returned a non-positive INR rate."
            );
        }

        Instant timestamp = extractRateTimestamp(body);
        RateQuote quote = new RateQuote(
                fromCurrency,
                "INR",
                rate.setScale(6, RoundingMode.HALF_UP),
                timestamp
        );
        if (cacheable) {
            rateCache.put(fromCurrency, new CachedQuote(quote, System.currentTimeMillis() + RATE_CACHE_TTL_MS));
        }
        return quote;
    }

    private URI buildRateUri(String fromCurrency) {
        if (!exchangeRateApiKey.isEmpty() && exchangeRateApiUrl.contains("{apiKey}")) {
            return URI.create(exchangeRateApiUrl.replace("{apiKey}", exchangeRateApiKey) + "/" + fromCurrency);
        }
        if (!exchangeRateApiKey.isEmpty() && exchangeRateApiUrl.contains("v6.exchangerate-api.com") && !exchangeRateApiUrl.contains(exchangeRateApiKey)) {
            return URI.create("https://v6.exchangerate-api.com/v6/" + exchangeRateApiKey + "/latest/" + fromCurrency);
        }
        if (exchangeRateApiUrl.contains("{currency}")) {
            return URI.create(exchangeRateApiUrl.replace("{currency}", fromCurrency));
        }
        return URI.create(exchangeRateApiUrl + "/" + fromCurrency);
    }

    private Instant extractRateTimestamp(Map<String, Object> body) {
        Object unixObj = body.get("time_last_update_unix");
        if (unixObj instanceof Number n) {
            return Instant.ofEpochSecond(n.longValue());
        }
        if (unixObj instanceof String s) {
            try {
                return Instant.ofEpochSecond(Long.parseLong(s.trim()));
            } catch (NumberFormatException ignored) {}
        }
        return Instant.now();
    }

    /**
     * Converts an expense from its original currency to INR using the live rate,
     * and splits the converted INR amount across participants so shares sum exactly to convertedInrAmount.
     */
    public ConversionResult convertAndSplit(
            BigDecimal originalAmount,
            String rawCurrency,
            String rawSplitType,
            List<String> participantIds,
            Map<String, BigDecimal> customOriginalSplits,
            Map<String, BigDecimal> percentages
    ) {
        if (originalAmount == null || originalAmount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expense amount must be greater than zero.");
        }
        String currency = CountryCurrencyCatalog.normalizeAndValidateCurrency(rawCurrency);
        int localScale = CountryCurrencyCatalog.currencyDecimalDigits(currency);
        BigDecimal normalizedOriginal;
        try {
            normalizedOriginal = originalAmount.setScale(localScale, RoundingMode.HALF_UP);
        } catch (ArithmeticException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid amount for " + currency + ".");
        }
        if (normalizedOriginal.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expense amount must be greater than zero after currency rounding.");
        }

        List<String> members = deduplicateParticipants(participantIds);
        if (members.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select at least one participant to split this expense.");
        }

        RateQuote quote = getRateToInr(currency);
        BigDecimal convertedInr = "INR".equals(currency)
                ? normalizedOriginal.setScale(2, RoundingMode.HALF_UP)
                : normalizedOriginal.multiply(quote.exchangeRate()).setScale(2, RoundingMode.HALF_UP);

        if (convertedInr.compareTo(new BigDecimal("0.01")) < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Converted INR amount must be at least ₹0.01.");
        }

        String splitType = rawSplitType == null || rawSplitType.isBlank()
                ? "EQUAL"
                : rawSplitType.trim().toUpperCase(Locale.ROOT);

        Map<String, BigDecimal> sharesInr = switch (splitType) {
            case "EQUAL" -> splitEquallyInr(convertedInr, members);
            case "CUSTOM" -> splitCustomInr(convertedInr, normalizedOriginal, currency, quote.exchangeRate(), members, customOriginalSplits);
            case "PERCENTAGE" -> splitPercentageInr(convertedInr, members, percentages);
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported split type: " + splitType);
        };

        return new ConversionResult(
                normalizedOriginal,
                currency,
                quote.exchangeRate(),
                convertedInr,
                quote.rateTimestamp(),
                sharesInr
        );
    }

    private List<String> deduplicateParticipants(List<String> raw) {
        if (raw == null) return List.of();
        Set<String> unique = new LinkedHashSet<>();
        for (String id : raw) {
            if (id != null && !id.isBlank()) {
                unique.add(id.trim());
            }
        }
        return List.copyOf(unique);
    }

    public Map<String, BigDecimal> splitEquallyInr(BigDecimal totalInr, List<String> members) {
        BigDecimal scaledTotal = totalInr.setScale(2, RoundingMode.HALF_UP);
        long totalPaise = scaledTotal.multiply(INR_PAISE_FACTOR).longValueExact();
        int count = members.size();
        long basePaise = totalPaise / count;
        long remainder = totalPaise % count;

        Map<String, BigDecimal> result = new LinkedHashMap<>();
        for (int i = 0; i < count; i++) {
            long paise = basePaise + (i < remainder ? 1L : 0L);
            result.put(members.get(i), BigDecimal.valueOf(paise, 2));
        }
        return result;
    }

    private Map<String, BigDecimal> splitCustomInr(
            BigDecimal totalInr,
            BigDecimal originalAmount,
            String currency,
            BigDecimal rate,
            List<String> members,
            Map<String, BigDecimal> customOriginalSplits
    ) {
        if (customOriginalSplits == null || customOriginalSplits.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Custom split amounts are required.");
        }
        int localScale = CountryCurrencyCatalog.currencyDecimalDigits(currency);
        BigDecimal localTolerance = localScale == 0
                ? BigDecimal.ZERO
                : BigDecimal.ONE.movePointLeft(localScale);

        BigDecimal customSum = BigDecimal.ZERO;
        Map<String, BigDecimal> sanitizedCustom = new LinkedHashMap<>();
        for (String member : members) {
            BigDecimal raw = customOriginalSplits.get(member);
            if (raw == null || raw.signum() < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a non-negative custom split for each member.");
            }
            BigDecimal rounded = raw.setScale(localScale, RoundingMode.HALF_UP);
            sanitizedCustom.put(member, rounded);
            customSum = customSum.add(rounded);
        }

        if (customSum.subtract(originalAmount).abs().compareTo(localTolerance) > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Custom split amounts (" + customSum.toPlainString() + " " + currency
                            + ") must add up to the expense total (" + originalAmount.toPlainString() + " " + currency + ")."
            );
        }

        if ("INR".equals(currency)) {
            long totalPaise = totalInr.multiply(INR_PAISE_FACTOR).longValueExact();
            long assignedPaise = 0L;
            Map<String, BigDecimal> result = new LinkedHashMap<>();
            for (String m : members) {
                BigDecimal val = sanitizedCustom.get(m).setScale(2, RoundingMode.HALF_UP);
                result.put(m, val);
                assignedPaise += val.multiply(INR_PAISE_FACTOR).longValueExact();
            }
            long diff = totalPaise - assignedPaise;
            if (diff != 0 && !members.isEmpty()) {
                String target = members.get(members.size() - 1);
                for (int i = members.size() - 1; i >= 0; i--) {
                    String candidate = members.get(i);
                    if (result.get(candidate).add(BigDecimal.valueOf(diff, 2)).signum() >= 0) {
                        target = candidate;
                        break;
                    }
                }
                result.put(target, result.get(target).add(BigDecimal.valueOf(diff, 2)));
            }
            return result;
        }

        // Proportionally allocate converted INR paise by largest remainder so sum == totalInr exactly
        List<BigDecimal> weights = members.stream().map(sanitizedCustom::get).toList();
        return allocatePaiseByWeights(totalInr, members, weights, customSum);
    }

    private Map<String, BigDecimal> splitPercentageInr(
            BigDecimal totalInr,
            List<String> members,
            Map<String, BigDecimal> percentages
    ) {
        if (percentages == null || percentages.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Percentages are required for percentage splits.");
        }
        BigDecimal totalPct = BigDecimal.ZERO;
        List<BigDecimal> weights = new ArrayList<>(members.size());
        for (String member : members) {
            BigDecimal pct = percentages.get(member);
            if (pct == null || pct.signum() < 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a non-negative percentage for each selected member.");
            }
            totalPct = totalPct.add(pct);
            weights.add(pct);
        }
        if (totalPct.subtract(HUNDRED).abs().compareTo(new BigDecimal("0.01")) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Percentages must total 100% (currently " + totalPct.toPlainString() + "%).");
        }
        return allocatePaiseByWeights(totalInr, members, weights, totalPct);
    }

    private record FractionShare(int index, String memberId, long floorPaise, BigDecimal remainder) {}

    private Map<String, BigDecimal> allocatePaiseByWeights(
            BigDecimal totalInr,
            List<String> members,
            List<BigDecimal> weights,
            BigDecimal weightTotal
    ) {
        long totalPaise = totalInr.setScale(2, RoundingMode.HALF_UP).multiply(INR_PAISE_FACTOR).longValueExact();
        if (weightTotal.signum() <= 0) {
            return splitEquallyInr(totalInr, members);
        }

        BigDecimal totalPaiseDecimal = BigDecimal.valueOf(totalPaise);
        List<FractionShare> shares = new ArrayList<>(members.size());
        long allocated = 0L;

        for (int i = 0; i < members.size(); i++) {
            BigDecimal exact = totalPaiseDecimal.multiply(weights.get(i))
                    .divide(weightTotal, 10, RoundingMode.DOWN);
            long floored = exact.longValue();
            BigDecimal rem = exact.subtract(BigDecimal.valueOf(floored));
            shares.add(new FractionShare(i, members.get(i), floored, rem));
            allocated += floored;
        }

        long left = totalPaise - allocated;
        List<FractionShare> order = shares.stream()
                .sorted(Comparator.comparing(FractionShare::remainder).reversed().thenComparingInt(FractionShare::index))
                .toList();
        long[] finalPaise = new long[members.size()];
        for (FractionShare fs : shares) {
            finalPaise[fs.index()] = fs.floorPaise();
        }
        for (int i = 0; i < left && i < order.size(); i++) {
            finalPaise[order.get(i).index()] += 1L;
        }

        Map<String, BigDecimal> out = new LinkedHashMap<>();
        for (int i = 0; i < members.size(); i++) {
            out.put(members.get(i), BigDecimal.valueOf(finalPaise[i], 2));
        }
        return out;
    }

    public record ExpenseLedgerItem(
            String paidBy,
            BigDecimal convertedInrAmount,
            Map<String, BigDecimal> sharesInr
    ) {}

    public record SettlementTransfer(
            String from,
            String to,
            BigDecimal amountInr,
            boolean confirmed
    ) {}

    /**
     * Computes exact 2-decimal INR balances and minimal INR settlement suggestions on the backend using BigDecimal.
     */
    public BalanceSummary computeBalancesInr(
            List<String> members,
            List<ExpenseLedgerItem> ledgerItems,
            List<SettlementTransfer> transfers
    ) {
        Map<String, BigDecimal> balances = new LinkedHashMap<>();
        if (members != null) {
            for (String member : members) {
                if (member != null && !member.isBlank()) {
                    balances.put(member.trim(), BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
                }
            }
        }

        if (ledgerItems != null) {
            for (ExpenseLedgerItem item : ledgerItems) {
                if (item == null || item.convertedInrAmount() == null) continue;
                BigDecimal amountInr = item.convertedInrAmount().setScale(2, RoundingMode.HALF_UP);
                if (item.paidBy() != null && balances.containsKey(item.paidBy().trim())) {
                    String payer = item.paidBy().trim();
                    balances.put(payer, balances.get(payer).add(amountInr));
                }
                if (item.sharesInr() != null) {
                    for (Map.Entry<String, BigDecimal> shareEntry : item.sharesInr().entrySet()) {
                        String participant = shareEntry.getKey();
                        if (balances.containsKey(participant) && shareEntry.getValue() != null) {
                            balances.put(participant, balances.get(participant).subtract(shareEntry.getValue().setScale(2, RoundingMode.HALF_UP)));
                        }
                    }
                }
            }
        }

        Map<String, BigDecimal> remaining = new LinkedHashMap<>(balances);
        if (transfers != null) {
            for (SettlementTransfer t : transfers) {
                if (t == null || t.amountInr() == null) continue;
                String fromMember = t.from() != null ? t.from().trim() : "";
                String toMember = t.to() != null ? t.to().trim() : "";
                BigDecimal amt = t.amountInr().setScale(2, RoundingMode.HALF_UP);
                if (t.confirmed()) {
                    if (balances.containsKey(fromMember)) balances.put(fromMember, balances.get(fromMember).add(amt));
                    if (balances.containsKey(toMember)) balances.put(toMember, balances.get(toMember).subtract(amt));
                }
                if (remaining.containsKey(fromMember)) remaining.put(fromMember, remaining.get(fromMember).add(amt));
                if (remaining.containsKey(toMember)) remaining.put(toMember, remaining.get(toMember).subtract(amt));
            }
        }

        record NetEntry(String id, long paise) {}
        List<NetEntry> debtors = new ArrayList<>();
        List<NetEntry> creditors = new ArrayList<>();
        for (Map.Entry<String, BigDecimal> entry : remaining.entrySet()) {
            long paise = entry.getValue().setScale(2, RoundingMode.HALF_UP).multiply(INR_PAISE_FACTOR).longValueExact();
            if (paise < 0) debtors.add(new NetEntry(entry.getKey(), paise));
            else if (paise > 0) creditors.add(new NetEntry(entry.getKey(), paise));
        }

        debtors.sort(Comparator.comparingLong(NetEntry::paise));
        creditors.sort(Comparator.comparingLong(NetEntry::paise).reversed());

        long[] dPaise = debtors.stream().mapToLong(NetEntry::paise).toArray();
        long[] cPaise = creditors.stream().mapToLong(NetEntry::paise).toArray();
        int di = 0;
        int ci = 0;
        List<SettlementSuggestion> suggestions = new ArrayList<>();

        while (di < debtors.size() && ci < creditors.size()) {
            long transferPaise = Math.min(-dPaise[di], cPaise[ci]);
            if (transferPaise > 0) {
                String from = debtors.get(di).id();
                String to = creditors.get(ci).id();
                suggestions.add(new SettlementSuggestion(from + ":" + to, from, to, BigDecimal.valueOf(transferPaise, 2)));
            }
            dPaise[di] += transferPaise;
            cPaise[ci] -= transferPaise;
            if (dPaise[di] == 0) di++;
            if (cPaise[ci] == 0) ci++;
        }

        return new BalanceSummary("INR", balances, suggestions);
    }
}
