package com.sentinelcve.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sentinelcve.model.CveItem;
import com.sentinelcve.model.Project;
import com.sentinelcve.model.ProjectProductBinding;
import com.sentinelcve.db.PersistenceRepository;
import com.sentinelcve.state.AppState;
import lombok.Data;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;

/** Java port of dispatchProjectDigest() in server.ts: sends a Teams-webhook / Email digest of
 * newly-relevant CVEs for a project, honoring the notification frequency, signature-based
 * de-duplication, and closed-ticket exclusion. Product version notifications are no longer
 * project-level; see {@link ProductVersionMonitorService}. */
@Service
public class ProjectDigestService {

    private final AppState state;
    private final LogService logService;
    private final StateService stateService;
    private final AlertRuleEngineService alertRuleEngineService;
    private final PersistenceRepository persistenceRepository;
    private final MailService mailService;
    private final ObjectMapper mapper;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();

    public ProjectDigestService(AppState state, LogService logService, StateService stateService,
                                 AlertRuleEngineService alertRuleEngineService,
                                 PersistenceRepository persistenceRepository, MailService mailService,
                                 ObjectMapper mapper) {
        this.state = state;
        this.logService = logService;
        this.stateService = stateService;
        this.alertRuleEngineService = alertRuleEngineService;
        this.persistenceRepository = persistenceRepository;
        this.mailService = mailService;
        this.mapper = mapper;
    }

    @Data
    public static class DigestResult {
        private int sent;
        private int recipients;
        private int emailsSent;
    }

    private static long frequencyMs(String frequency) {
        String f = frequency != null ? frequency : "DAILY";
        return switch (f) {
            case "REALTIME" -> 60_000L;
            case "EVERY_15_MIN" -> 15 * 60_000L;
            case "HOURLY" -> 60 * 60_000L;
            case "DAILY" -> 24 * 60 * 60_000L;
            case "WEEKLY" -> 7 * 24 * 60 * 60_000L;
            default -> 24 * 60 * 60_000L;
        };
    }

