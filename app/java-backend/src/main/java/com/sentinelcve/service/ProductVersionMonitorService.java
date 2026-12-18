package com.sentinelcve.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sentinelcve.db.PersistenceRepository;
import com.sentinelcve.model.MonitoredProduct;
import com.sentinelcve.model.Project;
import com.sentinelcve.model.ProductVersionEvent;
import com.sentinelcve.model.ProjectProductBinding;
import com.sentinelcve.model.VersionMonitorConfig;
import com.sentinelcve.model.VersionSourceConfig;
import com.sentinelcve.provider.ProductProviderService;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import com.sentinelcve.state.AppState;
import com.sentinelcve.versionsource.VersionSource;
import com.sentinelcve.versionsource.VersionSourceRegistry;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

/** 系統管理統一監控各產品版本：定期取得各版本線最新版，新版本寫入事件表（Release Feed），
 * 並將本輪新事件彙整為一則 Teams / Email 通知。首次監控的產品只建立基準事件，不通知。 */
@Service
public class ProductVersionMonitorService {

    private static final ZoneId ZONE = ZoneId.of("Asia/Taipei");
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm").withZone(ZONE);
    private static final int TEAMS_PRODUCTS_PER_CARD = 8;

    private final AppState state;
    private final PersistenceRepository repository;
    private final VersionSourceRegistry sources;
    private final MailService mailService;
    private final LogService logService;
    private final StateService stateService;
    private final ObjectMapper mapper;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    private final AtomicBoolean running = new AtomicBoolean(false);

    public ProductVersionMonitorService(AppState state, PersistenceRepository repository, VersionSourceRegistry sources,
                                         MailService mailService, LogService logService, StateService stateService,
                                         ObjectMapper mapper) {
        this.state = state;
        this.repository = repository;
        this.sources = sources;
        this.mailService = mailService;
        this.logService = logService;
        this.stateService = stateService;
        this.mapper = mapper;
    }

    public record SourceView(String type, Map<String, String> params, boolean builtin, String label, String summary) {
    }

    /** status: none（未設定來源）/ pending（尚未檢查）/ ok / error。 */
    public record ProductView(String id, String name, boolean enabled, String lastDetectedVersion, String lastDetectedAt,
                              String lastCheckedAt, String lastError, SourceView source, String status) {
    }

    public record RunResult(int checkedProducts, int newVersions, int failedProducts, int emailsSent, int teamsSent, boolean skipped) {
    }

    // --- catalog / config helpers ---

    private List<MonitoredProduct> catalog() {
        List<MonitoredProduct> out = new ArrayList<>();
        for (Map<String, Object> entry : repository.listCpeCacheEntries()) {
            MonitoredProduct p = new MonitoredProduct();
            p.setId((String) entry.get("productNameKey"));
            p.setName((String) entry.get("productName"));
            out.add(p);
        }
        return out;
    }

    private static boolean isEnabled(VersionMonitorConfig cfg, String productId) {
        Boolean override = cfg.getProductOverrides().get(productId);
        return override != null ? override : true;
    }

    /** 管理者設定的來源優先；否則使用內建預設；都沒有則為 null（未設定來源）。 */
    private SourceView sourceView(VersionMonitorConfig cfg, MonitoredProduct p) {
        VersionSourceConfig explicit = cfg.getProductSources().get(p.getId());
        VersionSourceConfig effective = explicit != null ? explicit : sources.defaultConfigFor(p.getName());
        if (effective == null) return null;
        try {
            VersionSource s = sources.resolve(effective);
            return new SourceView(effective.getType(), effective.getParams(), explicit == null, s.label(), sources.describe(effective));
        } catch (IllegalArgumentException err) {
            return new SourceView(effective.getType(), effective.getParams(), explicit == null, effective.getType(), err.getMessage());
        }
    }

    private VersionSourceConfig effectiveSource(MonitoredProduct p) {
        synchronized (state.lock) {
            VersionSourceConfig explicit = state.versionMonitorConfig.getProductSources().get(p.getId());
            return explicit != null ? explicit : sources.defaultConfigFor(p.getName());
        }
    }

