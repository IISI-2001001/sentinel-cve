package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 專屬程式：Nagios XI（閉源，無 GitHub）。解析官方 changelog 頁內嵌的 JSON-LD ItemList
 * （如 "Nagios XI 2026R2.1.1"），每個版本線（2026R2、2026R1…）取最新版本。
 * 頁面疑似 WAF 驗證頁或找不到清單（結構改版）時拋錯，由監控服務中止本輪。
 */
@Component
public class NagiosXiChangelogSource implements CustomVersionSource, VersionSourceRegistry.ProductMatcher {

    static final String CHANGELOG_URL = "https://www.nagios.com/changelog/nagios-xi/";

    private static final Pattern ITEM = Pattern.compile(
        "\"name\"\\s*:\\s*\"Nagios XI (\\d{4}R\\d+(?:\\.\\d+)*)\"\\s*,\\s*\"url\"\\s*:\\s*\"([^\"]+)\"", Pattern.CASE_INSENSITIVE);
    private static final String[] WAF_MARKERS = {
        "just a moment", "attention required", "checking your browser", "enable javascript and cookies to continue"
    };

    private final SourceHttp http;

    public NagiosXiChangelogSource(SourceHttp http) {
        this.http = http;
    }

    @Override
    public String id() {
        return "NagiosXiChangelog";
    }

    @Override
    public String label() {
        return "NagiosXiChangelog — Nagios XI（年份R梯次版本線）";
    }

    @Override
    public String description() {
        return "解析 Nagios XI 官方 Changelog 頁的版本清單，每個版本線（如 2026R2）取最新版本。";
    }

    @Override
    public boolean matches(String productName) {
        String n = productName.toLowerCase(Locale.ROOT).replaceAll("[\\s_-]+", " ");
        return n.contains("nagios xi") || n.equals("nagiosxi");
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String html = http.get(CHANGELOG_URL);
        if (looksLikeWaf(html)) throw new IllegalStateException("Nagios changelog 回應疑似 WAF/機器人驗證頁");
        return parse(html, VersionLines.maxLines(params));
    }

    static boolean looksLikeWaf(String html) {
        String lower = html.toLowerCase(Locale.ROOT);
        for (String m : WAF_MARKERS) if (lower.contains(m)) return true;
        return false;
    }

    static List<VersionEntry> parse(String html, int maxLines) {
        if (looksLikeWaf(html)) throw new IllegalStateException("回應疑似 WAF/機器人驗證頁");
        List<VersionLines.Candidate> candidates = new ArrayList<>();
        for (Element script : Jsoup.parse(html).select("script[type=application/ld+json]")) {
            Matcher m = ITEM.matcher(script.data());
            while (m.find()) candidates.add(new VersionLines.Candidate(m.group(1), null, m.group(2).replace("\\/", "/")));
        }
        if (candidates.isEmpty()) throw new IllegalStateException("找不到 Nagios XI 版本清單（JSON-LD ItemList），頁面結構可能已變更");
        List<VersionEntry> entries = VersionLines.newestPerLine(candidates, maxLines, CHANGELOG_URL);
        String latestDate = latestDate(html);
        if (latestDate == null || entries.isEmpty()) return entries;
        // 頁首只標示「最新版」的發布日期
        String latestVersion = candidates.get(0).version();
        List<VersionEntry> out = new ArrayList<>();
        for (VersionEntry e : entries) {
            out.add(e.version().equals(latestVersion)
                ? new VersionEntry(e.version(), e.versionLine(), e.channel(), latestDate, e.sourceUrl()) : e);
        }
        return out;
    }

    private static String latestDate(String html) {
        Element time = Jsoup.parse(html).selectFirst("p.ncl-latest time[datetime]");
        return time != null && time.attr("datetime").matches("\\d{4}-\\d{2}-\\d{2}") ? time.attr("datetime") : null;
    }
}