    public DigestResult dispatchProjectDigest(Project project, boolean force) throws Exception {
        Instant now = Instant.now();
        String frequency = project.getCveNotifyFrequency() != null ? project.getCveNotifyFrequency()
            : (project.getNotifyFrequency() != null ? project.getNotifyFrequency() : "REALTIME");

        project.setCveNotifyLastRunAt(now.toString());
        project.setCveNotifyNextRunAt(now.plusMillis(frequencyMs(frequency)).toString());

        List<ProjectProductBinding> projectBindings = project.getProductBindings() != null ? project.getProductBindings() : List.of();
        // CVE candidates come from each binding's own latest-scan snapshot (cveList), not the
        // global cvesDatabase, so a project only sees CVEs that its own bound product+version
        // actually produced — correctly isolating it from other projects using the same product
        // name at a different (still-vulnerable or already-patched) version.
        java.util.LinkedHashMap<String, CveItem> mergedCves = new java.util.LinkedHashMap<>();
        for (ProjectProductBinding b : projectBindings) {
            if (b.getCves() == null) continue;
            for (CveItem c : b.getCves()) mergedCves.putIfAbsent(c.getId(), c);
        }
        List<CveItem> items = mergedCves.values().stream()
            .filter(c -> c.getCvss().getBaseScore() >= project.getNotifyMinCvss())
            .filter(c -> !project.isNotifyCisaKevOnly() || c.isCisaKev())
            .filter(c -> !alertRuleEngineService.hasClosedCveTicket(project.getId(), c.getId()))
            .toList();

        if (items.isEmpty()) {
            stateService.persist();
            return new DigestResult();
        }

        String signature = items.stream()
            .map(c -> c.getId() + ":" + c.getProductName() + ":" + c.getCvss().getBaseScore() + ":" + (c.getLastModifiedDate() != null ? c.getLastModifiedDate() : ""))
            .sorted().reduce((a, b) -> a + "|" + b).orElse("");
        if (!force && signature.equals(project.getCveNotifyLastSignature())) {
            stateService.persist();
            return new DigestResult();
        }

        String subject = "[SentinelCVE] " + project.getName() + " CVE 弱點摘要";
        List<CveItem> visibleItems = items.subList(0, Math.min(30, items.size()));

        List<ObjectNode> detailSections = new ArrayList<>();
        int i = 0;
        for (CveItem c : visibleItems) {
            ObjectNode section = mapper.createObjectNode();
            section.put("activityTitle", (++i) + ". " + c.getId() + " — " + c.getProductName());
            var facts = section.putArray("facts");
            addFact(facts, "CVSS 分數", c.getCvss().getBaseScore() + " (" + c.getCvss().getSeverity() + ")");
            addFact(facts, "CISA KEV", c.isCisaKev() ? "⚠️ 是，已有在野利用" : "否");
            addFact(facts, "公開日期", c.getPublishedDate() != null ? formatDate(c.getPublishedDate()) : "未知");
            if (c.getTitle() != null) section.put("text", "**摘要：** " + c.getTitle());
            section.put("markdown", true);
            detailSections.add(section);
        }

        ObjectNode headerSection = mapper.createObjectNode();
        headerSection.put("activityTitle", "🛡️ CVE 弱點通知");
        headerSection.put("activitySubtitle", "專案：" + project.getName() + " (" + project.getCode() + ")");
        var headerFacts = headerSection.putArray("facts");
        addFact(headerFacts, "通知類型", "CVE 弱點");
        addFact(headerFacts, "本次項目", items.size() + " 項");
        addFact(headerFacts, "CVSS 門檻", "≥ " + project.getNotifyMinCvss());
        addFact(headerFacts, "發送時間", formatDateTime(now));
        headerSection.put("text", items.size() > visibleItems.size()
            ? "本訊息列出前 " + visibleItems.size() + " 項，其餘 " + (items.size() - visibleItems.size()) + " 項請回系統查看。"
            : "以下各項已分開顯示，便於閱讀與追蹤。");
        headerSection.put("markdown", true);

        LinkedHashSet<String> urls = new LinkedHashSet<>();
        boolean teamsEnabled = Boolean.TRUE.equals(project.getTeamsNotifyEnabled());
        if (teamsEnabled && project.getTeamsWebhookUrl() != null && !project.getTeamsWebhookUrl().isBlank()) {
            urls.add(project.getTeamsWebhookUrl());
        }

        ObjectNode payload = mapper.createObjectNode();
        payload.put("@type", "MessageCard");
        payload.put("@context", "http://schema.org/extensions");
        payload.put("themeColor", "DC2626");
        payload.put("summary", subject);
        var sections = payload.putArray("sections");
        sections.add(headerSection);
        detailSections.forEach(sections::add);

        if (urls.isEmpty()) {
            logService.addLog("WEBHOOK_DISPATCH", "WARNING", "[專案通知略過] 專案【" + project.getName() + "】未啟用 Teams Webhook 通知或尚未設定", project.getName());
        } else {
            for (String url : urls) {
                HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(15)).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload.toString())).build();
                HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() / 100 != 2) throw new RuntimeException("Teams Webhook 回傳 HTTP " + response.statusCode());
            }
        }

        int emailsSent = dispatchEmail(project, subject, visibleItems, items.size(), visibleItems.size());

        project.setCveNotifyLastSignature(signature);

        logService.addLog("WEBHOOK_DISPATCH", "SUCCESS",
            "[CVE排程通知] 專案【" + project.getName() + "】彙整 " + items.size() + " 項，頻率 " + frequency
                + "（Teams: " + urls.size() + "、Email: " + emailsSent + "）",
            project.getName());
        stateService.persist();

        DigestResult result = new DigestResult();
        result.setSent(items.size());
        result.setRecipients(urls.size());
        result.setEmailsSent(emailsSent);
        return result;
    }

    /** Sends a plain-text version of the digest to each checked Email recipient, independent of
     * whether Teams Webhook is configured/enabled. Returns the number of emails successfully sent. */
    private int dispatchEmail(Project project, String subject, List<CveItem> visibleItems, int totalCount, int visibleCount) {
        if (!project.isNotifyEmail()) return 0;
        List<String> recipientIds = project.getNotifyEmailRecipientIds();
        if (recipientIds == null || recipientIds.isEmpty()) return 0;
        if (state.emailConfig == null || state.emailConfig.getSmtpServer() == null || state.emailConfig.getSmtpServer().isBlank()) {
            logService.addLog("SYSTEM_INFO", "WARNING", "[專案通知略過] 專案【" + project.getName() + "】已勾選 Email 收件人，但系統尚未設定 SMTP，略過寄送", project.getName());
            return 0;
        }

        List<String> emails = persistenceRepository.listProjectManagers().stream()
            .filter(pm -> recipientIds.contains(String.valueOf(pm.get("id"))))
            .map(pm -> pm.get("email") != null ? String.valueOf(pm.get("email")) : "")
            .filter(email -> !email.isBlank())
            .distinct()
            .toList();
        if (emails.isEmpty()) return 0;

        StringBuilder body = new StringBuilder();
        body.append("這是一封來自 SentinelCVE 資安監控平台的自動通知信。\n");
        body.append("專案：").append(project.getName()).append(" (").append(project.getCode()).append(")\n");
        body.append("類型：CVE 弱點通知\n");
        body.append("本次項目：").append(totalCount).append(" 項\n\n");
        int i = 0;
        for (CveItem c : visibleItems) {
            i++;
            body.append(i).append(". ").append(c.getId()).append(" — ").append(c.getProductName())
                .append(" | CVSS: ").append(c.getCvss().getBaseScore()).append(" (").append(c.getCvss().getSeverity()).append(")")
                .append(c.isCisaKev() ? " | ⚠️ CISA KEV 已有在野利用" : "")
                .append("\n");
        }
        if (totalCount > visibleCount) {
            body.append("\n本訊息列出前 ").append(visibleCount).append(" 項，其餘 ").append(totalCount - visibleCount).append(" 項請回系統查看。\n");
        }

        int sentCount = 0;
        for (String email : emails) {
            try {
                mailService.sendMail(state.emailConfig, email, subject, body.toString());
                sentCount++;
            } catch (Exception err) {
                logService.addLog("SYSTEM_INFO", "ERROR",
                    "專案【" + project.getName() + "】Email 通知寄送失敗 (" + email + "): " + safeMessage(err),
                    project.getName());
            }
        }
        return sentCount;
    }

    private void addFact(com.fasterxml.jackson.databind.node.ArrayNode facts, String name, String value) {
        ObjectNode f = mapper.createObjectNode();
        f.put("name", name);
        f.put("value", value);
        facts.add(f);
    }

    private static String formatDate(String iso) {
        try {
            return DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(Locale.TAIWAN)
                .withZone(ZoneId.systemDefault()).format(Instant.parse(iso));
        } catch (Exception e) {
            return iso;
        }
    }

    private static String formatDateTime(Instant instant) {
        return DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM).withLocale(Locale.TAIWAN)
            .withZone(ZoneId.systemDefault()).format(instant);
    }

    static String safeMessage(Exception err) {
        return err.getMessage() != null ? err.getMessage() : "未知錯誤";
    }
}
