package com.tripmate.expense;

import com.tripmate.currency.ExchangeRateService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/trips/{tripId}/expenses")
public class ExpenseController {
    private final ExpenseService service;

    public ExpenseController(ExpenseService service) {
        this.service = service;
    }

    @GetMapping
    public List<ExpenseDtos.ExpenseResponse> list(Authentication auth, @PathVariable Long tripId) {
        return service.list(auth.getName(), tripId);
    }

    @GetMapping("/balances")
    public ExchangeRateService.BalanceSummary balances(Authentication auth, @PathVariable Long tripId) {
        return service.balances(auth.getName(), tripId);
    }

    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public ExpenseDtos.ExpenseResponse create(Authentication auth, @PathVariable Long tripId,
                                               @Valid @RequestBody ExpenseDtos.ExpenseRequest request) {
        return service.create(auth.getName(), tripId, request);
    }

    @PutMapping("/{expenseId}")
    public ExpenseDtos.ExpenseResponse update(Authentication auth, @PathVariable Long tripId,
                                               @PathVariable Long expenseId,
                                               @Valid @RequestBody ExpenseDtos.ExpenseRequest request) {
        return service.update(auth.getName(), tripId, expenseId, request);
    }

    @DeleteMapping("/{expenseId}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication auth, @PathVariable Long tripId, @PathVariable Long expenseId) {
        service.delete(auth.getName(), tripId, expenseId);
    }

    @GetMapping("/settlements")
    public List<ExpenseDtos.SettlementResponse> listSettlements(Authentication auth, @PathVariable Long tripId) {
        return service.listSettlements(auth.getName(), tripId);
    }

    @PostMapping("/settlements") @ResponseStatus(HttpStatus.CREATED)
    public ExpenseDtos.SettlementResponse recordSettlement(
            Authentication auth,
            @PathVariable Long tripId,
            @Valid @RequestBody ExpenseDtos.SettlementRequest request
    ) {
        return service.recordSettlement(auth.getName(), tripId, request);
    }

    @PostMapping("/settlements/{settlementId}/confirm")
    public ExpenseDtos.SettlementResponse confirmSettlement(
            Authentication auth,
            @PathVariable Long tripId,
            @PathVariable Long settlementId
    ) {
        return service.confirmSettlement(auth.getName(), tripId, settlementId);
    }
}
