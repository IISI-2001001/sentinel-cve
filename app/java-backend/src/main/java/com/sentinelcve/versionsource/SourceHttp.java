package com.sentinelcve.versionsource;

import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

/** 版本來源共用的 HTTP 取得：逾時、失敗重試（網路錯誤/5xx），非 2xx 一律視為失敗。 */
@Component
public class SourceHttp {

    private static final int ATTEMPTS = 3;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15))
        .followRedirects(HttpClient.Redirect.NORMAL).build();

    public String get(String url) throws Exception {
        return get(url, Map.of());
    }

    public String get(String url, Map<String, String> headers) throws Exception {
        Exception last = null;
        for (int attempt = 1; attempt <= ATTEMPTS; attempt++) {
            try {
                HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30))
                    .header("User-Agent", "SentinelCVE-VersionMonitor/1.0").GET();
                headers.forEach(req::header);
                HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() >= 200 && res.statusCode() < 300) return res.body();
                last = new RuntimeException("HTTP " + res.statusCode() + "：" + url);
                if (res.statusCode() < 500) throw last;
            } catch (java.io.IOException err) {
                last = err;
            } catch (InterruptedException err) {
                Thread.currentThread().interrupt();
                throw err;
            }
            if (attempt < ATTEMPTS) Thread.sleep(1000L * attempt);
        }
        throw last;
    }
}