    public List<ProductView> listProducts() {
        List<ProductVersionEvent> events = repository.listVersionEvents(5000);
        Map<String, ProductVersionEvent> latestByProduct = new HashMap<>();
        for (ProductVersionEvent e : events) {
            latestByProduct.merge(e.getProductId(), e, (a, b) -> {
                int byTime = a.getDetectedAt().compareTo(b.getDetectedAt());
                if (byTime != 0) return byTime > 0 ? a : b;
                return ProductProviderService.compareVersions(a.getVersion(), b.getVersion()) >= 0 ? a : b;
            });
        }
        List<ProductView> out = new ArrayList<>();
        for (MonitoredProduct p : catalog()) {
            ProductVersionEvent latest = latestByProduct.get(p.getId());
            SourceView source;
            String checkedAt;
            String error;
            boolean enabled;
            synchronized (state.lock) {
                VersionMonitorConfig cfg = state.versionMonitorConfig;
                source = sourceView(cfg, p);
                checkedAt = cfg.getProductCheckedAt().get(p.getId());
                error = cfg.getProductErrors().get(p.getId());
                enabled = isEnabled(cfg, p.getId());
            }
            String status = source == null ? "none" : error != null ? "error" : checkedAt != null ? "ok" : "pending";
            out.add(new ProductView(p.getId(), p.getName(), enabled,
                latest != null ? latest.getVersion() : null, latest != null ? latest.getDetectedAt() : null,
                checkedAt, source == null ? null : error, source, status));
        }
        out.sort(Comparator.comparing(ProductView::name, String.CASE_INSENSITIVE_ORDER));
        return out;
    }

    /** 儲存產品的版本來源（會驗證 type/program 存在）；來源變更後下一輪結果視為基準，不通知。 */
    public void setSource(String productId, VersionSourceConfig cfg) {
        sources.resolve(cfg);
        synchronized (state.lock) {
            VersionMonitorConfig vm = state.versionMonitorConfig;
            vm.getProductSources().put(productId, cfg);
            if (!vm.getProductRebaseline().contains(productId)) vm.getProductRebaseline().add(productId);
            vm.getProductErrors().remove(productId);
        }
        stateService.persist();
    }

    /** 移除管理者設定，回到內建預設（若有）。 */
    public void clearSource(String productId) {
        synchronized (state.lock) {
            VersionMonitorConfig vm = state.versionMonitorConfig;
            vm.getProductSources().remove(productId);
            if (!vm.getProductRebaseline().contains(productId)) vm.getProductRebaseline().add(productId);
            vm.getProductErrors().remove(productId);
        }
        stateService.persist();
    }

    /** 即時抓取並預覽（不寫事件、不通知）。 */
    public List<VersionEntry> testSource(VersionSourceConfig cfg) throws Exception {
        return sources.fetch(cfg);
    }

    public record SuggestionView(VersionSourceConfig config, String reason, List<VersionEntry> sample) {
    }

    /** 對單一產品探測建議來源；只回傳實際抓得到版本的建議，不會自動套用。 */
    public List<SuggestionView> suggestFor(String productId) {
        MonitoredProduct p = catalog().stream().filter(c -> c.getId().equals(productId)).findFirst()
            .orElseThrow(() -> new java.util.NoSuchElementException("產品不存在"));
        List<SuggestionView> list = new ArrayList<>();
        for (VersionSourceRegistry.Suggestion s : sources.suggest(p.getName())) {
            try {
                list.add(new SuggestionView(s.config(), s.reason(), sources.fetch(s.config())));
            } catch (Exception ignored) {
            }
        }
        return list;
    }

    public VersionSourceRegistry sourceRegistry() {
        return sources;
    }

    public void setProductEnabled(String productId, boolean enabled) {
        synchronized (state.lock) {
            state.versionMonitorConfig.getProductOverrides().put(productId, enabled);
        }
        stateService.persist();
    }

    // --- scheduling / checking ---

