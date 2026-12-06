package com.tripmate.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthDtos {
    private AuthDtos() {}
    public record RegisterRequest(@NotBlank @Size(max = 100) String displayName,
                                  @Email @NotBlank @Size(max = 254) String email,
                                  @NotBlank @Size(min = 8, max = 72) String password) {}
    public record LoginRequest(@Email @NotBlank String email, @NotBlank String password) {}
    public record AuthResponse(String token, ProfileResponse user) {}
    public record ProfileResponse(Long id, String displayName, String email) {}
    public record ProfileUpdateRequest(@NotBlank @Size(max = 100) String displayName) {}
}
