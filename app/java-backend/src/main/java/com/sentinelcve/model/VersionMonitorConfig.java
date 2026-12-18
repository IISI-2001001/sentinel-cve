package com.sentinelcve.model;

import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 系統管理 > 產品版本監控 的全域設定（app_config key = versionMonitorConfig）。 */
@Data
@NoArgsConstructor
public class VersionMonitorConfig {
    private boolean enabled = true;
    private int intervalMinutes = 1440;
    private boolean teamsEnabled;
    private String teamsWebhookUrl;
    private boolean emailEnabled;
    private List<String> emailRecipientIds = new ArrayList<>();
    private String lastRunAt;
    private String nextRunAt;

    // 逐產品覆寫：未出現 = 預設監控（產品管理中的所有產品）；true/false = 管理者手動啟用/停用。
    private Map<String, Boolean> productOverrides = new HashMap<>();
    private Map<String, String> productCheckedAt = new HashMap<>();
    private Map<String, String> productErrors = new HashMap<>();

    // 管理者在畫面上設定的版本來源；未出現者使用內建預設（見 VersionSourceRegistry.defaultConfigFor），都沒有則為「未設定來源」。
    private Map<String, VersionSourceConfig> productSources = new HashMap<>();
    // 來源剛被變更的產品：下一輪檢查結果一律視為基準（不通知）。
    private List<String> productRebaseline = new ArrayList<>();
    // 通知管道已設定但全數寄送失敗的事件 id；下一輪（含手動檢查）會連同新事件一併補發，成功後移除。
    private List<String> pendingNotifyEventIds = new ArrayList<>();
}
