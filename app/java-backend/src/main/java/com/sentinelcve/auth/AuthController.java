package com.sentinelcve.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final JwtService jwtService;
    private final UserRepository users;
    private final PermissionService permissions;
    private final LoginRateLimiter limiter;

    public AuthController(AuthService authService, JwtService jwtService, UserRepository users,
                          PermissionService permissions, LoginRateLimiter limiter) {
        this.limiter = limiter;
        this.permissions = permissions;
        this.authService = authService;
        this.jwtService = jwtService;
        this.users = users;
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody(required = false) Map<String, Object> body,
                                   HttpServletRequest request, HttpServletResponse response) {
        Map<String, Object> b = body != null ? body : Map.of();
        String username = str(b.get("username"));
        String password = str(b.get("password"));
        String ip = clientIp(request);
        long wait = limiter.retryAfterSeconds(ip, System.currentTimeMillis());
        if (wait > 0) {
            authService.audit("WARNING", "登入被拒(來源 IP 失敗次數過多): " + ip);
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(wait))
                .body(error("嘗試次數過多,請於 " + wait + " 秒後再試。"));
        }
        AuthService.LoginResult result = authService.login(username, password, ip);
        if (result.status() != AuthService.LoginStatus.OK) limiter.recordFailure(ip, System.currentTimeMillis());
        if (result.status() == AuthService.LoginStatus.LOCKED) {
            return ResponseEntity.status(HttpStatus.LOCKED)
                .body(error("登入失敗次數過多,帳號已暫時鎖定,請於 " + authService.lockMinutes() + " 分鐘後再試。"));
        }
        if (result.status() != AuthService.LoginStatus.OK) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(error("帳號或密碼錯誤。"));
        }
        setCookie(response, request, jwtService.issue(result.user()), jwtService.ttl());
        return ResponseEntity.ok(sessionDto(result.user()));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpServletRequest request, HttpServletResponse response) {
        setCookie(response, request, "", Duration.ZERO);
        return ResponseEntity.ok(Map.of("success", true));
    }

    @GetMapping("/me")
    public ResponseEntity<?> me() {
        AppUser user = current();
        if (user == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        return ResponseEntity.ok(sessionDto(user));
    }

    @PostMapping("/change-password")
    public ResponseEntity<?> changePassword(@RequestBody(required = false) Map<String, Object> body,
                                            HttpServletRequest request, HttpServletResponse response) {
        AppUser user = current();
        if (user == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        Map<String, Object> b = body != null ? body : Map.of();
        String problem = authService.changePassword(user, str(b.get("currentPassword")), str(b.get("newPassword")));
        if (problem != null) return ResponseEntity.badRequest().body(error(problem));
        // The old cookie is now invalid (token_version bumped); keep this session alive with a fresh one.
        users.findById(user.id()).ifPresent(u -> setCookie(response, request, jwtService.issue(u), jwtService.ttl()));
        return ResponseEntity.ok(Map.of("success", true));
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<?> forgotPassword(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body != null ? body : Map.of();
        boolean smtpConfigured = authService.forgotPassword(str(b.get("identifier")));
        LinkedHashMap<String, Object> out = new LinkedHashMap<>();
        out.put("success", true);
        out.put("emailConfigured", smtpConfigured);
        out.put("message", "若帳號存在且已登錄 Email,重設連結將寄至該信箱。");
        return ResponseEntity.ok(out);
    }

    @GetMapping("/reset-password/validate")
    public ResponseEntity<?> validateReset(@RequestParam String token) {
        return ResponseEntity.ok(Map.of("valid", authService.resetTokenValid(token)));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<?> resetPassword(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body != null ? body : Map.of();
        String problem = authService.resetPassword(str(b.get("token")), str(b.get("newPassword")));
        if (problem != null) return ResponseEntity.badRequest().body(error(problem));
        return ResponseEntity.ok(Map.of("success", true));
    }

    private Map<String, Object> sessionDto(AppUser u) {
        LinkedHashMap<String, Object> m = new LinkedHashMap<>(userDto(u));
        m.put("permissions", permissions.permissionsOf(u));
        return m;
    }

    public static AppUser current() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof AppUser u ? u : null;
    }

    public static Map<String, Object> userDto(AppUser u) {
        LinkedHashMap<String, Object> m = new LinkedHashMap<>();
        m.put("id", u.id());
        m.put("name", u.name());
        m.put("username", u.username());
        m.put("email", u.email());
        m.put("department", u.department());
        m.put("role", u.role());
        return m;
    }

    private void setCookie(HttpServletResponse response, HttpServletRequest request, String value, Duration maxAge) {
        boolean secure = request.isSecure() || "https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto"));
        ResponseCookie cookie = ResponseCookie.from(JwtAuthFilter.COOKIE_NAME, value)
            .httpOnly(true).secure(secure).sameSite("Lax").path("/").maxAge(maxAge).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    /** nginx overwrites X-Client-IP with the address appended by the ALB, so client-supplied XFF values are never trusted. */
    private static String clientIp(HttpServletRequest request) {
        String ip = request.getHeader("X-Client-IP");
        if (ip != null && !ip.isBlank()) return ip.trim();
        return request.getRemoteAddr();
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    static Map<String, Object> error(String message) {
        return Map.of("error", message);
    }
}
