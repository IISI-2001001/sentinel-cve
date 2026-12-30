# SentinelCVE 漏洞監控與即時警報系統 (SentinelCVE Security Engine)

企業級資安漏洞監控平台：自動同步全球權威 CVE/NVD/CISA KEV 漏洞資訊、透過 NVD CPE 對照比對資產版本與已知弱點，並提供 MS Teams Webhook、全域 Email (SMTP) 即時警報與自動化處置工單聯防。

---

## 📖 目錄 (Table of Contents)

1. [系統核心功能概覽](#-系統核心功能概覽)
2. [前後端系統架構說明](#-前後端系統架構說明)
   - [前端架構 (Frontend)](#前端架構-frontend)
   - [後端架構 (Backend)](#後端架構-backend)
   - [資料流與背景排程 Worker](#資料流與背景排程-worker)
3. [環境變數配置 (Environment Variables)](#-環境變數配置-environment-variables)
4. [Docker 容器化與建構說明](#-docker-容器化與建構說明)
   - [多階段建構 Dockerfile](#多階段建構-dockerfile)
   - [Docker Compose 服務配置](#docker-compose-服務配置)
5. [Docker 部署、建置與重建指令指南](#-docker-部署建置與重建指令指南)
   - [測試環境：Vagrant 開發 VM](#0-測試環境vagrant-開發-vm不使用-docker建議方式)
   - [本地非容器化開發 (Local Dev)](#1-本地非容器化開發-local-dev)
   - [使用 Docker Compose 一鍵啟動](#2-使用-docker-compose-一鍵啟動)
   - [使用 Docker CLI 手動建置與執行](#3-使用-docker-cli-手動建置與執行)
   - [完整容器重建與更新流程 (Rebuild Workflow)](#4-完整容器重建與更新流程-rebuild-workflow)
   - [日誌查看與健康檢查 (Logs & Health check)](#5-日誌查看與健康檢查-logs--health-check)
   - [正式區部署與初始化](#6-正式區部署與初始化registry--docker-composeprodyml)

---

## 🌟 系統核心功能概覽

* **四大多維度管控頁面**：
  * **總覽儀表板 (Dashboard)**：全站受監控資產、警報數量、CISA KEV 警告、CVSS 分數統計圖表，以及「專案產品版本風險」（重點資產卡片與清單：每個專案 × 環境 × 產品版本一列，依 KEV → 嚴重/高 → CVE 數排序，可展開看 CVE；尚未掃描者顯示灰色「尚未掃描」而非 0）；CVE 相關數字僅統計「專案綁定產品實際掃描到的 CVE」（依 CVE ID 去重，與專案頁弱點列表一致），不含全域資料庫中未被任何專案使用的 CVE。
  * **專案管理與工單中心 (Project Manager)**：專案團隊維護、專案產品弱點列表（依各專案套用產品的實際掃描結果呈現）、資安處置工單看板。
  * **系統管理與設定中心 (System Manager)**：集中管理「⏱️ 自動排程」、「📦 產品管理（`product_cpe_cache` 全域產品目錄，含 NVD CPE 自動/手動查詢與定期刷新）」、「🏢 使用者管理」、「🔑 NVD API Key 管理」、「🗄️ 資料庫連線管理」、「✉️ 全域 Email SMTP」與「📋 系統稽核日誌」共 6 個分頁；MS Teams Webhook 通報已改為於各專案內個別設定（見「專案管理」的 Teams Webhook 頁籤），非系統管理的全域分頁。
    - `MailService`/`EmailConfigController` 為通用 SMTP 實作，不依賴任何特定郵件服務商；若公司內部郵件系統（如 Outlook/Exchange）無法申請 SMTP relay 或 Azure AD App Registration 權限，可改用第三方 SMTP 中繼服務（如 Brevo、SendGrid）取代，**完全不需修改程式碼**，僅需於此頁面更換 SMTP 主機/連接埠/帳密並以「SMTP 連線測試」驗證。詳細方案比較與設定步驟請參閱 [`EMAIL_SMTP_GUIDE.md`](EMAIL_SMTP_GUIDE.md)。
  * **系統說明 (Documentation)**：第一個頁籤為「版本更新內容」（依版本列出新增/調整/修正，資料在 `src/data/releaseNotes.ts`，**每次升版須在陣列最前面新增一筆**）；另完整收錄 CVE/CPE/CVSS/KEV 名詞解釋、NVD/CISA KEV/OSV 數據源說明、3 種弱點查找方法、各頁面 SOP、通知流程與 FAQ（內容依現行功能維護，已移除不存在的工單看板、升級對照、EPSS 等說明）。
* **NVD CPE 對照引擎**：
  * 依產品名稱自動向 NVD CPE Dictionary 查詢並快取對應的 vendor:product CPE 識別碼（版本以萬用字元表示），供資產版本比對使用。
  * 可設定 NVD API Key 以提升呼叫速率上限（無 Key 約 5 requests/30s，有 Key 約 50 requests/30s），未設定時以匿名方式呼叫。
  * 支援獨立的 **CPE 對照自動更新排程**（於「系統管理 > ⏱️ 自動排程」設定間隔），定期重新查詢已快取產品是否有新發布的 CPE 識別碼；亦可於「產品管理」頁面手動觸發「確認所有產品是否有新 CPE」立即檢查。
* **全域產品目錄與專案套用產品（雙層架構）**：
  * `product_cpe_cache` 是「所有客戶/專案可能用到的產品」全域目錄，於「系統管理 > 📦 產品管理」統一維護，每個產品皆有定期（或手動觸發）向 NVD 刷新的 CPE 對照候選清單（同一產品名稱在 NVD CPE 字典中常對應到多個不同 vendor 的候選 CPE）。
  * 每個專案再透過「使用產品清單」頁籤（表格呈現，可依部署環境分頁籤篩選、點擊表格 header 排序）從全域產品目錄挑選要套用的產品，「選擇監控產品」下拉選單僅顯示產品名稱（不顯示特定 vendor，因掃描已涵蓋該產品名稱下所有 vendor），並各自指定該專案專屬的「目標套用版本號」、「部署環境」（必填）與備註（`Project.productBindings`），因此同一個全域產品可被不同專案各自套用不同版本；**新增套用後，「產品」與「部署環境」即鎖定不可再變更**，僅能編輯版本號/備註/掃描設定，如需更換產品或環境須先移除該筆套用後重新新增。表格欄位包含產品名稱、套用版本、**新版本提示**（由「產品版本」事件推導：同版本線且高於套用版本的新版本，可展開；另列其他版本線摘要，不含套用版本自身所在的版本線）、部署環境、偵測漏洞數與上次掃描時間；CPE 對照資訊已不在此表格重複顯示，請至「系統管理 > 產品管理」的 CPE 對照頁面查看。
  * **CVE 掃描以「專案套用」為單位執行，且會查詢該產品名稱下所有已知 vendor 的 CPE**：由於同一產品名稱可能對應多個不同 vendor 的 CPE 識別碼（例如專案實際部署的版本是由另一家 vendor 發行），掃描時會取出該產品名稱快取的**所有非 deprecated 候選 CPE**，各自代入專案指定的目標版本組成精確 CPE，逐一查詢 NVD 並依 CVE ID 去重合併（查詢間有短暫延遲以避免觸發 NVD API rate limit），避免因只查詢單一 vendor 而漏掉其他 vendor 底下的已知漏洞；若該產品名稱尚無候選 CPE 快取，則退回使用綁定時記錄的單一代表性 CPE 查詢。
  * **CVE 弱點清單與通知改為「依專案套用產品各自隔離」**：每次掃描會把該次查到的完整 CVE 清單整批寫入該筆專案套用（`ProjectProductBinding.cves`，全量覆蓋、非累加），「專案產品弱點列表」頁籤與 CVE 通知皆改為彙整**該專案所有套用產品各自的最近一次掃描結果**，不再對全域 CVE 資料庫做產品名稱模糊比對；因此同一產品名稱、不同版本的兩個專案套用，CVE 清單不會互相污染，且某專案升級並重新掃描後，已修補的 CVE 會從該專案的弱點列表消失，而仍在用舊版的其他專案不受影響。**既有的專案套用需手動重新「立即掃描」一次，新機制才會有資料**，重新掃描前「專案產品弱點列表」會暫時顯示為空。掃描結果、偵測漏洞數與告警計數皆各自記錄在該筆專案套用（binding）上，而非全域產品層級；可於「使用產品清單」頁籤對單一套用產品按「立即掃描」，或由背景排程/手動觸發全站巡檢所有專案的套用產品。系統管理「受監控產品」的全域掃描亦套用相同的多 vendor 查詢邏輯（惟其 CVE 結果仍寫入全域 CVE 資料庫，供「CVE 情報中心」跨專案瀏覽使用，與專案套用的隔離機制彼此獨立）。
* **登入與權限**：所有 `/api/*`（除 `/api/health` 與登入/忘記密碼相關端點）皆需登入。帳號存於資料庫（BCrypt），登入後以 JWT 放入 HttpOnly Cookie（預設 8 小時；改密碼/停用/重設會使舊登入即時失效），非 GET 請求需帶 `X-Requested-With: SentinelCVE` 標頭（前端已自動處理）。密碼規則：至少 8 字元，且必須包含大寫字母、小寫字母與符號，不可與帳號相同。連續失敗 5 次鎖定 15 分鐘（HTTP 423）。另有**依來源 IP 的登入限速**：同一 IP 每 60 秒失敗超過 10 次（含不存在的帳號）回 HTTP 429 與 `Retry-After`（`app.auth.ip-max-failures` / `ip-window-seconds`）；Nginx 另對登入/忘記密碼/重設密碼端點做 `limit_req`（每 IP 30 次/分、burst 10），並以 ALB 附加的最後一個 `X-Forwarded-For` 作為真實 IP 傳給後端（`X-Client-IP`，不信任用戶自帶的值）。`nginx.frontend.conf` 已加入安全標頭（X-Frame-Options、X-Content-Type-Options、Referrer-Policy、Permissions-Policy、HSTS）與 `server_tokens off`；CSP 目前為 `Content-Security-Policy-Report-Only`，確認瀏覽器 Console 無違規後，將標頭名稱改為 `Content-Security-Policy` 即正式啟用。後端錯誤 JSON 不再包含 `path`、`timestamp`。採**角色制權限**：內建角色只有「管理員」（SUPERADMIN，擁有全部權限；`cveadmin` 為內建、不可刪除/停用/改名）；其餘角色由管理員在「系統管理 > 角色與權限」自訂，並於「使用者管理」指派給使用者。每個系統管理功能（自動排程、產品管理、產品版本監控、NVD API、Email/SMTP、資料庫設定、系統日誌）可分別設為 **無／檢視／管理**：檢視為唯讀且機敏欄位（API Key、Webhook）遮罩；「使用者管理」與「角色與權限」僅管理員可用。角色異動立即生效；有使用者的角色不可刪除。既有 USER 帳號於首次啟動時轉為可編輯的「一般使用者」角色（全部無權限，只能用儀表板、專案、CVE、工單與警報）。一般使用者可由 Email 自助「忘記密碼」重設（需先設定 SMTP）；cveadmin 不走 Email，忘記密碼請在伺服器執行 `scripts/reset-cveadmin.sh`，或暫設 `CVEADMIN_RESET_PASSWORD` 後重啟後端。
* **使用者管理**：於「系統管理 > 🏢 使用者管理」維護「所屬部門」與「使用者」（資料表 `users`，由舊 `project_managers` 保留原 id 遷移而來，舊表保留作備份）。每位使用者可填姓名、Email、所屬部門、是否允許登入與密碼；帳號與密碼欄位固定顯示於同一表單（帳號留空且開通登入時，預設取 Email @ 前面的部分；帳號不可與他人重複）；僅勾選「允許登入」且有密碼者能登入，其餘仍可作為專案經理與通知收件人（未開通）。「專案管理」的新增/編輯專案表單以下拉選單選取專案經理，有填 Email 的使用者同時出現在各專案「通知管道與頻率設定」的 Email 收件人清單。刪除仍被專案引用的使用者時會先提示確認。
* **專案客戶與窗口資訊**：專案新增/編輯表單可填「客戶名稱」、多位「窗口」（姓名、Mail，可新增/移除）（每位窗口各有一個備註欄），顯示於專案清單/卡片與專案詳情的基本資訊頁籤（欄位 `customerName`、`contacts[]`（含 `name`、`email`、`note`），皆選填；`contactName`/`contactEmail` 為舊欄位，等同第一位窗口，舊資料自動視為一位窗口）。
* **專案清單檢視**：專案管理首頁預設為清單（表格）檢視，可切換為卡片；清單欄位標題可排序，點整列展開產品標籤、CVE 門檻與窗口資訊；每頁筆數可選 20／50／100。檢視模式與每頁筆數記憶於瀏覽器（`localStorage`：`prjViewMode`、`prjPageSize`）。
* **批次套用產品**：專案「使用產品清單」按【新增產品】會開啟「產品 × 部署環境」矩陣：可用「加入產品」一次加入多個產品，每列對每個環境填入版本號（留空不建立，已存在的組合會預填並標示「已存在，將更新」），每個產品可各自填備註，送出後一次儲存；同一產品可套用到多個環境，每個「產品 + 環境」各自一筆設定、各自掃描與移除；編輯時產品與環境固定，僅能修改版本與備註。
* **專案部署環境清單**：每個專案在專案詳情頁面內有獨立的「部署環境設定」頁籤（與「使用產品清單」頁籤分開呈現），可自行維護「部署環境」清單（新建專案預設 DEV/SIT/UAT/PRD，可依專案需求動態新增/移除），供該專案的產品版本套用表單使用；因不同客戶/專案所需環境不同，此清單刻意採「專案層級」維護，不設於系統管理的全域設定。
* **自動閉環聯防與告警**：
  * 支援排程定時自動比對資產、自動生成資安處置工單。
  * 每個專案的「通知管道與頻率設定」頁籤可分別設定並獨立啟用/停用兩種通知管道：**Teams Webhook**（單一 URL 欄位 + 啟用開關，無需清空 URL 即可暫停通知）與 **Email 通知**（啟用開關 + 從「使用者清單」中勾選實際收件人）；兩者互不依賴，即使其中一種未設定，另一種仍會正常發送。**此頁所有設定（CVE 通知啟用/頻率、Teams、Email 收件人、CVSS 門檻、僅限 KEV）改完不會立即生效，需按右上「儲存設定」一次送出**；有變更時顯示「尚未儲存」提示，可按「還原」捨棄，離開頁籤或返回專案清單時若有未儲存變更會先確認。專案基本資訊的「通知管道與頻率」卡片只顯示與「CVE 漏洞通知」下拉選項相同的文字（⚡ 即時／⏱️ 每 15 分鐘／🕐 每小時／📅 每日／📆 每週，停用時顯示「已停用」），並新增「CISA KEV 在野攻擊」卡片（此專案綁定 CVE 去重後的 KEV 數）。自動排程與「立即發送」手動觸發皆會依此設定同時（或分別）寄出 Teams Webhook 訊息與 Email 通知信。四組啟用開關（CVE 漏洞通知／Teams Webhook／Email 通知）皆改為與「系統管理 \ 自動排程設定」一致的 toggle switch 樣式。
  * 畫面不再每 10 秒自動輪詢刷新（避免使用者輸入中的表單內容被意外清空），改為於各項新增/編輯操作後立即局部刷新；頁首已移除「重新整理」與「即時掃描」按鈕（需要最新資料請重新載入頁面；全站掃描請至系統管理 > 自動排程使用「立即手動觸發一次排程掃描」，或於專案的產品清單逐項掃描）。
  * **新增專案後，「CVE 漏洞通知」「Teams Webhook」「Email 通知」三個開關預設皆為停用**，需使用者於「通知管道與頻率設定」頁籤手動開啟後才會開始背景檢查/發送通知（既有專案的設定狀態不受影響）。「CVE 漏洞通知」預設停用時，代表該專案連背景自動檢查都不會執行，並非僅停用通知。
  * **產品版本通知已改為全域統一監控**（不再於各專案設定）：管理員於「系統管理 > 產品版本監控」設定全域開關、檢查頻率、Teams Webhook 與 Email 收件人，並可逐產品啟停與手動檢查；每偵測到新版本（同一產品可同時有多條 LTS／一般版本線）即寫入事件紀錄並彙整為一封通知。首次監控某產品僅建立「初始基準」，不發通知。通知全部送出失敗時會保留 7 天，於下一次檢查自動補發。所有登入使用者可於頂部「產品版本」頁籤檢視事件（含影響專案、NEW 標記與選單未讀數；表格表頭可點擊排序）。舊專案的 `versionNotify*` 欄位已移除。
  * **版本來源可逐產品設定**：每個產品可選 endoflife.date、GitHub Releases、套件庫（npm／PyPI／Maven／NuGet／Docker Hub）、RSS/Atom、JSON URL，或由開發者撰寫的「專屬程式」（特例網頁，如 PostgreSQL）；設定前可「測試來源」預覽、也可「自動建議來源」。未設定來源的產品不會被檢查（不算錯誤），可在表格以狀態篩選逐一補齊。解析為空、單輪新增過多版本或主版本倒退時該輪中止並標示錯誤，不寫入也不通知。目前內建專屬程式：`PostgreSQLReleases`、`KongChangelog`（Kong Gateway：解析版本支援政策頁取得 LTS 版本線，再取 Changelog 各 LTS 線最新版；LTS 清單解析失敗時沿用上次快取，無快取則中止本輪；取代原 `kong-changelog-monitor` 排程，通知改走全域 Teams／Email，首次檢查建立基準不通知）、`NagiosXiChangelog`（Nagios XI：解析官方 Changelog 頁的版本清單，版本線為「年份R梯次」如 `2026R2`，每線取最新版；頁面疑似 WAF 或結構改版時中止本輪；產品名稱含「Nagios XI」時自動套用，Nagios Core 不在此範圍）、`VerticaReleaseNotes`（Vertica：透過 Rocket Docs 的 khub API 找到 Release Notes 手冊，取各版本線 Resolved Issues 中最新的修補版本如 `26.3.0-3`（每個修補版本為獨立主題，取標題版本號與主題內 Updated 日期），含更新日；預設顯示最新 6 條版本線；找不到手冊或解析不到版本時中止本輪；產品名稱含「Vertica」時自動套用）。新增專屬程式：實作 `CustomVersionSource` 並加上 `@Component` 即會出現在下拉選單（詳見 DEVELOPER_GUIDE §8.2）。

---

## 🏗️ 前後端系統架構說明

SentinelCVE 採用 **Full-Stack (Java 21/Spring Boot 3 + React/Vite)** 架構。前端開發時透過 Vite dev server 提供熱重載；生產環境以 **前後端各自獨立的 Docker 容器** 部署：前端容器由 Nginx 提供 Vite 打包後的靜態檔案，並將 `/api/*` 請求 reverse proxy 到後端容器；後端容器則是純 Spring Boot 可執行 Fat Jar (`sentinel-cve-server.jar`)，僅提供 REST API（不再內含前端靜態資源）。

```
                       ┌─────────────────────────────────────────────────┐
                       │          Client Browser (User Interface)        │
                       └────────────────────────┬────────────────────────┘
                                                │
                                      HTTP (Port 80, Frontend；正式環境前方為 AWS ALB 提供 HTTPS)
                                                │
                       ┌────────────────────────▼────────────────────────┐
                       │   Frontend Container (Nginx + Vite dist/)        │
                       │  • 提供打包後的靜態頁面 (/, /assets/*)            │
                       │  • /api/* 請求 proxy_pass 轉送到 backend 容器     │
                       └────────────────────────┬────────────────────────┘
                                                │
                                   Docker Network (proxy_pass, Port 5173)
                                                │
                       ┌────────────────────────▼────────────────────────┐
                       │   Backend Container (sentinel-cve-server.jar)   │
                       ├─────────────────────────────────────────────────┤
                       │  • RESTful API Controllers (/api/*)             │
                       │  • Background Scheduler (@Scheduled, 30s tick)  │
                       └───────────┬─────────────┬───────────────────────┘
                                   │             │
                       ┌───────────▼──┐   ┌──────▼──────────────────────┐
                       │  PostgreSQL   │   │      External APIs          │
                       │ (Application  │   ├──────────────────────────────
                       │  State Store) │   │ • NIST NVD API v2.0 / CPE Dictionary
                       └───────────────┘   │ • CISA KEV Feed
                                           │ • FIRST EPSS / OSV.dev
                                           │ • MS Teams Webhook
                                           │ • Enterprise SMTP Server
                                           └──────────────────────────────
```

### 前端架構 (Frontend)

* **核心技術**：React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion (Framer Motion).
* **模組劃分 (`/src/components/`)**：
  * `App.tsx`：應用程式主要進入點，控管頂部導覽列狀態、數據載入與全局 Modal 狀態。
  * `Navbar.tsx`：頂部導覽列，提供 4 大頁面切換、即時全站掃描按鈕與未讀警報通知 Dropdown。
  * `Dashboard.tsx`：總覽儀表板，提供核心 KPI 數據、風險指數圓餅圖與專案產品版本風險清單。
  * `VersionFeed.tsx`：「產品版本」頁（所有登入者；事件列表、篩選（預設每個「產品＋版本線」只顯示最新一筆，可勾選「顯示歷史版本」）、表頭點擊排序、NEW 標記）；`VersionMonitorManager.tsx`：系統管理 > 產品版本監控（全域設定、產品啟停與手動檢查）。
  * `ProjectManager.tsx`：專案管理、處置工單 Kanban 看板。專案詳情頁面分為 5 個頁籤：1. 專案基本資訊、2. 部署環境設定、3. 使用產品清單（表格，含新增/掃描/移除套用產品、環境分頁籤篩選、可排序欄位、新版本提示欄）、4. 通知管道與頻率設定、5. 專案產品弱點列表（純讀取該專案各套用產品最近一次掃描偵測到的弱點，僅提供搜尋/嚴重度篩選與手動發送 CVE 通知，不含工單派發/查看工單/忽略弱點等操作；原「產品版本與升級對照」頁籤已整頁移除）。
  * `SystemManager.tsx`：系統整合管理大廳，收納排程設定、監控資產產品、CPE 對照管理、組織清單管理、NVD API Key 管理、資料庫連線管理、SMTP 郵件伺服器、Teams Webhook 與稽核日誌。
  * `CpeManager.tsx` (嵌入於 SystemManager)：管理 `product_cpe_cache` 資料表，可從 NVD 重新查詢/刷新、手動新增編輯或刪除各產品對應的 CPE 識別碼，並可一鍵批次檢查所有已儲存產品是否有新發布的 CPE。
  * `OrgDirectoryManager.tsx` (嵌入於 SystemManager)：維護「所屬部門」與「使用者」清單（使用者含姓名與可編輯的 Email），供「專案管理」新增/編輯專案表單選取專案經理，以及各專案 Email 通知收件人勾選使用。
  * `NvdApiKeyManager.tsx` (嵌入於 SystemManager)：設定並測試呼叫 NVD REST API 用的 API Key。
  * `DbConnectionManager.tsx` (嵌入於 SystemManager)：設定/測試後端連線的 PostgreSQL 主機資訊，設定值寫入後端本機檔案，優先於環境變數，儲存後需重新啟動後端服務。
  * `SystemLogs.tsx` (嵌入於 SystemManager)：系統操作與排程稽核軌跡 Audit Log。
  * `Documentation.tsx`：完整系統文件與互動式專業名詞對照。
  * `CveDetailModal.tsx` / `TicketDetailModal.tsx`：CVE 漏洞威脅剖析與工單詳細內容與 Email 測試發送 Modal。

### 後端架構 (Backend)

* **核心技術**：Java 21, Spring Boot 3 (Web / JDBC / Async / Scheduling), Maven, **PostgreSQL 16 (`postgresql` JDBC driver + HikariCP)**。
* **模組劃分 (`java-backend/src/main/java/com/sentinelcve/`)**：
  * `controller/*`：REST API endpoints（`/api/dashboard/stats`, `/api/cves`, `/api/cves/scan`, `/api/products`, `/api/projects`, `POST /api/projects/{id}/bindings/{productId}/scan`（針對單一專案套用產品即時觸發 CVE 掃描）, `/api/tickets`, `/api/schedule/*`, `/api/system/*`, `/api/system/db-config`, `/api/cpe-cache/*`, `/api/nvd/*`, `/api/org-directory/*` 等）。
  * `service/*`：核心業務邏輯，包含 `ScanService`（NVD/OSV 檢索與版本比對；掃描單一專案套用產品時，會依產品名稱取出快取的所有非 deprecated 候選 CPE 逐一查詢 NVD 並依 CVE ID 去重合併，涵蓋不同 vendor 提供的同名產品，查詢間有延遲避免觸發 rate limit，無候選快取時退回單一代表性 CPE 查詢；查得的完整結果會整批覆蓋寫入該筆 `ProjectProductBinding.cves`，作為該專案套用產品的最近一次掃描快照，供「專案產品弱點列表」與 CVE 通知各自隔離讀取，不再對全域 CVE 資料庫做模糊比對）、`ProductProviderService`（NVD CPE 查詢；「受監控產品」全域掃描亦採相同的多候選 CPE 去重合併邏輯，惟結果仍寫入全域 CVE 資料庫供「CVE 情報中心」使用）、`CpeCacheService`（批次檢查已快取產品是否有新發布 CPE，供手動觸發與排程共用）、`MailService`（動態 SMTP 寄信）、`WebhookDispatchService`（Teams/Slack/自訂 Webhook）、`AlertRuleEngineService`（告警規則引擎）、`SchedulerService`（`@Scheduled` 背景排程，含掃描排程與 CPE 對照自動更新排程）、`ProjectDigestService`（專案摘要通知）。
  * `db/PersistenceRepository.java` + `config/DataSourceConfig.java`：應用程式狀態（監控產品、CVE 資料庫、警報規則、通知、Webhook、稽核日誌、專案、工單、CPE 快取、NVD/Email/Teams/排程設定）全部以 PostgreSQL 儲存，每個集合對應一張資料表，主要欄位另外抽出做索引（如 `severity`、`cisa_kev`、`status`），完整物件則存於 `data JSONB` 欄位（透過 `PGobject` 序列化），服務啟動時整批載入記憶體、每次異動即以 `@Async` 方式整批寫回資料庫（Transaction 包裹，確保一致性）。另有 `product_cpe_cache`、`departments`、`project_managers` 三張獨立維運表格，採一般欄位（非 JSONB）直接 CRUD，不隨 AppState 整批快照寫回，供「CPE 對照管理」與「組織清單管理」頁面即時查詢/新增/刪除使用；部署環境則不建立獨立全域資料表，而是以 `deploymentEnvironments` 欄位存於各專案自身的 JSONB 物件中（新建專案預設 seed `DEV`/`SIT`/`UAT`/`PRD`），確保每個專案可獨立維護自己的部署環境清單。
  * `model/*`：與前端 `src/types.ts` 對應之 Java Model（Jackson camelCase 序列化）。

### 資料流與背景排程 Worker

* **Background Scheduler Engine**：
  * `SchedulerService` 以 Spring 的 `@Scheduled(fixedDelay = 30000)` 註解實作，每 30 秒執行一次背景輪詢。
  * **全域系統自動排程**：可在「系統管理 > ⏱️ 自動排程」頁面靈活調整全域掃描週期（**15 分鐘、30 分鐘、1 小時、6 小時、24 小時**）與掃描資產範疇（全部資產 / 僅限 Critical & High），巡迴掃描所有專案已套用的產品（`ProjectProductBinding`）。排程設定改完需按畫面底部固定的「儲存設定」才會生效（有變更時顯示「尚未儲存」）。
  * **個別套用產品獨立週期**：每個專案的每筆產品套用皆可獨立設定 `autoScanEnabled`／`scanIntervalMinutes`（預設 1440 分鐘），不受其他專案或其他套用影響。
  * **CPE 對照自動更新排程**：獨立於上述弱點掃描排程，可在「系統管理 > ⏱️ 自動排程」另外設定間隔（**6 小時、12 小時、24 小時、每週**），定期重新向 NVD 查詢已快取產品是否有新發布的 CPE 識別碼並自動更新快取；同一邏輯也可在「產品管理」頁面以「確認所有產品是否有新 CPE」按鈕手動觸發，並各自顯示獨立的上次/下次執行時間。
  * **自動告警與派報**：每當達到排程時間，背景 Worker 會自動調用 NVD/OSV API 發起弱點檢索；若比對到符合條件的高危漏洞（如 CVSS $\ge$ 7.0），將自動觸發 Teams Webhook 即時推播、發送 Email 通知，並寫入系統 Audit Log。

---

## 🔑 環境變數配置 (Environment Variables)

請於專案根目錄參考 `.env.example` 建立 `.env` 檔案：

```env
# NVD API Key (選填：用於提升呼叫 NIST NVD REST API 的速率上限，未設定則以匿名方式呼叫)
NVD_API_KEY="your_nvd_api_key_here"

# 服務執行埠號 (後端容器內部埠號，預設為 5173；前端容器對外為 80，HTTPS 由 AWS ALB 提供，詳見 §6-5)
PORT=5173

# 應用程式對外網址 (前端容器的對外網址)
APP_URL="https://cve.iisi-dapd.com"

# PostgreSQL 連線字串 (應用程式狀態資料庫：產品、CVE、工單、專案、日誌等)
# 使用 docker-compose 時會自動組裝好，僅在連接外部/既有 PostgreSQL 時才需覆寫。
DATABASE_URL="postgres://sentinel:sentinel@localhost:5432/sentinel_cve"
POSTGRES_USER="sentinel"
POSTGRES_PASSWORD="sentinel"
POSTGRES_DB="sentinel_cve"

# 登入功能：JWT 簽章金鑰（必填，至少 32 字元；未設定後端拒絕啟動。開發可設 AUTH_ALLOW_EPHEMERAL_SECRET=true 使用隨機金鑰，重啟即全部登出）
JWT_SECRET="change-me-to-a-long-random-string-32chars-min"
# 內建最高權限帳號 cveadmin 的初始密碼（選填；未設定則預設密碼為 cveadmin，請首次登入後立即變更）
CVEADMIN_PASSWORD=""
# 忘記 cveadmin 密碼時暫設，重啟後端重設一次後請移除（亦可用 scripts/reset-cveadmin.sh）
CVEADMIN_RESET_PASSWORD=""
```

> 💡 也可以在啟動後改由「系統管理 > 🗄️ 資料庫連線管理」頁面設定/切換 PostgreSQL 連線，設定值會寫入後端本機檔案 `java-backend/config/db.properties`（Docker 部署時建議掛載為具名 volume 以持久化），其優先權高於 `DATABASE_URL` 環境變數；儲存後需重新啟動後端服務（或 `docker compose restart backend`）才會套用。

---

## 🐳 Docker 容器化與建構說明

本專案的正式環境採用**前後端各自獨立的容器**：前端容器（Nginx）負責提供打包後的靜態檔案並將 `/api/*` 請求 proxy 到後端；後端容器（Spring Boot）僅提供 REST API，不再內含前端靜態資源。

### Dockerfile 說明

**後端** (`java-backend/Dockerfile`，雙階段建構)：
1. **Stage 1 (`backend`)**：使用 `maven:3.9-eclipse-temurin-21`，執行 `mvn clean package` 打包成單一 Fat Jar (`sentinel-cve-server.jar`)。
2. **Stage 2 (runtime)**：使用純淨 `eclipse-temurin:21-jre-alpine`，僅複製最終 Jar 檔案，以 `ENTRYPOINT ["java","-jar","/app/app.jar"]` 啟動，`EXPOSE 5173`，體積精簡且不含建構工具鏈。

**前端** (`Dockerfile.frontend`，雙階段建構)：
1. **Stage 1 (`build`)**：使用 `node:20-alpine` 安裝依賴並執行 `npm run build`，產出 Vite 靜態檔案 (`dist/`)。
2. **Stage 2 (`nginx`)**：使用 `nginx:alpine`，複製 `dist/` 到 `/usr/share/nginx/html`，並套用 `nginx.frontend.conf`（HTTP 8080、`/health` 健康檢查、SPA fallback + `/api/` reverse proxy 到後端容器；HTTPS 由 AWS ALB 終止），`EXPOSE 8080`。

### Docker Compose 服務配置

`docker-compose.yml` 內含三個服務：`postgres`（PostgreSQL 16，資料存於具名 volume `pgdata`，並以 `pg_isready` 做健康檢查）、`backend`（Spring Boot API，`depends_on` 等待資料庫健康後才啟動）、`frontend`（Nginx，`depends_on` 等待後端健康後才啟動）：

```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: sentinel-cve-db
    restart: always
    environment:
      - POSTGRES_USER=${POSTGRES_USER:-sentinel}
      - POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-sentinel}
      - POSTGRES_DB=${POSTGRES_DB:-sentinel_cve}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-sentinel} -d ${POSTGRES_DB:-sentinel_cve}"]
      interval: 10s
      timeout: 5s
      retries: 5

  backend:
    build:
      context: .
      dockerfile: java-backend/Dockerfile
    container_name: sentinel-cve-backend
    restart: always
    depends_on:
      postgres:
        condition: service_healthy
    ports:
      - "5173:5173"
    environment:
      - PORT=5173
      - NVD_API_KEY=${NVD_API_KEY:-}
      - APP_URL=${APP_URL:-http://localhost}
      - DATABASE_URL=postgres://${POSTGRES_USER:-sentinel}:${POSTGRES_PASSWORD:-sentinel}@postgres:5432/${POSTGRES_DB:-sentinel_cve}
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://127.0.0.1:5173/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3

  frontend:
    build:
      context: .
      dockerfile: Dockerfile.frontend
    container_name: sentinel-cve-frontend
    restart: always
    depends_on:
      backend:
        condition: service_healthy
    ports:
      - "80:8080"
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://127.0.0.1:8080/health"]
      interval: 30s
      timeout: 5s
      retries: 3

volumes:
  pgdata:
```

---

## 🛠️ Docker 部署、建置與重建指令指南

### 目錄結構

專案分為「應用程式（`app/`）」與「資料庫（`db/`）」兩個資料夾，根目錄只留共用文件與設定：

```
.
├── app/                         應用程式
│   ├── src/                     React 前端原始碼
│   ├── java-backend/            Spring Boot 後端
│   ├── sentinel-cve-dev/        開發/測試 Vagrant VM（App 原生執行；內建 Docker 供建置/驗證映像）
│   ├── index.html, package.json, package-lock.json, tsconfig.json, vite.config.ts, metadata.json
│   ├── Dockerfile.frontend, nginx.frontend.conf, .dockerignore
│   └── assets/, dist/, node_modules/   （建置/依賴產物，不納入版控）
├── db/                          資料庫 Vagrant VM（Vagrantfile，PostgreSQL；未納入版控）
├── docker-compose.yml           Docker 部署（build context 指向 app/）
├── .env / .env.example          環境變數
└── README.md, DEVELOPER_GUIDE.md, DEPLOYMENT.md, EMAIL_SMTP_GUIDE.md
```

以下文件中除 `docker-compose.yml`、`.env*` 與文件本身外，其餘路徑（`src/`、`java-backend/`、`package.json` 等）皆相對於 `app/`。

### 0. 測試環境：Vagrant 開發 VM（不使用 Docker，建議方式）

測試環境不在本機（Windows）執行，而是跑在 `app/sentinel-cve-dev/` 的 Vagrant VM（Rocky Linux 9）內：後端（Spring Boot，5173）與前端（Vite dev server，8080，支援熱重載）皆以 **systemd 服務原生執行，不使用 Docker**（待開發完成後再包成 Docker）。資料庫沿用獨立的 `db` VM。

| VM | 目錄 | IP | 內容 |
| --- | --- | --- | --- |
| 資料庫 | `db/`（未納入版控） | `192.168.56.22` | PostgreSQL 16（VM 內以 Docker 執行，Port 5432） |
| 開發/測試 | `app/sentinel-cve-dev/` | `192.168.56.21` | JDK 21、Maven、Node.js 20；`sentinel-backend`、`sentinel-frontend` systemd 服務 |

```bash
# 一鍵啟動兩台 VM 並做健康檢查（先啟動 DB VM，再啟動 dev VM）；停止則執行 stop.bat
app\sentinel-cve-dev\start.bat

# 首次啟動會自動下載 box、安裝 JDK/Maven/Node、npm install，並註冊 systemd 服務，需要數分鐘
```

- 存取網址：前端 `http://192.168.56.21:8080`，後端 `http://192.168.56.21:5173/api/health`。
- `app/` 資料夾以 Vagrant 同步資料夾掛載到 VM 的 `/vagrant`，在本機編輯程式碼 VM 內立即可見（前端以 polling 偵測變更並熱重載）；`node_modules` 與 `java-backend/target` 以 VM 本地磁碟 bind mount，不會寫回 Windows。
- 後端為 `mvn spring-boot:run`，修改後端程式碼後需重啟：`cd app\sentinel-cve-dev && vagrant ssh -c "sudo systemctl restart sentinel-backend"`（若 `vagrant ssh` 因私鑰權限卡住，可改用 `vagrant ssh-config` 取得金鑰資訊後以 `ssh` 連線）。
- 服務環境變數集中於 VM 內 `/etc/sentinel-cve/dev.env`（來源 `app/sentinel-cve-dev/dev.env`，修改後執行 `vagrant provision`）。資料庫連線以 `app/java-backend/config/db.properties`（系統管理 > 資料庫連線管理）優先，目前指向 `192.168.56.22:5432`。
- 為避免 Node.js 在 SELinux enforcing 下被 systemd 啟動時當掉，provision 會將此 VM 的 SELinux 設為 permissive（僅限開發/測試 VM）。
- 不使用時：`vagrant halt`（於各 VM 目錄）釋放資源。

以下「本地非容器化開發」為不使用上述 VM、直接在主機執行前後端的替代作法。

### 1. 本地非容器化開發 (Local Dev)

如果您希望直接在主機上執行，需先準備一個可連線的 PostgreSQL，以下三種方式擇一即可：

**方式 A：使用 Docker 快速啟動一個本機測試用 PostgreSQL 容器**

```bash
docker run -d --name sentinel-cve-db -p 5432:5432 \
  -e POSTGRES_USER=sentinel -e POSTGRES_PASSWORD=sentinel -e POSTGRES_DB=sentinel_cve \
  postgres:16-alpine
```

**方式 B：使用 Vagrant VM（無 Docker Desktop 環境時的替代方案，本機開發實際採用）**

本專案在 `db/`（未納入版本控制，需自行建立或已存在於本機）提供一份獨立的 `Vagrantfile`，會啟動一台 Rocky Linux 9 VM，並在 VM 內以 Docker 執行 PostgreSQL 16 容器，固定以私有網路 IP `192.168.56.22:5432` 對外提供連線，不需佔用/依賴主機上的 Docker：

```bash
cd db
# 首次啟動（會自動下載 box、開機、於 VM 內安裝 Docker 並啟動 Postgres 容器）
vagrant up

# 之後每次要用本機資料庫時，皆執行 vagrant up 即可（VM 內 Postgres 容器為 --restart always，隨 VM 開機自動啟動）
# 確認狀態
vagrant status

# 不使用時可關機釋放資源
vagrant halt
```

啟動後將 `DATABASE_URL` 指向該 VM 位址，例如：`postgres://sentinel:sentinel@192.168.56.22:5432/sentinel_cve`。

**方式 C：連接既有/外部 PostgreSQL**

直接於 `.env` 或環境變數設定既有 PostgreSQL 主機的 `DATABASE_URL`。

準備好資料庫連線後，先建立本機環境變數檔（若尚未建立過）：

```bash
cp .env.example .env
```

再編輯 `.env`，依您選擇的方式設定 `DATABASE_URL`（格式為 `postgres://<帳號>:<密碼>@<主機>:<Port>/<資料庫名稱>`）：
- 方式 A（本機 Docker 容器）：`.env.example` 內的預設值即可直接使用，無需修改。
- 方式 B（Vagrant VM）：需將主機部分改為 VM 的私有網路 IP `192.168.56.22`（Port 仍為 `5432`）。
- 方式 C（既有/外部 PostgreSQL）：改為該主機的實際連線資訊。

接續啟動前後端：

```bash
# 前端：安裝套件並啟動 Vite dev server（熱重載，預設 8080）
cd app
npm install
npm run dev

# 後端：另開一個終端機，啟動 Spring Boot（需 Java 21 + Maven，預設埠號 5173）
# 會自動讀取專案根目錄的 .env；若未建立 .env，也可改用 export 設定環境變數
cd app/java-backend
mvn spring-boot:run
```

後端啟動於 `http://localhost:5173`，會自動建立所需的資料表 (`CREATE TABLE IF NOT EXISTS`)，無需另外執行 migration。開發模式下前端 Vite dev server（8080）會透過 `vite.config.ts` 內建的 proxy 設定自動把 `/api/*` 轉送到後端（5173），無需額外設定。

> 💡 **快速驗證**：前端載入後，若總覽儀表板（Dashboard）出現「資料庫未連線」提示 banner，代表後端無法連上 PostgreSQL，請依序檢查：(1) 資料庫本身是否已啟動（`docker ps` 或 `vagrant status`）、(2) `.env` 的 `DATABASE_URL` 主機/Port 是否正確、(3) 修改 `.env` 後是否已重新啟動後端服務（Spring Boot 只會在啟動時讀取一次環境變數）。

---

### 2. 使用 Docker Compose 一鍵啟動

建議之標準正式部署方式：

```bash
# 1. 複製並設定環境變數
cp .env.example .env
# 請編輯 .env 填入 NVD_API_KEY（選填，可提升 NVD API 呼叫速率上限）

# 2. 啟動建置並背景執行容器
docker-compose up -d --build
```

訪問 `http://localhost`（本機直接測試）即可登入使用；正式環境由 AWS ALB 提供 HTTPS，詳見 §6-5 與 [`DEPLOYMENT.md`](DEPLOYMENT.md)。前端容器會自動把 `/api/*` 請求 proxy 到後端容器，無需額外設定。

---

### 3. 使用 Docker CLI 手動建置與執行

若不使用 Docker Compose，可直接透過 `docker` 命令操作，但需自行先啟動一個 PostgreSQL、建立共用網路，並分別建置/執行前後端兩個容器：

```bash
# 建立共用網路，並啟動 PostgreSQL 容器
docker network create sentinel-net
docker run -d --name sentinel-cve-db --network sentinel-net \
  -e POSTGRES_USER=sentinel -e POSTGRES_PASSWORD=sentinel -e POSTGRES_DB=sentinel_cve \
  -v sentinel-cve-pgdata:/var/lib/postgresql/data \
  postgres:16-alpine

# 建置並執行後端容器 (使用 java-backend/Dockerfile)
docker build -f app/java-backend/Dockerfile -t sentinel-cve-backend:latest ./app

# 執行後端容器 (帶入 NVD_API_KEY 與 DATABASE_URL)
docker run -d \
  --name backend \
  --network sentinel-net \
  -p 5173:5173 \
  -e NVD_API_KEY="your_nvd_api_key_here" \
  -e PORT=5173 \
  -e DATABASE_URL="postgres://sentinel:sentinel@sentinel-cve-db:5432/sentinel_cve" \
  --restart always \
  sentinel-cve-backend:latest

# 建置並執行前端容器 (使用 Dockerfile.frontend；容器名稱需為 "backend" 才能被 nginx.frontend.conf 的 proxy_pass 解析到)
docker build -f app/Dockerfile.frontend -t sentinel-cve-frontend:latest ./app
docker run -d \
  --name sentinel-cve-frontend \
  --network sentinel-net \
  -p 80:8080 \
  --restart always \
  sentinel-cve-frontend:latest
```

---

### 4. 完整容器重建與更新流程 (Rebuild Workflow)

當程式碼更新或設定變更，需要進行升級重建時，請執行以下步驟：

```bash
# 步驟 1: 停止並移除舊有容器與網路
docker-compose down

# 步驟 2: 強制重新建置映像檔並啟動容器
docker-compose up -d --build --force-recreate

# (可選) 清除舊有未使用的 Docker 快取與 Build 殘留
docker image prune -f
```

---

### 5. 日誌查看與健康檢查 (Logs & Health check)

**查看即時應用程式與背景排程日誌**：
```bash
docker-compose logs -f backend
docker-compose logs -f frontend
```

**確認容器健康狀態 (Health status)**：
```bash
docker inspect --format='{{json .State.Health}}' sentinel-cve-backend
docker inspect --format='{{json .State.Health}}' sentinel-cve-frontend
```

**手動測試健康檢查 Endpoint**：
```bash
# 前端頁面
curl -I http://localhost/
# ALB 健康檢查用（固定 200）
curl -I http://localhost/health
# 經由前端 nginx proxy 打到後端
curl -I http://localhost/api/health
# 直接打後端容器
curl -I http://localhost:5173/api/health
```
若皆回傳 `HTTP/1.1 200 OK`（`/api/health` 並包含 `{"status":"ok"}`）即代表前後端服務與 proxy 皆正常運作！

---

### 6. 正式區部署與初始化（Registry + `docker-compose.prod.yml`）

> 不使用 Registry、直接在伺服器（例如 AWS EC2）上 build 的**方案 B** 完整步驟、備份、更新與移除舊環境，請見 [`DEPLOYMENT.md`](DEPLOYMENT.md)。

流程：在建置機把映像推到私有 Registry → 正式區 pull → 以 `scripts/prod-init.sh` 初始化。資料庫為 compose 內的 PostgreSQL 容器，**初始為乾淨空資料庫**（不含 demo 資料，資料表由後端首次啟動自動建立；`SEED_DEMO_DATA` 在正式區固定為 `false`）。

| 檔案 | 用途 |
| --- | --- |
| `docker-compose.prod.yml` | 正式區用，只使用 `image:`（不 build）；PostgreSQL 與後端**不對外開放埠**，僅前端對外（`HTTP_PORT` 預設 80；HTTPS 由 AWS ALB 終止）；`POSTGRES_PASSWORD`、`REGISTRY`、`APP_URL` 必填 |
| `.env.production.example` | 正式區環境變數範本，複製為 `.env.production`（已被 `.gitignore` 排除，勿提交） |
| `scripts/build-push.ps1` | 建置前端/後端映像並推送到 Registry（Windows PowerShell） |
| `scripts/prod-init.sh` | 正式區初始化：檢查必填項與弱密碼 → pull → `up -d` → 等待健康檢查通過 |
| `scripts/prod-backup.sh` | 以 `pg_dump` 備份資料庫為帶時間戳的 `.sql.gz` |

**1. 建置並推送映像（建置機，需 Docker）**
```powershell
docker login registry.example.com
scripts\build-push.ps1 -Registry registry.example.com/sentinel -Tag 1.0.0
```

**2. 正式區初始化（只需 `docker-compose.prod.yml`、`.env.production`、`scripts/`）**
```bash
cp .env.production.example .env.production   # 填入 REGISTRY、IMAGE_TAG、強密碼 POSTGRES_PASSWORD、APP_URL
docker login registry.example.com
scripts/prod-init.sh                          # 成功會顯示已初始化且資料庫為空
```
首次啟動後，到系統 UI 設定 NVD API Key、SMTP、Webhook、部門/專案經理清單等；這些不會預先寫入。

**3. 升級 / 回滾**：修改 `.env.production` 的 `IMAGE_TAG`，再執行 `scripts/prod-init.sh`（資料 volume 保留）。回滾即改回舊 tag。升級前建議先備份。

**4. 備份 / 還原**
```bash
scripts/prod-backup.sh ./backups                                   # 備份
gunzip -c backups/<檔名>.sql.gz | docker exec -i sentinel-cve-db psql -U sentinel -d sentinel_cve   # 還原到空庫
```

**5. HTTPS（由 AWS ALB 終止，Nginx 不處理 SSL）**：HTTPS 憑證設定在 AWS ALB 並由 ACM 管理，**不需要下載憑證或私鑰，也不需要在 Nginx 設定 SSL**。前端 Nginx 只提供 HTTP（容器內 8080，對外 `HTTP_PORT`，預設 80），ALB 的 Target Group 轉發到主機 80；對外網址例如 `https://cve.iisi-dapd.com`。
- ALB 健康檢查路徑設為 `/health`（Nginx 固定回傳 HTTP 200，不轉址）。
- `APP_URL` 設為對外的 https 網址（例如 `https://cve.iisi-dapd.com`）；Nginx 會把 ALB 帶來的 `X-Forwarded-Proto` 轉給後端。
- 主機安全群組：80 只開放給 ALB 的安全群組；ALB 開放 443。
- 部署前先停掉主機上原本占用 80 埠的 Nginx 測試容器，避免埠衝突（`docker ps` 查看）。
- 若曾使用本專案舊版「Nginx 內建 HTTPS / 自簽憑證」（commit `0b28a2d`），現已移除，不再需要 `./certs` 與 `gen-selfsigned.sh`。

> 後端映像以非 root 使用者（`sentinel`）執行。此流程已在 dev VM（內建 Docker）實測：建置兩個映像、以 prod compose 啟動，確認資料庫為空並自動建表、`/api/health` 與前端回 200、備份指令可用。

**6. 壓力測試（k6，唯讀 GET）**：腳本 `scripts/loadtest/k6-read.js`（最多 10 VU，約 3.5 分鐘；只打 `/api/health`、`projects`、`cves`、`products`、`alerts`、`tickets`、`logs`，不寫入資料）。在 dev VM 內安裝 k6 後執行：
```bash
k6 run -e BASE_URL=http://127.0.0.1:5173 -e MAX_VUS=10 k6-read.js
```