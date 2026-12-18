package com.sentinelcve.db;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.model.*;
import com.sentinelcve.state.AppState;
import org.postgresql.util.PGobject;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.List;
import java.util.function.Function;

/**
 * PostgreSQL persistence layer - a direct Java port of src/server/db.ts. Each in-memory
 * collection in {@link AppState} is mirrored to its own table; the full object is stored as
 * JSONB (`data`) so the Java model classes above don't need a hand-mapped relational schema.
 * A handful of columns are extracted purely for ad-hoc SQL inspection/queries, and a
 * `position` column preserves the exact array order across save/reload cycles (some
 * collections rely on insertion order, e.g. logs/notifications are always inserted at the
 * front so the newest entry is first).
 */
@Repository
public class PersistenceRepository {

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactionTemplate;
    private final ObjectMapper mapper;

    public PersistenceRepository(JdbcTemplate jdbc, TransactionTemplate transactionTemplate, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
        this.mapper = mapper;
    }

    public void initDb() {
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS products (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              name TEXT,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cves (
              position INT NOT NULL,
              id TEXT NOT NULL,
              product_name TEXT NOT NULL,
              severity TEXT,
              cvss_score NUMERIC,
              cisa_kev BOOLEAN,
              data JSONB NOT NULL,
              PRIMARY KEY (id, product_name)
            );
            CREATE TABLE IF NOT EXISTS rules (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS notifications (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              cve_id TEXT,
              status TEXT,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS webhooks (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS logs (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              type TEXT,
              level TEXT,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS projects (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              code TEXT,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tickets (
              position INT NOT NULL,
              id TEXT PRIMARY KEY,
              status TEXT,
              data JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS app_config (
              key TEXT PRIMARY KEY,
              value JSONB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS product_cpe_cache (
              product_name_key TEXT PRIMARY KEY,
              product_name TEXT NOT NULL,
              candidates JSONB NOT NULL,
              updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            CREATE TABLE IF NOT EXISTS departments (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL UNIQUE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            CREATE TABLE IF NOT EXISTS project_managers (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL UNIQUE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            CREATE INDEX IF NOT EXISTS idx_cves_severity ON cves (severity);
            CREATE INDEX IF NOT EXISTS idx_cves_cisa_kev ON cves (cisa_kev);
            CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications (status);
            ALTER TABLE products DROP COLUMN IF EXISTS criticality;
            ALTER TABLE project_managers ADD COLUMN IF NOT EXISTS email TEXT;
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL UNIQUE,
              username TEXT,
              email TEXT,
              department TEXT,
              role TEXT NOT NULL DEFAULT 'USER',
              login_enabled BOOLEAN NOT NULL DEFAULT FALSE,
              password_hash TEXT,
              token_version INT NOT NULL DEFAULT 0,
              failed_attempts INT NOT NULL DEFAULT 0,
              locked_until TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
              last_login_at TIMESTAMPTZ
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users (lower(username)) WHERE username IS NOT NULL;
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              expires_at TIMESTAMPTZ NOT NULL,
              used BOOLEAN NOT NULL DEFAULT FALSE
            );
            CREATE TABLE IF NOT EXISTS product_version_events (
              id TEXT PRIMARY KEY,
              product_id TEXT NOT NULL,
              product_name TEXT NOT NULL,
              version TEXT NOT NULL,
              version_line TEXT,
              channel TEXT,
              release_date TEXT,
              detected_at TIMESTAMPTZ NOT NULL,
              source_url TEXT,
              baseline BOOLEAN NOT NULL DEFAULT FALSE,
              notified_at TIMESTAMPTZ,
              UNIQUE (product_id, version)
            );
            CREATE TABLE IF NOT EXISTS roles (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              description TEXT,
              permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            CREATE INDEX IF NOT EXISTS idx_pve_detected_at ON product_version_events (detected_at DESC);
            """);
        migrateProjectManagersToUsers();
    }

    // --- Product version release feed (product_version_events) ---

    private static final String PVE_COLUMNS = "id, product_id, product_name, version, version_line, channel, release_date, detected_at, source_url, baseline, notified_at";

    private RowMapper<ProductVersionEvent> versionEventMapper() {
        return (rs, rowNum) -> {
            ProductVersionEvent e = new ProductVersionEvent();
            e.setId(rs.getString("id"));
            e.setProductId(rs.getString("product_id"));
            e.setProductName(rs.getString("product_name"));
            e.setVersion(rs.getString("version"));
            e.setVersionLine(rs.getString("version_line"));
            e.setChannel(rs.getString("channel"));
            e.setReleaseDate(rs.getString("release_date"));
            e.setDetectedAt(rs.getTimestamp("detected_at").toInstant().toString());
            e.setSourceUrl(rs.getString("source_url"));
            e.setBaseline(rs.getBoolean("baseline"));
            java.sql.Timestamp notified = rs.getTimestamp("notified_at");
            e.setNotifiedAt(notified != null ? notified.toInstant().toString() : null);
            return e;
        };
    }

    /** Inserts the event unless (product_id, version) already exists. Returns true when a new row was created. */
    public boolean insertVersionEventIfAbsent(ProductVersionEvent e) {
        int rows = jdbc.update("""
            INSERT INTO product_version_events (id, product_id, product_name, version, version_line, channel, release_date, detected_at, source_url, baseline)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?::timestamptz, ?, ?)
            ON CONFLICT (product_id, version) DO NOTHING
            """, e.getId(), e.getProductId(), e.getProductName(), e.getVersion(), e.getVersionLine(), e.getChannel(),
            e.getReleaseDate(), e.getDetectedAt(), e.getSourceUrl(), e.isBaseline());
        return rows > 0;
    }

    public int countVersionEventsForProduct(String productId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM product_version_events WHERE product_id = ?", Integer.class, productId);
        return n != null ? n : 0;
    }

    public java.util.Set<String> listVersionsForProduct(String productId) {
        return new java.util.HashSet<>(jdbc.queryForList("SELECT version FROM product_version_events WHERE product_id = ?", String.class, productId));
    }

    public List<ProductVersionEvent> listVersionEvents(int limit) {
        return jdbc.query("SELECT " + PVE_COLUMNS + " FROM product_version_events ORDER BY detected_at DESC, product_name ASC, version DESC LIMIT ?",
            versionEventMapper(), limit);
    }

    public List<ProductVersionEvent> listVersionEventsByIds(List<String> ids) {
        List<ProductVersionEvent> out = new java.util.ArrayList<>();
        for (String id : ids) {
            out.addAll(jdbc.query("SELECT " + PVE_COLUMNS + " FROM product_version_events WHERE id = ?", versionEventMapper(), id));
        }
        return out;
    }

    public void markVersionEventsNotified(List<String> ids) {
        for (String id : ids) {
            jdbc.update("UPDATE product_version_events SET notified_at = now() WHERE id = ?", id);
        }
    }

    /** One-time copy of the legacy project_managers rows into users, preserving ids (projects reference them). */
    private void migrateProjectManagersToUsers() {
        jdbc.execute("CREATE TABLE IF NOT EXISTS migration_flags (name TEXT PRIMARY KEY)");
        Integer done = jdbc.queryForObject("SELECT count(*) FROM migration_flags WHERE name = 'users_migrated'", Integer.class);
        if (done != null && done > 0) return;
        jdbc.update("""
            INSERT INTO users (id, name, email, role, login_enabled, created_at)
            SELECT id, name, email, 'USER', FALSE, created_at FROM project_managers
            ON CONFLICT DO NOTHING
            """);
        jdbc.update("INSERT INTO migration_flags (name) VALUES ('users_migrated') ON CONFLICT DO NOTHING");
    }

    /** Normalizes a product name into the cache lookup key (case/whitespace-insensitive). */
    public static String cpeCacheKey(String productName) {
        return productName.toLowerCase(java.util.Locale.ROOT).trim().replaceAll("\\s+", "_");
    }

    /** Returns the cached NVD CPE candidates for a product name, or null if not cached yet. */
    public <T> List<T> getCachedCpeCandidates(String productName, Class<T> clazz) {
        String key = cpeCacheKey(productName);
        List<String> rows = jdbc.query("SELECT candidates FROM product_cpe_cache WHERE product_name_key = ?",
            (rs, rowNum) -> rs.getString("candidates"), key);
        if (rows.isEmpty()) return null;
        try {
            com.fasterxml.jackson.databind.JavaType listType = mapper.getTypeFactory().constructCollectionType(List.class, clazz);
            return mapper.readValue(rows.get(0), listType);
        } catch (Exception e) {
            throw new RuntimeException("Failed to deserialize cached CPE candidates for " + productName, e);
        }
    }

    /** Stores (or replaces) the NVD CPE candidates for a product name in the cache table. */
    public void saveCpeCandidates(String productName, Object candidates) {
        String key = cpeCacheKey(productName);
        jdbc.update("""
            INSERT INTO product_cpe_cache (product_name_key, product_name, candidates, updated_at)
            VALUES (?, ?, ?, now())
            ON CONFLICT (product_name_key) DO UPDATE SET
              product_name = EXCLUDED.product_name,
              candidates = EXCLUDED.candidates,
              updated_at = now()
            """, key, productName, json(candidates));
    }

    /** Lists every cached product-name -> CPE-candidates entry, for the CPE management page. */
    public List<java.util.Map<String, Object>> listCpeCacheEntries() {
        return jdbc.query("SELECT product_name_key, product_name, candidates, updated_at FROM product_cpe_cache ORDER BY product_name ASC",
            (rs, rowNum) -> {
                java.util.LinkedHashMap<String, Object> row = new java.util.LinkedHashMap<>();
                row.put("productNameKey", rs.getString("product_name_key"));
                row.put("productName", rs.getString("product_name"));
                try {
                    row.put("candidates", mapper.readTree(rs.getString("candidates")));
                } catch (Exception e) {
                    throw new SQLException("Failed to parse cached candidates JSON", e);
                }
                row.put("updatedAt", rs.getTimestamp("updated_at").toInstant().toString());
                return row;
            });
    }

    /** Deletes a single cached product's CPE candidates by product name. */
    public void deleteCpeCacheEntry(String productName) {
        jdbc.update("DELETE FROM product_cpe_cache WHERE product_name_key = ?", cpeCacheKey(productName));
    }

    /**
     * Org directory (departments / project managers) — maintained under 系統管理與設定中心 so that
     * the "新增專案" form can offer them as dropdown selections instead of freeform text.
     */
    public List<java.util.Map<String, Object>> listDepartments() {
        return jdbc.query("SELECT id, name, created_at FROM departments ORDER BY name ASC", orgEntryMapper());
    }

    public java.util.Map<String, Object> addDepartment(String name) {
        String id = "dept-" + System.currentTimeMillis();
        jdbc.update("""
            INSERT INTO departments (id, name) VALUES (?, ?)
            ON CONFLICT (name) DO NOTHING
            """, id, name);
        List<java.util.Map<String, Object>> rows = jdbc.query(
            "SELECT id, name, created_at FROM departments WHERE name = ?", orgEntryMapper(), name);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public void deleteDepartment(String id) {
        jdbc.update("DELETE FROM departments WHERE id = ?", id);
    }

    private static final String PM_COLUMNS = "id, name, email, username, department, role, login_enabled, created_at";

    public List<java.util.Map<String, Object>> listProjectManagers() {
        return jdbc.query("SELECT " + PM_COLUMNS + " FROM users WHERE lower(coalesce(username, '')) <> 'cveadmin' ORDER BY name ASC", orgEntryMapperWithEmail());
    }

    public java.util.Map<String, Object> addProjectManager(String name, String email) {
        String id = "pm-" + System.currentTimeMillis();
        jdbc.update("""
            INSERT INTO users (id, name, email, role, login_enabled) VALUES (?, ?, ?, 'USER', FALSE)
            ON CONFLICT (name) DO NOTHING
            """, id, name, email);
        List<java.util.Map<String, Object>> rows = jdbc.query(
            "SELECT " + PM_COLUMNS + " FROM users WHERE name = ?", orgEntryMapperWithEmail(), name);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public java.util.Map<String, Object> updateProjectManager(String id, String name, String email) {
        if (name != null) {
            jdbc.update("UPDATE users SET name = ?, email = ? WHERE id = ? AND lower(coalesce(username, '')) <> 'cveadmin'", name, email, id);
        } else {
            jdbc.update("UPDATE users SET email = ? WHERE id = ? AND lower(coalesce(username, '')) <> 'cveadmin'", email, id);
        }
        List<java.util.Map<String, Object>> rows = jdbc.query(
            "SELECT " + PM_COLUMNS + " FROM users WHERE id = ?", orgEntryMapperWithEmail(), id);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public void deleteProjectManager(String id) {
        jdbc.update("DELETE FROM users WHERE id = ? AND lower(coalesce(username, '')) <> 'cveadmin'", id);
    }

    private RowMapper<java.util.Map<String, Object>> orgEntryMapperWithEmail() {
        return (rs, rowNum) -> {
            java.util.LinkedHashMap<String, Object> row = new java.util.LinkedHashMap<>();
            row.put("id", rs.getString("id"));
            row.put("name", rs.getString("name"));
            row.put("email", rs.getString("email"));
            row.put("username", rs.getString("username"));
            row.put("department", rs.getString("department"));
            row.put("role", rs.getString("role"));
            row.put("loginEnabled", rs.getBoolean("login_enabled"));
            row.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
            return row;
        };
    }

    private RowMapper<java.util.Map<String, Object>> orgEntryMapper() {
        return (rs, rowNum) -> {
            java.util.LinkedHashMap<String, Object> row = new java.util.LinkedHashMap<>();
            row.put("id", rs.getString("id"));
            row.put("name", rs.getString("name"));
            row.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
            return row;
        };
    }

    private PGobject json(Object value) {
        try {
            PGobject obj = new PGobject();
            obj.setType("jsonb");
            obj.setValue(mapper.writeValueAsString(value));
            return obj;
        } catch (Exception e) {
            throw new RuntimeException("Failed to serialize value to JSONB", e);
        }
    }

    private <T> void replaceCollection(String table, List<T> items, String[] extraColumns, Function<T, Object[]> extraValues) {
        jdbc.update("DELETE FROM " + table);
        String columns = "position, " + String.join(", ", extraColumns) + ", data";
        String placeholders = "?, " + String.join(", ", java.util.Collections.nCopies(extraColumns.length, "?")) + ", ?";
        String sql = "INSERT INTO " + table + " (" + columns + ") VALUES (" + placeholders + ")";
        for (int position = 0; position < items.size(); position++) {
            T item = items.get(position);
            Object[] extra = extraValues.apply(item);
            final int pos = position;
            jdbc.update(sql, (PreparedStatement ps) -> {
                int idx = 1;
                ps.setInt(idx++, pos);
                for (Object value : extra) {
                    ps.setObject(idx++, value);
                }
                ps.setObject(idx, json(item));
            });
        }
    }

    public void persistState(AppState state) {
        transactionTemplate.executeWithoutResult(status -> {
            replaceCollection("products", state.products, new String[]{"id", "name"},
                p -> new Object[]{p.getId(), p.getName()});
            replaceCollection("cves", state.cvesDatabase, new String[]{"id", "product_name", "severity", "cvss_score", "cisa_kev"},
                c -> new Object[]{
                    c.getId(),
                    c.getProductName(),
                    c.getCvss() != null ? c.getCvss().getSeverity() : null,
                    c.getCvss() != null ? c.getCvss().getBaseScore() : null,
                    c.isCisaKev(),
                });
            replaceCollection("rules", state.rules, new String[]{"id"}, r -> new Object[]{r.getId()});
            replaceCollection("notifications", state.notifications, new String[]{"id", "cve_id", "status"},
                n -> new Object[]{n.getId(), n.getCveId(), n.getStatus()});
            replaceCollection("webhooks", state.webhooks, new String[]{"id"}, w -> new Object[]{w.getId()});
            replaceCollection("logs", state.logs, new String[]{"id", "type", "level"},
                l -> new Object[]{l.getId(), l.getType(), l.getLevel()});
            replaceCollection("projects", state.projects, new String[]{"id", "code"}, p -> new Object[]{p.getId(), p.getCode()});
            replaceCollection("tickets", state.tickets, new String[]{"id", "status"}, t -> new Object[]{t.getId(), t.getStatus()});

            jdbc.update("DELETE FROM app_config");
            jdbc.update("INSERT INTO app_config (key, value) VALUES (?, ?)", "emailConfig", json(state.emailConfig));
            jdbc.update("INSERT INTO app_config (key, value) VALUES (?, ?)", "scheduleConfig", json(state.scheduleConfig));
            jdbc.update("INSERT INTO app_config (key, value) VALUES (?, ?)", "teamsConfig", json(state.teamsConfig));
            jdbc.update("INSERT INTO app_config (key, value) VALUES (?, ?)", "nvdApiConfig", json(state.nvdApiConfig));
            jdbc.update("INSERT INTO app_config (key, value) VALUES (?, ?)", "versionMonitorConfig", json(state.versionMonitorConfig));
        });
    }

    private <T> RowMapper<T> dataMapper(Class<T> clazz) {
        return (rs, rowNum) -> {
            try {
                return mapper.readValue(rs.getString("data"), clazz);
            } catch (Exception e) {
                throw new SQLException("Failed to deserialize row from " + clazz.getSimpleName(), e);
            }
        };
    }

    private <T> List<T> loadCollection(String table, Class<T> clazz) {
        return jdbc.query("SELECT data FROM " + table + " ORDER BY position ASC", dataMapper(clazz));
    }

    /** Populates the given AppState from PostgreSQL. Returns true if any persisted data was found. */
    public boolean loadPersistedState(AppState state) {
        List<MonitoredProduct> products = loadCollection("products", MonitoredProduct.class);
        List<CveItem> cves = loadCollection("cves", CveItem.class);
        List<AlertRule> rules = loadCollection("rules", AlertRule.class);
        List<AlertNotification> notifications = loadCollection("notifications", AlertNotification.class);
        List<WebhookConfig> webhooks = loadCollection("webhooks", WebhookConfig.class);
        List<ScanLog> logs = loadCollection("logs", ScanLog.class);
        List<Project> projects = loadCollection("projects", Project.class);
        List<Ticket> tickets = loadCollection("tickets", Ticket.class);

        EmailNotificationConfig emailConfig = loadConfig("emailConfig", EmailNotificationConfig.class);
        ScheduleConfig scheduleConfig = loadConfig("scheduleConfig", ScheduleConfig.class);
        TeamsNotificationConfig teamsConfig = loadConfig("teamsConfig", TeamsNotificationConfig.class);
        NvdApiConfig nvdApiConfig = loadConfig("nvdApiConfig", NvdApiConfig.class);
        VersionMonitorConfig versionMonitorConfig = loadConfig("versionMonitorConfig", VersionMonitorConfig.class);

        boolean hasAnyPersistedData = !products.isEmpty() || !cves.isEmpty() || !rules.isEmpty()
            || !notifications.isEmpty() || !webhooks.isEmpty() || !logs.isEmpty() || !projects.isEmpty()
            || !tickets.isEmpty() || emailConfig != null || scheduleConfig != null || teamsConfig != null
            || nvdApiConfig != null;

        if (!hasAnyPersistedData) {
            return false;
        }

        state.products = products;
        state.cvesDatabase = cves;
        state.rules = rules;
        state.notifications = notifications;
        state.webhooks = webhooks;
        state.logs = logs;
        state.projects = projects;
        state.tickets = tickets;
        if (emailConfig != null) state.emailConfig = emailConfig;
        if (scheduleConfig != null) state.scheduleConfig = scheduleConfig;
        if (teamsConfig != null) state.teamsConfig = teamsConfig;
        if (nvdApiConfig != null) state.nvdApiConfig = nvdApiConfig;
        if (versionMonitorConfig != null) state.versionMonitorConfig = versionMonitorConfig;
        return true;
    }

    private <T> T loadConfig(String key, Class<T> clazz) {
        List<T> rows = jdbc.query("SELECT value FROM app_config WHERE key = ?", (rs, rowNum) -> {
            try {
                return mapper.readValue(rs.getString("value"), clazz);
            } catch (Exception e) {
                throw new SQLException("Failed to deserialize app_config." + key, e);
            }
        }, key);
        return rows.isEmpty() ? null : rows.get(0);
    }
}
