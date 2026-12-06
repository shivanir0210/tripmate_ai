package com.tripmate.expense;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/trips/{tripId}/expenses")
public class ExpenseController {
    private final ExpenseService service;
    public ExpenseController(ExpenseService service) { this.service = service; }
    @GetMapping public List<ExpenseDtos.ExpenseResponse> list(Authentication auth, @PathVariable Long tripId) {
        return service.list(auth.getName(), tripId);
    }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public ExpenseDtos.ExpenseResponse create(Authentication auth, @PathVariable Long tripId,
                                               @Valid @RequestBody ExpenseDtos.ExpenseRequest request) {
        return service.create(auth.getName(), tripId, request);
    }
    @DeleteMapping("/{expenseId}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication auth, @PathVariable Long tripId, @PathVariable Long expenseId) {
        service.delete(auth.getName(), tripId, expenseId);
    }
}
