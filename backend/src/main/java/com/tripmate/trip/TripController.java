package com.tripmate.trip;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/trips")
public class TripController {
    private final TripService service;
    public TripController(TripService service) { this.service = service; }
    @GetMapping public List<TripDtos.TripResponse> list(Authentication auth) { return service.list(auth.getName()); }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public TripDtos.TripResponse create(Authentication auth, @Valid @RequestBody TripDtos.TripRequest request) {
        return service.create(auth.getName(), request);
    }
    @PutMapping("/{id}")
    public TripDtos.TripResponse update(Authentication auth, @PathVariable Long id, @Valid @RequestBody TripDtos.TripRequest request) {
        return service.update(auth.getName(), id, request);
    }
    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication auth, @PathVariable Long id) { service.delete(auth.getName(), id); }
    @PostMapping("/{id}/members")
    public TripDtos.TripResponse invite(Authentication auth, @PathVariable Long id, @Valid @RequestBody TripDtos.MemberRequest request) {
        return service.addMember(auth.getName(), id, request);
    }
}
