package com.sentinelcve.versionsource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 專屬程式：Vertica（Rocket Docs / Fluid Topics）。文件站為 JS 單頁應用，改走其 khub API：
 * 找出「Vertica Release Notes」手冊 → 取各版本線（如 26.3.x）的 Resolved Issues 主題內容，
 * 其中以「26.3.0-3 Updated 12/3/2026」標示每個修補版本與更新日；每條版本線取最新的修補版本。
 * 手冊結構或 API 改版（找不到手冊、解析不到任何版本）時拋錯，由監控服務中止本輪。
 */
@Component
public class VerticaReleaseNotesSource implements CustomVersionSource, VersionSourceRegistry.ProductMatcher {

    static final String BASE = "https://docs.rocketsoftware.com";
    static final String DOCS_URL = BASE + "/r/home/v/vertica";
    static final String BOOK_PRETTY_URL = "vertica_release_notes/en-us";

    private static final Pattern RESOLVED_URL = Pattern.compile("/(\\d+\\.\\d+)\\.x/resolved-issues\\.html$");
    private static final Pattern PATCH = Pattern.compile("(\\d+\\.\\d+\\.\\d+-\\d+)\\s+Updated\\s+(\\d{1,2})/(\\d{1,2})/(\\d{4})");
    private static final Pattern TAGS = Pattern.compile("<[^>]+>");

    private final SourceHttp http;
    private final ObjectMapper mapper = new ObjectMapper();
    private volatile String cachedBookId;

    public VerticaReleaseNotesSource(SourceHttp http) {
        this.http = http;
    }

    @Override
    public String id() {
        return "VerticaReleaseNotes";
    }

    @Override
    public String label() {
        return "VerticaReleaseNotes — Vertica（Release Notes 修補版本）";
    }

    @Override
    public String description() {
        return "讀取 Rocket Docs 的 Vertica Release Notes，每條版本線（如 26.3）取 Resolved Issues 中最新的修補版本（如 26.3.0-3）。";
    }

    @Override
    public boolean matches(String productName) {
        return productName.toLowerCase(Locale.ROOT).contains("vertica");
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String bookId = bookId();
        JsonNode topics = mapper.readTree(http.get(BASE + "/api/khub/maps/" + bookId + "/topics"));
        List<String[]> lines = new ArrayList<>();
        for (JsonNode t : topics) {
            Matcher m = RESOLVED_URL.matcher(t.path("readerUrl").asText(""));
            if (m.find() && !t.path("contentApiEndpoint").asText("").isBlank()) {
                lines.add(new String[] {m.group(1), t.path("contentApiEndpoint").asText(), t.path("readerUrl").asText()});
            }
        }
        lines.sort(Comparator.comparing((String[] l) -> l[0], ProductProviderService::compareVersions).reversed());
        int max = VersionLines.maxLines(params);
        List<VersionEntry> out = new ArrayList<>();
        for (String[] line : lines) {
            if (out.size() >= max) break;
            VersionEntry e = parseResolvedIssues(http.get(BASE + line[1]), line[0], BASE + line[2]);
            if (e != null) out.add(e);
        }
        if (out.isEmpty()) throw new IllegalStateException("無法從 Vertica Release Notes 解析任何修補版本，頁面結構可能已變更");
        return out;
    }

    private String bookId() throws Exception {
        String id = cachedBookId;
        if (id != null) return id;
        for (JsonNode map : mapper.readTree(http.get(BASE + "/api/khub/maps"))) {
            for (JsonNode meta : map.path("metadata")) {
                if ("ft:prettyUrl".equals(meta.path("key").asText()) && BOOK_PRETTY_URL.equals(meta.path("values").path(0).asText())) {
                    cachedBookId = map.path("id").asText();
                    return cachedBookId;
                }
            }
        }
        throw new IllegalStateException("找不到 Vertica Release Notes 手冊（" + BOOK_PRETTY_URL + "），文件站結構可能已變更");
    }

    /** 回傳該版本線最新的修補版本；內容中沒有任何修補版本時回傳 null。 */
    static VersionEntry parseResolvedIssues(String html, String line, String url) {
        String text = TAGS.matcher(html).replaceAll(" ").replaceAll("\\s+", " ");
        Matcher m = PATCH.matcher(text);
        String bestVersion = null;
        String bestDate = null;
        while (m.find()) {
            if (!m.group(1).startsWith(line + ".")) continue;
            if (bestVersion == null || ProductProviderService.compareVersions(m.group(1), bestVersion) > 0) {
                bestVersion = m.group(1);
                bestDate = String.format("%s-%02d-%02d", m.group(4), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)));
            }
        }
        return bestVersion == null ? null : new VersionEntry(bestVersion, line, "Stable", bestDate, url);
    }
}
