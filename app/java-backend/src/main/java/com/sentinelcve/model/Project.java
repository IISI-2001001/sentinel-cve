package com.sentinelcve.model;

import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/** Mirrors Project in src/types.ts. */
@Data
@NoArgsConstructor
public class Project {
    private String id;
    private String code;
    private String name;
    private String description;
    private String department;
    private String ownerName;
    private String ownerEmail;
    private String customerName;
    private String contactName; // 客戶窗口姓名
    private String contactEmail; // 客戶窗口 Email
    private List<Contact> contacts; // 客戶窗口清單（可多位；contactName/contactEmail 為舊欄位，等同第一位）
    private List<String> secondaryContacts;
    private List<String> productIds;
    private List<ProjectProductBinding> productBindings;
    private List<String> deploymentEnvironments; // 此專案可用的部署環境清單（各客戶/專案不同，預設 DEV/SIT/UAT/PRD）
    private boolean notifyEmail;
    private String notifyFrequency; // REALTIME | EVERY_15_MIN | HOURLY | DAILY | WEEKLY
    private Boolean cveNotifyEnabled;
    private String cveNotifyFrequency;
    private String cveNotifyLastRunAt;
    private String cveNotifyNextRunAt;
    private String cveNotifyLastSignature;
    private String teamsWebhookUrl;
    private Boolean teamsNotifyEnabled;
    private List<String> notifyEmailRecipientIds; // project_managers.id 清單，Email 通知收件人（僅於 notifyEmail=true 時生效）
    private double notifyMinCvss;
    private boolean notifyCisaKevOnly;
    private String createdAt;
    private String updatedAt;

    @Data
    @NoArgsConstructor
    public static class Contact {
        private String name;
        private String email;
        private String note; // 此窗口備註
    }
}
