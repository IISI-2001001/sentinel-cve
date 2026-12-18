package com.sentinelcve.controller;

import com.sentinelcve.auth.PermissionService;
import com.sentinelcve.model.VersionMonitorConfig;
import com.sentinelcve.model.VersionSourceConfig;
import com.sentinelcve.service.LogService;
import com.sentinelcve.service.ProductVersionMonitorService;
import com.sentinelcve.service.StateService;
import com.sentinelcve.state.AppState;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 系統管理 > 產品版本監控（需 version-monitor 權限：GET=檢視、其餘=管理，由 SecurityConfig 保護）。 */
@RestController
@RequestMapping("/api/system/version-monitor")
public class ProductVersionMonitorController {

    private final AppState state;
    private final StateService stateService;
    private final LogService logService;
    private final ProductVersionMonitorService monitorService;
    private final PermissionService permissions;

    public ProductVersionMonitorController(AppState state, StateService stateService, LogService logService,
                                           ProductVersionMonitorService monitorService, PermissionService permissions) {
        this.permissions = permissions;
        this.state = state;
        this.stateService = stateService;
        this.logService = logService;
        this.monitorService = monitorService;
    }

    @GetMapping("/config")
    public ResponseEntity<?> getConfig() {
        synchronized (state.lock) {
            Map<String, Object> view = configView(state.versionMonitorConfig);
            // 僅有「檢視」權限時遮罩 Webhook URL
            if (!permissions.canManage("version-monitor") && !String.valueOf(view.get("teamsWebhookUrl")).isEmpty()) {
                view.put("teamsWebhookUrl", "••••••••");
            }
            return ResponseEntity.ok(view);
        }
    }

    @PutMapping("/config")
    public ResponseEntity<?> updateConfig(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> req = body != null ? body : Map.of();
        Map<String, Object> view;
        synchronized (state.lock) {
            VersionMonitorConfig cfg = state.versionMonitorConfig;
            if (req.containsKey("enabled")) cfg.setEnabled(truthy(req.get("enabled")));
            if (req.containsKey("intervalMinutes")) {
                int minutes = (int) toNumber(req.get("intervalMinutes"));
                if (minutes < 15) return error(HttpStatus.BAD_REQUEST, "檢查頻率至少 15 分鐘");
                cfg.setIntervalMinutes(minutes);
            }
            if (req.containsKey("teamsEnabled")) cfg.setTeamsEnabled(truthy(req.get("teamsEnabled")));
            if (req.containsKey("teamsWebhookUrl")) {
                String url = req.get("teamsWebhookUrl") == null ? "" : String.valueOf(req.get("teamsWebhookUrl")).trim();
                if (!url.isEmpty() && !url.startsWith("https://")) return error(HttpStatus.BAD_REQUEST, "Teams Webhook URL 必須以 https:// 開頭");
                cfg.setTeamsWebhookUrl(url);
            }
            if (req.containsKey("emailEnabled")) cfg.setEmailEnabled(truthy(req.get("emailEnabled")));
            if (req.containsKey("emailRecipientIds")) cfg.setEmailRecipientIds(toStringList(req.get("emailRecipientIds")));
            cfg.setNextRunAt(Instant.now().plusSeconds(cfg.getIntervalMinutes() * 60L).toString());
            view = configView(cfg);
        }
        logService.addLog("SYSTEM_INFO", "INFO", "更新產品版本監控設定", "Version Monitor");
        stateService.persist();
        return ResponseEntity.ok(view);
    }

    @GetMapping("/products")
    public ResponseEntity<?> products() {
        return ResponseEntity.ok(monitorService.listProducts());
    }

    @PutMapping("/products/{id}")
    public ResponseEntity<?> setProduct(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
        boolean enabled = body != null && truthy(body.get("enabled"));
        monitorService.setProductEnabled(id, enabled);
        return ResponseEntity.ok(Map.of("success", true));
    }

    @PostMapping("/check-all")
    public ResponseEntity<?> checkAll() {
        ProductVersionMonitorService.RunResult result = monitorService.checkAll("手動全部檢查");
        return ResponseEntity.ok(runResponse(result));
    }

    @PostMapping("/products/{id}/check")
    public ResponseEntity<?> checkOne(@PathVariable String id) {
        try {
            return ResponseEntity.ok(runResponse(monitorService.checkOne(id)));
        } catch (java.util.NoSuchElementException ex) {
            return error(HttpStatus.NOT_FOUND, ex.getMessage());
        } catch (IllegalArgumentException ex) {
            return error(HttpStatus.BAD_REQUEST, ex.getMessage());
        }
    }

    /** 版本來源設定表單所需的中繼資料：通用 adapter（含欄位定義）與已註冊的專屬程式。 */
    @GetMapping("/sources/meta")
    public ResponseEntity<?> sourceMeta() {
        var registry = monitorService.sourceRegistry();
        List<Map<String, Object>> generic = new ArrayList<>();
        for (var s : registry.genericSources()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", s.id());
            m.put("label", s.label());
            m.put("description", s.description());
            m.put("params", s.paramSpecs());
            generic.add(m);
        }
        List<Map<String, Object>> customs = new ArrayList<>();
        for (var s : registry.customSources()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", s.id());
            m.put("label", s.label());
            m.put("description", s.description());
            customs.add(m);
        }
        return ResponseEntity.ok(Map.of("generic", generic, "customs", customs));
    }

