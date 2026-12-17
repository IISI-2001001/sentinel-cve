# SentinelCVE 部署指南

本文件說明如何把 SentinelCVE 部署到正式環境（以 AWS EC2 為例），並提供備份、更新、移除舊環境與常見問題的處理方式。

部署方式有兩種：

| 方式 | 說明 | 使用的檔案 |
| --- | --- | --- |
| **方案 B：在伺服器上 build**（本文件重點） | 伺服器直接 `git clone` 後 build，不需要 Registry | `docker-compose.yml` |
| Registry 流程 | 在建置機 build 並推到私有 Registry，正式區只 pull | `docker-compose.prod.yml`（詳見 [README.md](README.md) §6） |

> 前端由 Nginx 對外提供 **HTTPS（443）**，80 會自動轉址到 443；PostgreSQL 與後端預設只在 Docker 內部網路使用。

---

## 1. 在 AWS EC2 部署（方案 B）

### 1.1 建立 EC2

- 規格：`t3.medium`（2 核 / 4GB RAM），EBS 20GB 以上，**Ubuntu 22.04 / 24.04 LTS**（亦可用 Amazon Linux 2023，安裝指令見 §1.2）。
  - 在伺服器上 build 前後端很吃記憶體，**至少 4GB**；若只有 2GB，請先加 swap。
- 綁定 **Elastic IP**，否則 EC2 重啟後公開 IP 會改變，憑證與網址會失效。
- 安全群組（Security Group）：

| 埠 | 來源 | 用途 |
| --- | --- | --- |
| 22 | 只限你的 IP | SSH |
| 80 | 0.0.0.0/0 | HTTP（自動轉址到 HTTPS） |
| 443 | 0.0.0.0/0 | HTTPS |

**不要開放 5432（資料庫）與 5173（後端）。**

### 1.2 安裝 Docker 並設為開機啟動

#### Ubuntu 22.04 / 24.04（EC2 建議）

EC2 的 Ubuntu 預設使用者是 `ubuntu`，登入方式：`ssh -i <key.pem> ubuntu@<Elastic IP>`。

```bash
# 1. 更新套件並安裝前置工具
sudo apt-get update
sudo apt-get install -y ca-certificates curl git openssl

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
- **不要**使用 Ubuntu 內建的 `docker.io` 套件，版本較舊且可能沒有 `docker compose`（v2）；請用上面的 Docker 官方來源。
- Ubuntu 預設防火牆 `ufw` 通常是停用的，網路存取以 EC2 安全群組為準；若你有啟用 `ufw`，請放行 `22`、`80`、`443`：`sudo ufw allow 22,80,443/tcp`。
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

```bash
git clone https://github.com/IISI-2001001/sentinel-cve.git
cd sentinel-cve
```
若出現「目的地路徑已存在」，改用 `cd sentinel-cve && git pull`，或換一個資料夾名稱。

### 1.4 設定環境變數

```bash
cp .env.example .env
nano .env
```
至少設定：

| 變數 | 說明 |
| --- | --- |
| `POSTGRES_PASSWORD` | 資料庫強密碼。`docker-compose.yml` 沒有「必填」保護，不改就會使用預設 `sentinel` |
| `APP_URL` | `https://<Elastic IP 或網域>`（若 `HTTPS_PORT` 不是 443，請加上埠號） |
| `NVD_API_KEY` | 選填，可提高 NVD API 速率上限 |
| `HTTP_PORT` / `HTTPS_PORT` | 選填，預設 80 / 443；埠被占用時才需要改 |

### 1.5 產生 HTTPS 憑證

```bash
scripts/gen-selfsigned.sh <Elastic IP 或網域> [其他 IP/網域 ...]
```
- 會在 `./certs/` 產生 `server.crt` 與 `server.key`（有效 365 天，已被 `.gitignore` 排除）。
- 腳本沒有執行權限時，改用 `bash scripts/gen-selfsigned.sh ...`。
- **憑證不存在時前端容器會啟動失敗。**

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

```bash
docker compose up -d --build
docker compose ps          # 三個容器（db、backend、frontend）都應為 healthy
```
第一次 build 需要數分鐘。資料表會在後端首次啟動時自動建立，資料庫初始為空。

若 build 因記憶體不足失敗，先加 2GB swap 再重試（指令見 §1.2 的「加 swap」）。

### 1.8 驗證

```bash
curl -kI https://localhost/              # 預期 200
curl -k  https://localhost/api/health    # 預期 {"status":"ok"} 之類的 200 回應
curl -I  http://localhost/               # 預期 301 轉址到 https
```
接著用瀏覽器開 `https://<Elastic IP 或網域>`。自簽憑證會顯示警告，選擇「繼續前往」即可。

### 1.9 初始化設定

登入後到系統 UI 設定 NVD API Key、SMTP、Webhook、部門與專案經理清單等；這些不會預先寫入。如要沿用舊資料，請見 [§3 還原](#3-備份與還原)。

### 1.10 收尾

- 驗證完成後，再把 DNS 指到 Elastic IP。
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

## 4. 更換為正式憑證

要避免瀏覽器警告，可改用內部 CA 或公開憑證：把含中繼憑證鏈的 `server.crt` 與 `server.key` 覆蓋到 `./certs/`，再執行：
```bash
docker compose restart frontend
```
自簽憑證到期（預設 365 天）前，請重新執行 `FORCE=1 scripts/gen-selfsigned.sh <IP或網域>` 並重啟前端。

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
| 瀏覽器連不上 | 檢查安全群組是否開 443；在伺服器上執行 `curl -k https://<Elastic IP>/api/health` 區分是網路還是服務問題 |
| 前端容器一直重啟 | 通常是 `./certs/server.crt` 或 `server.key` 不存在；查看 `docker compose logs frontend` |
| `git clone` 說目的地已存在 | 改用 `git pull`，或換資料夾名稱 |
| build 失敗 / 記憶體不足 | 使用 4GB 以上的機器，或加 swap |
| 80 或 443 被占用 | 在 `.env` 設定 `HTTP_PORT`、`HTTPS_PORT`，並把 `APP_URL` 加上埠號 |
| 想免瀏覽器警告 | 參見 §4 |
| 規格評估 | 最小 1 核 / 2GB / 20GB（不建議在伺服器上 build）；建議 2 核 / 4GB / 40GB |

壓力測試方式請見 [README.md](README.md) §6。
