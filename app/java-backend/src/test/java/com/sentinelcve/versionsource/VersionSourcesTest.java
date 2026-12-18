package com.sentinelcve.versionsource;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

class VersionSourcesTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void endOfLifeKeepsMaintainedLinesAndLtsFlag() throws Exception {
        String json = """
            {"result":{"releases":[
              {"name":"8.4","isLts":true,"isEol":false,"latest":{"name":"8.4.3","date":"2026-10-01"}},
              {"name":"8.0","isLts":false,"isEol":false,"latest":{"name":"8.0.40","date":"2026-09-01"}},
              {"name":"5.7","isLts":false,"isEol":true,"latest":{"name":"5.7.44","date":"2023-01-01"}}]}}
            """;
        List<VersionEntry> lines = new EndOfLifeSource(null, mapper).parse(mapper.readTree(json), "mysql");

        assertEquals(2, lines.size());
        assertEquals("LTS", lines.get(0).channel());
        assertEquals("8.0.40", lines.get(1).version());
    }

    @Test
    void feedExtractsVersionsPerLineFromAtomAndAppliesLts() throws Exception {
        String atom = """
            <feed xmlns="http://www.w3.org/2005/Atom"><title>Product releases</title>
              <entry><title>Product 3.10.0.5 released</title><updated>2026-12-01T00:00:00Z</updated><link href="https://x/3.10.0.5"/></entry>
              <entry><title>Product 3.10.0.2 released</title><updated>2026-10-01T00:00:00Z</updated><link href="https://x/3.10.0.2"/></entry>
              <entry><title>Product 3.4.3.1-rc1</title><updated>2026-09-01T00:00:00Z</updated><link href="https://x/rc"/></entry>
              <entry><title>Product 3.4.2.0</title><updated>2026-08-01T00:00:00Z</updated><link href="https://x/3.4.2.0"/></entry>
            </feed>
            """;
        List<VersionEntry> lines = new FeedSource(null).parse(atom, "https://x/feed", Map.of("ltsLines", "3.10"));

        assertEquals(2, lines.size());
        assertEquals("3.10.0.5", lines.get(0).version());
        assertEquals("LTS", lines.get(0).channel());
        assertEquals("https://x/3.10.0.5", lines.get(0).sourceUrl());
        assertEquals("3.4.2.0", lines.get(1).version());
        assertEquals("Stable", lines.get(1).channel());
    }

    @Test
    void feedRejectsDoctypeToBlockXxe() {
        String evil = "<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY a \"b\">]><feed><entry><title>1.2.3</title></entry></feed>";
        assertThrows(Exception.class, () -> new FeedSource(null).parse(evil, "u", Map.of()));
    }

    @Test
    void jsonPathSupportsWildcardAndRegex() throws Exception {
        var root = mapper.readTree("{\"releases\":[{\"version\":\"v2.1.0\"},{\"version\":\"v2.0.9\"},{\"version\":\"v1.9.1\"}]}");
        List<VersionEntry> lines = new JsonUrlSource(null, mapper).parse(root, "u", "$.releases[*].version", Map.of());

        assertEquals(List.of("2.1.0", "2.0.9", "1.9.1"), lines.stream().map(VersionEntry::version).toList());
        assertEquals(1, JsonUrlSource.select(root, "$.releases[0].version").size());
    }

    @Test
    void githubTagExtractionSkipsNonVersionTags() {
        assertEquals("7.4.1", GithubReleasesSource.extract("v7.4.1", null));
        assertNull(GithubReleasesSource.extract("nightly-build", null));
        assertEquals("3.4.2", GithubReleasesSource.extract("release-3.4.2", Pattern.compile("release-(\\d+\\.\\d+\\.\\d+)")));
    }

    @Test
    void prereleaseDetectionDoesNotMatchInsideWords() {
        assertFalse(VersionLines.stable("1.2.3-rc1"));
        assertFalse(VersionLines.stable("2.0.0-beta.2"));
        assertTrue(VersionLines.stable("Express 4.1.0"));
    }

    @Test
    void postgresParsesNewestMinorPerMajor() {
        String html = "<a href=\"/docs/release/16.4/\">16.4</a><a href=\"/docs/release/16.6/\">16.6</a><a href=\"/docs/release/15.10/\">15.10</a>"
            + "<a href=\"/docs/release/9.6.24/\">old</a>";
        List<VersionEntry> lines = new PostgreSqlReleasesSource(null).parse(html);

        assertEquals(List.of("16.6", "15.10"), lines.stream().map(VersionEntry::version).toList());
    }
}