    @PutMapping("/products/{id}/source")
    public ResponseEntity<?> setSource(@PathVariable String id, @RequestBody Map<String, Object> body) {
        try {
            monitorService.setSource(id, toSourceConfig(body));
            return ResponseEntity.ok(Map.of("success", true));
        } catch (IllegalArgumentException ex) {
            return error(HttpStatus.BAD_REQUEST, ex.getMessage());
        }
    }

    @DeleteMapping("/products/{id}/source")
    public ResponseEntity<?> clearSource(@PathVariable String id) {
        monitorService.clearSource(id);
        return ResponseEntity.ok(Map.of("success", true));
    }

    /** 測試來源：即時抓取並預覽解析結果，不寫入事件、不通知。 */
    @PostMapping("/source/test")
    public ResponseEntity<?> testSource(@RequestBody Map<String, Object> body) {
        try {
            var entries = monitorService.testSource(toSourceConfig(body));
            return ResponseEntity.ok(Map.of("success", true, "entries", entries));
        } catch (IllegalArgumentException ex) {
            return error(HttpStatus.BAD_REQUEST, ex.getMessage());
        } catch (Exception ex) {
            return error(HttpStatus.BAD_GATEWAY, ex.getMessage() != null ? ex.getMessage() : "來源測試失敗");
        }
    }

    @PostMapping("/products/{id}/suggest")
    public ResponseEntity<?> suggest(@PathVariable String id) {
        try {
            return ResponseEntity.ok(monitorService.suggestFor(id));
        } catch (java.util.NoSuchElementException ex) {
            return error(HttpStatus.NOT_FOUND, ex.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    private static VersionSourceConfig toSourceConfig(Map<String, Object> body) {
        VersionSourceConfig cfg = new VersionSourceConfig();
        cfg.setType(body.get("type") == null ? null : String.valueOf(body.get("type")));
        Map<String, String> params = new LinkedHashMap<>();
        if (body.get("params") instanceof Map<?, ?> raw) {
            ((Map<String, Object>) raw).forEach((k, v) -> {
                if (v != null && !String.valueOf(v).isBlank()) params.put(k, String.valueOf(v).trim());
            });
        }
        cfg.setParams(params);
        return cfg;
    }

    @PostMapping("/teams-test")
    public ResponseEntity<?> teamsTest(@RequestBody(required = false) Map<String, Object> body) {
        String url = body != null && body.get("webhookUrl") != null ? String.valueOf(body.get("webhookUrl")).trim() : "";
        if (url.isEmpty()) {
            synchronized (state.lock) {
                url = state.versionMonitorConfig.getTeamsWebhookUrl() != null ? state.versionMonitorConfig.getTeamsWebhookUrl() : "";
            }
        }
        if (url.isEmpty()) return error(HttpStatus.BAD_REQUEST, "尚未設定 Teams Webhook URL");
        try {
            monitorService.sendTeamsTest(url);
            return ResponseEntity.ok(Map.of("success", true, "message", "已成功推送測試訊息至 Teams 頻道！"));
        } catch (Exception err) {
            return error(HttpStatus.BAD_GATEWAY, err.getMessage() != null ? err.getMessage() : "推送至 Teams Webhook 失敗");
        }
    }

    private static Map<String, Object> runResponse(ProductVersionMonitorService.RunResult r) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", !r.skipped());
        out.put("checkedProducts", r.checkedProducts());
        out.put("newVersions", r.newVersions());
        out.put("failedProducts", r.failedProducts());
        out.put("emailsSent", r.emailsSent());
        out.put("teamsSent", r.teamsSent());
        out.put("message", r.skipped()
            ? "目前已有檢查作業進行中，請稍後再試。"
            : "已檢查 " + r.checkedProducts() + " 項產品，新版本 " + r.newVersions() + " 個"
                + (r.failedProducts() > 0 ? "，失敗 " + r.failedProducts() + " 項（詳見產品列錯誤）" : "") + "。");
        return out;
    }

    private static Map<String, Object> configView(VersionMonitorConfig cfg) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", cfg.isEnabled());
        out.put("intervalMinutes", cfg.getIntervalMinutes());
        out.put("teamsEnabled", cfg.isTeamsEnabled());
        out.put("teamsWebhookUrl", cfg.getTeamsWebhookUrl() != null ? cfg.getTeamsWebhookUrl() : "");
        out.put("emailEnabled", cfg.isEmailEnabled());
        out.put("emailRecipientIds", cfg.getEmailRecipientIds() != null ? cfg.getEmailRecipientIds() : List.of());
        out.put("lastRunAt", cfg.getLastRunAt());
        out.put("nextRunAt", cfg.getNextRunAt());
        return out;
    }

    private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("error", message);
        return ResponseEntity.status(status).body(body);
    }

    private static boolean truthy(Object value) {
        if (value == null) return false;
        if (value instanceof Boolean b) return b;
        if (value instanceof Number n) return n.doubleValue() != 0;
        return !String.valueOf(value).isEmpty();
    }

    private static double toNumber(Object value) {
        if (value instanceof Number n) return n.doubleValue();
        if (value == null || String.valueOf(value).isBlank()) return 0;
        return Double.parseDouble(String.valueOf(value));
    }

    private static List<String> toStringList(Object value) {
        List<String> out = new ArrayList<>();
        if (value instanceof List<?> list) for (Object o : list) if (o != null) out.add(String.valueOf(o));
        return out;
    }
}
