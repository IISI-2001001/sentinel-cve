# SentinelCVE 部署指南

本文件說明如何把 SentinelCVE 部署到正式環境（以 AWS EC2 為例），並提供備份、更新、移除舊環境與常見問題的處理方式。

部署方式有兩種：

| 方式 | 說明 | 使用的檔案 |
| --- | --- | --- |
| **方案 B：在伺服器上 build**（本文件重點） | 伺服器直接 `git clone` 後 build，不需要 Registry | `docker-compose.yml` |
| Registry 流程 | 在建置機 build 並推到私有 Registry，正式區只 pull | `docker-compose.prod.yml`（詳見 [README.md](README.md) §6） |

> 對外 HTTPS 由 **AWS ALB（憑證由 ACM 管理）** 提供，網址為 `https://cve.iisi-dapd.com`；主機上的 Nginx 只提供 **HTTP 80**，**不需要下載憑證或私鑰，也不需要在 Nginx 設定 SSL**。PostgreSQL 與後端預設只在 Docker 內部網路使用。

```
使用者 ──HTTPS 443──▶ AWS ALB（ACM 憑證）──HTTP 80──▶ EC2：Nginx 容器 ──▶ 後端容器 ──▶ PostgreSQL 容器
                         健康檢查：GET /health → 200
```

---

## 1. 在 AWS EC2 部署（方案 B）

### 1.1 建立 EC2

- 規格：`t3.medium`（2 核 / 4GB RAM），EBS 20GB 以上，**Ubuntu 22.04 / 24.04 LTS**（亦可用 Amazon Linux 2023，安裝指令見 §1.2）。
  - 在伺服器上 build 前後端很吃記憶體，**至少 4GB**；若只有 2GB，請先加 swap。
- 若 EC2 前方有 ALB，ALB 以私有 IP 轉發，EC2 不一定需要 Elastic IP；若要直接用公開 IP 管理（SSH），建議仍綁 **Elastic IP**，避免重啟後 IP 改變。
- 安全群組（Security Group）：

| 埠 | 來源 | 用途 |
| --- | --- | --- |
| 22 | 只限你的 IP | SSH |
| 80 | **ALB 的安全群組** | ALB 轉發的 HTTP（不要對 0.0.0.0/0 開放） |

ALB 本身的安全群組開放 443（HTTPS）。**不要開放 5432（資料庫）與 5173（後端）。**

ALB Target Group 設定：
- 協定 / 埠：HTTP / 80，目標為這台 EC2。
- 健康檢查：HTTP，路徑 `/health`，成功碼 `200`。
- 80 埠要確定沒被其他程序占用（見 §1.7 的「停止舊的 Nginx 測試容器」）。

### 1.2 安裝 Docker 並設為開機啟動

#### Ubuntu 22.04 / 24.04（EC2 建議）

EC2 的 Ubuntu 預設使用者是 `ubuntu`，登入方式：`ssh -i <key.pem> ubuntu@<Elastic IP>`。

```bash
# 1. 更新套件並安裝前置工具
sudo apt-get update
sudo apt-get install -y ca-certificates curl git openssl

# 1-1. 若曾安裝過 Ubuntu 內建的 Docker 套件，先移除，避免和官方套件衝突（沒裝過會顯示找不到，可忽略）
sudo apt-get remove -y docker.io docker-compose docker-compose-v2 podman-docker containerd runc

# 2. 加入 Docker 官方 apt 來源
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# 3. 安裝 Docker Engine 與 compose plugin，並設為開機啟動
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker

# 4. 讓 ubuntu 使用者不用 sudo 執行 docker
sudo usermod -aG docker $USER
exit      # 重新登入後生效
```
重新登入後確認：
```bash
docker version
docker compose version
systemctl is-enabled docker     # 應顯示 enabled
```

