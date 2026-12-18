package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class VerticaReleaseNotesSourceTest {

    private static final String PAGE = """
        <h2>26.3.0-3 Updated 12/3/2026</h2><table><tr><td>120409</td></tr></table>
        <h2>26.3.0-10 Updated 12/20/2026</h2>
        <h2>26.3.0-2 Updated 10/9/2026</h2><h2>26.3.0-0 Updated 9/1/2026</h2>
        <p>see also 25.4.0-9 Updated 1/1/2026</p>""";

    @Test
    void picksNewestPatchOfLine() {
        VersionEntry e = VerticaReleaseNotesSource.parseResolvedIssues(PAGE, "26.3", "u");
        assertEquals("26.3.0-10", e.version());
        assertEquals("26.3", e.versionLine());
        assertEquals("2026-12-20", e.releaseDate());
    }

    @Test
    void nullWhenNoPatchForLine() {
        assertNull(VerticaReleaseNotesSource.parseResolvedIssues("<p>none</p>", "26.3", "u"));
        assertNull(VerticaReleaseNotesSource.parseResolvedIssues(PAGE, "27.1", "u"));
    }

    @Test
    void matchesAndCompares() {
        assertTrue(new VerticaReleaseNotesSource(null).matches("Vertica"));
        assertEquals("26.3", ProductProviderService.lineOf("26.3.0-3"));
        assertTrue(ProductProviderService.compareVersions("26.3.0-10", "26.3.0-3") > 0);
        assertTrue(ProductProviderService.inLine("26.3.0-3", "26.3"));
    }
}
