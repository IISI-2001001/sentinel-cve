# SentinelCVE 開發者技術指南

> 適用於目前工作區程式碼。本文件面向開發、維運與資安工程師，說明模組用途、資料來源、比對邏輯、排程通知、工單關聯、持久化與部署方式。

## 1. 系統概觀

SentinelCVE 是 React/Vite 單頁應用程式與 Java 21 / Spring Boot 3 後端的一體化系統，主要流程為：

1. 監控產品資料存於資料庫（由 DB dump 還原或 `SEED_DEMO_DATA` 種子提供，目前無新增/編輯 UI），記錄當前版本、CPE/套件識別資訊；建立專案並綁定所需監控的產品。
2. 由供應商官網、GitHub Releases、npm、PyPI 等來源取得最新版本。
3. 由 NVD 與 OSV 等來源查找 CVE，再依產品名、CPE、供應商與專案綁定關聯。
4. 依專案獨立的版本/CVE 頻率與 CVSS/KEV 條件，透過 Microsoft Teams Webhook 發送 MessageCard。
5. 將版本或 CVE 派發成修補工單，追蹤 `OPEN`、`IN_PROGRESS`、`RESOLVED`、`CLOSED`、`WAIVED`。
6. `CLOSED` 工單對應的版本/CVE 移入結案區，並從所有後續通知排除。

## 2. 執行架構與資料流

