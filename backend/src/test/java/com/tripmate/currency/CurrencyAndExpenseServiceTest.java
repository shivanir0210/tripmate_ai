package com.tripmate.currency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.sun.net.httpserver.HttpServer;
import com.tripmate.expense.Expense;
import com.tripmate.expense.ExpenseDtos;
import com.tripmate.expense.ExpenseRepository;
import com.tripmate.expense.ExpenseService;
import com.tripmate.trip.Trip;
import com.tripmate.trip.TripDtos;
import com.tripmate.trip.TripRepository;
import com.tripmate.trip.TripService;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

class CurrencyAndExpenseServiceTest {

    @Test
    void mapsCountriesToExpectedCurrenciesAndRejectsInvalidInputs() {
        assertEquals("USD", CountryCurrencyCatalog.resolveCountry("USA").currencyCode());
        assertEquals("GBP", CountryCurrencyCatalog.resolveCountry("UK").currencyCode());
        assertEquals("AED", CountryCurrencyCatalog.resolveCountry("UAE").currencyCode());
        assertEquals("JPY", CountryCurrencyCatalog.resolveCountry("Japan").currencyCode());
        assertEquals("INR", CountryCurrencyCatalog.resolveCountry("India").currencyCode());
        assertEquals("INR", CountryCurrencyCatalog.resolveCountry(null).currencyCode());

        assertThrows(ResponseStatusException.class, () -> CountryCurrencyCatalog.resolveCountry("Atlantis-Nowhere"));
        assertThrows(ResponseStatusException.class, () -> CountryCurrencyCatalog.normalizeAndValidateCurrency("ZZZ"));
    }

