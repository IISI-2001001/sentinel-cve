package com.sentinelcve.auth;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LoginRateLimiterTest {

    @Test
    void blocksAfterMaxFailuresAndRecoversAfterWindow() {
        LoginRateLimiter l = new LoginRateLimiter(3, 60);
        long t = 1_000_000L;
        for (int i = 0; i < 3; i++) {
            assertEquals(0, l.retryAfterSeconds("1.1.1.1", t));
            l.recordFailure("1.1.1.1", t);
        }
        assertTrue(l.retryAfterSeconds("1.1.1.1", t + 1000) > 0);
        assertEquals(0, l.retryAfterSeconds("2.2.2.2", t + 1000));
        assertEquals(0, l.retryAfterSeconds("1.1.1.1", t + 61_000));
    }
}