```text
Browser / React
    │  REST JSON（前端每 10 秒同步）
    ▼
Spring Boot app（`java-backend/` / `sentinel-cve-server.jar`）
    │
    ├─ `controller/*` REST Controllers
    │      ▼
    ├─ `service/*` 業務邏輯
    │      ├─ `ScanService` / `ProjectDigestService` / `CpeCacheService`
    │      ├─ `SchedulerService`（30 秒 tick，含 CPE 對照自動更新排程）
    │      └─ `StateService`（管理 `AppState`）
    │              ▼
    ├─ `db/PersistenceRepository`
    │      ▼
    └─ PostgreSQL（每集合一張表，`data JSONB`；啟動時載入 `AppState`，異動後非同步寫回）
```

生產模式採前後端各自獨立容器：前端容器（Nginx）提供打包後的靜態檔案並將 `/api/*` proxy 到後端容器；後端容器（Spring Boot）僅提供 `/api/*`，不再內含前端靜態資源。開發模式則以前端 Vite dev server（8080）與後端 Spring Boot（5173）分離埠號運作，`vite.config.ts` 內建 proxy 會自動把 `/api/*` 轉送到後端；後端啟動時會由 `SentinelCveApplication` 的 `CommandLineRunner` 呼叫 `stateService.initAndLoad()`，先完成 PostgreSQL 初始化與狀態載入。

## 3. 檔案與程式用途

> 專案已分為 `app/`（應用程式與開發 VM）與 `db/`（資料庫 Vagrant VM）；下表除 `docker-compose.yml` 位於根目錄外，其餘路徑皆相對於 `app/`（例如 `src/main.tsx` 即 `app/src/main.tsx`）。

| 檔案 | 用途 |
|---|---|
| `src/main.tsx` | React DOM 啟動點，將 `App` 掛載至 HTML root。 |
| `src/App.tsx` | 前端最上層狀態、頁面導覽、API 資料整合；每 10 秒重載產品、專案、CVE、警報與日誌。 |
| `src/types.ts` | 前後端共用 TypeScript 型別，包含 CVE、產品、專案、通知、工單與排程。 |
| `src/components/Navbar.tsx` | 頂部導覽、掃描快捷鍵、未讀警報與 CVE 開啟。 |
| `src/components/Dashboard.tsx` | 總覽 KPI（含由專案管理頁移入的「專案管理總覽指標」4 張卡片）、弱點分佈、重點產品狀態、最新 CVE/Alert feed。無法連上資料庫時顯示連線失敗提示 banner。 |
| `src/components/ProjectManager.tsx` | 專案 CRUD、產品綁定（含各專案自維護的部署環境清單）、版本矩陣、CVE 清單、獨立通知頻率、Teams Webhook、手動通知、工單生命週期與結案區。 |
| `src/components/SystemManager.tsx` | 系統管理與設定中心：全域掃描排程、CPE 對照管理、使用者管理（部門/使用者）、NVD API Key、資料庫連線設定、稽核日誌。Teams Webhook 正式流程不在此設定，而在各專案設定。 |
| `src/components/CpeManager.tsx` | 「產品管理」分頁：檢視/手動編輯/刪除 `product_cpe_cache` 快取項目，並可對單一產品或全部項目觸發 NVD CPE 重新查詢。 |
| `src/components/OrgDirectoryManager.tsx` | 使用者管理：維護部門與使用者（含登入帳號），供專案綁定使用。（部署環境清單不在此維護，改於各專案自身頁面內管理，見下方 §5.2 末段。） |
| `src/components/NvdApiKeyManager.tsx` | NVD API Key 管理：設定/測試 `NVD_API_KEY`，提升 NVD CVE/CPE 查詢速率限制。 |
| `src/components/DbConnectionManager.tsx` | 資料庫連線管理：於 UI 中設定/測試 PostgreSQL 連線字串，寫入 `java-backend/config/db.properties`，套用需重啟後端。 |
| `src/components/SystemLogs.tsx` | 稽核日誌顯示、狀態與類型篩選。 |
| `src/components/CveDetailModal.tsx` | CVE 詳細資訊、CVSS vector、KEV 與參考連結。 |
| `src/components/TicketDetailModal.tsx` | 工單詳情、狀態變更與 Markdown 匯出。 |
| `src/components/Documentation.tsx` | 系統內建使用手冊、名詞、資料來源、SOP、流程與 FAQ；第一個頁籤「版本更新內容」讀取 `src/data/releaseNotes.ts`（升版時須在陣列最前面新增一筆，版號需與 `package.json` 一致）。 |
| `src/index.css` | Tailwind CSS 入口與全域視覺樣式。 |
| `vite.config.ts` | React/Tailwind Vite plugin、開發建置設定。 |
| `tsconfig.json` | TypeScript 編譯與型別檢查設定。 |
| `index.html` | SPA HTML shell。 |
| `java-backend/pom.xml` | Maven 專案定義；管理 Spring Boot、JDBC、Mail、PostgreSQL 等相依。 |
| `java-backend/Dockerfile` | 三階段建置：`node:20-alpine` 建前端、`maven:3.9-eclipse-temurin-21` 打包 Jar、`eclipse-temurin:21-jre-alpine` 作為執行階段。 |
| `java-backend/src/main/resources/application.yml` | Spring Boot 組態，目前含 `server.port` 與 logging level。 |
| `java-backend/src/main/resources/demo-data.json` | `SEED_DEMO_DATA=true` 且資料庫為空時使用的示範資料集。 |
| `java-backend/src/main/java/com/sentinelcve/SentinelCveApplication.java` | Spring Boot 啟動入口；啟用 `@EnableAsync` / `@EnableScheduling`，並以 `CommandLineRunner` 呼叫 `stateService.initAndLoad()`。 |
| `java-backend/src/main/java/com/sentinelcve/controller/*.java` | 17 支 REST Controller：Product（唯讀）、Cve、Project、Ticket、Rule、Webhook、Alert、Log、ScheduleConfig、EmailConfig、TeamsConfig、CpeCache、NvdConfig、OrgDirectory、DbConfig、Health、SpaFallback。 |
| `java-backend/src/main/java/com/sentinelcve/service/*.java` | 9 個核心業務邏輯服務：`ScanService`、`MailService`、`WebhookDispatchService`、`AlertRuleEngineService`、`SchedulerService`、`ProjectDigestService`、`CpeCacheService`、`StateService`、`LogService`。 |
| `java-backend/src/main/java/com/sentinelcve/model/*.java` | 19 個 Java POJO，對應前端 `src/types.ts`，由 Jackson 以 camelCase 序列化/反序列化。 |
| `java-backend/src/main/java/com/sentinelcve/state/AppState.java` | 記憶體中的全域應用狀態；啟動時由 PostgreSQL 載入，各 service 在鎖保護下讀寫。 |
| `java-backend/src/main/java/com/sentinelcve/db/PersistenceRepository.java` | PostgreSQL 持久化層；每個集合對應一張表，完整物件寫入 `data JSONB`，並抽出查詢索引欄位，另外管理 `product_cpe_cache` 快取表。 |
| `java-backend/src/main/java/com/sentinelcve/config/DataSourceConfig.java` | 建立 HikariCP `DataSource`：優先讀取 `java-backend/config/db.properties`（由「資料庫連線管理」UI 寫入），其次 `DATABASE_URL`，最後 PG* 環境變數。 |
| `java-backend/src/main/java/com/sentinelcve/config/DbConfigFileStore.java` / `db/DatabaseUrlUtil.java` | 讀寫本機 `config/db.properties` 覆寫檔，並負責 `postgres://user:pass@host:port/db` URL 的拆解/組裝。 |
| `java-backend/src/main/java/com/sentinelcve/provider/ProductProviderService.java` | 官方版本與 CVE 相關 provider；負責 HTTP timeout、版本解析、穩定版篩選、NVD/OSV 映射，以及 NVD CPE 查詢（供 CPE 對照快取使用）。 |
| `docker-compose.prod.yml` / `.env.production.example` / `scripts/*` | 正式區部署：只使用 Registry 映像（`REGISTRY`、`IMAGE_TAG`），PostgreSQL 與後端不對外開放埠、`POSTGRES_PASSWORD` 必填；`scripts/build-push.ps1` 建置推送映像，`scripts/prod-init.sh` 初始化（空庫自動建表），`scripts/prod-backup.sh` 備份。詳見 README §6。 |
| `docker-compose.yml` | 啟動 PostgreSQL、後端(Spring Boot)、前端(Nginx) 三個服務；後端由 `java-backend/Dockerfile` 建置，對外映射 `5173:5173`；前端由 `Dockerfile.frontend` 建置，對外映射 `80→8080`（HTTP，提供 `/health`；HTTPS 由 AWS ALB 終止）並透過 `nginx.frontend.conf` 把 `/api/*` proxy 到後端；皆設定 healthcheck。 |
| `.dockerignore` | 排除 dependencies、dist、Git、`.env` 與本機器雜項。 |
| `package.json` | 前端專用 scripts 與 npm dependencies；`dev` 為 `vite`、`build` 為 `vite build`、`lint` 為 `tsc --noEmit`。 |
| `README.md` | 專案基礎啟動說明；實作細節以本文件為準。 |
| `metadata.json` | 專案/應用程式後設資訊。 |
| `package-lock.json` | 前端建置使用的 npm lock。（`bun.lock` 因未被任何建置流程使用，已從 repo 移除） |

## 4. 持久化與狀態

Spring Boot 啟動時，`SentinelCveApplication` 會透過 `StateService.initAndLoad()` 先呼叫 `PersistenceRepository.initDb()` 建表，再把 PostgreSQL 中的所有集合載入記憶體 `AppState`。

- 持久化已改為 **100% PostgreSQL**，不再使用 `data/state.json`、`DATA_DIR`、檔案 mode `0600` 或 Docker bind mount `./data`。
- `StateService` 在啟動時會把 `products`、`cves`、`rules`、`notifications`、`webhooks`、`logs`、`projects`、`tickets` 與 `app_config`（AI / Email / Teams / Schedule 設定）整批載入 `AppState`。
- 每次異動後由 `StateService.persist()` 以 `@Async` 非同步寫回 PostgreSQL；`PersistenceRepository.persistState()` 會在 transaction 中對每個集合執行 `replaceCollection(...)`，先清空再依 `position` 重建，保留原本陣列順序。
- 各集合各自對應資料表：`products`、`cves`、`rules`、`notifications`、`webhooks`、`logs`、`projects`、`tickets`，以及設定表 `app_config`。
- 主鍵以 `id` 為主；`cves` 例外使用 `(id, product_name)` 複合主鍵。完整物件會序列化到 `data JSONB` 欄位，並抽出 `severity`、`cvss_score`、`cisa_kev`、`status`、`code`、`type`、`level` 等欄位供 SQL 查詢與索引。
- 連線由 `DATABASE_URL`（或 `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `PGDATABASE`）控制；格式請以 `README.md` 為準。
- 若資料庫為空且設定 `SEED_DEMO_DATA=true`，啟動時會將 classpath 中的 `demo-data.json` 種入 PostgreSQL。
- 登入相關資料表：`users`（取代並以原 id 遷移 `project_managers`，舊表保留備份；以 `migration_flags` 確保只遷移一次，因 `persistState` 會清空 `app_config`）與 `password_reset_tokens`（token 雜湊儲存）。這些表為獨立維運表，不隨 AppState 整批寫回。`Project.notifyEmailRecipientIds` 參照 `users.id`。
- Webhook URL 與 API key 屬敏感資料；不應提交 `.env`，資料庫憑證也不應硬編碼進 image 或 Git。

## 5. 產品識別與 CPE 對照

### 5.1 CPE 對照快取（取代舊 catalog enrichment）

舊版 `catalog/ProductCatalog.java`（內建產品目錄、別名、CPE 範本）已移除，且目前後端**沒有**新增/編輯/刪除 `MonitoredProduct` 的 API（`ProductController` 僅提供 `GET /api/products` 唯讀清單）。監控產品資料完全由資料庫既有內容（還原的 DB dump 或 `SEED_DEMO_DATA` 種子資料）提供，前端不再有「新增產品」流程。

產品與 CPE 的對應改由獨立的 **CPE 對照快取**（`product_cpe_cache` 表）機制處理：

- `CpeCacheService` / `CpeCacheController`（`/api/cpe-cache/*`）以 `productName` 為 key，呼叫 `ProductProviderService.searchCpeCandidates()` 向 NVD 查詢候選 CPE（vendor:product，版本萬用字元化），存入快取。
- 管理者可在「系統管理與設定中心 → 產品管理」（`CpeManager.tsx`）手動刷新單一產品、批次刷新全部（`/api/cpe-cache/refresh-all`，與 `SchedulerService` 的 CPE 自動更新排程呼叫同一函式）、手動新增/覆寫或刪除快取項目。
- 此快取只影響 CVE 查詢時使用的 CPE 字串，**不會**建立或修改 `MonitoredProduct` 記錄本身。

> 專案套用產品（`Project.productBindings`）以「`productId` + `environment`」為唯一識別：同一產品可在多個環境各有一筆綁定；掃描端點為 `POST /api/projects/:id/bindings/:productId/scan?environment=ENV`。專案另有選填欄位 `customerName`、`contactName`、`contactEmail`（客戶名稱與窗口），經 `PUT /api/projects/:id` 更新。

### 5.2 部署環境（依專案維護）

`deployment_environments` **不是**全域資料表，而是 `Project` 物件上的 `deploymentEnvironments: string[]` 欄位（與 `data JSONB` 一起整批存取，沒有獨立 SQL 表、也沒有 `project_id` 外鍵關聯的獨立資料列）。原因是不同客戶/專案所需的部署環境不同（例如某些專案沒有 UAT、某些專案有額外的 DR 環境），環境清單天生應該「歸屬」於單一專案，因此設計上直接把它當成專案的一個屬性存放，而不是像 `departments`／`project_managers` 一樣獨立成全域對照表：

- 新建專案時（`ProjectController` 的 `POST /api/projects`），若未帶 `deploymentEnvironments`，會預設 seed `["DEV", "SIT", "UAT", "PRD"]`。
- 之後可透過 `PUT /api/projects/:id`（body 帶 `deploymentEnvironments` 陣列）新增/移除環境；前端在 `ProjectManager.tsx` 的「使用產品清單」頁籤內提供「此專案之部署環境清單」UI 區塊做管理。
- 「使用產品清單」的產品版本套用表單（`ProjectProductBinding.environment`）之下拉選單只讀取**該專案自己**的 `deploymentEnvironments`，不再讀取全域清單。
- 這與舊設計（`OrgDirectoryController` 下的全域 `deployment_environments` 表 + `/api/org-directory/environments/*`）不同；該表與端點已移除，`OrgDirectoryController` 目前只維護 `departments`／`project_managers`。

### 5.3 版本來源選擇

`resolveSourceType()` 依明確 `sourceType` 與產品 metadata 決定 Provider：

| Provider | 來源 | 判斷/解析 |
|---|---|---|
| `postgresql` | PostgreSQL 官方 Release Notes | 擷取 release URL 中的 `major.minor`，以語意數字比較取最新穩定版。 |
| `github` | GitHub Releases API | 排除 draft、prerelease、alpha/beta/rc/nightly，依 tag 版本降序。 |
| `npm` | npm registry `/latest` | 使用 latest dist-tag 版本。 |
| `pypi` | PyPI JSON API | 使用 `info.version`。 |
| `vendor` | catalog 指定的官方頁/API | 產品專屬 parser，例如 Python API、SQL Server、Oracle、VMware、7-Zip、MySQL 等。 |
| lifecycle fallback | endoflife.date | 使用結構化 release 資料，信心等級為 `MEDIUM`；它是上游官方資料的聚合來源，不是廠商第一方 API。 |

`stableVersion()` 排除 alpha、beta、preview、pre、rc、snapshot 與 nightly。`compareVersions()` 以數字版本段比較；非標準廠商版號需寫專屬 adapter，不應猜測。

### 5.4 更新判斷

`applyVersionResult()` 寫入 `latestVersion`、`latestSecureVersion`、來源 URL、查詢時間與信心等級。目前的更新判斷為：

```ts
hasUpdateAvailable = Boolean(currentVersion && latestSecureVersion !== currentVersion)
```

注意：這是字串不相等判斷，不是完整版本支援政策判斷。例如 PostgreSQL `16.1` 與 `18.4` 會判定需更新，但是否應跨 major 升級仍需工程師評估。

## 6. CVE 資料來源與關聯方式

### 6.1 來源

- **NVD API 2.0**：用 CPE 或 keyword 查詢，映射 CVE ID、描述、發布/修改時間、CVSS v3.1/v3.0/v2、CISA metadata、CPE 與 references。
- **OSV.dev**：當產品有 ecosystem/package identity 時查詢，適合 npm、PyPI、Maven、Go 等生態。
- **本地 `cvesDatabase`**：保存已查得 CVE 與初始範例，並作為外部來源失敗時的現有資料集；不代表即時完整的全球 CVE 鏡像。

外部 HTTP 使用 timeout，單一來源失敗時應在日誌明確呈現，不可將無資料直接解釋為「安全」。

### 6.2 CVSS 與 severity

NVD 轉換優先順序為 CVSS 3.1、3.0、2.0。severity 正規化為 `CRITICAL | HIGH | MEDIUM | LOW`。專案通知使用 `cvss.baseScore >= project.notifyMinCvss`；`notifyCisaKevOnly=true` 時還必須 `cisaKev=true`。

### 6.3 專案 CVE 關聯

前端專案弱點清單以下列方式之一關聯產品：

- CVE product name 與產品名互相包含。
- CVE CPE 包含產品 `cpeKeyword`。
- vendor 相符且 product name 相符。

後端專案通知目前主要使用正規化後產品名精確相等。新增別名或變體名稱時，應同時測試前後端關聯結果，避免 UI 看得到但通知漏掉。

## 7. 掃描、警報與排程

### 7.1 全域排程

`SchedulerService.tick()` 透過 `@Scheduled(fixedDelay = 30000, initialDelay = 30000)` 每 30 秒檢查是否到期。為避免長時間產品掃描延誤通知，專案版本/CVE 時鐘優先檢查，後續才執行全域與單產品掃描。

全域 scheduler 負責：

- 依 `scheduleConfig.nextRunAt` 執行所有產品或僅 critical/high 產品。
- 執行 CVE Provider，寫回 `detectedCveCount` 與 `lastScannedAt`。
- 對查得 CVE 執行 `evaluateAlertRules()`。
- 若 `scheduleConfig.cpeAutoUpdateEnabled` 為 true，依 `cpeNextRunAt`/`cpeUpdateIntervalMinutes`（預設 1440 分鐘，即 24 小時）呼叫 `CpeCacheService.refreshAllCachedCpe()`，重新向 NVD 查詢已快取產品的 CPE 對照並更新 `cpeLastRunAt`/`cpeNextRunAt`。此排程設定可在「系統管理與設定中心 → 掃描排程」（`ScheduleConfigController`，`/api/schedule/config`）調整。

### 7.2 Alert rule

Rule 必須啟用，且需符合：

- 產品在 `targetProductIds`，或該陣列為空（全產品）。
- CVSS 達 `minCvssScore`。
- `onlyCisaKev` 開啟時 CVE 必須為 KEV。

內建 alert 以 `cveId + product + rule` 去重。這是總覽警報去重，與專案 Teams digest 簽章是不同層次。

## 8. 專案版本/CVE 通知

### 8.1 頻率

| 值 | 間隔 |
|---|---:|
| `REALTIME` | 60 秒 |
| `EVERY_15_MIN` | 15 分鐘 |
| `HOURLY` | 1 小時 |
| `DAILY` | 24 小時 |
| `WEEKLY` | 7 天 |

`cveNotifyNextRunAt` 為 CVE 通知時鐘（產品版本通知已移至全域監控，見 §8.2）。前端變更頻率時將 next run 設為當下，使背景 worker 在下一個 30 秒檢查點生效。

### 8.2 產品版本監控（全域）

產品版本通知不再屬於專案；由 `ProductVersionMonitorService` 全域統一監控，`SchedulerService.tick()` 每輪呼叫 `runIfDue()`。

1. 設定存於 `AppState.versionMonitorConfig`（`app_config` key `versionMonitorConfig`）：啟用、頻率（≥15 分鐘）、全域 Teams Webhook、Email 收件人（`project_managers.id`）、上/下次執行時間、各產品啟停覆寫與最後檢查/錯誤。
2. 受監控產品 = 產品目錄（`product_cpe_cache`，即「產品管理」中的所有產品）預設全部監控，管理者可在「產品版本監控」逐一停用。
3. 版本來源採可插拔設計（`versionsource` 套件）：每個產品在 `VersionMonitorConfig.productSources` 存一筆 `{type, params}`，由 `VersionSourceRegistry` 分派。通用 adapter（UI 設定，無需改程式）：`endoflife`（slug）、`github`（repository/tagPattern/ltsLines）、`registry`（npm/pypi/maven/nuget/dockerhub）、`feed`（RSS/Atom）、`json`（URL + 簡易 JSONPath + 版本正規式）。特例產品以「專屬程式」處理：新增一支實作 `CustomVersionSource` 的 `@Component`（`id/label/description/fetch`），可選擇同時實作 `VersionSourceRegistry.ProductMatcher` 作為符合產品名稱時的預設來源；註冊後自動出現在 UI「專屬程式」下拉（範例：`PostgreSqlReleasesSource`；`KongChangelogSource` 使用 jsoup 解析 Kong 版本支援政策頁取得 LTS minor 清單，再取 changelog 各 LTS 線最新 patch，LTS 解析失敗沿用記憶體快取、無快取則拋錯中止，行為移植自舊 `kong-changelog-monitor`；差異：不再保存整份 changelog 快照，改以事件表偵測新版本）；`NagiosXiChangelogSource` 以正規式讀取 Nagios XI changelog 頁內嵌的 JSON-LD `ItemList`（`Nagios XI 2026R2.1.1`），經 `VersionLines.newestPerLine` 每線取最新；「年份R梯次」版本由 `ProductProviderService.lineOf`（線=`2026R2`）與 `compareVersions`（R 視為分隔）支援，頁首 `<time>` 只提供最新版的發布日期；`VerticaReleaseNotesSource` 因文件站是 JS 單頁應用，改呼叫 Fluid Topics khub API：`/api/khub/maps`（以 `ft:prettyUrl=vertica_release_notes/en-us` 找手冊並快取 id）→ `/maps/{id}/topics` 取各 `x.y.x/resolved-issues.html` 底下的主題（每個修補版本為獨立主題，標題即版本號如 `26.3.0-3`；同一版本線取標題版本最大者，只讀該主題內文的 `Updated 12/3/2026` 作為更新日；舊版文件站「單一主題內含 `26.3.0-3 Updated 12/3/2026`」格式保留為 fallback）。未明確設定時，依 `defaultConfigFor`：endoflife.date 內建對照 → 專屬程式 matcher → 否則「未設定來源」（不檢查、不算錯誤）。
3a. 「自動建議來源」（`POST /products/{id}/suggest`）以 endoflife.date 名稱比對與 GitHub 搜尋探測，僅回傳實際可抓取者，須管理者確認後才套用；「測試來源」（`POST /source/test`）即時預覽、不寫入。變更來源後該產品下一輪視為重新建立基準（不通知）。
3b. 防誤判 guard：結果為空、單輪新增版本數超過 `maxNew`（預設 20）、或最新主版本號低於已知最大主版本，該輪中止並記錄錯誤，不寫事件、不通知。
3c. 補發：通知管道已設定但全數送出失敗時，事件 id 記入 `VersionMonitorConfig.pendingNotifyEventIds`，下一輪（含手動檢查）連同新事件一併補發，成功後移除；只保留 7 天內、尚未 `notifiedAt` 的事件。未設定任何管道時不會進入補發佇列。
4. 每個新版本寫入 `product_version_events`（唯一鍵 `(product_id, version)` 即去重）。首次監控某產品寫入的是 `baseline=true` 事件，不通知。
5. 本輪新事件彙整為一封 Email（HTML + 純文字 multipart，含各產品版本表與「影響專案」表，不設筆數上限）與分段的 Teams MessageCard；影響專案＝同版本線且 `targetVersion` 落後的綁定。
6. 所有登入者可用 `GET /api/version-events` 查看事件（前端「產品版本」頁）；設定與手動檢查位於 `/api/system/version-monitor/**`（僅 SUPERADMIN）。

### 8.3 CVE 通知判斷

1. CVE 產品名與專案綁定產品名相等。
2. CVSS 達專案門檻，並套用 KEV-only 條件。
3. 排除已有 `CLOSED` CVE 工單的項目。
4. 以 `CVE ID + product + CVSS + lastModifiedDate` 排序組成 signature。
5. 新環境簽章為空，第一次會發送全部符合項目；後續無變化不重送。

### 8.4 成功與失敗語意

- 只有所有目標 Webhook 都回傳 2xx 後才儲存 signature。
- Webhook 失敗時不儲存 signature，下次排程可重試。
- 無 Webhook 時略過並寫日誌，不假裝發送成功。
- 無符合項目仍更新 last/next run，UI 可分辨「已執行但無項目」與「尚未執行」。

### 8.5 Teams MessageCard

通知發送至去重後的 owner/handler Webhook URL。卡片包含專案、通知類型、項目數、時間與逐項 facts。單次最多顯示 30 項，超過時顯示剩餘數量，避免卡片過大。

## 9. 工單與對應項目

### 9.1 狀態

| 狀態 | 意義 |
|---|---|
| `OPEN` | 已派單/待處理。 |
| `IN_PROGRESS` | 處理中。 |
| `RESOLVED` | 已完成處理，必須填寫 `resolutionNote`；仍可複測與審核。 |
| `CLOSED` | 正式結案，對應項目不再通知。 |
| `WAIVED` | 資安豁免，應保存原因、核准者與時間。 |

### 9.2 關聯規則

- **版本工單**：專案 ID 相符、`cveList` 為空，且 `affectedProducts` 包含產品名。
- **CVE 工單**：專案 ID 相符，且 `cveList[].cveId` 精確等於 CVE ID。

前端以上述關聯顯示工單編號與狀態。已派單項目將「派單」改為「查看工單」，避免不必要的重複工單。

### 9.3 結案排除

`hasClosedVersionTicket()` 與 `hasClosedCveTicket()` 是後端通知排除的權威判斷。前端也將已結案項目移至「不再通知」區。只有 `CLOSED` 會停止通知；`RESOLVED` 尚未結案。

## 10. NVD CPE 對照與其他系統設定模組

原本的 AI 模組（`AiService`、`/api/ai/*`、Gemini/OpenAI/Ollama/Claude 整合）已自程式碼移除；CVE 詳情不再提供 AI 摘要/剖析，工單也不再有 AI 綜合草案功能。目前「系統管理與設定中心」下的設定型模組為：

| 模組 | Controller/Service | 用途 |
|---|---|---|
| CPE 對照管理 | `CpeCacheController` / `CpeCacheService` | 管理 `product_cpe_cache`，見 §5.1；支援手動/排程自動刷新。 |
| 組織清單管理 | `OrgDirectoryController` | 維護部門（`/departments`）、專案負責人（`/project-managers`）清單，供專案綁定使用。部署環境改為各專案自行維護（`Project.deploymentEnvironments`），見 §5.2。 |
| NVD API Key | `NvdConfigController`（`/api/nvd/config`, `/api/nvd/test`） | 設定/測試 `NVD_API_KEY`，用於提升 NVD CVE/CPE 查詢速率限制；對外回傳布林值表示 key 是否存在，不回傳明文。 |
| 資料庫連線管理 | `DbConfigController`（`/api/system/db-config`） | 見 §4；於 UI 設定/測試 PostgreSQL 連線並寫入 `config/db.properties`，套用需重啟後端。 |
| Email / Teams 設定 | `EmailConfigController` / `TeamsConfigController` | 全域 SMTP 與 Teams Webhook 設定，供 `MailService`/`WebhookDispatchService` 使用（專案層級的 Teams 通知另見 §8）。 |

## 11. 主要 API 分組

| 分組 | 端點摘要 |
|---|---|
| Health | `GET /api/health` |
| Products | `GET /api/products`（唯讀；目前無新增/編輯/刪除 API，資料完全來自資料庫既有內容或 `SEED_DEMO_DATA` 種子） |
| CVE | `GET /api/cves`, `GET /api/cves/search`, `POST /api/cves/scan` |
| Projects | `GET/POST /api/projects`, `PUT/DELETE /api/projects/:id` |
| Project Teams | `POST /api/projects/:id/notify-teams-test`, `notify-cve-now` |
| 版本監控 | `GET /api/version-events`（所有登入者）；`GET/PUT /api/system/version-monitor/config`, `GET /api/system/version-monitor/products`, `PUT /api/system/version-monitor/products/:id`, `POST /api/system/version-monitor/check-all`, `POST /api/system/version-monitor/products/:id/check`, `POST /api/system/version-monitor/teams-test`, `GET /api/system/version-monitor/sources/meta`, `PUT/DELETE /api/system/version-monitor/products/:id/source`, `POST /api/system/version-monitor/source/test`, `POST /api/system/version-monitor/products/:id/suggest`（SUPERADMIN） |
| Tickets | `GET/POST /api/tickets`, `GET/PUT/DELETE /api/tickets/:id`, `POST /api/tickets/:id/email` |
| Scheduler | `GET/PUT /api/schedule/config`, `POST /api/schedule/run-now`（含 CPE 自動更新排程設定） |
| Alerts/rules | `/api/alerts*`, `/api/rules*`, `/api/webhooks*` |
| CPE 對照快取 | `GET /api/cpe-cache`, `POST /api/cpe-cache/refresh`, `POST /api/cpe-cache/refresh-all`, `POST /api/cpe-cache`（手動存入）, `DELETE /api/cpe-cache/:productName` |
| NVD 設定 | `GET/PUT /api/nvd/config`, `POST /api/nvd/test` |
| 登入/驗證 | `POST /api/auth/login`, `logout`, `GET /api/auth/me`, `POST /api/auth/change-password`, `forgot-password`, `reset-password`（登入、忘記/重設密碼為公開端點，其餘 `/api/**` 皆需登入） |
| 角色與權限（SUPERADMIN） | `GET/POST /api/roles`, `PUT/DELETE /api/roles/:id`；`GET /api/auth/me` 另回傳 `permissions` |
| 使用者管理（SUPERADMIN） | `GET/POST /api/users`, `PUT/DELETE /api/users/:id`, `PUT /api/users/:id/password` |
| 組織清單 | `GET /api/org-directory`, `POST/DELETE /api/org-directory/departments/*`, `/project-managers/*`（資料來自 `users` 表；部署環境改由 `PUT /api/projects/:id` 的 `deploymentEnvironments` 欄位維護，見 §5.2） |
| 資料庫連線設定 | `GET/PUT /api/system/db-config`, `POST /api/system/db-config/test` |
| Email / Teams 設定 | `GET/PUT /api/email/config`, `POST /api/email/test`；`GET/PUT /api/teams/config`, `POST /api/teams/test`（全域設定，專案層級 Teams 通知走 Project Teams 分組） |
| Logs | `GET /api/logs` |

## 12. 開發與驗證

### 12.1 登入與授權（`com.sentinelcve.auth`）

- `JwtAuthFilter` 從 HttpOnly Cookie `sc_token` 驗證 JWT（比對 `users.token_version`，改密碼/停用/重設即失效）；非 GET 請求須帶 `X-Requested-With: SentinelCVE`（CSRF 替代）。Cookie 的 `Secure` 依 `X-Forwarded-Proto=https`。
- `SecurityConfig` 規定公開端點；`/api/schedule|cpe-cache|system/version-monitor|system/db-config|nvd|email|logs` 依功能權限放行（GET=檢視、其餘=管理，見 §12.2）；其他 `/api/system/**`、`/api/teams`、`/api/users`、`/api/roles` 與 org-directory 寫入仍僅 SUPERADMIN。
- `AuthService`：登入（5 次失敗鎖 15 分鐘，HTTP 423）、密碼規則（≥8、含大小寫與符號、不可同帳號）、忘記/重設密碼。`AuthBootstrap` 啟動時建立 `cveadmin`（密碼取 `CVEADMIN_PASSWORD`，未設定為 `cveadmin`）並處理 `CVEADMIN_RESET_PASSWORD`；`InternalAdminController` 提供僅限 loopback 的 `POST /internal/reset-cveadmin`（`scripts/reset-cveadmin.sh` 使用）。
- 必要環境變數 `JWT_SECRET`（≥32 字元；開發可用 `AUTH_ALLOW_EPHEMERAL_SECRET=true`）。前端：`src/lib/api.ts`（統一 fetch 攔截、401 回登入頁）、`src/auth/AuthContext.tsx`、`LoginPage`、`ChangePasswordModal`。版本顯示來自 `app/package.json` 的 `version`（Vite `__APP_VERSION__`）。

### 12.2 系統管理權限（RBAC）

- 功能鍵定義於 `Permissions.FEATURES`（schedule、cpe-management、version-monitor、org-directory、nvd-api、db-config、email-smtp、logs、roles）；`adminOnly` 的功能（org-directory、roles）不可授權給自訂角色，`RoleController.sanitize` 與 `PermissionService` 皆會強制為 none。
- 角色存於 `roles` 表（`permissions` JSONB：功能鍵 → `none|view|manage`）；`users.role` 為角色 id。內建角色僅 `SUPERADMIN`（管理員，不存表）。`PermissionService` 依請求時的角色讀取（有快取，角色異動即 `invalidate()`），因此不需使 token 失效。
- `SecurityConfig` 以 `AuthorizationManager` 對應路徑與功能鍵：GET/HEAD/OPTIONS 需 view，其他方法需 manage。僅 view 時，NVD API Key、Teams Webhook 由 controller 遮罩（`PermissionService.canManage`）。
- 新增一個受權限控制的功能：在 `Permissions.FEATURES` 加入、於 `SecurityConfig` 加路徑規則、於 `SystemManager.tsx` 加頁籤（`can('<key>','view')`）並以 `<fieldset disabled={ro('<key>')}>` 包住內容。
- 前端：`useAuth()` 提供 `can(feature, level)`、`canAccessSystem`；`/api/auth/me` 回傳 `permissions`。

> 正式環境部署（含 AWS EC2、ALB 的 HTTPS、備份與移除舊環境）請見 [`DEPLOYMENT.md`](DEPLOYMENT.md)。

```bash
cd app
npm ci
npm run dev
npm run lint
npm run build
cd java-backend
mvn test
mvn -q -DskipTests package
```

- `npm run lint` 是 TypeScript `--noEmit` 檢查。
- `npm run build` 僅建置 Vite 前端靜態檔案。
- `mvn test` 執行 Spring Boot 後端測試；`mvn -q -DskipTests package` 會產出 `target/sentinel-cve-server.jar`。
- 測試環境（App 不使用 Docker，VM 內已安裝 Docker 供建置/驗證正式區映像）：執行 `app\sentinel-cve-dev\start.bat` 啟動 Vagrant VM（dev `192.168.56.21`、DB `192.168.56.22`），前端 `http://192.168.56.21:8080`、後端 `http://192.168.56.21:5173/api/health`，詳見 README「測試環境：Vagrant 開發 VM」。VM 內以 systemd 服務 `sentinel-backend`/`sentinel-frontend` 執行，修改後端程式碼後需重啟 `sentinel-backend`。
- 健康檢查：`GET http://localhost:5173/api/health`（後端容器）或 `GET http://localhost:8080/api/health`（經由前端 nginx proxy）；在開發 VM 則將 `localhost` 換成 `192.168.56.21`。
- 修改排程時必須測試：首次發送、無變化去重、Webhook 失敗重試、手動強制發送、CLOSED 排除、last/next run 更新。
- 修改 Provider 時必須測試穩定版篩選、rate limit、timeout、網頁格式變更與無結果情境。

## 13. Docker 部署

```bash
docker compose up -d --build
docker inspect --format '{{.State.Health.Status}}' sentinel-cve-backend
docker inspect --format '{{.State.Health.Status}}' sentinel-cve-frontend
```

環境變數：

| 變數 | 用途 |
|---|---|
| `PORT` | Spring Boot 後端容器內部埠號；預設 5173，Compose 對外同樣映射為 5173。前端容器(Nginx)固定對外映射 8080，不受此變數影響。 |
| `APP_URL` | 應用對外 URL（前端容器的對外網址，例如 `http://localhost:8080`），用於需要連結的訊息。 |
| `DATABASE_URL` | PostgreSQL 連線字串；後端所有狀態資料皆持久化於此。 |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `docker-compose.yml` 啟動 PostgreSQL 時使用，並用來組裝預設 `DATABASE_URL`。 |
| `SEED_DEMO_DATA` | `true` 時，首次連到空資料庫會匯入示範資料。 |
| `NVD_API_KEY` | NVD API 2.0 金鑰；提升 CVE/CPE 查詢速率限制，可透過環境變數或「系統管理與設定中心 → NVD API Key」UI 設定（`NvdConfigController`）。不可寫進 image 或 Git。 |

資料庫連線亦可改由「系統管理與設定中心 → 資料庫連線管理」UI 設定，寫入具名 volume 中的 `java-backend/config/db.properties`；該檔案存在時優先於 `DATABASE_URL` 環境變數（見 §4）。`docker-compose.yml` 需額外掛載 `dbconfig:/app/config` volume 才能持久化此設定。

EC2/VM 部署時，除了容器 healthy，還要檢查 Security Group/firewall 是否放行對外 port。建議只允許測試 IP，或放在 TLS reverse proxy 後方，不要將測試服務無限制開放。

## 14. 已知限制與改善方向

1. **目前為全量集合寫回 PostgreSQL**：每次異動會以 transaction 重寫整個集合，資料量成長後需評估增量更新、事件流或更細粒度 schema。
2. **專案資料無細部權限**：系統管理已有角色制 RBAC（§12.2），但專案/CVE 資料仍是所有登入者可讀寫。
3. **Webhook secret at rest**：目前仍保存在 PostgreSQL JSONB/設定資料中；生產化應使用 secrets manager/KMS 或加密欄位。
4. **Provider 易受上游變更影響**：HTML parser 應加 contract test 與來源失效告警。
5. **版本判斷簡化**：目前以最新安全版字串不等於當前版判定，未處理 LTS/major branch/backport 支援政策。
6. **CVE 關聯規則不完全一致**：前端較寬鬆，後端 digest 較嚴格；應抽出共用 matching service 與測試資料。
7. **排程為進程內 scheduler**：重啟後依 persisted next-run 繼續，但沒有 distributed lock。多 replica 會重複執行。
8. **MessageCard 容量**：目前限制顯示 30 項；大型專案應加入系統深連結、分頁或 Adaptive Card/Workflow 處理。
9. **監控產品無新增/編輯/刪除 API**：`ProductController` 目前僅提供 `GET /api/products`；新增資產只能透過直接寫入資料庫（如還原 dump 或 `SEED_DEMO_DATA`）完成，尚無對應的管理 UI/API，應評估是否需要補齊或改以匯入流程取代。

## 15. 內建產品追蹤來源完整清單

本節以 `provider/ProductProviderService.java` 的**目前實際程式執行順序**為準（舊版 `catalog/ProductCatalog.java` 已移除，這些 adapter 的觸發條件已改為在 `ProductProviderService` 內以產品名稱直接判斷，不再依賴目錄中的 `sourceType`）。`getLatestVersion()` 會先檢查 `EOL_PRODUCT_SLUGS`；命中的產品會優先使用 endoflife.date。

### 15.1 版本與 CVE 來源總表

| # | 產品 | 實際版本追蹤來源 | 版本判斷方式 | CVE 追蹤來源 | 目前狀態／注意事項 |
|---:|---|---|---|---|---|
| 1 | Vertica | [OpenText Vertica 最新文件](https://docs.vertica.com/latest/en/) | 解析 `Vertica` 或 `OpenText Analytics Database` 後的版本號，取數值最大穩定版 | NVD CVE API，依 Vertica CPE 與目前版本查詢 | 官方 HTML Adapter；頁面格式改變時可能失效 |
| 2 | PostgreSQL | [PostgreSQL Release Notes](https://www.postgresql.org/docs/release/) | 從官方 release 路徑解析所有版本並取最大值 | NVD CVE API，依 PostgreSQL CPE 與目前版本查詢 | 官方來源，版本可信度 HIGH |
| 3 | Microsoft SQL Server | [Microsoft 最新更新與版本資訊](https://learn.microsoft.com/en-us/troubleshoot/sql/releases/download-and-install-latest-updates) | 解析 `SQL Server 20xx`，目前只判斷產品世代，不解析 CU/build | NVD CVE API，依 SQL Server CPE 與目前版本查詢 | 無法精確判斷最新 CU；需專屬結構化 Adapter 改善 |
| 4 | Oracle Database | [Oracle Database Downloads](https://www.oracle.com/database/technologies/oracle-database-software-downloads.html) | 解析 `Oracle Database n ai/n c` 產品版本 | NVD CVE API，依 Oracle Database CPE 與目前版本查詢 | 不等同最新 RU/CPU 修補層級 |
| 5 | MySQL | [endoflife.date MySQL](https://endoflife.date/mysql) | 讀取結構化 releases，排除預覽版後依版本排序 | NVD CVE API，依 MySQL CPE 與目前版本查詢 | 實際不走目錄中的 Oracle download URL；可信度 MEDIUM |
| 6 | Microsoft Windows | [endoflife.date Windows](https://endoflife.date/windows) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Windows 11 CPE template 與目前版本查詢 | 泛稱 Windows 被固定映射為 Windows 11 CPE；不同 edition/build 應建立獨立資產 |
| 7 | Windows Server | [endoflife.date Windows Server](https://endoflife.date/windows-server) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Windows Server 2025 CPE template 與目前版本查詢 | 不同 server 世代需使用正確 CPE，否則可能漏報或誤報 |
| 8 | VMware ESXi | [Broadcom ESXi build 對照表](https://knowledge.broadcom.com/external/article/316595/build-numbers-and-versions-of-vmware-esx.htm) | 解析 `ESX/ESXi` 版本並取最大值 | NVD CVE API，依 VMware ESXi CPE 與目前版本查詢 | HTML Adapter；目前未用 build number 精確比較修補層級 |
| 9 | VMware vCenter Server | [Broadcom vCenter build 對照表](https://knowledge.broadcom.com/external/article/326316/build-numbers-and-versions-of-vcenter-s.html) | 解析 `vCenter Server` 版本並取最大值 | NVD CVE API，依 vCenter Server CPE 與目前版本查詢 | HTML Adapter；build 對照仍應強化 |
| 10 | VMware vSphere | [Broadcom ESXi build 對照表](https://knowledge.broadcom.com/external/article/316595/build-numbers-and-versions-of-vmware-esx.htm) | 目前沿用 ESX/ESXi 版本解析 | NVD CVE API，依 vSphere CPE 與目前版本查詢 | vSphere 是產品套件概念，版本來源與 CPE 可能過度簡化 |
| 11 | Kong Gateway | [GitHub Kong/kong Releases](https://github.com/Kong/kong/releases) | GitHub API 取非 draft、非 prerelease 的最新 release；無 release 時改查 tag | NVD CVE API，依 Kong CPE 與目前版本查詢 | GitHub 官方 repository，可信度 HIGH |
| 12 | Denodo Platform | [Denodo New Release](https://community.denodo.com/new-release/) | 解析 `Denodo Platform n/n.n` 並取最大值 | NVD CVE API，依 Denodo CPE 與目前版本查詢 | Community 頁面可能要求登入或改版，需監控解析失敗 |
| 13 | Pentaho Data Integration | [Pentaho Install 文件](https://docs.pentaho.com/install) | 解析 `Pentaho Data Integration` 版本並取最大值 | NVD CVE API，依 Pentaho Business Analytics CPE 與目前版本查詢 | 產品名稱與 CPE 顆粒度不完全一致，須注意誤配 |
| 14 | Apache Hop | [endoflife.date Apache Hop](https://endoflife.date/apache-hop) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Apache Hop CPE 與目前版本查詢 | 因 EOL mapping 優先，實際不走 `apache/hop` GitHub |
| 15 | Trinity Data Integration Platform | [NetPro 官方支援公告](https://www.netpro.com.tw/2022-03-02/) | 固定回傳公告可驗證的受支援版本線 `4.1`，不推測 `4.1.x` | 無可用的內建精確來源 | 目前無 CPE、PURL 或 package identity，CVE 掃描會明確失敗；需廠商公告/feed 或元件 SBOM |
| 16 | Tableau Server | [Tableau REST API 版本概念頁](https://help.tableau.com/current/api/rest_api/en-us/REST/rest_api_concepts_versions.htm) | 解析 Tableau Server `20xx.x` 版本 | NVD CVE API，依 Tableau Server CPE 與目前版本查詢 | REST API 版本不一定等於 Server 最新維護版本，來源需改為官方 release notes |
| 17 | Microsoft Power BI Desktop | [Power BI Desktop 更新封存](https://learn.microsoft.com/en-us/power-bi/fundamentals/desktop-latest-update-archive) | 解析本地化頁面中的 `2.xxx.x` 版本並取最大值 | NVD CVE API，依 Power BI CPE 與目前版本查詢 | HTML 多語系規則，頁面結構變更可能失效 |
| 18 | Oracle VM VirtualBox | [VirtualBox Downloads](https://www.virtualbox.org/wiki/Downloads) | 解析 `VirtualBox 7.x.x` 以上版本 | NVD CVE API，依 VirtualBox CPE 與目前版本查詢 | 官方 HTML Adapter，可信度 HIGH |
| 19 | Python | [Python.org Releases API](https://www.python.org/api/v2/downloads/release/?is_published=true) | 只接受穩定 Python 3 `x.y.z`，排除 pre-release，取最大版本 | NVD CVE API，依 Python CPE 與目前版本查詢 | 官方結構化 API，可信度 HIGH；目前不區分各仍受支援 minor branch 最新修補版 |
| 20 | Git | [GitHub git/git Releases/Tags](https://github.com/git/git) | 優先穩定 release，無 release 時取穩定 tag | NVD CVE API，依 Git CPE 與目前版本查詢 | GitHub mirror 的 release 情況可能主要依賴 tags |
| 21 | GitLab | [endoflife.date GitLab](https://endoflife.date/gitlab) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 GitLab CPE 與目前版本查詢 | 實際不走 GitLab releases 頁；未區分月度支援分支/backport |
| 22 | Apache Airflow | [GitHub apache/airflow Releases](https://github.com/apache/airflow/releases) | 取最新穩定 GitHub release/tag | OSV API（PyPI `apache-airflow` + 目前版本）與 NVD CVE API（CPE）合併去重 | 目前唯一同時具 package identity 與 CPE 的內建產品 |
| 23 | Redis | [GitHub redis/redis Releases](https://github.com/redis/redis/releases) | 取最新穩定 GitHub release/tag | NVD CVE API，依 Redis CPE 與目前版本查詢 | 未區分 Redis Open Source 不同維護分支或商業版 |
| 24 | Apache HTTP Server | [endoflife.date Apache HTTP Server](https://endoflife.date/apache-http-server) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Apache HTTP Server CPE 與目前版本查詢 | 因 EOL mapping 優先，實際不走 `apache/httpd` GitHub |
| 25 | Apache Tomcat | [endoflife.date Tomcat](https://endoflife.date/tomcat) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Tomcat CPE 與目前版本查詢 | 只取全域最大版，未依 9/10/11 等受支援主線分別建議修補版 |
| 26 | Notepad++ | [GitHub notepad-plus-plus/notepad-plus-plus Releases](https://github.com/notepad-plus-plus/notepad-plus-plus/releases) | 取最新穩定 GitHub release/tag | NVD CVE API，依 Notepad++ CPE 與目前版本查詢 | GitHub 官方 repository，可信度 HIGH |
| 27 | 7-Zip | [7-Zip Downloads](https://www.7-zip.org/download.html) | 解析 `Download 7-Zip x` | NVD CVE API，依 7-Zip CPE 與目前版本查詢 | 官方 HTML Adapter，版本格式需持續測試 |
| 28 | Red Hat Enterprise Linux | [endoflife.date RHEL](https://endoflife.date/rhel) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 RHEL CPE 與目前版本查詢 | 真正修補狀態常由套件 NEVRA/backport 決定；僅看 OS 版本不足，生產環境應串 Red Hat Security Data API/OVAL |
| 29 | Rocky Linux | [endoflife.date Rocky Linux](https://endoflife.date/rocky-linux) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Rocky Linux CPE 與目前版本查詢 | 套件層級 CVE/backport 仍需 Rocky errata/OVAL 類來源 |
| 30 | Ubuntu | [endoflife.date Ubuntu](https://endoflife.date/ubuntu) | 讀取結構化 releases 並取最大穩定版 | NVD CVE API，依 Ubuntu CPE 與目前版本查詢 | 應依實際 LTS/interim release 與 Ubuntu USN/OVAL 判斷修補狀態，不能只追全域最大版 |

### 15.2 共用來源與執行規則

- **endoflife.date**：呼叫 `https://endoflife.date/api/v1/products/{slug}`，從 `result.releases` 取 `latest.name` 或 release name，排除 alpha、beta、preview、pre、rc、snapshot、nightly，再以目前的簡化數字比較器排序。這是結構化彙整來源，程式標記可信度 `MEDIUM`，不是原廠 API。
- **GitHub**：呼叫 `GET /repos/{owner}/{repo}/releases?per_page=100`；排除 draft、prerelease 與預覽標籤。若沒有可用 release，再呼叫 tags API。程式目前未設定 GitHub Token，可能受匿名 rate limit 影響。
- **原廠 HTML/API**：Python 使用官方 JSON API；其他 vendor Adapter 多數抓取 HTML 後用正規表示式解析。只要上游文案、語系或 DOM 改變，就可能回報「尚無可靠解析規則」，不會把當前版本假裝成最新版。
- **NVD**：以完整 CPE（將 template 的 version 欄替換為產品目前版本）呼叫 CVE 2.0 API，並加上 `isVulnerable`。若有 `NVD_API_KEY` 則帶入 request header。查詢結果以 `NVD_CPE_APPLICABILITY`、`HIGH` match confidence 記錄。
- **OSV**：只有產品具 PURL，或 ecosystem 為 npm/PyPI 且有 packageName 時才查詢。以上表中 Apache Airflow 為例，具 PyPI identity。OSV 與 NVD 同時命中同一 CVE 時以 CVE ID 合併資料來源。
- **目前版本是必要輸入**：版本通知是比較 `currentVersion` 與各版本線最新版；CVE 查詢也要把 `currentVersion` 放進 CPE/PURL。沒有目前版本時，結果不能代表該實例的實際風險。
- **`latestSecureVersion` 的語意限制**：目前 Provider 將「最新穩定版本」同時填入 `latestVersion` 與 `latestSecureVersion`，尚未逐項證明它是特定主線、LTS 或 backport 政策下的最低安全修補版。

### 15.3 維護時的完整性檢查

產品來源變更後，後端已無全域「檢查所有產品最新版本」的獨立端點（舊 `/api/product-catalog/check-all-versions` 已隨 `ProductCatalogController` 移除）。目前驗證方式為：在「系統管理 > 產品版本監控」對該產品按「手動檢查」（`POST /api/system/version-monitor/products/:id/check`）觸發 `ProductVersionMonitorService` 重新執行 `ProductProviderService.getVersionLines()`，再檢查「產品版本」事件與系統日誌中的版本、`sourceUrl` 及失敗原因。CVE 部分則需使用具代表性的目前版本逐項呼叫 `POST /api/cves/scan`，不能只用「API 沒拋錯」判定正確；零筆結果可能是真正無漏洞，也可能是 CPE 版本、產品名稱或上游資料涵蓋不足。

## 16. 新增產品 Adapter 清單

1. 優先使用結構化官方 API/registry；最後才使用 HTML parser。
2. 在 `provider/ProductProviderService.getLatestVersion()`（或其呼叫的 `getVendorVersion()`/`getEndOfLifeVersion()`）新增/調整 adapter，依產品名稱判斷分流，排除預覽版並回傳 `sourceUrl`、`confidence`、`checkedAt`。
3. 若需要 CPE 對照，透過「系統管理與設定中心 → 產品管理」（`CpeManager.tsx` / `/api/cpe-cache/refresh`）觸發 NVD 查詢並存入快取；若有 ecosystem/package identity，於 `MonitoredProduct` 記錄上設定供 OSV 查詢使用。
4. 測試當前版、最新版、失敗情境、rate limit 與通知 signature。
5. 依 §15.3 方式（產品版本監控「手動檢查」、`POST /api/cves/scan`）逐項驗證，不可只以 UI 顯示作為通過標準。
