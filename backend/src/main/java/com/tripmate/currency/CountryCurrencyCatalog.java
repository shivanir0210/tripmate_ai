package com.tripmate.currency;

import java.util.Currency;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public final class CountryCurrencyCatalog {
    public record CountryCurrencyInfo(
            String countryCode,
            String countryName,
            String currencyCode,
            String currencyName,
            String currencySymbol,
            int decimalDigits
    ) {}

    private static final List<CountryCurrencyInfo> CATALOG = List.of(
            info("IN", "India", "INR"),
            info("US", "United States (USA)", "USD"),
            info("GB", "United Kingdom (UK)", "GBP"),
            info("AE", "United Arab Emirates (UAE)", "AED"),
            info("JP", "Japan", "JPY"),
            info("SG", "Singapore", "SGD"),
            info("TH", "Thailand", "THB"),
            info("MY", "Malaysia", "MYR"),
            info("ID", "Indonesia", "IDR"),
            info("LK", "Sri Lanka", "LKR"),
            info("NP", "Nepal", "NPR"),
            info("VN", "Vietnam", "VND"),
            info("FR", "France", "EUR"),
            info("DE", "Germany", "EUR"),
            info("IT", "Italy", "EUR"),
            info("ES", "Spain", "EUR"),
            info("NL", "Netherlands", "EUR"),
            info("PT", "Portugal", "EUR"),
            info("CH", "Switzerland", "CHF"),
            info("AU", "Australia", "AUD"),
            info("CA", "Canada", "CAD"),
            info("NZ", "New Zealand", "NZD"),
            info("KR", "South Korea", "KRW"),
            info("CN", "China", "CNY"),
            info("HK", "Hong Kong", "HKD"),
            info("QA", "Qatar", "QAR"),
            info("SA", "Saudi Arabia", "SAR"),
            info("OM", "Oman", "OMR"),
            info("PH", "Philippines", "PHP"),
            info("MV", "Maldives", "MVR"),
            info("MU", "Mauritius", "MUR"),
            info("TR", "Turkey", "TRY"),
            info("EG", "Egypt", "EGP"),
            info("ZA", "South Africa", "ZAR"),
            info("BR", "Brazil", "BRL"),
            info("MX", "Mexico", "MXN"),
            info("SE", "Sweden", "SEK"),
            info("NO", "Norway", "NOK"),
            info("DK", "Denmark", "DKK"),
            info("PL", "Poland", "PLN"),
            info("CZ", "Czechia", "CZK")
    );

    private static final Map<String, CountryCurrencyInfo> BY_COUNTRY_ALIAS = buildCountryIndex();
    private static final Map<String, CountryCurrencyInfo> BY_CURRENCY = buildCurrencyIndex();

    private CountryCurrencyCatalog() {}

    private static CountryCurrencyInfo info(String countryCode, String countryName, String currencyCode) {
        Currency currency = Currency.getInstance(currencyCode);
        String symbol = switch (currencyCode) {
            case "INR" -> "₹";
            case "USD" -> "$";
            case "GBP" -> "£";
            case "EUR" -> "€";
            case "JPY" -> "¥";
            case "AED" -> "AED";
            default -> currency.getSymbol(Locale.US);
        };
        return new CountryCurrencyInfo(
                countryCode,
                countryName,
                currencyCode,
                currency.getDisplayName(Locale.ENGLISH),
                symbol,
                Math.max(0, currency.getDefaultFractionDigits())
        );
    }

    private static Map<String, CountryCurrencyInfo> buildCountryIndex() {
        Map<String, CountryCurrencyInfo> map = new LinkedHashMap<>();
        for (CountryCurrencyInfo entry : CATALOG) {
            map.put(entry.countryCode().toLowerCase(Locale.ROOT), entry);
            map.put(entry.countryName().toLowerCase(Locale.ROOT), entry);
            String baseName = entry.countryName().replaceAll("\\s*\\([^)]*\\)", "").trim().toLowerCase(Locale.ROOT);
            map.put(baseName, entry);
        }
        map.put("usa", findByCode("US"));
        map.put("u.s.a.", findByCode("US"));
        map.put("united states", findByCode("US"));
        map.put("united states of america", findByCode("US"));
        map.put("america", findByCode("US"));
        map.put("uk", findByCode("GB"));
        map.put("u.k.", findByCode("GB"));
        map.put("britain", findByCode("GB"));
        map.put("great britain", findByCode("GB"));
        map.put("england", findByCode("GB"));
        map.put("uae", findByCode("AE"));
        map.put("u.a.e.", findByCode("AE"));
        map.put("dubai", findByCode("AE"));
        map.put("abu dhabi", findByCode("AE"));
        return Map.copyOf(map);
    }

    private static Map<String, CountryCurrencyInfo> buildCurrencyIndex() {
        Map<String, CountryCurrencyInfo> map = new LinkedHashMap<>();
        for (CountryCurrencyInfo entry : CATALOG) {
            map.putIfAbsent(entry.currencyCode(), entry);
        }
        return Map.copyOf(map);
    }

    private static CountryCurrencyInfo findByCode(String countryCode) {
        return CATALOG.stream()
                .filter(item -> item.countryCode().equalsIgnoreCase(countryCode))
                .findFirst()
                .orElseThrow();
    }

    public static List<CountryCurrencyInfo> listCountries() {
        return CATALOG;
    }

    public static CountryCurrencyInfo resolveCountry(String rawCountry) {
        if (rawCountry == null || rawCountry.isBlank()) {
            return findByCode("IN");
        }
        String key = rawCountry.trim().toLowerCase(Locale.ROOT);
        CountryCurrencyInfo matched = BY_COUNTRY_ALIAS.get(key);
        if (matched != null) {
            return matched;
        }
        for (String isoCountry : Locale.getISOCountries()) {
            Locale locale = new Locale("", isoCountry);
            if (isoCountry.equalsIgnoreCase(key) || locale.getDisplayCountry(Locale.ENGLISH).equalsIgnoreCase(key)) {
                Currency currency = Currency.getInstance(locale);
                if (currency != null) {
                    return info(isoCountry, locale.getDisplayCountry(Locale.ENGLISH), currency.getCurrencyCode());
                }
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported or unrecognized country: " + rawCountry.trim());
    }

    public static String normalizeAndValidateCurrency(String rawCurrency) {
        if (rawCurrency == null || rawCurrency.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Currency code is required.");
        }
        String code = rawCurrency.trim().toUpperCase(Locale.ROOT);
        try {
            Currency currency = Currency.getInstance(code);
            return currency.getCurrencyCode();
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported currency code: " + rawCurrency.trim());
        }
    }

    public static int currencyDecimalDigits(String currencyCode) {
        String code = normalizeAndValidateCurrency(currencyCode);
        CountryCurrencyInfo known = BY_CURRENCY.get(code);
        if (known != null) {
            return known.decimalDigits();
        }
        return Math.max(0, Currency.getInstance(code).getDefaultFractionDigits());
    }
}