Ubuntu 注意事項：
- **不要**使用 Ubuntu 內建的 `docker.io` 與 `docker-compose-v2` 套件，版本較舊且與 Docker 官方套件混裝會衝突；請用上面的 Docker 官方來源。
- **已混裝時的錯誤與處理：** 安裝 `docker-compose-plugin` 時若出現
  `trying to overwrite '/usr/libexec/docker/cli-plugins/docker-compose', which is also in package docker-compose-v2`，
  代表先前裝過 Ubuntu 版的 `docker-compose-v2`，兩個套件要寫入同一個檔案。處理方式：
  ```bash
  sudo apt-get remove -y docker-compose-v2
  sudo apt-get purge -y docker.io containerd      # 清掉殘留設定（找不到可忽略）
  sudo dpkg --configure -a                         # 完成卡住（iU 狀態）的套件設定
  sudo apt-get install -f -y
  sudo apt-get install -y docker-compose-plugin
  sudo systemctl enable --now docker
  dpkg -l | grep -vE '^ii' | tail -n +6            # 應無輸出
  ```
  排查來源可用：`grep -i docker /var/log/apt/history.log*` 與 `apt-mark showmanual | grep -Ei 'docker|compose'`。
- Ubuntu 預設防火牆 `ufw` 通常是停用的，網路存取以 EC2 安全群組為準；若你有啟用 `ufw`，請放行 `22` 與 `80`：`sudo ufw allow 22,80/tcp`。
- 後續步驟的路徑與指令在 Ubuntu 上完全相同；`scripts/*.sh` 若沒有執行權限，用 `bash scripts/xxx.sh` 執行。
- 用 `sudo` 執行 `docker compose` 時，請確認仍在專案目錄；一般情況下加入 docker 群組後不需要 `sudo`。

加 swap（記憶體不足時）：
```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab     # 重開機後仍保留
free -h
```

#### Amazon Linux 2023（替代方案）

```bash
sudo dnf install -y docker git
sudo systemctl enable --now docker
sudo usermod -aG docker $USER

# 安裝 compose plugin
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

exit     # 重新登入，docker 群組才會生效
docker compose version
```

### 1.3 取得程式碼

建議放在 `/opt/sentinel-cve`。`/opt` 屬於 root，**不需要切換成 root**：用 `sudo` 建立資料夾並把擁有者改成目前帳號（Ubuntu 預設為 `ubuntu`），之後所有操作都用同一個帳號、不加 `sudo`。
```bash
sudo mkdir -p /opt/sentinel-cve
sudo chown $USER:$USER /opt/sentinel-cve
git clone https://github.com/IISI-2001001/sentinel-cve.git /opt/sentinel-cve
cd /opt/sentinel-cve
```
- 不要用 root 或 `sudo` 執行 `git clone`、`docker compose`，否則 `.env` 等檔案會變成 root 擁有，之後 `git pull` 或編輯會出現 permission denied。若已發生，修復方式：`sudo chown -R $USER:$USER /opt/sentinel-cve`。
- 若出現「目的地路徑已存在且非空」，改用 `cd /opt/sentinel-cve && git pull`，或先清空該資料夾。
- 要不用 `sudo` 執行 `docker compose`，帳號必須在 `docker` 群組（見 §1.2）。

### 1.4 設定環境變數

```bash
cp .env.example .env
nano .env
```
至少設定：

| 變數 | 說明 |
| --- | --- |
| `POSTGRES_PASSWORD` | 資料庫強密碼。`docker-compose.yml` 沒有「必填」保護，不改就會使用預設 `sentinel` |
| `APP_URL` | `https://cve.iisi-dapd.com`（ALB 對外的 HTTPS 網址） |
| `NVD_API_KEY` | 選填，可提高 NVD API 速率上限 |
| `HTTP_PORT` | 選填，預設 80；ALB Target Group 轉發到這個埠，改了就要同步調整 Target Group |
| `JWT_SECRET` | **必填**，登入 Token 簽章金鑰，至少 32 字元（`openssl rand -base64 48`）；未設定後端會拒絕啟動 |
| `CVEADMIN_PASSWORD` | 選填，內建最高權限帳號 `cveadmin` 的初始密碼（至少 8 字元，含大小寫與符號，僅首次建立時使用）；未設定則使用預設密碼 `cveadmin`（**首次登入後請立即變更**） |
| `CVEADMIN_RESET_PASSWORD` | 選填，忘記 cveadmin 密碼時暫時設定，重啟後端會重設一次，**重設後請移除此變數**；或改用 `scripts/reset-cveadmin.sh`（不需重啟） |