    /** Called every 30s by SchedulerService; runs a full check when the global schedule is due. */
    public void runIfDue() {
        long now = System.currentTimeMillis();
        synchronized (state.lock) {
            VersionMonitorConfig cfg = state.versionMonitorConfig;
            if (!cfg.isEnabled()) return;
            long next = cfg.getNextRunAt() != null ? Instant.parse(cfg.getNextRunAt()).toEpochMilli() : 0;
            if (next != 0 && now < next) return;
        }
        java.util.concurrent.CompletableFuture.runAsync(() -> {
            try {
                checkAll("排程自動觸發");
            } catch (Exception err) {
                logService.addLog("SYSTEM_INFO", "ERROR", "[版本監控] 排程檢查失敗: " + safeMessage(err), "Version Monitor");
            }
        });
    }

    public RunResult checkAll(String trigger) {
        if (!running.compareAndSet(false, true)) return new RunResult(0, 0, 0, 0, 0, true);
        try {
            Instant started = Instant.now();
            VersionMonitorConfig cfg;
            synchronized (state.lock) {
                cfg = state.versionMonitorConfig;
            }
            List<MonitoredProduct> targets = new ArrayList<>();
            int unconfigured = 0;
            for (MonitoredProduct p : catalog()) {
                if (!isEnabled(cfg, p.getId())) continue;
                if (effectiveSource(p) == null) {
                    unconfigured++;
                    continue;
                }
                targets.add(p);
            }
            RunResult result = runChecks(targets, trigger, started, true);
            if (unconfigured > 0) {
                logService.addLog("SYSTEM_INFO", "INFO", "[版本監控] " + unconfigured + " 項產品尚未設定版本來源，已略過", "Version Monitor");
            }
            synchronized (state.lock) {
                cfg.setLastRunAt(started.toString());
                cfg.setNextRunAt(started.plusSeconds(Math.max(cfg.getIntervalMinutes(), 1) * 60L).toString());
            }
            stateService.persist();
            return result;
        } finally {
            running.set(false);
        }
    }

    public RunResult checkOne(String productId) {
        MonitoredProduct target = catalog().stream().filter(p -> p.getId().equals(productId)).findFirst().orElse(null);
        if (target == null) throw new java.util.NoSuchElementException("產品不存在");
        if (effectiveSource(target) == null) throw new IllegalArgumentException("此產品尚未設定版本來源");
        if (!running.compareAndSet(false, true)) return new RunResult(0, 0, 0, 0, 0, true);
        try {
            return runChecks(List.of(target), "手動檢查", Instant.now(), false);
        } finally {
            running.set(false);
        }
    }

    private RunResult runChecks(List<MonitoredProduct> targets, String trigger, Instant at, boolean full) {
        List<ProductVersionEvent> newEvents = new ArrayList<>();
        int failed = 0;
        for (MonitoredProduct product : targets) {
            try {
                newEvents.addAll(checkProduct(product, at));
                recordProductState(product.getId(), at, null);
            } catch (Exception err) {
                failed++;
                recordProductState(product.getId(), at, safeMessage(err));
                logService.addLog("SYSTEM_INFO", "ERROR", "[版本監控] 產品【" + product.getName() + "】版本檢查失敗: " + safeMessage(err), product.getName());
            }
        }

        int emails = 0;
        int teams = 0;
        List<ProductVersionEvent> toSend = new ArrayList<>(newEvents);
        int retried = 0;
        for (ProductVersionEvent e : loadPending()) {
            if (newEvents.stream().noneMatch(n -> n.getId().equals(e.getId()))) {
                toSend.add(e);
                retried++;
            }
        }
        if (!toSend.isEmpty()) {
            int[] sent = notifyEvents(toSend, at);
            emails = sent[0];
            teams = sent[1];
        }
        logService.addLog("SYSTEM_INFO", failed == 0 ? "SUCCESS" : "WARNING",
            "[版本監控·" + trigger + "] 檢查 " + targets.size() + " 項產品，新版本 " + newEvents.size() + " 個，失敗 " + failed + " 項"
                + (retried > 0 ? "，補發先前未送出的 " + retried + " 個" : "")
                + (toSend.isEmpty() ? "" : "（Teams: " + teams + "、Email: " + emails + "）"),
            "Version Monitor");
        stateService.persist();
        return new RunResult(targets.size(), newEvents.size(), failed, emails, teams, false);
    }

