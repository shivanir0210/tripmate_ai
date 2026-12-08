package com.tripmate.expense;

import com.tripmate.currency.CountryCurrencyCatalog;
import com.tripmate.currency.ExchangeRateService;
import com.tripmate.payment.Payment;
import com.tripmate.payment.PaymentRepository;
import com.tripmate.trip.Trip;
import com.tripmate.trip.TripService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ExpenseService {
    private final ExpenseRepository expenses;
    private final TripSettlementRepository settlements;
    private final TripService trips;
    private final ExchangeRateService exchangeRateService;
    private final PaymentRepository payments;

    public ExpenseService(ExpenseRepository expenses, TripService trips, ExchangeRateService exchangeRateService) {
        this(expenses, null, trips, exchangeRateService, null);
    }

    @Autowired
    public ExpenseService(
            ExpenseRepository expenses,
            TripSettlementRepository settlements,
            TripService trips,
            ExchangeRateService exchangeRateService,
            PaymentRepository payments
    ) {
        this.expenses = expenses;
        this.settlements = settlements;
        this.trips = trips;
        this.exchangeRateService = exchangeRateService;
        this.payments = payments;
    }

    @Transactional(readOnly = true)
    public List<ExpenseDtos.ExpenseResponse> list(String email, Long tripId) {
        Trip trip = trips.accessible(email, tripId);
        return expenses.findByTripIdOrderByCreatedAtDesc(tripId).stream()
                .map(e -> response(e, trip))
                .toList();
    }

    @Transactional(readOnly = true)
    public ExchangeRateService.BalanceSummary balances(String email, Long tripId) {
        Trip trip = trips.accessible(email, tripId);
        List<String> members = List.copyOf(normalizedTripMembers(trip));
        List<ExchangeRateService.ExpenseLedgerItem> items = expenses.findByTripIdOrderByCreatedAtDesc(tripId).stream()
                .map(e -> new ExchangeRateService.ExpenseLedgerItem(
                        e.getPaidBy(),
                        e.getConvertedInrAmount(),
                        effectiveShares(e, trip)
                ))
                .toList();
        List<ExchangeRateService.SettlementTransfer> transfers = settlements == null
                ? List.of()
                : settlements.findByTripIdOrderByPaidAtDesc(tripId).stream()
                        .map(s -> new ExchangeRateService.SettlementTransfer(
                                s.getFromEmail(),
                                s.getToEmail(),
                                s.getAmountInr(),
                                "CONFIRMED".equalsIgnoreCase(s.getStatus())
                        ))
                        .toList();
        return exchangeRateService.computeBalancesInr(members, items, transfers);
    }

    @Transactional
    public ExpenseDtos.ExpenseResponse create(String email, Long tripId, ExpenseDtos.ExpenseRequest request) {
        Trip trip = trips.accessible(email, tripId);
        String caller = normalizeEmail(email);

        String clientReqId = request.clientRequestId() != null && !request.clientRequestId().isBlank()
                ? request.clientRequestId().trim()
                : null;
        if (clientReqId != null) {
            Optional<Expense> existing = expenses.findByTripIdAndClientRequestId(tripId, clientReqId);
            if (existing.isPresent()) {
                return response(existing.get(), trip);
            }
        }

        PreparedExpense prepared = prepareExpense(caller, trip, request);
        Expense entity = new Expense(
                trip,
                request.title(),
                request.category(),
                prepared.converted().originalAmount(),
                prepared.converted().originalCurrency(),
                prepared.converted().exchangeRate(),
                prepared.converted().convertedInrAmount(),
                prepared.converted().rateTimestamp(),
                prepared.converted().sharesInr(),
                prepared.paidBy(),
                prepared.splitType(),
                prepared.expenseDate(),
                clientReqId,
                caller
        );

        try {
            Expense saved = expenses.save(entity);
            return response(saved, trip);
        } catch (DataIntegrityViolationException duplicate) {
            if (clientReqId != null) {
                Optional<Expense> raced = expenses.findByTripIdAndClientRequestId(tripId, clientReqId);
                if (raced.isPresent()) {
                    return response(raced.get(), trip);
                }
            }
            throw duplicate;
        }
    }

    @Transactional
    public ExpenseDtos.ExpenseResponse update(String email, Long tripId, Long expenseId, ExpenseDtos.ExpenseRequest request) {
        Trip trip = trips.accessible(email, tripId);
        String caller = normalizeEmail(email);
        Expense existing = expenses.findByIdAndTripId(expenseId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Expense not found."));

        PreparedExpense prepared = prepareExpense(caller, trip, request);
        existing.updateDetails(
                request.title(),
                request.category(),
                prepared.converted().originalAmount(),
                prepared.converted().originalCurrency(),
                prepared.converted().exchangeRate(),
                prepared.converted().convertedInrAmount(),
                prepared.converted().rateTimestamp(),
                prepared.converted().sharesInr(),
                prepared.paidBy(),
                prepared.splitType(),
                prepared.expenseDate()
        );
        return response(expenses.save(existing), trip);
    }

    @Transactional
    public void delete(String email, Long tripId, Long expenseId) {
        trips.accessible(email, tripId);
        Expense expense = expenses.findByIdAndTripId(expenseId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Expense not found."));
        expenses.delete(expense);
    }

    @Transactional(readOnly = true)
    public List<ExpenseDtos.SettlementResponse> listSettlements(String email, Long tripId) {
        trips.accessible(email, tripId);
        if (settlements == null) return List.of();
        return settlements.findByTripIdOrderByPaidAtDesc(tripId).stream()
                .map(ExpenseService::settlementResponse)
                .toList();
    }

    @Transactional
    public ExpenseDtos.SettlementResponse recordSettlement(
            String email,
            Long tripId,
            ExpenseDtos.SettlementRequest request
    ) {
        Trip trip = trips.accessible(email, tripId);
        if (settlements == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Settlement persistence is unavailable.");
        }
        String caller = normalizeEmail(email);
        Set<String> members = normalizedTripMembers(trip);
        String from = normalizeEmail(request.fromEmail());
        String to = normalizeEmail(request.toEmail());
        if (!members.contains(from) || !members.contains(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Settlement members must belong to this trip.");
        }
        if (from.equals(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payer and recipient must be different trip members.");
        }
        String owner = normalizeEmail(trip.getOwnerEmail());
        if (!caller.equals(from) && !caller.equals(owner)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the payer or trip creator can record this payment.");
        }

        String clientReqId = request.clientRequestId() != null && !request.clientRequestId().isBlank()
                ? request.clientRequestId().trim()
                : null;
        if (clientReqId != null) {
            Optional<TripSettlement> existing = settlements.findByTripIdAndClientRequestId(tripId, clientReqId);
            if (existing.isPresent()) {
                return settlementResponse(existing.get());
            }
        }

        String status = "PAID";
        String rawRazorpayId = request.razorpayPaymentId() != null && !request.razorpayPaymentId().isBlank()
                ? request.razorpayPaymentId().trim()
                : null;
        String verifiedRazorpayId = null;
        if (rawRazorpayId != null && payments != null) {
            final String lookupPaymentId = rawRazorpayId;
            Optional<Payment> verified = payments.findByTripReferenceAndPayerEmailOrderByCreatedAtDesc(String.valueOf(tripId), caller)
                    .stream()
                    .filter(p -> lookupPaymentId.equals(p.getRazorpayPaymentId()) && "PAID".equalsIgnoreCase(p.getStatus()))
                    .findFirst();
            if (verified.isPresent()) {
                status = "CONFIRMED";
                verifiedRazorpayId = lookupPaymentId;
            }
        }

        TripSettlement saved = settlements.save(new TripSettlement(
                trip,
                from,
                to,
                request.amountInr(),
                status,
                verifiedRazorpayId,
                clientReqId
        ));
        return settlementResponse(saved);
    }

    @Transactional
    public ExpenseDtos.SettlementResponse confirmSettlement(String email, Long tripId, Long settlementId) {
        Trip trip = trips.accessible(email, tripId);
        if (settlements == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Settlement persistence is unavailable.");
        }
        String caller = normalizeEmail(email);
        TripSettlement settlement = settlements.findByIdAndTripId(settlementId, tripId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Settlement record not found."));

        String owner = normalizeEmail(trip.getOwnerEmail());
        if (!caller.equals(settlement.getToEmail()) && !caller.equals(owner)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the recipient or trip creator can confirm receipt.");
        }
        settlement.confirm();
        return settlementResponse(settlements.save(settlement));
    }

    private record PreparedExpense(
            String paidBy,
            String splitType,
            LocalDate expenseDate,
            ExchangeRateService.ConversionResult converted
    ) {}

    private PreparedExpense prepareExpense(String callerEmail, Trip trip, ExpenseDtos.ExpenseRequest request) {
        Set<String> validMembers = normalizedTripMembers(trip);
        String paidBy = request.paidBy() == null || request.paidBy().isBlank()
                ? callerEmail
                : normalizeEmail(request.paidBy());
        if (!validMembers.contains(paidBy)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The payer must be a member of this trip.");
        }

        BigDecimal rawOriginalAmount = request.originalAmount() != null ? request.originalAmount() : request.amount();
        if (rawOriginalAmount == null || rawOriginalAmount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expense amount must be greater than zero.");
        }

        String tripCurrency = CountryCurrencyCatalog.normalizeAndValidateCurrency(trip.getCurrency());
        String requestedCurrency = request.originalCurrency() != null && !request.originalCurrency().isBlank()
                ? CountryCurrencyCatalog.normalizeAndValidateCurrency(request.originalCurrency())
                : tripCurrency;
        if (!requestedCurrency.equals(tripCurrency) && !"INR".equals(requestedCurrency)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Expense currency (" + requestedCurrency + ") must match the trip currency (" + tripCurrency + ") or INR."
            );
        }

        String splitType = request.splitType() == null || request.splitType().isBlank()
                ? "EQUAL"
                : request.splitType().trim().toUpperCase(Locale.ROOT);

        List<String> participants = resolveParticipants(trip, validMembers, request);
        Map<String, BigDecimal> customSplits = new LinkedHashMap<>();
        if (request.splits() != null) {
            for (ExpenseDtos.SplitRequest split : request.splits()) {
                String member = normalizeEmail(split.email());
                if (!validMembers.contains(member)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Split member does not belong to this trip: " + member);
                }
                customSplits.put(member, split.amount());
            }
        }

        Map<String, BigDecimal> pctSplits = new LinkedHashMap<>();
        if (request.percentages() != null) {
            for (Map.Entry<String, BigDecimal> entry : request.percentages().entrySet()) {
                String member = normalizeEmail(entry.getKey());
                if (!validMembers.contains(member)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Percentage member does not belong to this trip: " + member);
                }
                pctSplits.put(member, entry.getValue());
            }
        }

        ExchangeRateService.ConversionResult converted = exchangeRateService.convertAndSplit(
                rawOriginalAmount,
                requestedCurrency,
                splitType,
                participants,
                customSplits,
                pctSplits
        );
        LocalDate date = request.expenseDate() != null ? request.expenseDate() : LocalDate.now();
        return new PreparedExpense(paidBy, splitType, date, converted);
    }

    private Set<String> normalizedTripMembers(Trip trip) {
        Set<String> set = new LinkedHashSet<>();
        if (trip.getOwnerEmail() != null && !trip.getOwnerEmail().isBlank()) {
            set.add(normalizeEmail(trip.getOwnerEmail()));
        }
        if (trip.getMembers() != null) {
            for (String m : trip.getMembers()) {
                if (m != null && !m.isBlank()) {
                    set.add(normalizeEmail(m));
                }
            }
        }
        return set;
    }

    private String normalizeEmail(String email) {
        return email == null ? "" : email.toLowerCase(Locale.ROOT).trim();
    }

    private List<String> resolveParticipants(Trip trip, Set<String> validMembers, ExpenseDtos.ExpenseRequest request) {
        List<String> participants = new ArrayList<>();
        if (request.participantIds() != null && !request.participantIds().isEmpty()) {
            for (String p : request.participantIds()) {
                if (p == null || p.isBlank()) continue;
                String normalized = normalizeEmail(p);
                if (!validMembers.contains(normalized)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Participant does not belong to this trip: " + normalized);
                }
                if (!participants.contains(normalized)) participants.add(normalized);
            }
        } else if (request.splits() != null && !request.splits().isEmpty()) {
            for (ExpenseDtos.SplitRequest split : request.splits()) {
                String normalized = normalizeEmail(split.email());
                if (!validMembers.contains(normalized)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Split member does not belong to this trip: " + normalized);
                }
                if (!participants.contains(normalized)) participants.add(normalized);
            }
        } else {
            participants.addAll(validMembers);
        }
        return participants;
    }

    private Map<String, BigDecimal> effectiveShares(Expense e, Trip trip) {
        if (e.getSharesInr() != null && !e.getSharesInr().isEmpty()) {
            return Map.copyOf(e.getSharesInr());
        }
        List<String> members = List.copyOf(normalizedTripMembers(trip));
        if (members.isEmpty()) return Map.of();
        return exchangeRateService.splitEquallyInr(e.getConvertedInrAmount(), members);
    }

    private ExpenseDtos.ExpenseResponse response(Expense e, Trip trip) {
        return new ExpenseDtos.ExpenseResponse(
                e.getId(),
                e.getTrip().getId(),
                e.getTitle(),
                e.getCategory(),
                e.getConvertedInrAmount(),
                e.getOriginalAmount(),
                e.getOriginalCurrency(),
                e.getExchangeRate(),
                e.getConvertedInrAmount(),
                e.getRateTimestamp(),
                effectiveShares(e, trip),
                e.getPaidBy(),
                e.getSplitType(),
                e.getExpenseDate(),
                e.getCreatedByEmail(),
                e.getCreatedAt(),
                e.getUpdatedAt()
        );
    }

    private static ExpenseDtos.SettlementResponse settlementResponse(TripSettlement s) {
        return new ExpenseDtos.SettlementResponse(
                s.getId(),
                s.getTrip().getId(),
                s.getFromEmail(),
                s.getToEmail(),
                s.getAmountInr(),
                s.getStatus(),
                s.getRazorpayPaymentId(),
                s.getPaidAt(),
                s.getConfirmedAt()
        );
    }
}
