package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 版本來源 adapter 共用的版本線整理工具。 */
public final class VersionLines {

    private static final Pattern PRERELEASE = Pattern.compile("(?<![a-z])(?:alpha|beta|preview|pre|rc|snapshot|nightly|dev|milestone)(?![a-z])", Pattern.CASE_INSENSITIVE);
    public static final int DEFAULT_MAX_LINES = 6;

    private VersionLines() {
    }

    public record Candidate(String version, String date, String url) {
    }

    public static boolean stable(String version) {
        return version != null && !PRERELEASE.matcher(version).find();
    }

    /** 每條版本線（major.minor）取最新一版，再保留版本線號最大的 maxLines 條。 */
    public static List<VersionEntry> newestPerLine(List<Candidate> candidates, int maxLines, String fallbackUrl) {
        Map<String, Candidate> best = new LinkedHashMap<>();
        for (Candidate c : candidates) {
            if (c.version() == null || !Pattern.compile("\\d").matcher(c.version()).find() || !stable(c.version())) continue;
            best.merge(ProductProviderService.lineOf(c.version()), c,
                (a, b) -> ProductProviderService.compareVersions(a.version(), b.version()) >= 0 ? a : b);
        }
        List<VersionEntry> out = new ArrayList<>();
        for (Map.Entry<String, Candidate> e : best.entrySet()) {
            Candidate c = e.getValue();
            out.add(new VersionEntry(c.version(), e.getKey(), "Stable", c.date(), c.url() != null ? c.url() : fallbackUrl));
        }
        out.sort(Comparator.comparing((VersionEntry v) -> v.version(), ProductProviderService::compareVersions).reversed());
        return out.size() > maxLines ? new ArrayList<>(out.subList(0, maxLines)) : out;
    }

    public static int maxLines(Map<String, String> params) {
        try {
            int n = Integer.parseInt(params.getOrDefault("maxLines", "").trim());
            return Math.max(1, Math.min(n, 20));
        } catch (NumberFormatException e) {
            return DEFAULT_MAX_LINES;
        }
    }

    /** 將 params.ltsLines（逗號分隔，如 "3.10, 3.4"）列出的版本線標記為 LTS。 */
    public static List<VersionEntry> applyLts(List<VersionEntry> entries, String ltsCsv) {
        if (ltsCsv == null || ltsCsv.isBlank()) return entries;
        Set<String> lts = Set.of(ltsCsv.trim().split("\\s*,\\s*"));
        List<VersionEntry> out = new ArrayList<>();
        for (VersionEntry e : entries) {
            out.add(lts.contains(e.versionLine()) ? new VersionEntry(e.version(), e.versionLine(), "LTS", e.releaseDate(), e.sourceUrl()) : e);
        }
        return out;
    }
}
