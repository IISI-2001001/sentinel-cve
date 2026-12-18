package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 專屬程式：Kong Gateway。由 version-support-policy 頁解析出目前有效的 LTS minor 版本，
 * 再從 changelog 頁取各 LTS 版本線的最新 patch 版本（含發布日期與錨點連結）。
 * LTS 頁面抓取失敗（含疑似 WAF 驗證頁、結構改版）時沿用上次成功的清單；沒有快取則拋錯中止本輪，
 * 避免把非 LTS 版本誤判為新版本。
 */
@Component
public class KongChangelogSource implements CustomVersionSource, VersionSourceRegistry.ProductMatcher {

    static final String CHANGELOG_URL = "https://developer.konghq.com/gateway/changelog/";
    static final String POLICY_URL = "https://developer.konghq.com/gateway/version-support-policy/";

    private static final Pattern LTS_TEXT = Pattern.compile("^(\\d+\\.\\d+)\\s+LTS$", Pattern.CASE_INSENSITIVE);
    private static final Pattern LTS_SLUG = Pattern.compile("^(\\d+)-(\\d+)-lts$", Pattern.CASE_INSENSITIVE);
    private static final Pattern VERSION = Pattern.compile("^\\d+\\.\\d+(?:\\.\\d+)*$");
    private static final Pattern DATE = Pattern.compile("(\\d{4})[/-](\\d{1,2})[/-](\\d{1,2})");
    private static final String[] WAF_MARKERS = {
        "just a moment", "attention required", "checking your browser", "enable javascript and cookies to continue"
    };

    private final SourceHttp http;
    private volatile Set<String> cachedLts = Set.of();

    public KongChangelogSource(SourceHttp http) {
        this.http = http;
    }

    @Override
    public String id() {
        return "KongChangelog";
    }

    @Override
    public String label() {
        return "KongChangelog — Kong Gateway（LTS 版本線）";
    }

    @Override
    public String description() {
        return "解析 Kong 版本支援政策頁取得 LTS 版本線，再由 Changelog 頁取各 LTS 線最新版本。";
    }

    @Override
    public boolean matches(String productName) {
        String n = productName.toLowerCase(Locale.ROOT);
        return n.contains("kong") && n.contains("gateway");
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        Set<String> lts = resolveLts();
        String html = http.get(CHANGELOG_URL);
        if (looksLikeWaf(html)) throw new IllegalStateException("Kong changelog 回應疑似 WAF/機器人驗證頁");
        return parseChangelog(html, lts);
    }

    private Set<String> resolveLts() {
        try {
            Set<String> fresh = parseLts(http.get(POLICY_URL));
            cachedLts = fresh;
            return fresh;
        } catch (Exception e) {
            if (cachedLts.isEmpty()) {
                throw new IllegalStateException("無法解析 Kong LTS 版本清單且無快取可用：" + e.getMessage(), e);
            }
            return cachedLts;
        }
    }

    static boolean looksLikeWaf(String html) {
        String lower = html.toLowerCase(Locale.ROOT);
        for (String m : WAF_MARKERS) if (lower.contains(m)) return true;
        return false;
    }

    static Set<String> parseLts(String html) {
        if (looksLikeWaf(html)) throw new IllegalStateException("回應疑似 WAF/機器人驗證頁");
        Element tabs = Jsoup.parse(html).selectFirst("div[data-tab-group=gateway-version]");
        if (tabs == null) throw new IllegalStateException("找不到版本分頁籤區塊（data-tab-group=gateway-version），頁面結構可能已變更");
        Set<String> out = new TreeSet<>();
        for (Element button : tabs.select("button")) {
            Matcher t = LTS_TEXT.matcher(button.text().trim());
            if (t.matches()) {
                out.add(t.group(1));
                continue;
            }
            Matcher s = LTS_SLUG.matcher(button.attr("data-slug").trim());
            if (s.matches()) out.add(s.group(1) + "." + s.group(2));
        }
        if (out.isEmpty()) throw new IllegalStateException("版本分頁籤中沒有任何 LTS 版本");
        return out;
    }

    static List<VersionEntry> parseChangelog(String html, Set<String> lts) {
        Document doc = Jsoup.parse(html);
        Element main = doc.selectFirst("main");
        if (main == null) main = doc.body();
        List<VersionEntry> out = new ArrayList<>();
        java.util.Map<String, VersionEntry> newest = new java.util.LinkedHashMap<>();
        List<Element> nodes = new ArrayList<>(main.select("h2, p"));
        for (int i = 0; i < nodes.size(); i++) {
            Element h2 = nodes.get(i);
            if (!"h2".equals(h2.tagName())) continue;
            String version = h2.hasAttr("data-toc-label") ? h2.attr("data-toc-label").trim() : h2.text().trim();
            if (!VERSION.matcher(version).matches()) continue;
            String[] parts = version.split("\\.");
            String line = parts[0] + "." + parts[1];
            if (!lts.contains(line)) continue;
            VersionEntry entry = new VersionEntry(version, line, "LTS", releaseDate(nodes, i),
                CHANGELOG_URL + "#" + version.replace('.', '-'));
            newest.merge(line, entry, (a, b) -> ProductProviderService.compareVersions(a.version(), b.version()) >= 0 ? a : b);
        }
        out.addAll(newest.values());
        return out;
    }

    private static String releaseDate(List<Element> nodes, int headingIdx) {
        for (int i = headingIdx + 1; i < nodes.size() && !"h2".equals(nodes.get(i).tagName()); i++) {
            String text = nodes.get(i).text().trim();
            if (text.toLowerCase(Locale.ROOT).startsWith("release date")) {
                Matcher m = DATE.matcher(text);
                if (m.find()) return String.format("%s-%02d-%02d", m.group(1), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)));
            }
        }
        return null;
    }
}
