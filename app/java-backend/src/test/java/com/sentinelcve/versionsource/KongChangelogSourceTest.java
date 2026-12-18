package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class KongChangelogSourceTest {

    private static final String POLICY = """
        <html><body><div class="tabs" data-tab-group="gateway-version">
          <button data-slug="3-15">3.15</button>
          <button data-slug="3-14-lts">3.14 LTS</button>
          <button data-slug="3-10-lts">3.10</button>
        </div></body></html>""";

    private static final String CHANGELOG = """
        <html><body><main>
          <h2>3.15.0.3</h2><p>Release date: 2026/08/10</p>
          <h2>3.14.0.19</h2><p>Release date: 2026/08/01</p><ul><li><p>fix</p></li></ul>
          <h2>3.14.0.18</h2><p>Release date: 2026/07/01</p>
          <h2>3.10.0.9</h2><div><p>Release date: 2026/06/05</p></div>
          <h2>Overview</h2>
        </main></body></html>""";

    @Test
    void parsesLtsFromTextAndSlug() {
        assertEquals(Set.of("3.14", "3.10"), KongChangelogSource.parseLts(POLICY));
    }

    @Test
    void ltsPageWithoutTabsOrWafFails() {
        assertThrows(IllegalStateException.class, () -> KongChangelogSource.parseLts("<html>ok</html>"));
        assertThrows(IllegalStateException.class, () -> KongChangelogSource.parseLts("<title>Just a moment...</title>"));
    }

    @Test
    void keepsNewestPatchOfEachLtsLineOnly() {
        List<VersionEntry> out = KongChangelogSource.parseChangelog(CHANGELOG, Set.of("3.14", "3.10"));
        assertEquals(2, out.size());
        VersionEntry v314 = out.stream().filter(e -> e.versionLine().equals("3.14")).findFirst().orElseThrow();
        assertEquals("3.14.0.19", v314.version());
        assertEquals("LTS", v314.channel());
        assertEquals("2026-08-01", v314.releaseDate());
        assertTrue(v314.sourceUrl().endsWith("#3-14-0-19"));
        assertEquals("2026-06-05", out.stream().filter(e -> e.versionLine().equals("3.10")).findFirst().orElseThrow().releaseDate());
    }
}
