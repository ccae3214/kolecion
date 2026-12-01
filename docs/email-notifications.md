# Email 通知與郵件伺服器設定

「有 email、沒綁 LINE」的會員（例如用 Google 登入的會員）用 email 收通知；有綁 LINE 的會員維持原本的 LINE／網頁推播，不會重複寄。

會寄 email 的通知：

- 文件審核結果、案件階段里程碑
- 帳號停用／啟用、申請未通過、會員申請核准、第一次登入歡迎
- 體檢／核准函到期提醒
- 新會員申請（寄給沒綁 LINE 的系統管理員，以及 `ADMIN_EMAILS`／`HR_ADMIN_EMAILS` 的信箱）
- 未接來電（網頁推播沒送到時；同一人 10 分鐘最多一封）
- 行程提醒：今天要體檢、PDOS 講習、OWWA 開課、訓練班開課或考試（台北時間 7:00 後寄，每項只寄一次）

聊天訊息不寄 email。信件語言：沒有 LINE 語言設定的會員，工作者收英文，其他人收中文。

寄信方式有三種，擇一即可：

| 方式 | 適合 | 寄件人 | 收信信箱 |
|---|---|---|---|
| [A. Resend](#a-resend) | 只要寄通知信，設定最簡單 | `noreply@kolecion.cc` | 沒有 |
| [B. Gmail／Google Workspace SMTP](#b-gmailgoogle-workspace-smtp) | 已經有 Google 帳號或 Workspace | 那個 Google 信箱 | 有（Gmail／Workspace） |
| [C. 自架郵件伺服器](#c-自架郵件伺服器mailcow) | 要完全自己管理公司信箱 | `noreply@kolecion.cc` 等 | 有（自己的伺服器） |

**沒有設定寄信方式時不寄信，網站其他功能照常。**

---

## 共用設定（`.env`）

```
# 寄件人
MAIL_FROM=Kolecion <noreply@kolecion.cc>
# 選填：收件人按「回覆」時寄到哪個信箱
MAIL_REPLY_TO=
# auto（預設：有 RESEND_API_KEY 用 Resend，否則有 SMTP_HOST 用 SMTP）／resend／smtp／
# log（不真的寄，只在 log 記一行收件人與主旨）／off（關閉）
MAIL_TRANSPORT=auto
# 未接來電信：fallback（預設）／off
HR_CALL_EMAIL_NOTIFY=fallback
# 行程提醒：email（預設，只寄給沒綁 LINE 的會員）／all（綁 LINE 的也用 LINE 提醒）／off
HR_SCHEDULE_REMINDERS=email
```

改完 `.env` 後讓容器重新讀設定，並寄一封測試信：

```powershell
docker-compose up -d app
```

```powershell
docker-compose exec app node scripts/send-test-email.mjs 你的信箱 zh
```

成功會印出 `"status":"sent"`，收件匣會收到「🔔 Kolecion 通知信測試」。最後的 `zh` 可換成 `en`、`tl`。

DNS 還沒設定好、想先測流程：設 `MAIL_TRANSPORT=log`，信不會寄出，只在 log 留紀錄：

```powershell
docker-compose logs app | Select-String hr_mail_log
```

---

## A. Resend

1. 到 <https://resend.com> 註冊（免費方案每天 100 封、每月 3,000 封、1 個網域）。
2. **Domains → Add Domain**，輸入 `kolecion.cc`，Region 建議選 **Tokyo（ap-northeast-1）**。
3. 在 Cloudflare → kolecion.cc → **DNS → Records** 加入 Resend 給的記錄（值以 Resend 畫面為準），Proxy 狀態一律 **DNS only**：

   | 類型 | 名稱 | 內容 |
   |---|---|---|
   | MX | `send` | `feedback-smtp.ap-northeast-1.amazonses.com`（優先順序 10） |
   | TXT | `send` | `v=spf1 include:amazonses.com ~all` |
   | TXT | `resend._domainkey` | Resend 給的 DKIM 金鑰 |
   | TXT | `_dmarc`（建議） | `v=DMARC1; p=none;` |

   這些記錄在 `send` 子網域，不影響網站，也不和 C 方案的記錄衝突。
4. 回 Resend 按 **Verify**，等狀態變成 **Verified**。
5. **API Keys → Create API Key**：Permission 選 **Sending access**、Domain 選 `kolecion.cc`。金鑰只顯示一次。
6. `.env`：

   ```
   MAIL_FROM=Kolecion <noreply@kolecion.cc>
   RESEND_API_KEY=re_你的金鑰
   ```

測試信回傳 `email_http_403`／`email_http_422`：通常是網域還沒驗證，或 `MAIL_FROM` 的網域和驗證的不一致。

---

## B. Gmail／Google Workspace SMTP

1. 那個 Google 帳號要先開啟**兩步驟驗證**。
2. 到 Google 帳戶的「**應用程式密碼**」產生一組 16 碼密碼（不是平常登入的密碼）。
3. `.env`：

   ```
   MAIL_TRANSPORT=smtp
   MAIL_FROM=Kolecion <你的帳號@gmail.com>
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=你的帳號@gmail.com
   SMTP_PASS=16碼應用程式密碼
   ```

注意：

- `MAIL_FROM` 要是登入的帳號，或在 Gmail 設定好的別名，否則寄件人會被改掉。
- Gmail 每天約 500 封、Workspace 約 2,000 封。
- 測試信回傳 `smtp_auth_failed`：帳號或應用程式密碼錯誤。

---

## C. 自架郵件伺服器（mailcow）

### 為什麼不架在網站這台電腦

- 網站主機的對外 IP 是中華電信的**動態 IP**（反向 DNS 是 `….dynamic-ip.hinet.net`），不能自己設反向 DNS。Gmail、Outlook 很可能退信或丟進垃圾信。
- 郵件不經過 Cloudflare 代理，會暴露網站主機的真實 IP。
- 網站主機是 Windows 加 Docker Desktop，mailcow 官方不支援這種環境。

所以建議**另外租一台 VPS** 架 mailcow。

### 1. 租 VPS

- 系統：Ubuntu 24.04。
- 記憶體：mailcow 官方建議 6 GB 以上（含 webmail 與防毒）。想省錢可改用較輕的 docker-mailserver（約 2 GB，但沒有網頁管理介面）。
- 選購前確認：
  1. **固定 IP**
  2. **可以自己設定反向 DNS（PTR）**
  3. **25 port 能對外寄信**（很多業者預設封鎖，要開工單申請；有些完全不開放）

### 2. 設定反向 DNS

在 VPS 業者後台，把 VPS 的 IP 反向 DNS 設成 `mail.kolecion.cc`。

### 3. 安裝 mailcow

SSH 登入 VPS：

```bash
apt update && apt install -y git curl
curl -sSL https://get.docker.com/ | CHANNEL=stable sh
cd /opt && git clone https://github.com/mailcow/mailcow-dockerized
cd mailcow-dockerized
./generate_config.sh        # 主機名稱輸入 mail.kolecion.cc，時區選 Asia/Taipei
docker compose pull && docker compose up -d
```

防火牆開放：

- **25**：收信、伺服器之間寄信
- **465、587**：程式與郵件軟體寄信
- **993**：IMAP 收信
- **80、443**：網頁管理介面與自動申請 TLS 憑證

### 4. Cloudflare DNS 記錄

全部設成 **DNS only（灰色雲朵）**：

| 類型 | 名稱 | 內容 |
|---|---|---|
| A | `mail` | VPS 的 IP |
| MX | `@`（kolecion.cc） | `mail.kolecion.cc`，優先順序 10 |
| CNAME | `autodiscover`、`autoconfig` | `mail.kolecion.cc` |
| TXT | `@`（kolecion.cc） | `v=spf1 mx -all` |
| TXT | `dkim._domainkey` | 第 5 步在 mailcow 產生後貼上 |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:postmaster@kolecion.cc` |

DMARC 先用 `p=none` 觀察一兩週，確認寄信正常再改成 `p=quarantine`。

### 5. mailcow 後台

1. 開 `https://mail.kolecion.cc/admin` 登入。預設帳密是 `admin`／`moohoo`（以安裝當下的官方文件為準），**登入後立刻改密碼並開啟兩步驟驗證**。
2. **Configuration → Mail setup → Domains**：新增 `kolecion.cc`。
3. **Configuration → ARC/DKIM keys**：替 kolecion.cc 產生 2048 位元金鑰，貼到 DNS 的 `dkim._domainkey`。
4. **Mailboxes**：建立 `noreply@kolecion.cc`（網站寄通知用）、`info@kolecion.cc`（對外聯絡）、員工信箱。
5. 員工可用 webmail（`https://mail.kolecion.cc/SOGo`），或 Outlook、手機郵件 App（IMAP 993、SMTP 587）。

### 6. 讓網站用這台伺服器寄通知

網站主機的 `.env`：

```
MAIL_TRANSPORT=smtp
MAIL_FROM=Kolecion <noreply@kolecion.cc>
SMTP_HOST=mail.kolecion.cc
SMTP_PORT=587
SMTP_USER=noreply@kolecion.cc
SMTP_PASS=noreply 信箱的密碼
```

然後照[共用設定](#共用設定env)重新讀設定並寄測試信。

### 7. 確認信不會進垃圾信

- Gmail 打開測試信 →「⋮」→「顯示原始郵件」：SPF、DKIM、DMARC 都要是 **PASS**。
- 用 mail-tester.com 評分，最好 9 分以上。
- 可登錄 Google Postmaster Tools 長期觀察寄到 Gmail 的信譽。
- 新 IP 要慢慢建立信譽，剛開始寄量不要太大。

### 8. 持續維護

- **備份**：用 mailcow 內建的備份腳本，每天備份到另一個地方。
- **更新**：每月在 mailcow 資料夾執行 `./update.sh`。
- **黑名單**：定期用 MXToolbox 等工具檢查 IP 有沒有被列入黑名單。
- **不要停機**：伺服器停機時寄來的信會延遲，停太久會被退信。

維護負擔太重時的替代方案：收信用 Cloudflare Email Routing（免費轉寄到 Gmail），寄信用 A 或 B 方案，只要改 `.env`。

---

## SMTP 設定參考

| 變數 | 說明 |
|---|---|
| `SMTP_HOST` | SMTP 主機 |
| `SMTP_PORT` | 587（預設，連上後升級成 TLS）或 465（一開始就用 TLS） |
| `SMTP_USER`／`SMTP_PASS` | 登入帳密；不需要登入的轉寄主機可留空 |
| `SMTP_SECURE` | 選填 `true`／`false`，預設依 port 判斷（465 = true） |
| `SMTP_REQUIRE_TLS` | 預設一定要 TLS；只有同一台主機或內部網路、沒有 TLS 的轉寄主機才設 `false` |

測試信常見錯誤碼：

| 錯誤碼 | 意思 |
|---|---|
| `email_not_configured` | 寄信方式沒設定（缺 `MAIL_FROM`，或缺 `RESEND_API_KEY`／`SMTP_HOST`） |
| `email_http_4xx`／`email_http_5xx` | Resend 拒絕或暫時錯誤 |
| `smtp_auth_failed` | SMTP 帳密錯誤 |
| `smtp_4xx` | SMTP 暫時性錯誤，系統會重試 |
| `smtp_5xx` | SMTP 拒收（常見原因：寄件人不被允許、被判定為垃圾信） |
| `email_transport_error` | 連不上主機（主機名稱、port、防火牆或 25／587 被封鎖） |