    private static final Duration PENDING_MAX_AGE = Duration.ofDays(7);

    /** Events whose earlier delivery failed; unnotified ones detected within PENDING_MAX_AGE (older ones are dropped as stale). */
    List<ProductVersionEvent> loadPending() {
        List<String> ids;
        synchronized (state.lock) {
            ids = new ArrayList<>(state.versionMonitorConfig.getPendingNotifyEventIds());
        }
        if (ids.isEmpty()) return List.of();
        Instant cutoff = Instant.now().minus(PENDING_MAX_AGE);
        List<ProductVersionEvent> live = new ArrayList<>();
        for (ProductVersionEvent e : repository.listVersionEventsByIds(ids)) {
            boolean fresh = e.getDetectedAt() == null || Instant.parse(e.getDetectedAt()).isAfter(cutoff);
            if (e.getNotifiedAt() == null && fresh) live.add(e);
        }
        synchronized (state.lock) {
            state.versionMonitorConfig.setPendingNotifyEventIds(new ArrayList<>(live.stream().map(ProductVersionEvent::getId).toList()));
        }
        return live;
    }

    private void recordProductState(String productId, Instant at, String error) {
        synchronized (state.lock) {
            state.versionMonitorConfig.getProductCheckedAt().put(productId, at.toString());
            if (error == null) state.versionMonitorConfig.getProductErrors().remove(productId);
            else state.versionMonitorConfig.getProductErrors().put(productId, error);
        }
    }

    /** Inserts events for versions never seen before; returns only the non-baseline (notifiable) ones.
     * Sanity guards abort the whole product (nothing written, nothing notified) when the source looks broken. */
    List<ProductVersionEvent> checkProduct(MonitoredProduct product, Instant at) throws Exception {
        VersionSourceConfig cfg = effectiveSource(product);
        if (cfg == null) throw new IllegalArgumentException("尚未設定版本來源");
        List<VersionEntry> entries = sources.fetch(cfg);
        boolean rebaseline;
        synchronized (state.lock) {
            rebaseline = state.versionMonitorConfig.getProductRebaseline().contains(product.getId());
        }
        boolean baseline = rebaseline || repository.countVersionEventsForProduct(product.getId()) == 0;
        if (!baseline) guard(product, cfg, entries);
        List<ProductVersionEvent> created = new ArrayList<>();
        for (VersionEntry entry : entries) {
            ProductVersionEvent e = new ProductVersionEvent();
            e.setId("pve-" + UUID.randomUUID());
            e.setProductId(product.getId());
            e.setProductName(product.getName());
            e.setVersion(entry.version());
            e.setVersionLine(entry.versionLine());
            e.setChannel(entry.channel());
            e.setReleaseDate(entry.releaseDate());
            e.setDetectedAt(at.toString());
            e.setSourceUrl(entry.sourceUrl());
            e.setBaseline(baseline);
            if (repository.insertVersionEventIfAbsent(e) && !baseline) created.add(e);
        }
        if (rebaseline) {
            synchronized (state.lock) {
                state.versionMonitorConfig.getProductRebaseline().remove(product.getId());
            }
        }
        return created;
    }

    private static final int DEFAULT_MAX_NEW = 20;

    /** Aborts (throws) when the fetched result is implausible: too many new versions at once, or a major-version regression. */
    private void guard(MonitoredProduct product, VersionSourceConfig cfg, List<VersionEntry> entries) {
        java.util.Set<String> known = repository.listVersionsForProduct(product.getId());
        int maxNew = DEFAULT_MAX_NEW;
        try {
            String raw = cfg.getParams() != null ? cfg.getParams().get("maxNew") : null;
            if (raw != null && !raw.isBlank()) maxNew = Math.max(1, Integer.parseInt(raw.trim()));
        } catch (NumberFormatException ignored) {
        }
        long fresh = entries.stream().filter(e -> !known.contains(e.version())).count();
        if (fresh > maxNew) {
            throw new IllegalStateException("單輪新增 " + fresh + " 個版本，超過上限 " + maxNew + "，疑似來源異常，本輪已中止（未寫入、未通知）");
        }
        String knownMax = known.stream().max(ProductProviderService::compareVersions).orElse(null);
        String fetchedMax = entries.stream().map(VersionEntry::version).max(ProductProviderService::compareVersions).orElse(null);
        if (knownMax != null && fetchedMax != null && majorOf(fetchedMax) < majorOf(knownMax)) {
            throw new IllegalStateException("來源最新版本 " + fetchedMax + " 低於已知的 " + knownMax + "（版本倒退），疑似來源異常，本輪已中止（未寫入、未通知）");
        }
    }

