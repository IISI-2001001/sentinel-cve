package com.sentinelcve.auth;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.InetAddress;

/**
 * Server-side cveadmin password recovery. Only reachable from inside the backend container
 * (loopback, no proxy headers) - used by scripts/reset-cveadmin.sh via `docker compose exec`.
 * Nginx only proxies /api, so this path is never exposed externally.
 */
@RestController
@RequestMapping("/internal")
public class InternalAdminController {

    private final AuthBootstrap bootstrap;

    public InternalAdminController(AuthBootstrap bootstrap) {
        this.bootstrap = bootstrap;
    }

    @PostMapping("/reset-cveadmin")
    public ResponseEntity<String> reset(@RequestBody(required = false) String newPassword, HttpServletRequest request) {
        if (!isLoopback(request)) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
        String problem = bootstrap.resetCveadmin(newPassword == null ? null : newPassword.strip());
        if (problem != null) return ResponseEntity.badRequest().body(problem);
        return ResponseEntity.ok("OK");
    }

    private static boolean isLoopback(HttpServletRequest request) {
        if (request.getHeader("X-Forwarded-For") != null || request.getHeader("X-Real-IP") != null
            || request.getHeader("Forwarded") != null) {
            return false;
        }
        try {
            return InetAddress.getByName(request.getRemoteAddr()).isLoopbackAddress();
        } catch (Exception e) {
            return false;
        }
    }
}
