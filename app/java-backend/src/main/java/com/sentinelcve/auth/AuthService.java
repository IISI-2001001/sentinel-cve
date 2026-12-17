package com.sentinelcve.auth;

import com.sentinelcve.model.EmailNotificationConfig;
import com.sentinelcve.service.LogService;
import com.sentinelcve.service.MailService;
import com.sentinelcve.state.AppState;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    public enum LoginStatus { OK, INVALID, LOCKED }

    public record LoginResult(LoginStatus status, AppUser user) {}

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final LogService logService;
    private final MailService mailService;
    private final AppState state;
    private final int maxFailed;
    private final int lockMinutes;
    private final int minPasswordLength;
    private final int resetTokenMinutes;
    private final String appUrl;
    private final String dummyHash;
    private final SecureRandom random = new SecureRandom();

    public AuthService(UserRepository users, PasswordEncoder encoder, LogService logService, MailService mailService,
                       AppState state,
                       @Value("${app.auth.max-failed-attempts:5}") int maxFailed,
                       @Value("${app.auth.lock-minutes:15}") int lockMinutes,
                       @Value("${app.auth.min-password-length:8}") int minPasswordLength,
                       @Value("${app.auth.reset-token-minutes:30}") int resetTokenMinutes,
                       @Value("${APP_URL:http://localhost}") String appUrl) {
        this.users = users;
        this.encoder = encoder;
        this.logService = logService;
        this.mailService = mailService;
        this.state = state;
        this.maxFailed = maxFailed;
        this.lockMinutes = lockMinutes;
        this.minPasswordLength = minPasswordLength;
        this.resetTokenMinutes = resetTokenMinutes;
        this.appUrl = appUrl.replaceAll("/+$", "");
        this.dummyHash = encoder.encode("dummy-password-for-timing");
    }

    public int minPasswordLength() {
        return minPasswordLength;
    }

    /** Returns an error message if the password violates the policy, otherwise null. */
    public String validatePassword(String password, String username) {
        if (password == null || password.length() < minPasswordLength) {
            return "密碼長度至少需 " + minPasswordLength + " 個字元。";
        }
        if (password.length() > 72) {
            return "密碼長度不可超過 72 個字元。";
        }
        boolean upper = false, lower = false, symbol = false;
        for (char c : password.toCharArray()) {
            if (Character.isUpperCase(c)) upper = true;
            else if (Character.isLowerCase(c)) lower = true;
            else if (!Character.isLetterOrDigit(c) && !Character.isWhitespace(c)) symbol = true;
        }
        if (!upper || !lower || !symbol) {
            return "密碼必須包含大寫字母、小寫字母與符號(例如 !@#$%)。";
        }
        if (username != null && password.equalsIgnoreCase(username)) {
            return "密碼不可與帳號相同。";
        }
        return null;
    }

    public String hash(String password) {
        return encoder.encode(password);
    }

    public LoginResult login(String username, String password, String ip) {
        Optional<AppUser> found = users.findByUsername(username);
        if (found.isEmpty() || !found.get().loginEnabled() || found.get().passwordHash() == null) {
            encoder.matches(password == null ? "" : password, dummyHash); // keep timing similar
            audit("WARNING", "登入失敗(帳號不存在或未開通): " + safe(username) + " 來源 " + ip);
            return new LoginResult(LoginStatus.INVALID, null);
        }
        AppUser user = found.get();
        if (user.isLocked()) {
            audit("WARNING", "登入被拒(帳號鎖定中): " + user.username() + " 來源 " + ip);
            return new LoginResult(LoginStatus.LOCKED, null);
        }
        if (password == null || !encoder.matches(password, user.passwordHash())) {
            users.recordFailure(user.id(), maxFailed, lockMinutes);
            audit("WARNING", "登入失敗(密碼錯誤): " + user.username() + " 來源 " + ip);
            return new LoginResult(LoginStatus.INVALID, null);
        }
        users.recordSuccess(user.id());
        audit("INFO", "登入成功: " + user.username() + " 來源 " + ip);
        return new LoginResult(LoginStatus.OK, users.findById(user.id()).orElse(user));
    }

    public int lockMinutes() {
        return lockMinutes;
    }

    /** @return null on success, otherwise an error message. */
    public String changePassword(AppUser user, String current, String next) {
        if (current == null || !encoder.matches(current, user.passwordHash())) {
            audit("WARNING", "變更密碼失敗(目前密碼錯誤): " + user.username());
            return "目前密碼不正確。";
        }
        String problem = validatePassword(next, user.username());
        if (problem != null) return problem;
        if (encoder.matches(next, user.passwordHash())) return "新密碼不可與目前密碼相同。";
        users.setPassword(user.id(), encoder.encode(next));
        audit("INFO", "使用者變更密碼: " + user.username());
        return null;
    }

    /** Always silent about whether the account exists; cveadmin never gets an Email reset. */
    public boolean forgotPassword(String identifier) {
        EmailNotificationConfig cfg = state.emailConfig;
        boolean smtpConfigured = cfg != null && cfg.getSmtpServer() != null && !cfg.getSmtpServer().isBlank();
        if (identifier == null || identifier.isBlank()) return smtpConfigured;

        Optional<AppUser> found = users.findByUsername(identifier);
        if (found.isEmpty()) found = users.findByEmail(identifier);
        Optional<AppUser> eligible = found
            .filter(u -> u.loginEnabled() && u.passwordHash() != null && !u.isSuperAdmin())
            .filter(u -> u.email() != null && !u.email().isBlank());

        if (eligible.isPresent() && smtpConfigured) {
            AppUser user = eligible.get();
            byte[] raw = new byte[32];
            random.nextBytes(raw);
            String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
            users.saveResetToken(sha256(token), user.id(), resetTokenMinutes);
            String link = appUrl + "/?reset=" + token;
            String body = user.name() + " 您好,\n\n我們收到您重設 SentinelCVE 密碼的請求。請在 " + resetTokenMinutes
                + " 分鐘內開啟以下連結設定新密碼:\n\n" + link
                + "\n\n若這不是您本人的操作,請忽略此信,您的密碼不會被變更。";
            EmailNotificationConfig copy = copy(cfg);
            CompletableFuture.runAsync(() -> {
                try {
                    mailService.sendMail(copy, user.email(), "[SentinelCVE] 重設密碼", body);
                } catch (Exception e) {
                    log.warn("Failed to send password reset mail to user {}: {}", user.id(), e.getMessage());
                }
            });
            audit("INFO", "已寄出重設密碼信: " + user.username());
        } else if (eligible.isPresent()) {
            audit("WARNING", "重設密碼請求失敗: SMTP 尚未設定,請由 cveadmin 手動設定密碼 (" + eligible.get().username() + ")");
        } else {
            audit("INFO", "忘記密碼請求(無符合的帳號): " + safe(identifier));
        }
        return smtpConfigured;
    }

    public boolean resetTokenValid(String token) {
        return token != null && !token.isBlank() && users.resetTokenValid(sha256(token));
    }

    /** @return null on success, otherwise an error message. */
    public String resetPassword(String token, String newPassword) {
        if (token == null || token.isBlank()) return "重設連結無效或已過期。";
        String tokenHash = sha256(token);
        if (!users.resetTokenValid(tokenHash)) return "重設連結無效或已過期。";
        Optional<String> userId = users.consumeResetToken(tokenHash);
        if (userId.isEmpty()) return "重設連結無效或已過期。";
        Optional<AppUser> user = users.findById(userId.get());
        if (user.isEmpty() || user.get().isSuperAdmin() || !user.get().loginEnabled()) return "重設連結無效或已過期。";
        String problem = validatePassword(newPassword, user.get().username());
        if (problem != null) {
            // Token was consumed above; re-issue is cheap, so keep the flow simple and ask to request a new link.
            return problem + "(請重新申請重設連結)";
        }
        users.setPassword(user.get().id(), encoder.encode(newPassword));
        audit("INFO", "使用者透過 Email 重設密碼: " + user.get().username());
        return null;
    }

    public void audit(String level, String message) {
        try {
            logService.addLog("SYSTEM_INFO", level, message, "Auth");
        } catch (Exception e) {
            log.warn("Failed to write audit log: {}", e.getMessage());
        }
    }

    private static String safe(String s) {
        if (s == null) return "";
        String t = s.replaceAll("[\\r\\n\\t]", " ");
        return t.length() > 80 ? t.substring(0, 80) : t;
    }

    private static EmailNotificationConfig copy(EmailNotificationConfig c) {
        EmailNotificationConfig n = new EmailNotificationConfig();
        n.setSmtpServer(c.getSmtpServer());
        n.setSmtpPort(c.getSmtpPort());
        n.setSenderName(c.getSenderName());
        n.setSenderEmail(c.getSenderEmail());
        n.setEnableAuth(c.isEnableAuth());
        n.setUsername(c.getUsername());
        n.setPassword(c.getPassword());
        return n;
    }

    static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