    private static int majorOf(String version) {
        String line = ProductProviderService.lineOf(version);
        try {
            return Integer.parseInt(line.split("[.Rr]")[0]);
        } catch (NumberFormatException err) {
            return 0;
        }
    }

    // --- impact ---

    /** Projects whose bound version is behind {@code event} within the same version line. */
    public List<Map<String, String>> affectedProjects(ProductVersionEvent event) {
        List<Map<String, String>> out = new ArrayList<>();
        synchronized (state.lock) {
            for (Project project : state.projects) {
                if (project.getProductBindings() == null) continue;
                for (ProjectProductBinding b : project.getProductBindings()) {
                    String target = b.getTargetVersion();
                    if (!event.getProductId().equals(b.getProductId()) || target == null || target.isBlank()) continue;
                    if (!ProductProviderService.inLine(target, event.getVersionLine())) continue;
                    if (ProductProviderService.compareVersions(target, event.getVersion()) >= 0) continue;
                    Map<String, String> row = new LinkedHashMap<>();
                    row.put("projectId", project.getId());
                    row.put("projectName", project.getName());
                    row.put("environment", b.getEnvironment());
                    row.put("targetVersion", target);
                    out.add(row);
                }
            }
        }
        return out;
    }

    record ImpactRow(String productName, String projectName, String environment, String targetVersion, String newerInLine) {
    }

    List<ImpactRow> impactRows(List<ProductVersionEvent> events) {
        Map<String, List<ProductVersionEvent>> byProduct = new LinkedHashMap<>();
        for (ProductVersionEvent e : events) byProduct.computeIfAbsent(e.getProductId(), k -> new ArrayList<>()).add(e);
        List<ImpactRow> rows = new ArrayList<>();
        synchronized (state.lock) {
            for (var entry : byProduct.entrySet()) {
                List<ProductVersionEvent> productEvents = entry.getValue();
                for (Project project : state.projects) {
                    if (project.getProductBindings() == null) continue;
                    for (ProjectProductBinding b : project.getProductBindings()) {
                        String target = b.getTargetVersion();
                        if (!entry.getKey().equals(b.getProductId()) || target == null || target.isBlank()) continue;
                        List<ProductVersionEvent> sameLine = productEvents.stream()
                            .filter(e -> ProductProviderService.inLine(target, e.getVersionLine())).toList();
                        String newer = null;
                        if (!sameLine.isEmpty()) {
                            newer = sameLine.stream().map(ProductVersionEvent::getVersion)
                                .max(ProductProviderService::compareVersions).orElse(null);
                            if (newer != null && ProductProviderService.compareVersions(newer, target) <= 0) continue;
                        }
                        rows.add(new ImpactRow(productEvents.get(0).getProductName(), project.getName(),
                            b.getEnvironment() != null ? b.getEnvironment() : "", target, newer));
                    }
                }
            }
        }
        return rows;
    }

    // --- notification ---

