package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** RSS / Atom feed：從每則項目標題以正規式擷取版本號。 */
@Component
public class FeedSource implements VersionSource {

    private static final String DEFAULT_PATTERN = "(\\d+\\.\\d+(?:\\.\\d+)*)";

    private final SourceHttp http;

    public FeedSource(SourceHttp http) {
        this.http = http;
    }

    @Override
    public String id() {
        return "feed";
    }

    @Override
    public String label() {
        return "RSS / Atom Feed";
    }

    @Override
    public String description() {
        return "許多廠商提供 release feed；從項目標題擷取版本號。";
    }

    @Override
    public List<ParamSpec> paramSpecs() {
        return List.of(
            ParamSpec.text("url", "Feed URL", "https://example.com/releases.atom", true),
            ParamSpec.text("versionPattern", "版本正規式（選填，第 1 群組為版本）", DEFAULT_PATTERN, false),
            ParamSpec.text("ltsLines", "LTS 版本線（選填，逗號分隔）", "", false));
    }

    @Override
    public List<VersionEntry> fetch(Map<String, String> params) throws Exception {
        String url = VersionSource.require(params, "url", "Feed URL");
        return parse(http.get(url), url, params);
    }

    List<VersionEntry> parse(String xml, String feedUrl, Map<String, String> params) throws Exception {
        String regex = params.get("versionPattern") == null || params.get("versionPattern").isBlank() ? DEFAULT_PATTERN : params.get("versionPattern");
        Pattern pattern = Pattern.compile(regex);
        DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();
        dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        dbf.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        Document doc = dbf.newDocumentBuilder().parse(new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8)));

        List<VersionLines.Candidate> candidates = new ArrayList<>();
        for (String tag : List.of("entry", "item")) {
            NodeList nodes = doc.getElementsByTagName(tag);
            for (int i = 0; i < nodes.getLength(); i++) {
                Element el = (Element) nodes.item(i);
                Matcher m = pattern.matcher(text(el, "title"));
                if (!VersionLines.stable(text(el, "title")) || !m.find()) continue;
                String version = m.groupCount() >= 1 ? m.group(1) : m.group();
                String date = firstNonBlank(text(el, "updated"), text(el, "published"), text(el, "pubDate"));
                String link = text(el, "link");
                if (link.isBlank()) {
                    NodeList links = el.getElementsByTagName("link");
                    if (links.getLength() > 0) link = ((Element) links.item(0)).getAttribute("href");
                }
                candidates.add(new VersionLines.Candidate(version, date.isBlank() ? null : date, link.isBlank() ? feedUrl : link));
            }
        }
        return VersionLines.applyLts(VersionLines.newestPerLine(candidates, VersionLines.maxLines(params), feedUrl), params.get("ltsLines"));
    }

    private static String text(Element parent, String tag) {
        NodeList list = parent.getElementsByTagName(tag);
        if (list.getLength() == 0) return "";
        Node n = list.item(0);
        return n.getTextContent() == null ? "" : n.getTextContent().trim();
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) if (v != null && !v.isBlank()) return v;
        return "";
    }
}
