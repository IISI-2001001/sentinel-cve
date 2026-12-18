package com.sentinelcve.model;

import lombok.Data;
import lombok.NoArgsConstructor;

/** 一筆「偵測到新版本」的不可變紀錄；(productId, version) 唯一。 */
@Data
@NoArgsConstructor
public class ProductVersionEvent {
    private String id;
    private String productId;
    private String productName;
    private String version;
    private String versionLine; // 版本線，例如 3.10、16
    private String channel; // LTS | Stable
    private String releaseDate;
    private String detectedAt;
    private String sourceUrl;
    private boolean baseline; // 首次監控時建立的基準，不通知
    private String notifiedAt;
}