    /** Returns {emailsSent, teamsSent}. Events are marked notified when at least one channel delivered. */
    int[] notifyEvents(List<ProductVersionEvent> events, Instant at) {
        VersionMonitorConfig cfg;
        synchronized (state.lock) {
            cfg = state.versionMonitorConfig;
        }
        Map<String, List<ProductVersionEvent>> byProduct = new LinkedHashMap<>();
        events.stream().sorted(Comparator.comparing(ProductVersionEvent::getProductName, String.CASE_INSENSITIVE_ORDER)
                .thenComparing((a, b) -> ProductProviderService.compareVersions(b.getVersion(), a.getVersion())))
            .forEach(e -> byProduct.computeIfAbsent(e.getProductName(), k -> new ArrayList<>()).add(e));
        List<ImpactRow> impacts = impactRows(events);
        int teamsSent = 0;
        int emailsSent = 0;

        if (cfg.isTeamsEnabled() && cfg.getTeamsWebhookUrl() != null && !cfg.getTeamsWebhookUrl().isBlank()) {
            try {
                teamsSent = sendTeams(cfg.getTeamsWebhookUrl(), byProduct, impacts, at);
            } catch (Exception err) {
                logService.addLog("WEBHOOK_DISPATCH", "ERROR", "[版本監控] Teams 通知失敗: " + safeMessage(err), "Version Monitor");
            }
        }
        if (cfg.isEmailEnabled()) emailsSent = sendEmails(cfg, byProduct, impacts, at);

        if (teamsSent > 0 || emailsSent > 0) {
            repository.markVersionEventsNotified(events.stream().map(ProductVersionEvent::getId).toList());
        }
        List<String> ids = events.stream().map(ProductVersionEvent::getId).toList();
        boolean attempted = (cfg.isTeamsEnabled() && cfg.getTeamsWebhookUrl() != null && !cfg.getTeamsWebhookUrl().isBlank())
            || (cfg.isEmailEnabled() && cfg.getEmailRecipientIds() != null && !cfg.getEmailRecipientIds().isEmpty());
        synchronized (state.lock) {
            List<String> pending = cfg.getPendingNotifyEventIds();
            pending.removeAll(ids);
            if (attempted && teamsSent == 0 && emailsSent == 0) {
                pending.addAll(ids);
                logService.addLog("SYSTEM_INFO", "WARNING", "[版本監控] " + ids.size() + " 個新版本通知全部送出失敗，將於下次檢查自動補發（最長保留 7 天）", "Version Monitor");
            }
        }
        return new int[]{emailsSent, teamsSent};
    }

    private int sendEmails(VersionMonitorConfig cfg, Map<String, List<ProductVersionEvent>> byProduct, List<ImpactRow> impacts, Instant at) {
        List<String> recipientIds = cfg.getEmailRecipientIds();
        if (recipientIds == null || recipientIds.isEmpty()) return 0;
        if (state.emailConfig == null || state.emailConfig.getSmtpServer() == null || state.emailConfig.getSmtpServer().isBlank()) {
            logService.addLog("SYSTEM_INFO", "WARNING", "[版本監控] 已勾選 Email 收件人，但系統尚未設定 SMTP，略過寄送", "Version Monitor");
            return 0;
        }
        List<String> emails = repository.listProjectManagers().stream()
            .filter(pm -> recipientIds.contains(String.valueOf(pm.get("id"))))
            .map(pm -> pm.get("email") != null ? String.valueOf(pm.get("email")) : "")
            .filter(email -> !email.isBlank()).distinct().toList();
        if (emails.isEmpty()) return 0;

        String subject = buildSubject(byProduct);
        String text = buildText(byProduct, impacts, at);
        String html = buildHtml(byProduct, impacts, at);
        int sent = 0;
        for (String email : emails) {
            try {
                mailService.sendMail(state.emailConfig, email, subject, text, html);
                sent++;
            } catch (Exception err) {
                logService.addLog("SYSTEM_INFO", "ERROR", "[版本監控] Email 寄送失敗 (" + email + "): " + safeMessage(err), "Version Monitor");
            }
        }
        return sent;
    }

    static String buildSubject(Map<String, List<ProductVersionEvent>> byProduct) {
        int total = byProduct.values().stream().mapToInt(List::size).sum();
        List<String> names = new ArrayList<>(byProduct.keySet());
        String label = names.size() <= 3 ? String.join("、", names) : String.join("、", names.subList(0, 3)) + " 等 " + names.size() + " 項產品";
        return "[SentinelCVE] 產品新版本通知：偵測到 " + total + " 個新版本（" + label + "）";
    }

