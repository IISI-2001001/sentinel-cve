package com.sentinelcve.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Component;

import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/** Creates the built-in cveadmin (SUPERADMIN) account and applies the one-shot CVEADMIN_RESET_PASSWORD. */
@Component
public class AuthBootstrap {

    private static final Logger log = LoggerFactory.getLogger(AuthBootstrap.class);
    private static final String DEFAULT_PASSWORD = "cveadmin";
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

    private final UserRepository users;
    private final RoleRepository roles;
    private final AuthService authService;
    private final String initialPassword;
    private final String resetPassword;

    public AuthBootstrap(UserRepository users, RoleRepository roles, AuthService authService,
                         @Value("${app.auth.cveadmin-password:}") String initialPassword,
                         @Value("${app.auth.cveadmin-reset-password:}") String resetPassword) {
        this.users = users;
        this.roles = roles;
        this.authService = authService;
        this.initialPassword = initialPassword;
        this.resetPassword = resetPassword;
    }

    /** Must run after the DB schema exists (StateService.initAndLoad). */
    public void run() {
        seedRoles();
        Optional<AppUser> existing = users.findByUsername(AppUser.CVEADMIN_USERNAME);
        if (existing.isEmpty()) {
            createCveadmin();
        } else if (resetPassword != null && !resetPassword.isBlank()) {
            String problem = authService.validatePassword(resetPassword, AppUser.CVEADMIN_USERNAME);
            if (problem != null) {
                log.error("CVEADMIN_RESET_PASSWORD was ignored: {}", problem);
            } else {
                users.setPassword(existing.get().id(), authService.hash(resetPassword));
                authService.audit("WARNING", "cveadmin 密碼已透過 CVEADMIN_RESET_PASSWORD 重設");
                log.warn("cveadmin password was reset from CVEADMIN_RESET_PASSWORD. Remove this variable from .env now, "
                    + "otherwise the password is reset again on every restart.");
            }
        }
    }

    /** First start only: keep existing 'USER' accounts working under an editable, no-permission role. */
    private void seedRoles() {
        if (roles.count() > 0) return;
        Map<String, String> none = new LinkedHashMap<>();
        for (Permissions.Feature f : Permissions.FEATURES) none.put(f.id(), Permissions.NONE);
        roles.insert(new RoleRepository.Role(AppUser.USER, "一般使用者", "由舊版資料遷移；預設無系統管理權限", none));
    }

    private void createCveadmin() {
        String password = initialPassword;
        boolean usingDefault = false;
        if (password == null || password.isBlank()) {
            password = DEFAULT_PASSWORD;
            usingDefault = true;
        } else {
            String problem = authService.validatePassword(password, AppUser.CVEADMIN_USERNAME);
            if (problem != null) {
                log.error("CVEADMIN_PASSWORD was ignored: {} The default password is used instead.", problem);
                password = DEFAULT_PASSWORD;
                usingDefault = true;
            }
        }
        boolean generated = false;

        String hash = authService.hash(password);
        try {
            users.insert("user-cveadmin", "cveadmin", AppUser.CVEADMIN_USERNAME, null, null, AppUser.SUPERADMIN, true, hash);
        } catch (DuplicateKeyException e) {
            users.insert("user-cveadmin", "cveadmin (系統管理員)", AppUser.CVEADMIN_USERNAME, null, null,
                AppUser.SUPERADMIN, true, hash);
        }
        if (usingDefault) {
            log.warn("Built-in account cveadmin created with the DEFAULT password '{}'. Change it immediately after the first login.",
                DEFAULT_PASSWORD);
        } else if (generated) {
            log.warn("""

                ============================================================
                 Built-in account created -> username: cveadmin
                 One-time generated password: {}
                 Log in and change it now (this is shown only once).
                ============================================================""", password);
        } else {
            log.info("Built-in account cveadmin created with the password from CVEADMIN_PASSWORD.");
        }
    }

    /** Used by the loopback-only reset endpoint (scripts/reset-cveadmin.sh). @return error message or null. */
    public String resetCveadmin(String newPassword) {
        String problem = authService.validatePassword(newPassword, AppUser.CVEADMIN_USERNAME);
        if (problem != null) return problem;
        Optional<AppUser> admin = users.findByUsername(AppUser.CVEADMIN_USERNAME);
        if (admin.isEmpty()) return "cveadmin 帳號不存在。";
        users.setPassword(admin.get().id(), authService.hash(newPassword));
        authService.audit("WARNING", "cveadmin 密碼已透過伺服器內部指令重設");
        return null;
    }

    private static String randomPassword(int len) {
        SecureRandom r = new SecureRandom();
        StringBuilder sb = new StringBuilder(len);
        for (int i = 0; i < len; i++) sb.append(ALPHABET.charAt(r.nextInt(ALPHABET.length())));
        return sb.toString();
    }
}
