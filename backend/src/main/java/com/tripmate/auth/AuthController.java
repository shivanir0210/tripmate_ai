package com.tripmate.auth;

import jakarta.validation.Valid;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    public AuthController(AuthService auth) { this.auth = auth; }

    @PostMapping("/register")
    public AuthDtos.AuthResponse register(@Valid @RequestBody AuthDtos.RegisterRequest request) { return auth.register(request); }

    @PostMapping("/login")
    public AuthDtos.AuthResponse login(@Valid @RequestBody AuthDtos.LoginRequest request) { return auth.login(request); }

    @GetMapping("/me")
    public AuthDtos.ProfileResponse profile(Authentication authentication) { return auth.profile(authentication.getName()); }

    @PutMapping("/me")
    public AuthDtos.ProfileResponse updateProfile(Authentication authentication,
                                                   @Valid @RequestBody AuthDtos.ProfileUpdateRequest request) {
        return auth.updateProfile(authentication.getName(), request);
    }
}
