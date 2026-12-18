package com.sentinelcve.versionsource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.model.VersionSourceConfig;
import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 依設定 type 分派到對應的 {@link VersionSource}；並提供內建預設來源與「建議來源」探測。 */
@Component
public class VersionSourceRegistry {

    private final Map<String, VersionSource> generic = new LinkedHashMap<>();
    private final Map<String, CustomVersionSource> customs = new LinkedHashMap<>();
    private final SourceHttp http;
    private final ObjectMapper mapper;

    public VersionSourceRegistry(List<VersionSource> sources, SourceHttp http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
        for (VersionSource s : sources) {
            if (s instanceof CustomVersionSource c) customs.put(c.id(), c);
            else generic.put(s.id(), s);
        }
    }

    public Collection<VersionSource> genericSources() {
        return generic.values();
    }

    public Collection<CustomVersionSource> customSources() {
        return customs.values();
    }

    public VersionSource resolve(VersionSourceConfig cfg) {
        if (cfg == null || cfg.getType() == null) throw new IllegalArgumentException("尚未設定版本來源");
        if (VersionSourceConfig.CUSTOM.equals(cfg.getType())) {
            VersionSource s = customs.get(cfg.getParams().get("program"));
            if (s == null) throw new IllegalArgumentException("找不到專屬程式：" + cfg.getParams().get("program"));
            return s;
        }
        VersionSource s = generic.get(cfg.getType());
        if (s == null) throw new IllegalArgumentException("不支援的來源類型：" + cfg.getType());
        return s;
    }

    public String describe(VersionSourceConfig cfg) {
        if (cfg == null) return "";
        VersionSource s = resolve(cfg);
        if (s instanceof CustomVersionSource) return s.id();
        for (VersionSource.ParamSpec p : s.paramSpecs()) {
            String v = cfg.getParams().get(p.key());
            if (v != null && !v.isBlank() && p.required() && !"registry".equals(p.key())) return v;
        }
        return "";
    }

    /** 抓取版本並做基本驗證（不可為空）。 */
    public List<VersionEntry> fetch(VersionSourceConfig cfg) throws Exception {
        List<VersionEntry> entries = resolve(cfg).fetch(cfg.getParams() != null ? cfg.getParams() : Map.of());
        if (entries == null || entries.isEmpty()) throw new RuntimeException("來源回傳空結果（可能是來源格式變更或參數不正確）");
        return entries;
    }

    // --- 內建預設（原本寫死在程式中的來源，現在以預設設定呈現；管理者可在畫面覆寫） ---

    public VersionSourceConfig defaultConfigFor(String productName) {
        if (productName == null) return null;
        String slug = ProductProviderService.eolSlugFor(productName);
        if (slug != null) return VersionSourceConfig.of("endoflife", "slug", slug);
        for (CustomVersionSource c : customs.values()) {
            if (c instanceof ProductMatcher m && m.matches(productName)) return VersionSourceConfig.custom(c.id());
        }
        return null;
    }

    /** 專屬程式可實作此介面，宣告自己是哪些產品的內建預設來源。 */
    public interface ProductMatcher {
        boolean matches(String productName);
    }

    // --- 建議來源 ---

    public record Suggestion(VersionSourceConfig config, String reason) {
    }

    private static String norm(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    /** 依產品名稱探測可能的來源（endoflife.date 名稱比對、GitHub 搜尋）。只回傳建議，不會自動啟用；
     * 呼叫端應以「測試來源」驗證後再採用。 */
    public List<Suggestion> suggest(String productName) {
        List<Suggestion> out = new ArrayList<>();
        String key = norm(productName);
        if (key.length() < 3) return out;
        try {
            JsonNode all = mapper.readTree(http.get("https://endoflife.date/api/all.json"));
            String best = null;
            for (JsonNode n : all) {
                String slug = n.asText("");
                String s = norm(slug);
                if (s.length() < 4) continue;
                if (s.equals(key) || key.endsWith(s) || key.startsWith(s)) {
                    if (best == null || norm(best).length() < s.length() || s.equals(key)) best = slug;
                }
            }
            if (best != null) out.add(new Suggestion(VersionSourceConfig.of("endoflife", "slug", best), "名稱與 endoflife.date 的「" + best + "」相符"));
        } catch (Exception ignored) {
        }
        try {
            String q = URLEncoder.encode(productName, StandardCharsets.UTF_8);
            JsonNode items = mapper.readTree(http.get("https://api.github.com/search/repositories?q=" + q + "&sort=stars&per_page=3",
                Map.of("Accept", "application/vnd.github+json"))).path("items");
            for (JsonNode repo : items) {
                String name = repo.path("name").asText("");
                if (repo.path("stargazers_count").asInt(0) >= 500 && (norm(name).equals(key) || key.endsWith(norm(name)) && norm(name).length() >= 4)) {
                    out.add(new Suggestion(VersionSourceConfig.of("github", "repository", repo.path("full_name").asText()),
                        "GitHub 專案 " + repo.path("full_name").asText() + "（" + repo.path("stargazers_count").asInt() + " ★），請確認是否為官方來源"));
                    break;
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }
}
