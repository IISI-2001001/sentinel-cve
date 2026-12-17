package com.sentinelcve.auth;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
public class SecurityConfig {

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(11);
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, JwtService jwtService, UserRepository users)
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
                .requestMatchers("/api/system/**", "/api/email/**", "/api/nvd/**", "/api/teams/**",
                    "/api/schedule/**", "/api/cpe-cache/**", "/api/logs/**", "/api/users/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers(HttpMethod.POST, "/api/org-directory/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers(HttpMethod.PUT, "/api/org-directory/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers(HttpMethod.DELETE, "/api/org-directory/**").hasRole(AppUser.SUPERADMIN)
                .requestMatchers("/api/**").authenticated()
                .anyRequest().permitAll())
            .addFilterBefore(new JwtAuthFilter(jwtService, users), UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }
}