    @Test
    void convertsWithLiveRateAndEnsuresExactTwoDecimalInrShareSum() throws IOException {
        AtomicReference<String> usdRate = new AtomicReference<>("86.5750");
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/latest/USD", exchange -> {
            byte[] body = """
                    {"result":"success","time_last_update_unix":1764979200,"rates":{"INR":%s}}
                    """.formatted(usdRate.get()).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.createContext("/latest/JPY", exchange -> {
            byte[] body = """
                    {"result":"success","time_last_update_unix":1764979200,"rates":{"INR":0.5625}}
                    """.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/latest";
            ExchangeRateService service = new ExchangeRateService(RestClient.builder(), baseUrl, "");

            // 1. Equal split of $10.00 at 86.5750 = 865.75 INR split among 3 people => 288.59 + 288.58 + 288.58 = 865.75
            ExchangeRateService.ConversionResult equalRes = service.convertAndSplit(
                    new BigDecimal("10.00"),
                    "USD",
                    "EQUAL",
                    List.of("a@trip.com", "b@trip.com", "c@trip.com"),
                    Map.of(),
                    Map.of()
            );
            assertEquals(new BigDecimal("865.75"), equalRes.convertedInrAmount());
            assertEquals(0, new BigDecimal("86.575").compareTo(equalRes.exchangeRate()));
            assertNotNull(equalRes.rateTimestamp());
            BigDecimal equalSum = equalRes.sharesInr().values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            assertEquals(equalRes.convertedInrAmount(), equalSum);

            // 2. Custom split in JPY (0 decimals) => INR shares exact
            ExchangeRateService.ConversionResult customRes = service.convertAndSplit(
                    new BigDecimal("1001"),
                    "JPY",
                    "CUSTOM",
                    List.of("a@trip.com", "b@trip.com"),
                    Map.of("a@trip.com", new BigDecimal("600"), "b@trip.com", new BigDecimal("401")),
                    Map.of()
            );
            assertEquals(new BigDecimal("563.06"), customRes.convertedInrAmount());
            BigDecimal customSum = customRes.sharesInr().values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            assertEquals(customRes.convertedInrAmount(), customSum);

            // 3. Percentage split => INR shares exact
            ExchangeRateService.ConversionResult pctRes = service.convertAndSplit(
                    new BigDecimal("100.00"),
                    "USD",
                    "PERCENTAGE",
                    List.of("a@trip.com", "b@trip.com", "c@trip.com"),
                    Map.of(),
                    Map.of("a@trip.com", new BigDecimal("33.33"), "b@trip.com", new BigDecimal("33.33"), "c@trip.com", new BigDecimal("33.34"))
            );
            assertEquals(new BigDecimal("8657.50"), pctRes.convertedInrAmount());
            BigDecimal pctSum = pctRes.sharesInr().values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            assertEquals(pctRes.convertedInrAmount(), pctSum);

            // 4. INR works offline without external HTTP calls
            ExchangeRateService.ConversionResult inrRes = service.convertAndSplit(
                    new BigDecimal("500.00"),
                    "INR",
                    "EQUAL",
                    List.of("a@trip.com", "b@trip.com"),
                    Map.of(),
                    Map.of()
            );
            assertEquals(new BigDecimal("500.00"), inrRes.convertedInrAmount());
            assertEquals(0, inrRes.exchangeRate().compareTo(BigDecimal.ONE));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void failsCleanlyWhenExchangeRateApiIsUnavailableWithoutFallbackRate() {
        ExchangeRateService service = new ExchangeRateService(RestClient.builder(), "http://127.0.0.1:1/latest", "");
        ResponseStatusException ex = assertThrows(
                ResponseStatusException.class,
                () -> service.getRateToInr("USD")
        );
        assertEquals(HttpStatus.BAD_GATEWAY, ex.getStatusCode());
    }

    @Test
    void persistsSnapshotRateAndHandlesLegacyTripAndExpenseRecordsSafely() throws IOException {
        AtomicReference<String> liveAedRate = new AtomicReference<>("24.0000");
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/latest/AED", exchange -> {
            byte[] body = """
                    {"result":"success","time_last_update_unix":1764979200,"rates":{"INR":%s}}
                    """.formatted(liveAedRate.get()).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/latest";
            ExchangeRateService rateService = new ExchangeRateService(RestClient.builder(), baseUrl, "");

            TripRepository tripRepo = mock(TripRepository.class);
            ExpenseRepository expenseRepo = mock(ExpenseRepository.class);
            TripService tripService = new TripService(tripRepo);
            ExpenseService expenseService = new ExpenseService(expenseRepo, tripService, rateService);

            // Simulate UAE trip
            Trip uaeTrip = new Trip("Dubai", "United Arab Emirates (UAE)", "AED",
                    LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 15),
                    new BigDecimal("10000.00"), "alex@trip.com");
            uaeTrip.addMember("jamie@trip.com");
            ReflectionTestUtils.setField(uaeTrip, "id", 42L);
            when(tripRepo.findByIdAndMembersContaining(42L, "alex@trip.com")).thenReturn(Optional.of(uaeTrip));
            when(expenseRepo.save(any(Expense.class))).thenAnswer(inv -> {
                Expense e = inv.getArgument(0);
                ReflectionTestUtils.setField(e, "id", 100L);
                return e;
            });

            ExpenseDtos.ExpenseRequest req = new ExpenseDtos.ExpenseRequest(
                    "Burj Dinner", "Food & drink", null,
                    new BigDecimal("100.00"), "AED", "alex@trip.com",
                    "EQUAL", List.of("alex@trip.com", "jamie@trip.com"), null, null
            );
            ExpenseDtos.ExpenseResponse saved = expenseService.create("alex@trip.com", 42L, req);
            assertEquals(new BigDecimal("100.00"), saved.originalAmount());
            assertEquals("AED", saved.originalCurrency());
            assertEquals(new BigDecimal("2400.00"), saved.convertedInrAmount());
            assertEquals(0, new BigDecimal("24.0").compareTo(saved.exchangeRate()));

            // Simulate rate rising later to 27.50 — saved expense & balances must NOT change
            liveAedRate.set("27.5000");
            Expense storedEntity = new Expense(
                    uaeTrip, "Burj Dinner", "Food & drink",
                    saved.originalAmount(), saved.originalCurrency(), saved.exchangeRate(),
                    saved.convertedInrAmount(), saved.rateTimestamp(), saved.sharesInr(),
                    "alex@trip.com", "EQUAL"
            );
            // Also include a legacy INR row where originalCurrency & convertedInrAmount are null
            Expense legacyEntity = new Expense(uaeTrip, "Legacy Taxi", "Transport", new BigDecimal("600.00"), "jamie@trip.com", "EQUAL");
            ReflectionTestUtils.setField(legacyEntity, "originalAmount", null);
            ReflectionTestUtils.setField(legacyEntity, "originalCurrency", null);
            ReflectionTestUtils.setField(legacyEntity, "exchangeRate", null);
            ReflectionTestUtils.setField(legacyEntity, "convertedInrAmount", null);
            ReflectionTestUtils.setField(legacyEntity, "sharesInr", Map.of());

            when(expenseRepo.findByTripIdOrderByCreatedAtDesc(42L)).thenReturn(List.of(storedEntity, legacyEntity));

            ExchangeRateService.BalanceSummary summary = expenseService.balances("alex@trip.com", 42L);
            assertEquals("INR", summary.currency());
            // Burj Dinner: alex +1200, jamie -1200; Legacy Taxi: jamie +300, alex -300 => alex +900.00, jamie -900.00
            assertEquals(new BigDecimal("900.00"), summary.memberBalancesInr().get("alex@trip.com"));
            assertEquals(new BigDecimal("-900.00"), summary.memberBalancesInr().get("jamie@trip.com"));

            // Legacy Trip with null country/currency
            Trip legacyTrip = new Trip("Kodaikanal", null, null,
                    LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 12),
                    new BigDecimal("15000.00"), "alex@trip.com");
            when(tripRepo.findDistinctByOwnerEmailOrMembersContainingOrderByStartDateAsc("alex@trip.com", "alex@trip.com"))
                    .thenReturn(List.of(legacyTrip));
            List<TripDtos.TripResponse> tripList = tripService.list("alex@trip.com");
            assertEquals("India", tripList.get(0).country());
            assertEquals("INR", tripList.get(0).currency());
            assertTrue(summary.settlementSuggestions().size() == 1);
            assertEquals(new BigDecimal("900.00"), summary.settlementSuggestions().get(0).amountInr());
        } finally {
            server.stop(0);
        }
    }
}
