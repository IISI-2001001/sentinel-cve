package com.sentinelcve.auth;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import java.util.Set;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
public class SecurityConfig {

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(11);
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, JwtService jwtService, UserRepository users,
                                                   PermissionService permissions)
        throws Exception {
        http
            .csrf(csrf -> csrf.disable()) // replaced by the custom-header check in JwtAuthFilter + SameSite cookie
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .httpBasic(b -> b.disable())
            .formLogin(f -> f.disable())
            .logout(l -> l.disable())
            .exceptionHandling(e -> e
                .authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED))
                .accessDeniedHandler((req, res, ex) -> {
                    res.setStatus(HttpStatus.FORBIDDEN.value());
                    res.setContentType("application/json;charset=UTF-8");
                    res.getWriter().write("{\"error\":\"沒有權限執行此操作。\"}");
                }))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/health", "/api/auth/login", "/api/auth/logout", "/api/auth/forgot-password",
                    "/api/auth/reset-password", "/api/auth/reset-password/validate").permitAll()
                .requestMatchers("/api/schedule/**").access(feature(permissions, "schedule"))
                .requestMatchers("/api/cpe-cache/**").access(feature(permissions, "cpe-management"))
                .requestMatchers("/api/system/version-monitor/**").access(feature(permissions, "version-monitor"))
                .requestMatchers("/api/system/db-config/**").access(feature(permissions, "db-config"))
                .requestMatchers("/api/nvd/**").access(feature(permissions, "nvd-api"))
                .requestMatchers("/api/email/**").access(feature(permissions, "email-smtp"))
                .requestMatchers("/api/logs/**").access(feature(permissions, "logs"))
                .requestMatchers("/api/system/**", "/api/teams/**", "/api/users/**", "/api/roles/**")
                    .hasRole(AppUser.SUPERADMIN)
                .requestMatchers(HttpMethod.POST, "/api/org-directory/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers(HttpMethod.PUT, "/api/org-directory/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers(HttpMethod.DELETE, "/api/org-directory/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers("/api/**").authenticated()
                .anyRequest().permitAll())
            .addFilterBefore(new JwtAuthFilter(jwtService, users), UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS");

    /** GET/HEAD/OPTIONS need 'view' on the feature; any other method needs 'manage'. */
    private static AuthorizationManager<RequestAuthorizationContext> feature(PermissionService permissions, String feature) {
        return (authentication, context) -> {
            var auth = authentication.get();
            if (auth == null || !(auth.getPrincipal() instanceof AppUser user)) return new AuthorizationDecision(false);
            boolean write = !SAFE_METHODS.contains(context.getRequest().getMethod());
            return new AuthorizationDecision(permissions.can(user, feature, write));
        };
    }
}
