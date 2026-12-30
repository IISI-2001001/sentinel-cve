package com.sentinelcve.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

/** Sliding-window limit on failed logins per client IP; also counts attempts against non-existent accounts. */
@Component
public class LoginRateLimiter {

    private final int maxFailures;
    private final long windowMillis;
    private final ConcurrentHashMap<String, Deque<Long>> failures = new ConcurrentHashMap<>();

    public LoginRateLimiter(@Value("${app.auth.ip-max-failures:10}") int maxFailures,
                            @Value("${app.auth.ip-window-seconds:60}") int windowSeconds) {
        this.maxFailures = maxFailures;
        this.windowMillis = windowSeconds * 1000L;
    }

    /** @return seconds the caller must wait, or 0 when the IP may try again. */
    public long retryAfterSeconds(String ip, long now) {
        Deque<Long> q = failures.get(ip);
        if (q == null) return 0;
        synchronized (q) {
            prune(q, now);
            if (q.size() < maxFailures) return 0;
            return Math.max(1, (q.peekFirst() + windowMillis - now + 999) / 1000);
        }
    }

    public void recordFailure(String ip, long now) {
        if (failures.size() > 10_000) failures.entrySet().removeIf(e -> isStale(e.getValue(), now));
        Deque<Long> q = failures.computeIfAbsent(ip, k -> new ArrayDeque<>());
        synchronized (q) {
            prune(q, now);
            q.addLast(now);
        }
    }

    private boolean isStale(Deque<Long> q, long now) {
        synchronized (q) {
            prune(q, now);
            return q.isEmpty();
        }
    }

    private void prune(Deque<Long> q, long now) {
        while (!q.isEmpty() && now - q.peekFirst() >= windowMillis) q.removeFirst();
    }
}
