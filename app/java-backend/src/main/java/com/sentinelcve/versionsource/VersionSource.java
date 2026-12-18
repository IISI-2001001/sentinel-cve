package com.sentinelcve.versionsource;

import com.sentinelcve.provider.ProductProviderService.VersionEntry;

import java.util.List;
import java.util.Map;

/** 一種「取得產品版本」的方式。通用 adapter 以參數設定；特例產品則實作 {@link CustomVersionSource}（專屬程式）。 */
public interface VersionSource {

    /** 欄位定義，前端依此動態產生設定表單。options 非空時為下拉選單。 */
    record ParamSpec(String key, String label, String placeholder, boolean required, List<String> options) {
        public static ParamSpec text(String key, String label, String placeholder, boolean required) {
            return new ParamSpec(key, label, placeholder, required, List.of());
        }
    }

    String id();

    String label();

    String description();

    default List<ParamSpec> paramSpecs() {
        return List.of();
    }

    /** 回傳各版本線最新版本；來源異常時丟出例外（不得回傳部分/猜測的資料）。 */
    List<VersionEntry> fetch(Map<String, String> params) throws Exception;

    static String require(Map<String, String> params, String key, String label) {
        String v = params.get(key);
        if (v == null || v.isBlank()) throw new IllegalArgumentException("請填寫「" + label + "」");
        return v.trim();
    }
}
