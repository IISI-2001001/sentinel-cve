package com.sentinelcve.auth;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** 系統管理功能權限鍵與等級。新增功能時在 {@link #FEATURES} 加一筆，並於 SecurityConfig 對應路徑。 */
public final class Permissions {

    public static final String NONE = "none";
    public static final String VIEW = "view";
    public static final String MANAGE = "manage";
    public static final Set<String> LEVELS = Set.of(NONE, VIEW, MANAGE);

    public record Feature(String id, String name, String description, boolean adminOnly, boolean sensitive) {}

    /** 順序即系統管理頁籤順序。adminOnly 的功能只有內建「管理員」可使用，不能授權給自訂角色。 */
    public static final List<Feature> FEATURES = List.of(
        new Feature("schedule", "自動排程設定", "CVE 掃描排程與立即執行", false, false),
        new Feature("cpe-management", "產品管理", "產品目錄與 CPE 快取維護", false, false),
        new Feature("version-monitor", "產品版本監控", "版本來源、通知設定與立即檢查", false, true),
        new Feature("org-directory", "使用者管理", "使用者、登入帳號與角色指派", true, false),
        new Feature("nvd-api", "NVD API 設定", "NVD API Key", false, true),
        new Feature("db-config", "資料庫設定", "資料庫連線資訊", false, true),
        new Feature("email-smtp", "Email / SMTP 設定", "寄信伺服器設定", false, true),
        new Feature("logs", "系統日誌", "查詢系統與通知日誌", false, false),
        new Feature("roles", "角色與權限", "建立角色並設定各功能權限", true, false)
    );

    private static final Map<String, Feature> BY_ID =
        FEATURES.stream().collect(Collectors.toUnmodifiableMap(Feature::id, f -> f));

    private Permissions() {}

    public static Feature feature(String id) {
        return BY_ID.get(id);
    }

    public static boolean allows(String level, boolean write) {
        return write ? MANAGE.equals(level) : (VIEW.equals(level) || MANAGE.equals(level));
    }
}
