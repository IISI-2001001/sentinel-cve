package com.sentinelcve.auth;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public class UserRepository {

    private static final String COLUMNS = "id, name, username, email, department, role, login_enabled, password_hash, "
        + "token_version, failed_attempts, locked_until, created_at, last_login_at";

    private final JdbcTemplate jdbc;

    public UserRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static Instant instant(Timestamp ts) {
        return ts == null ? null : ts.toInstant();
    }

    private final RowMapper<AppUser> mapper = (rs, i) -> new AppUser(
        rs.getString("id"), rs.getString("name"), rs.getString("username"), rs.getString("email"),
        rs.getString("department"), rs.getString("role"), rs.getBoolean("login_enabled"),
        rs.getString("password_hash"), rs.getInt("token_version"), rs.getInt("failed_attempts"),
        instant(rs.getTimestamp("locked_until")), instant(rs.getTimestamp("created_at")),
        instant(rs.getTimestamp("last_login_at")));

    public List<AppUser> list() {
        return jdbc.query("SELECT " + COLUMNS + " FROM users ORDER BY (role = 'SUPERADMIN') DESC, name ASC", mapper);
    }

    public Optional<AppUser> findById(String id) {
        return jdbc.query("SELECT " + COLUMNS + " FROM users WHERE id = ?", mapper, id).stream().findFirst();
    }

    public Optional<AppUser> findByUsername(String username) {
        if (username == null) return Optional.empty();
        return jdbc.query("SELECT " + COLUMNS + " FROM users WHERE lower(username) = lower(?)", mapper, username.trim())
            .stream().findFirst();
    }

    public Optional<AppUser> findByEmail(String email) {
        if (email == null) return Optional.empty();
        return jdbc.query("SELECT " + COLUMNS + " FROM users WHERE lower(email) = lower(?) ORDER BY created_at ASC LIMIT 1",
            mapper, email.trim()).stream().findFirst();
    }

    public Optional<AppUser> findSuperAdmin() {
        return jdbc.query("SELECT " + COLUMNS + " FROM users WHERE role = 'SUPERADMIN' LIMIT 1", mapper).stream().findFirst();
    }

    public void insert(String id, String name, String username, String email, String department, String role,
                       boolean loginEnabled, String passwordHash) {
        jdbc.update("""
            INSERT INTO users (id, name, username, email, department, role, login_enabled, password_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, id, name, username, email, department, role, loginEnabled, passwordHash);
    }

    /** Updates profile fields; bumps token_version when login is being disabled so existing logins die. */
    public void updateProfile(String id, String name, String username, String email, String department,
                              boolean loginEnabled) {
        jdbc.update("""
            UPDATE users SET name = ?, username = ?, email = ?, department = ?,
              token_version = token_version + CASE WHEN login_enabled AND NOT ? THEN 1 ELSE 0 END,
              login_enabled = ?
            WHERE id = ?
            """, name, username, email, department, loginEnabled, loginEnabled, id);
    }

    public void setRole(String id, String role) {
        jdbc.update("UPDATE users SET role = ? WHERE id = ?", role, id);
    }

    /** Sets a new password, invalidates existing logins and clears lockout. */
    public void setPassword(String id, String passwordHash) {
        jdbc.update("""
            UPDATE users SET password_hash = ?, token_version = token_version + 1,
              failed_attempts = 0, locked_until = NULL WHERE id = ?
            """, passwordHash, id);
    }

    public void recordFailure(String id, int maxAttempts, int lockMinutes) {
        jdbc.update("""
            UPDATE users SET
              locked_until = CASE WHEN failed_attempts + 1 >= ? THEN now() + (? * interval '1 minute') ELSE locked_until END,
              failed_attempts = CASE WHEN failed_attempts + 1 >= ? THEN 0 ELSE failed_attempts + 1 END
            WHERE id = ?
            """, maxAttempts, lockMinutes, maxAttempts, id);
    }

    public void recordSuccess(String id) {
        jdbc.update("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = ?", id);
    }

    public void unlock(String id) {
        jdbc.update("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?", id);
    }

    public void delete(String id) {
        jdbc.update("DELETE FROM password_reset_tokens WHERE user_id = ?", id);
        jdbc.update("DELETE FROM users WHERE id = ? AND lower(coalesce(username, '')) <> 'cveadmin'", id);
    }

    public void saveResetToken(String tokenHash, String userId, int minutes) {
        jdbc.update("DELETE FROM password_reset_tokens WHERE user_id = ? OR expires_at < now()", userId);
        jdbc.update("INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, now() + (? * interval '1 minute'))",
            tokenHash, userId, minutes);
    }

    /** Atomically consumes a valid token and returns the owning user id. */
    public Optional<String> consumeResetToken(String tokenHash) {
        return jdbc.query("""
            UPDATE password_reset_tokens SET used = TRUE
            WHERE token_hash = ? AND used = FALSE AND expires_at > now() RETURNING user_id
            """, (rs, i) -> rs.getString("user_id"), tokenHash).stream().findFirst();
    }

    public boolean resetTokenValid(String tokenHash) {
        Integer n = jdbc.queryForObject(
            "SELECT count(*) FROM password_reset_tokens WHERE token_hash = ? AND used = FALSE AND expires_at > now()",
            Integer.class, tokenHash);
        return n != null && n > 0;
    }
}
