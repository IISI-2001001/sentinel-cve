package com.sentinelcve.provider;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class VersionLineTest {

    @Test
    void lineIsMajorMinor() {
        assertEquals("3.10", ProductProviderService.lineOf("3.10.0.5"));
        assertEquals("16", ProductProviderService.lineOf("16"));
        assertEquals("1.28", ProductProviderService.lineOf("v1.28.0"));
    }

    @Test
    void inLineMatchesWholeSegmentsOnly() {
        assertTrue(ProductProviderService.inLine("3.10.0.2", "3.10"));
        assertTrue(ProductProviderService.inLine("16.4", "16"));
        assertTrue(ProductProviderService.inLine("v3.10", "3.10"));
        assertFalse(ProductProviderService.inLine("3.100.0", "3.10"));
        assertFalse(ProductProviderService.inLine("160.1", "16"));
        assertFalse(ProductProviderService.inLine(null, "3.10"));
    }
}