    private static String fmtDate(String iso) {
        if (iso == null || iso.length() < 10) return "—";
        return iso.substring(0, 10).replace('-', '/');
    }

    private static String lineLabel(ProductVersionEvent e) {
        return e.getVersionLine() + " " + e.getChannel();
    }

    private static String newerLabel(ImpactRow r) {
        return r.newerInLine() != null ? r.newerInLine() : "—（版本線不同，僅供參考）";
    }

    private static String productImpactSummary(List<ImpactRow> impacts, String productName) {
        long n = impacts.stream().filter(r -> r.productName().equals(productName)).map(ImpactRow::projectName).distinct().count();
        return n + " 個專案";
    }

    static String buildText(Map<String, List<ProductVersionEvent>> byProduct, List<ImpactRow> impacts, Instant at) {
        int total = byProduct.values().stream().mapToInt(List::size).sum();
        StringBuilder sb = new StringBuilder();
        sb.append("這是一封來自 SentinelCVE 資安監控平台的自動通知信。\n");
        sb.append("偵測時間：").append(TIME_FMT.format(at)).append("\n");
        sb.append("本次新版本：").append(total).append(" 個（").append(byProduct.size()).append(" 項產品）\n\n");
        for (var entry : byProduct.entrySet()) {
            sb.append("[").append(entry.getKey()).append("] ").append(entry.getValue().size()).append(" 個新版本，影響 ")
                .append(productImpactSummary(impacts, entry.getKey())).append("\n");
            for (ProductVersionEvent e : entry.getValue()) {
                sb.append("  ").append(e.getVersion()).append(" | ").append(lineLabel(e)).append(" | ")
                    .append(fmtDate(e.getReleaseDate())).append(" | ").append(e.getSourceUrl() != null ? e.getSourceUrl() : "—").append("\n");
            }
            sb.append("\n");
        }
        if (!impacts.isEmpty()) {
            sb.append("影響專案：\n");
            for (ImpactRow r : impacts) {
                sb.append("  ").append(r.productName()).append(" | ").append(r.projectName()).append(" | ").append(r.environment())
                    .append(" | ").append(r.targetVersion()).append(" -> ").append(newerLabel(r)).append("\n");
            }
            sb.append("\n");
        }
        sb.append("以上為本次偵測到的全部新版本與全部影響專案，無省略項目。\n");
        return sb.toString();
    }

