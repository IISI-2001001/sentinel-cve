package com.sentinelcve.versionsource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** endoflife.date：回傳仍在維護的各版本線最新版，並帶 LTS 標記。 */
@Component
public class EndOfLifeSource implements VersionSource {

    private final SourceHttp http;
    private final ObjectMapper mapper;

    public EndOfLifeSource(SourceHttp http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "endoflife";
    }

    @Override
    public String label() {
        return "endoflife.date";
    }

    @Override
    public String description() {
        return "有版本線與 LTS 標記，最可靠；slug 為 endoflife.date 網址中的產品代號。";
    }

    @Override
    public List<ParamSpec> paramSpecs() {
        return List.of(ParamSpec.text("slug", "產品 slug", "mysql", true));
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String slug = VersionSource.require(params, "slug", "產品 slug");
        String url = "https://endoflife.date/api/v1/products/" + slug;
        return parse(mapper.readTree(http.get(url, Map.of("Accept", "application/json"))), slug);
    }

    List<VersionEntry> parse(JsonNode payload, String slug) {
        List<VersionEntry> all = new ArrayList<>();
        List<VersionEntry> maintained = new ArrayList<>();
        for (JsonNode release : payload.path("result").path("releases")) {
            String version = release.path("latest").path("name").asText("");
            if (version.isEmpty() || !VersionLines.stable(version)) continue;
            String cycle = release.path("name").asText(ProductProviderService.lineOf(version));
            String date = release.path("latest").path("date").asText(release.path("releaseDate").asText(null));
            VersionEntry entry = new VersionEntry(version, cycle, release.path("isLts").asBoolean(false) ? "LTS" : "Stable", date,
                "https://endoflife.date/" + slug);
            all.add(entry);
            if (!release.path("isEol").asBoolean(false)) maintained.add(entry);
        }
        if (!maintained.isEmpty()) return maintained;
        all.sort((a, b) -> ProductProviderService.compareVersions(b.version(), a.version()));
        return all.isEmpty() ? all : List.of(all.get(0));
    }
}
