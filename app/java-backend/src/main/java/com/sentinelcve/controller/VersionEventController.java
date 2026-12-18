package com.sentinelcve.controller;

import com.sentinelcve.db.PersistenceRepository;
import com.sentinelcve.model.ProductVersionEvent;
import com.sentinelcve.service.ProductVersionMonitorService;
import com.sentinelcve.state.AppState;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 「產品版本」唯讀 API：所有登入使用者可讀（沿用 /api/** authenticated 規則）。 */
@RestController
@RequestMapping("/api/version-events")
public class VersionEventController {

    private static final int MAX_EVENTS = 2000;

    private final AppState state;
    private final PersistenceRepository repository;
    private final ProductVersionMonitorService monitorService;

    public VersionEventController(AppState state, PersistenceRepository repository, ProductVersionMonitorService monitorService) {
        this.state = state;
        this.repository = repository;
        this.monitorService = monitorService;
    }

    @GetMapping
    public ResponseEntity<?> list() {
        List<Map<String, Object>> events = new ArrayList<>();
        for (ProductVersionEvent e : repository.listVersionEvents(MAX_EVENTS)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", e.getId());
            row.put("productId", e.getProductId());
            row.put("productName", e.getProductName());
            row.put("version", e.getVersion());
            row.put("versionLine", e.getVersionLine());
            row.put("channel", e.getChannel());
            row.put("releaseDate", e.getReleaseDate());
            row.put("detectedAt", e.getDetectedAt());
            row.put("sourceUrl", e.getSourceUrl());
            row.put("baseline", e.isBaseline());
            row.put("affectedProjects", monitorService.affectedProjects(e));
            events.add(row);
        }
        String lastRunAt;
        synchronized (state.lock) {
            lastRunAt = state.versionMonitorConfig.getLastRunAt();
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("events", events);
        body.put("lastRunAt", lastRunAt);
        return ResponseEntity.ok(body);
    }
}