    static String buildHtml(Map<String, List<ProductVersionEvent>> byProduct, List<ImpactRow> impacts, Instant at) {
        int total = byProduct.values().stream().mapToInt(List::size).sum();
        String style = "<style>body{font-family:'Microsoft JhengHei',Arial,sans-serif;font-size:14px;color:#000}"
            + "table{border-collapse:collapse;margin:6px 0 14px}th,td{border:1px solid #888;padding:4px 10px;text-align:left}th{background:#eee}</style>";
        StringBuilder sb = new StringBuilder("<html><head><meta charset=\"utf-8\">").append(style).append("</head><body>");
        sb.append("<p>這是一封來自 SentinelCVE 資安監控平台的自動通知信。<br>偵測時間：").append(esc(TIME_FMT.format(at)))
            .append("<br>本次新版本：").append(total).append(" 個（").append(byProduct.size()).append(" 項產品）</p>");
        for (var entry : byProduct.entrySet()) {
            sb.append("<p><b>").append(esc(entry.getKey())).append("</b>（").append(entry.getValue().size()).append(" 個新版本，影響 ")
                .append(esc(productImpactSummary(impacts, entry.getKey()))).append("）</p>");
            sb.append("<table><tr><th>新版本</th><th>版本線</th><th>發布日期</th><th>官方連結</th></tr>");
            for (ProductVersionEvent e : entry.getValue()) {
                sb.append("<tr><td>").append(esc(e.getVersion())).append("</td><td>").append(esc(lineLabel(e))).append("</td><td>")
                    .append(esc(fmtDate(e.getReleaseDate()))).append("</td><td>").append(esc(e.getSourceUrl() != null ? e.getSourceUrl() : "—"))
                    .append("</td></tr>");
            }
            sb.append("</table>");
        }
        if (!impacts.isEmpty()) {
            sb.append("<p><b>影響專案</b>（目前套用版本落後於上述同版本線新版本者）</p>");
            sb.append("<table><tr><th>產品</th><th>專案</th><th>環境</th><th>套用版本</th><th>同版本線新版本</th></tr>");
            for (ImpactRow r : impacts) {
                sb.append("<tr><td>").append(esc(r.productName())).append("</td><td>").append(esc(r.projectName())).append("</td><td>")
                    .append(esc(r.environment())).append("</td><td>").append(esc(r.targetVersion())).append("</td><td>")
                    .append(esc(newerLabel(r))).append("</td></tr>");
            }
            sb.append("</table>");
        }
        sb.append("<p>以上為本次偵測到的全部新版本與全部影響專案，無省略項目。</p></body></html>");
        return sb.toString();
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private int sendTeams(String url, Map<String, List<ProductVersionEvent>> byProduct, List<ImpactRow> impacts, Instant at) throws Exception {
        List<String> names = new ArrayList<>(byProduct.keySet());
        int cards = 0;
        for (int from = 0; from < names.size(); from += TEAMS_PRODUCTS_PER_CARD) {
            List<String> chunk = names.subList(from, Math.min(names.size(), from + TEAMS_PRODUCTS_PER_CARD));
            ObjectNode payload = mapper.createObjectNode();
            payload.put("@type", "MessageCard");
            payload.put("@context", "http://schema.org/extensions");
            payload.put("themeColor", "2563EB");
            Map<String, List<ProductVersionEvent>> sub = new LinkedHashMap<>();
            chunk.forEach(n -> sub.put(n, byProduct.get(n)));
            payload.put("summary", buildSubject(sub));
            ArrayNode sections = payload.putArray("sections");

            ObjectNode header = sections.addObject();
            header.put("activityTitle", "📦 產品新版本通知");
            header.put("activitySubtitle", "偵測時間：" + TIME_FMT.format(at));
            header.put("markdown", true);

            for (String name : chunk) {
                ObjectNode section = sections.addObject();
                section.put("activityTitle", name + "（" + byProduct.get(name).size() + " 個新版本）");
                ArrayNode facts = section.putArray("facts");
                for (ProductVersionEvent e : byProduct.get(name)) {
                    ObjectNode f = facts.addObject();
                    f.put("name", lineLabel(e));
                    f.put("value", e.getVersion() + "（發布 " + fmtDate(e.getReleaseDate()) + "）" + (e.getSourceUrl() != null ? " " + e.getSourceUrl() : ""));
                }
                List<String> lines = new ArrayList<>();
                for (ImpactRow r : impacts) {
                    if (!r.productName().equals(name)) continue;
                    lines.add("**" + r.projectName() + "** " + r.environment() + "　" + r.targetVersion() + " → " + newerLabel(r));
                }
                if (!lines.isEmpty()) section.put("text", "影響專案：  \n" + String.join("  \n", lines));
                section.put("markdown", true);
            }
            postJson(url, payload.toString());
            cards++;
        }
        return cards;
    }

    public void sendTeamsTest(String url) throws Exception {
        ObjectNode payload = mapper.createObjectNode();
        payload.put("@type", "MessageCard");
        payload.put("@context", "http://schema.org/extensions");
        payload.put("themeColor", "2563EB");
        payload.put("summary", "🔔 [SentinelCVE] 產品版本監控 Teams 通報測試");
        ObjectNode section = payload.putArray("sections").addObject();
        section.put("activityTitle", "🔔 [SentinelCVE 測試通報] 產品版本監控");
        section.put("markdown", true);
        section.put("text", "這是一則來自 **SentinelCVE 資安監控平台** 的測試通報，確認「產品版本監控」的 Microsoft Teams 頻道連線正常。");
        postJson(url, payload.toString());
    }

    private void postJson(String url, String body) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
            .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() / 100 != 2) throw new RuntimeException("Teams Webhook 回傳 HTTP " + response.statusCode());
    }

    private static String safeMessage(Exception err) {
        return err.getMessage() != null ? err.getMessage() : "未知錯誤";
    }
}
