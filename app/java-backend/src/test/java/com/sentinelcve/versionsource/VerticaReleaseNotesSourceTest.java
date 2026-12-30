package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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

    @Test
    void parsesUpdatedDate() {
        assertEquals("2026-12-03", VerticaReleaseNotesSource.parseUpdatedDate("<p><em>Updated 12/3/2026</em></p>"));
        assertNull(VerticaReleaseNotesSource.parseUpdatedDate("<p>no date</p>"));
    }

    private static String topic(String line, String id, String title) {
        return "{\"title\":\"" + title + "\",\"readerUrl\":\"/r/vertica_release_notes/en-us/" + line + ".x/resolved-issues.html\","
            + "\"contentApiEndpoint\":\"/c/" + id + "\"}";
    }

    private static VerticaReleaseNotesSource sourceWith(Map<String, String> responses, List<String> requested) {
        return new VerticaReleaseNotesSource(new SourceHttp() {
            @Override
            public String get(String url) {
                requested.add(url);
                for (Map.Entry<String, String> r : responses.entrySet()) if (url.endsWith(r.getKey())) return r.getValue();
                throw new IllegalStateException("unexpected " + url);
            }
        });
    }

    @Test
    void fetchUsesPerPatchTopicsAndFetchesOncePerLine() throws Exception {
        String topics = "[" + String.join(",",
            topic("26.3", "empty33", "Resolved issues"), topic("26.3", "p0", "26.3.0-0"), topic("26.3", "p3", "26.3.0-3"),
            topic("26.3", "p10", "26.3.0-10"), topic("26.2", "empty22", "Resolved issues"), topic("26.2", "q1", "26.2.0-1")) + "]";
        Map<String, String> responses = new LinkedHashMap<>();
        responses.put("/api/khub/maps", "[{\"id\":\"BOOK\",\"metadata\":[{\"key\":\"ft:prettyUrl\",\"values\":[\"vertica_release_notes/en-us\"]}]}]");
        responses.put("/api/khub/maps/BOOK/topics", topics);
        responses.put("/c/p10", "<p><em>Updated 12/20/2026</em></p>");
        responses.put("/c/q1", "<p>no date here</p>");
        List<String> requested = new ArrayList<>();

        List<VersionEntry> out = sourceWith(responses, requested).fetch(Map.of());

        assertEquals(2, out.size());
        assertEquals("26.3.0-10", out.get(0).version());
        assertEquals("26.3", out.get(0).versionLine());
        assertEquals("2026-12-20", out.get(0).releaseDate());
        assertEquals("26.2.0-1", out.get(1).version());
        assertNull(out.get(1).releaseDate());
        assertEquals(1, requested.stream().filter(u -> u.endsWith("/c/p10")).count());
        assertTrue(requested.stream().noneMatch(u -> u.endsWith("/c/empty33") || u.endsWith("/c/p3")));
    }

    @Test
    void fetchFallsBackToLegacySingleTopic() throws Exception {
        String topics = "[" + topic("26.3", "legacy", "Resolved issues") + "]";
        Map<String, String> responses = new LinkedHashMap<>();
        responses.put("/api/khub/maps", "[{\"id\":\"BOOK\",\"metadata\":[{\"key\":\"ft:prettyUrl\",\"values\":[\"vertica_release_notes/en-us\"]}]}]");
        responses.put("/api/khub/maps/BOOK/topics", topics);
        responses.put("/c/legacy", PAGE);

        List<VersionEntry> out = sourceWith(responses, new ArrayList<>()).fetch(Map.of());

        assertEquals(1, out.size());
        assertEquals("26.3.0-10", out.get(0).version());
    }

    @Test
    void fetchThrowsWhenNothingParsable() {
        String topics = "[" + topic("26.3", "empty33", "Resolved issues") + "]";
        Map<String, String> responses = new LinkedHashMap<>();
        responses.put("/api/khub/maps", "[{\"id\":\"BOOK\",\"metadata\":[{\"key\":\"ft:prettyUrl\",\"values\":[\"vertica_release_notes/en-us\"]}]}]");
        responses.put("/api/khub/maps/BOOK/topics", topics);
        responses.put("/c/empty33", "<div></div>");

        assertThrows(IllegalStateException.class, () -> sourceWith(responses, new ArrayList<>()).fetch(Map.of()));
    }
}
