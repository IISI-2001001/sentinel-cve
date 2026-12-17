package com.sentinelcve.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Set;

/**
 * Authenticates /api requests from the HttpOnly login cookie and enforces a custom header on
 * state-changing requests (CSRF defence in addition to SameSite=Lax).
 */
public class JwtAuthFilter extends OncePerRequestFilter {

    public static final String COOKIE_NAME = "sc_token";
    public static final String CSRF_HEADER = "X-Requested-With";
    public static final String CSRF_VALUE = "SentinelCVE";
    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS");

    private final JwtService jwtService;
    private final UserRepository users;

    public JwtAuthFilter(JwtService jwtService, UserRepository users) {
        this.jwtService = jwtService;
        this.users = users;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        if (!SAFE_METHODS.contains(request.getMethod()) && !CSRF_VALUE.equals(request.getHeader(CSRF_HEADER))) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"error\":\"Missing CSRF header.\"}");
            return;
        }

        String token = readToken(request);
        if (token != null) {
            jwtService.parse(token).ifPresent(claims -> {
                users.findById(claims.getSubject())
                    .filter(u -> u.loginEnabled() && u.passwordHash() != null)
                    .filter(u -> Integer.valueOf(u.tokenVersion()).equals(claims.get("tv", Integer.class)))
                    .ifPresent(u -> SecurityContextHolder.getContext().setAuthentication(
                        new UsernamePasswordAuthenticationToken(u, null,
                            List.of(new SimpleGrantedAuthority("ROLE_" + u.role())))));
            });
        }
        chain.doFilter(request, response);
    }

    private static String readToken(HttpServletRequest request) {
        if (request.getCookies() == null) return null;
        for (Cookie c : request.getCookies()) {
            if (COOKIE_NAME.equals(c.getName())) return c.getValue();
        }
        return null;
    }
}