### 1.5 不需要憑證

HTTPS 憑證已設定在 AWS ALB 並由 ACM 管理，**不需要產生或下載憑證、私鑰，也不需要在 Nginx 設定 SSL**。（舊版曾有的 `scripts/gen-selfsigned.sh` 與 `./certs` 已移除。）

### 1.6 關閉 5432 與 5173 對外（重要）

`docker-compose.yml` 預設會把 PostgreSQL（5432）與後端（5173）映射到主機。請在專案根目錄建立 `docker-compose.override.yml`：
```yaml
services:
  postgres:
    ports: !reset []
  backend:
    ports: !reset []
```
這樣即使安全群組設錯，資料庫與後端也不會暴露。

### 1.7 啟動

先停止主機上原本占用 80 埠的 Nginx 測試容器，避免埠衝突：
```bash
docker ps                     # 找出占用 80 的容器
docker stop <容器名稱>        # 停止舊的 Nginx 測試容器（需要保留的話不要 rm）
sudo ss -ltnp | grep ':80 '   # 確認 80 已空出（沒有輸出即可）
```

```bash
docker compose up -d --build
docker compose ps          # 三個容器（db、backend、frontend）都應為 healthy
```
第一次 build 需要數分鐘。資料表會在後端首次啟動時自動建立，資料庫初始為空。

若 build 因記憶體不足失敗，先加 2GB swap 再重試（指令見 §1.2 的「加 swap」）。

### 1.8 驗證

在 EC2 上：
```bash
curl -I http://localhost/health        # 預期 200（ALB 健康檢查用）
curl -I http://localhost/              # 預期 200（前端頁面）
curl    http://localhost/api/health    # 預期 {"status":"ok"} 之類的 200 回應
```
接著到 AWS 主控台確認 Target Group 的目標狀態為 **healthy**，再用瀏覽器開 `https://cve.iisi-dapd.com`。若 Target 是 unhealthy，見 §6。

### 1.9 初始化設定

