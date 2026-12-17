package com.sentinelcve.auth;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.Optional;

@Service
public class JwtService {

    private static final Logger log = LoggerFactory.getLogger(JwtService.class);

    private final SecretKey key;
    private final Duration ttl;

    public JwtService(@Value("${app.auth.jwt-secret:}") String secret,
                      @Value("${app.auth.token-hours:8}") long tokenHours,
                      @Value("${app.auth.allow-ephemeral-secret:false}") boolean allowEphemeral) {
        byte[] bytes;
        if (secret == null || secret.isBlank()) {
            if (!allowEphemeral) {
                throw new IllegalStateException(
                    "JWT_SECRET is not set. Set JWT_SECRET (>= 32 chars, e.g. `openssl rand -base64 48`) in .env, "
                        + "or AUTH_ALLOW_EPHEMERAL_SECRET=true for local development only.");
            }
            bytes = new byte[48];
            new SecureRandom().nextBytes(bytes);
            log.warn("JWT_SECRET is not set; using a random per-start secret (all logins are lost on restart). Do not use in production.");
        } else {
            bytes = secret.getBytes(StandardCharsets.UTF_8);
            if (bytes.length < 32) {
                throw new IllegalStateException("JWT_SECRET must be at least 32 characters.");
            }
        }
        this.key = Keys.hmacShaKeyFor(bytes);
        this.ttl = Duration.ofHours(tokenHours);
    }

    public Duration ttl() {
        return ttl;
    }

    public String issue(AppUser user) {
        Instant now = Instant.now();
        return Jwts.builder()
            .subject(user.id())
            .claim("tv", user.tokenVersion())
            .issuedAt(Date.from(now))
            .expiration(Date.from(now.plus(ttl)))
            .signWith(key)
            .compact();
    }

    /** Returns the verified claims, or empty if the token is malformed, tampered with or expired. */
    public Optional<Claims> parse(String token) {
        try {
            return Optional.of(Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload());
        } catch (Exception e) {
            return Optional.empty();
        }
    }
}
