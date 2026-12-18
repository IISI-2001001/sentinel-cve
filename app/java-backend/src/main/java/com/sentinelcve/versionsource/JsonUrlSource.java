package com.sentinelcve.versionsource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 任意 JSON 端點：以簡化的 JSONPath（如 $.releases[*].version）取出版本字串，可再以正規式擷取。 */
@Component
public class JsonUrlSource implements VersionSource {

    private final SourceHttp http;
    private final ObjectMapper mapper;

    public JsonUrlSource(SourceHttp http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "json";
    }

    @Override
    public String label() {
        return "JSON 網址（欄位路徑）";
    }

    @Override
    public String description() {
        return "路徑支援 $.a.b、[*] 與 [0]；結果可為字串或字串陣列。";
    }

    @Override
    public List<ParamSpec> paramSpecs() {
        return List.of(
            ParamSpec.text("url", "URL", "https://example.com/api/releases", true),
            ParamSpec.text("path", "版本欄位路徑", "$.releases[*].version", true),
            ParamSpec.text("versionPattern", "版本正規式（選填，第 1 群組為版本）", "", false),
            ParamSpec.text("ltsLines", "LTS 版本線（選填，逗號分隔）", "", false));
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String url = VersionSource.require(params, "url", "URL");
        String path = VersionSource.require(params, "path", "版本欄位路徑");
        return parse(mapper.readTree(http.get(url, Map.of("Accept", "application/json"))), url, path, params);
    }

    List<VersionEntry> parse(JsonNode root, String url, String path, Map<String, String> params) {
        Pattern pattern = params.get("versionPattern") == null || params.get("versionPattern").isBlank() ? null : Pattern.compile(params.get("versionPattern"));
        List<VersionLines.Candidate> candidates = new ArrayList<>();
        for (JsonNode n : select(root, path)) {
            if (!n.isValueNode()) continue;
            String v = n.asText("");
            if (pattern != null) {
                Matcher m = pattern.matcher(v);
                if (!m.find()) continue;
                v = m.groupCount() >= 1 ? m.group(1) : m.group();
            }
            v = v.replaceFirst("(?i)^v", "");
            candidates.add(new VersionLines.Candidate(v, null, url));
        }
        return VersionLines.applyLts(VersionLines.newestPerLine(candidates, VersionLines.maxLines(params), url), params.get("ltsLines"));
    }

    static List<JsonNode> select(JsonNode root, String path) {
        List<JsonNode> current = new ArrayList<>(List.of(root));
        Matcher tokens = Pattern.compile("\\.?([\\w-]+)|\\[(\\*|\\d+)]").matcher(path.replaceFirst("^\\$", ""));
        while (tokens.find()) {
            List<JsonNode> next = new ArrayList<>();
            for (JsonNode node : current) {
                if (tokens.group(1) != null) {
                    JsonNode child = node.get(tokens.group(1));
                    if (child != null) next.add(child);
                } else if ("*".equals(tokens.group(2))) {
                    node.forEach(next::add);
                } else {
                    JsonNode child = node.get(Integer.parseInt(tokens.group(2)));
                    if (child != null) next.add(child);
                }
            }
            current = next;
        }
        List<JsonNode> flat = new ArrayList<>();
        for (JsonNode n : current) {
            if (n.isArray()) n.forEach(flat::add);
            else flat.add(n);
        }
        return flat;
    }
}
