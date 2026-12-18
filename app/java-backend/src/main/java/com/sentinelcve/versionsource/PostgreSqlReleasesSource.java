package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 專屬程式：PostgreSQL 官方 Release Notes 頁面，各主版本（近 5 個）取最新小版。 */
@Component
public class PostgreSqlReleasesSource implements CustomVersionSource, VersionSourceRegistry.ProductMatcher {

    static final String URL = "https://www.postgresql.org/docs/release/";

    private final SourceHttp http;

    public PostgreSqlReleasesSource(SourceHttp http) {
        this.http = http;
    }

    @Override
    public String id() {
        return "PostgreSQLReleases";
    }

    @Override
    public String label() {
        return "PostgreSQLReleases — postgresql.org Release Notes";
    }

    @Override
    public String description() {
        return "PostgreSQL 官方 Release Notes；各主版本取最新小版。";
    }

    @Override
    public boolean matches(String productName) {
        return productName.toLowerCase(java.util.Locale.ROOT).contains("postgresql");
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        return parse(http.get(URL));
    }

    List<VersionEntry> parse(String html) {
        Matcher m = Pattern.compile("href=[\"']/docs/release/(\\d+(?:\\.\\d+)+)/[\"']", Pattern.CASE_INSENSITIVE).matcher(html);
        Map<String, String> newestByMajor = new LinkedHashMap<>();
        while (m.find()) {
            String version = m.group(1);
            String major = version.split("\\.")[0];
            if (Integer.parseInt(major) < 10) continue;
            newestByMajor.merge(major, version, (a, b) -> ProductProviderService.compareVersions(a, b) >= 0 ? a : b);
        }
        int newestMajor = newestByMajor.keySet().stream().mapToInt(Integer::parseInt).max().orElse(0);
        List<VersionEntry> out = new ArrayList<>();
        newestByMajor.forEach((major, version) -> {
            if (Integer.parseInt(major) > newestMajor - 5) out.add(new VersionEntry(version, major, "Stable", null, URL + version + "/"));
        });
        return out;
    }
}
