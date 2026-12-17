package com.sentinelcve.auth;

import java.time.Instant;

/** A row of the {@code users} table (login account and/or project-manager directory entry). */
public record AppUser(
    String id,
    String name,
    String username,
    String email,
    String department,
    String role,
    boolean loginEnabled,
    String passwordHash,
    int tokenVersion,
    int failedAttempts,
    Instant lockedUntil,
    Instant createdAt,
    Instant lastLoginAt
) {
    public static final String SUPERADMIN = "SUPERADMIN";
    public static final String USER = "USER";
    public static final String CVEADMIN_USERNAME = "cveadmin";

    public boolean isSuperAdmin() {
        return SUPERADMIN.equals(role);
    }

    public boolean isLocked() {
        return lockedUntil != null && lockedUntil.isAfter(Instant.now());
    }
}
