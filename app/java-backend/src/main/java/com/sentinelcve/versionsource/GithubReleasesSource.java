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

/** GitHub Releases（無 release 時退回 tags）：排除 draft / prerelease，依版本線整理。 */
@Component
public class GithubReleasesSource implements VersionSource {

    private final SourceHttp http;
    private final ObjectMapper mapper;

    public GithubReleasesSource(SourceHttp http, ObjectMapper mapper) {
        this.http = http;
        this.mapper = mapper;
    }

    @Override
    public String id() {
        return "github";
    }

    @Override
    public String label() {
        return "GitHub Releases";
    }

    @Override
    public String description() {
        return "讀取 GitHub 專案的 Releases（沒有時讀 tags），自動排除預覽版。";
    }

    @Override
    public List<ParamSpec> paramSpecs() {
        return List.of(
            ParamSpec.text("repository", "Repository（owner/repo）", "redis/redis", true),
            ParamSpec.text("tagPattern", "Tag 正規式（選填，第 1 群組為版本）", "^v?(\\d+\\.\\d+\\.\\d+)$", false),
            ParamSpec.text("ltsLines", "LTS 版本線（選填，逗號分隔）", "7.2, 6.2", false));
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String repo = VersionSource.require(params, "repository", "Repository");
        if (!repo.matches("[\\w.-]+/[\\w.-]+")) throw new IllegalArgumentException("Repository 格式應為 owner/repo");
        Pattern tagPattern = params.get("tagPattern") == null || params.get("tagPattern").isBlank() ? null : Pattern.compile(params.get("tagPattern"));
        Map<String, String> headers = Map.of("Accept", "application/vnd.github+json");

        List<VersionLines.Candidate> candidates = new ArrayList<>();
        JsonNode releases = mapper.readTree(http.get("https://api.github.com/repos/" + repo + "/releases?per_page=100", headers));
        for (JsonNode r : releases) {
            if (r.path("draft").asBoolean(false) || r.path("prerelease").asBoolean(false)) continue;
            String version = extract(r.path("tag_name").asText(""), tagPattern);
            if (version != null) candidates.add(new VersionLines.Candidate(version, r.path("published_at").asText(null), r.path("html_url").asText(null)));
        }
        if (candidates.isEmpty()) {
            JsonNode tags = mapper.readTree(http.get("https://api.github.com/repos/" + repo + "/tags?per_page=100", headers));
            for (JsonNode t : tags) {
                String version = extract(t.path("name").asText(""), tagPattern);
                if (version != null) candidates.add(new VersionLines.Candidate(version, null, "https://github.com/" + repo + "/releases/tag/" + t.path("name").asText()));
            }
        }
        List<VersionEntry> lines = VersionLines.newestPerLine(candidates, VersionLines.maxLines(params), "https://github.com/" + repo + "/releases");
        return VersionLines.applyLts(lines, params.get("ltsLines"));
    }

    static String extract(String tag, Pattern pattern) {
        if (pattern != null) {
            Matcher m = pattern.matcher(tag);
            return m.find() ? (m.groupCount() >= 1 ? m.group(1) : m.group()) : null;
        }
        String v = tag.replaceFirst("(?i)^v", "");
        return v.matches("\\d+(?:\\.\\d+)*(?:[-.].*)?") ? v : null;
    }
}
