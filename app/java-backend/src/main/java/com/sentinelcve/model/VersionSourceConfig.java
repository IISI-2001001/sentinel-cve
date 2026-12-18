package com.sentinelcve.model;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.HashMap;
import java.util.Map;

/** 單一產品的「版本來源」設定。type 為通用 adapter id（endoflife/github/registry/feed/json）或 "custom"（專屬程式，
 * 以 params.program 指定程式 id）。 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class VersionSourceConfig {
    public static final String CUSTOM = "custom";

    private String type;
    private Map<String, String> params = new HashMap<>();

    public static VersionSourceConfig of(String type, String... kv) {
        VersionSourceConfig c = new VersionSourceConfig(type, new HashMap<>());
        for (int i = 0; i + 1 < kv.length; i += 2) c.params.put(kv[i], kv[i + 1]);
        return c;
    }

    public static VersionSourceConfig custom(String program) {
        return of(CUSTOM, "program", program);
    }
}
