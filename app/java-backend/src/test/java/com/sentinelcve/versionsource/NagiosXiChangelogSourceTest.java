package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class NagiosXiChangelogSourceTest {

    private static final String PAGE = """
        <html><head><script type="application/ld+json">{"mainEntity":{"@type":"ItemList","itemListElement":[
        {"@type":"ListItem","position":1,"name":"Nagios XI 2026R2.1.1","url":"https:\\/\\/www.nagios.com\\/changelog\\/nagios-xi\\/2026r2-1-1\\/"},
        {"@type":"ListItem","position":2,"name":"Nagios XI 2026R2.1","url":"https://www.nagios.com/changelog/nagios-xi/2026r2-1/"},
        {"@type":"ListItem","position":3,"name":"Nagios XI 2026R2","url":"https://www.nagios.com/changelog/nagios-xi/nagios-xi-2026r2/"},
        {"@type":"ListItem","position":4,"name":"Nagios XI 2026R1.7","url":"https://www.nagios.com/changelog/nagios-xi/2026r1-7/"},
        {"@type":"ListItem","position":5,"name":"Nagios XI 2024R1.10","url":"https://www.nagios.com/changelog/nagios-xi/2024r1-10/"},
        {"@type":"ListItem","position":6,"name":"Nagios XI 2024R1.4","url":"https://www.nagios.com/changelog/nagios-xi/2024r1-4/"}
        ]}}</script></head><body>
        <p class="ncl-latest">latest <strong>2026R2.1.1</strong>, released <time datetime="2026-12-17">December 17, 2026</time>.</p>
        </body></html>""";

    @Test
    void picksNewestPerLine() {
        List<VersionEntry> out = NagiosXiChangelogSource.parse(PAGE, 6);
        assertEquals(List.of("2026R2.1.1", "2026R1.7", "2024R1.10"), out.stream().map(VersionEntry::version).toList());
        assertEquals(List.of("2026R2", "2026R1", "2024R1"), out.stream().map(VersionEntry::versionLine).toList());
        assertEquals("2026-12-17", out.get(0).releaseDate());
        assertEquals("https://www.nagios.com/changelog/nagios-xi/2026r2-1-1/", out.get(0).sourceUrl());
        assertNull(out.get(1).releaseDate());
    }

    @Test
    void rejectsWafAndMissingList() {
        assertThrows(IllegalStateException.class, () -> NagiosXiChangelogSource.parse("<title>Just a moment...</title>", 6));
        assertThrows(IllegalStateException.class, () -> NagiosXiChangelogSource.parse("<html>nothing</html>", 6));
    }

    @Test
    void matchesProductName() {
        NagiosXiChangelogSource s = new NagiosXiChangelogSource(null);
        assertTrue(s.matches("Nagios XI"));
        assertTrue(s.matches("nagios-xi"));
        assertFalse(s.matches("Nagios Core"));
    }

    @Test
    void yearReleaseVersionsCompareAndGroup() {
        assertEquals("2026R2", ProductProviderService.lineOf("2026R2.1.1"));
        assertEquals("2024R1", ProductProviderService.lineOf("2024R1.10"));
        assertTrue(ProductProviderService.compareVersions("2024R1.10", "2024R1.4") > 0);
        assertTrue(ProductProviderService.compareVersions("2024R2", "2024R1.10") > 0);
        assertTrue(ProductProviderService.compareVersions("2026R1.1", "2025R2.9") > 0);
        assertTrue(ProductProviderService.inLine("2026R2.1", "2026R2"));
        assertFalse(ProductProviderService.inLine("2026R1.7", "2026R2"));
        assertEquals("3.10", ProductProviderService.lineOf("3.10.0.5"));
    }
}
