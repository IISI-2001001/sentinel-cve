package com.sentinelcve.versionsource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 套件庫：npm / PyPI / Maven Central / NuGet / Docker Hub tags（皆為結構化 API）。 */
@Component
public class RegistrySource implements VersionSource {

    static final List<String> REGISTRIES = List.of("npm", "pypi", "maven", "nuget", "dockerhub");

    private final SourceHttp http;
    private final ObjectMapper mapper;

    public RegistrySource(SourceHttp http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "registry";
    }

    @Override
    public String label() {
        return "套件庫（npm / PyPI / Maven / NuGet / Docker Hub）";
    }

    @Override
    public String description() {
        return "讀取套件庫的版本清單；Maven 名稱格式為 groupId:artifactId，Docker Hub 為 library/redis 或 owner/image。";
    }

    @Override
    public List<ParamSpec> paramSpecs() {
        return List.of(
            new ParamSpec("registry", "套件庫", "", true, REGISTRIES),
            ParamSpec.text("name", "套件名稱", "lodash", true),
            ParamSpec.text("ltsLines", "LTS 版本線（選填，逗號分隔）", "", false));
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String registry = VersionSource.require(params, "registry", "套件庫").toLowerCase(Locale.ROOT);
        String name = VersionSource.require(params, "name", "套件名稱");
        String enc = URLEncoder.encode(name, StandardCharsets.UTF_8).replace("%2F", "/");
        List<VersionLines.Candidate> candidates = new ArrayList<>();
        String url;
        switch (registry) {
            case "npm" -> {
                url = "https://www.npmjs.com/package/" + enc;
                JsonNode root = mapper.readTree(http.get("https://registry.npmjs.org/" + enc.replace("/", "%2F")));
                JsonNode time = root.path("time");
                for (Iterator<String> it = root.path("versions").fieldNames(); it.hasNext(); ) {
                    String v = it.next();
                    candidates.add(new VersionLines.Candidate(v, time.path(v).asText(null), url));
                }
            }
            case "pypi" -> {
                url = "https://pypi.org/project/" + enc + "/";
                JsonNode releases = mapper.readTree(http.get("https://pypi.org/pypi/" + enc + "/json")).path("releases");
                for (Iterator<Map.Entry<String, JsonNode>> it = releases.fields(); it.hasNext(); ) {
                    Map.Entry<String, JsonNode> e = it.next();
                    JsonNode files = e.getValue();
                    if (!files.isArray() || files.isEmpty()) continue;
                    candidates.add(new VersionLines.Candidate(e.getKey(), files.get(0).path("upload_time_iso_8601").asText(null), url + e.getKey() + "/"));
                }
            }
            case "maven" -> {
                String[] ga = name.split(":");
                if (ga.length != 2) throw new IllegalArgumentException("Maven 名稱格式應為 groupId:artifactId");
                url = "https://central.sonatype.com/artifact/" + ga[0] + "/" + ga[1];
                String q = URLEncoder.encode("g:\"" + ga[0] + "\" AND a:\"" + ga[1] + "\"", StandardCharsets.UTF_8);
                JsonNode docs = mapper.readTree(http.get("https://search.maven.org/solrsearch/select?q=" + q + "&core=gav&rows=200&wt=json")).path("response").path("docs");
                for (JsonNode d : docs) {
                    String ts = d.path("timestamp").isNumber() ? Instant.ofEpochMilli(d.path("timestamp").asLong()).toString() : null;
                    candidates.add(new VersionLines.Candidate(d.path("v").asText(""), ts, url + "/" + d.path("v").asText()));
                }
            }
            case "nuget" -> {
                url = "https://www.nuget.org/packages/" + enc;
                JsonNode versions = mapper.readTree(http.get("https://api.nuget.org/v3-flatcontainer/" + enc.toLowerCase(Locale.ROOT) + "/index.json")).path("versions");
                for (JsonNode v : versions) candidates.add(new VersionLines.Candidate(v.asText(), null, url + "/" + v.asText()));
            }
            case "dockerhub" -> {
                String repo = name.contains("/") ? name : "library/" + name;
                url = "https://hub.docker.com/r/" + repo;
                JsonNode results = mapper.readTree(http.get("https://hub.docker.com/v2/repositories/" + repo + "/tags?page_size=100&ordering=last_updated")).path("results");
                for (JsonNode t : results) {
                    String tag = t.path("name").asText("");
                    if (tag.matches("\\d+(?:\\.\\d+)+")) candidates.add(new VersionLines.Candidate(tag, t.path("last_updated").asText(null), url));
                }
            }
            default -> throw new IllegalArgumentException("不支援的套件庫：" + registry);
        }
        return VersionLines.applyLts(VersionLines.newestPerLine(candidates, VersionLines.maxLines(params), url), params.get("ltsLines"));
    }
}