以 `cveadmin` 登入（密碼為 `CVEADMIN_PASSWORD`；未設定則為預設密碼 `cveadmin`，請登入後立即變更）後，到「系統管理」設定 NVD API Key、SMTP、Webhook，並於「組織與使用者管理」建立部門與使用者、開通登入帳號。Cookie 的 `Secure` 旗標依 ALB 傳入的 `X-Forwarded-Proto=https` 自動設定。若忘記 cveadmin 密碼：在伺服器執行 `scripts/reset-cveadmin.sh`，或暫設 `CVEADMIN_RESET_PASSWORD` 後重啟後端。注意：上線後所有 `/api/*`（除 `/api/health`）都需登入，直接呼叫 API 的外部腳本會收到 401。如要沿用舊資料，請見 [§3 還原](#3-備份與還原)。

### 1.10 收尾

- 驗證完成後，再把 DNS（`cve.iisi-dapd.com`）指到 ALB。
- 若有舊主機，最後再關閉舊主機的入口規則（參見 [§5](#5-移除舊環境)）。

---

## 2. 日常維運

| 項目 | 指令 |
| --- | --- |
| 更新程式 | `git pull && docker compose up -d --build` |
| 查看狀態 | `docker compose ps` |
| 查看日誌 | `docker compose logs -f backend`（或 `frontend`、`postgres`） |
| 重啟 | `docker compose restart` |
| 停止（保留資料） | `docker compose down` |

- 容器設定為 `restart: always`，Docker 已設為開機啟動，所以 EC2 重開機後會自動恢復服務。
- 更新前建議先備份。

---

## 3. 備份與還原

```bash
# 備份
docker exec sentinel-cve-db pg_dump -U sentinel sentinel_cve | gzip > backup-$(date +%F).sql.gz

# 還原到空資料庫
gunzip -c backup-xxxx.sql.gz | docker exec -i sentinel-cve-db psql -U sentinel -d sentinel_cve
```
請把備份檔複製到伺服器以外的地方（例如 `scp` 到本機或 S3）。使用 `docker-compose.prod.yml` 時可改用 `scripts/prod-backup.sh ./backups`。

---

## 4. HTTPS 與憑證（由 ALB 處理）

憑證在 AWS ACM，綁在 ALB 的 HTTPS Listener（443）上；憑證續期由 ACM 自動處理。主機與 Docker 這一側**不需要任何憑證操作**。常見的 ALB 設定：
- Listener 443 (HTTPS) → 轉發到 Target Group（HTTP 80）。
- 可另設 Listener 80 (HTTP) → 轉址到 443，讓使用者輸入 `http://` 也會導到 https。
- Nginx 會把 ALB 帶來的 `X-Forwarded-Proto`、`X-Forwarded-For` 轉給後端，`APP_URL` 請維持 `https://cve.iisi-dapd.com`。

---

## 5. 移除舊環境

在**舊主機**的專案目錄執行（**先備份**，見 §3）：

```bash
# 只停止並移除容器（保留資料）
docker compose down

# 連資料庫資料一起刪除（無法復原）
docker compose down -v

# 使用 prod compose 部署的情況
docker compose --env-file .env.production -f docker-compose.prod.yml down -v

# 移除本專案的映像
docker image rm sentinel-cve-backend sentinel-cve-frontend
```

> **注意：** `docker image prune -af` 與 `docker builder prune -af` 會清除主機上**所有**未使用的映像與建置快取，不只本專案。若主機還有其他專案，請只用 `docker image rm` 移除本專案映像。

清除後確認：
```bash
docker ps -a
docker volume ls
docker images
```
最後：
- 刪除專案資料夾，其中的 `.env` / `.env.production` 含資料庫密碼與 API Key，記得一併處理。
- 關閉舊主機防火牆或安全群組的 80、443、8080 等入口。
- 建議先在 EC2 部署並驗證完成，再移除舊環境，有問題時才能回退。

---

## 6. 常見問題

| 狀況 | 處理 |
| --- | --- |
| 瀏覽器連不上 `https://cve.iisi-dapd.com` | 先看 ALB Target Group 狀態；再檢查 ALB 安全群組是否開 443、EC2 安全群組是否允許來自 ALB 的 80；在 EC2 上執行 `curl -I http://localhost/health` 區分是網路還是服務問題 |
| Target Group 顯示 unhealthy | 確認健康檢查設定為 HTTP、路徑 `/health`、成功碼 200；`curl -I http://localhost/health` 要回 200；確認 80 埠是本專案的 frontend 容器在監聽（`docker ps`，或 `sudo ss -ltnp` 查看 `:80`） |
| 網頁出現 502 / 503 | 前端容器正常但後端未就緒：`docker compose ps`、`docker compose logs backend` |
| 前端容器啟動失敗，提示 port is already allocated | 80 埠被其他容器占用（例如舊的 Nginx 測試容器），先 `docker stop` 它 |
| `git clone` 說目的地已存在 | 改用 `git pull`，或換資料夾名稱 |
| build 失敗 / 記憶體不足 | 使用 4GB 以上的機器，或加 swap |
| 80 被占用且無法釋放 | 在 `.env` 設定 `HTTP_PORT`（如 8081），並把 ALB Target Group 的埠改成相同值 |
| 規格評估 | 最小 1 核 / 2GB / 20GB（不建議在伺服器上 build）；建議 2 核 / 4GB / 40GB |

壓力測試方式請見 [README.md](README.md) §6。
