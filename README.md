# 克雷迅人力仲介管理系統

審查修復項與運維注意：[備份與還原](docs/BACKUP.md)、[現行資料來源](docs/DATABASE_SCHEMA.md)；另案交接：[4、5、7](docs/REVIEW_HANDOFF_4_5_7.md)。


聊天室通知改為直接點「通知」開關；手機提示燈與操作步驟見[聊天室通知設定](docs/call-notifications.md)。本輪本機驗證看[驗證報告](docs/VERIFICATION_REPORT.md#本輪聊天室通知與訊息切換)。

沒綁 LINE 的會員（例如 Google 登入）改用 email 收通知；Resend、Gmail／Workspace SMTP 與自架郵件伺服器（mailcow）的設定步驟見[Email 通知與郵件伺服器設定](docs/email-notifications.md)。

本輪修復複驗：37 通過／0 失敗／3 受阻，尚待真人與實機驗收。見[報告](docs/HR_ACCEPTANCE_REPORT.md)。逐筆證據：`docs/review/hr-acceptance-recheck.json`。


舊 DEMO／NOTE 資料已移至獨立資料庫；連線方式與備份位置見 [DEMO_NOTE_DATABASE](docs/DEMO_NOTE_DATABASE.md)。

資料庫結構、檔案加密儲存、操作紀錄的改前／改後資料與封存的舊表，見 [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md)；會改資料表的 PR 合併前請先備份（[BACKUP](docs/BACKUP.md)）。

## 本輪：會員／仲介後台完整驗收（不含推播）

本輪測試與發現：[HR_ACCEPTANCE_REPORT](docs/HR_ACCEPTANCE_REPORT.md)；逐筆案例：[閱讀版](docs/HR_ACCEPTANCE_CASES.md)／[可填寫 CSV](docs/HR_ACCEPTANCE_CASES.csv)。已建立真實登入、Chromium、授權 HTTP 與全新 PostgreSQL 隔離驗收站，不再只交付靜態案例。發現實際流程缺陷，**驗收未通過，不能作為上線放行依據**。完整數字、重跑及未驗限制以本輪報告為準；下方各輪「現行」為歷史候選紀錄。


## 現行工作：雇主手機初選卡片（PR 驗證候選）

使用者測試入口與逐步操作：[EMPLOYER_SHORTLIST_TESTING](docs/EMPLOYER_SHORTLIST_TESTING.md)。以下歷史狀態不取代本輪驗證。

分支 `feature/employer-swipe-shortlist`，已授權測試後 push／開 PR，不合併或部署。採 A：滑動只做初選，最後確認才沿用既有選工 API；不新增 DB／權限。已整合 main `03eaa2d`，Node 20 HR 540／Chromium 元件 52 項通過，另對實際 UI 試用伺服器做 13 項 HTTP／瀏覽器檢查通過；均無失敗，Docker build 成功（既有 lint／型別跳過）。目前可用 http://localhost:8091/，僅虛構資料、不連 DB／LINE；不需帳密。完整登入／DB E2E 尚未驗，遠端 CI 以精確 PR head 為準。

本輪設計、重跑與限制：[EMPLOYER_SHORTLIST_REVIEW.md](docs/EMPLOYER_SHORTLIST_REVIEW.md)。操作紀錄 PR #62 已由上游合併；以下舊候選與容器運作說明均屬歷史，不能當作完整 HR 站與 DB 已啟動；目前僅 UI 試用頁可用。


## 現行候選：仲介／訓練中心紀錄整合

基底 main `02b4a48`，分支 `fix/unified-organization-audit`。採 A（訓練中心帳號就是該中心管理者），管理員「操作紀錄」新增仲介／訓練中心查閱、搜尋與分頁；保留機構端原有隔離，補既有訓練中心紀錄的啟動遷移登記。Node 20 完整回歸 459 通過，專項 27 通過，受控 Chromium 元件檢查 20 通過，均 0 失敗／跳過；Docker build 成功（lint／型別原設定跳過）。未啟動 app／DB、未執行正式遷移或部署，真實登入／DB E2E 尚未驗；本輪只開 PR，不合併。

本輪可重跑指令、限制及人工流程：[AUDIT_LOG_REVIEW.md](docs/AUDIT_LOG_REVIEW.md)。下方舊候選、已運作容器與 PR #22 狀態均為歷史，不代表這輪網站已啟動或正式放行。PR #62 首輪 CI 因 runner 缺 ffprobe，HR 458 通過／1 失敗、未執行雲端 build；記帳 Bot job 通過。已補 CI 安裝 ffmpeg／Python／unzip，不刪減測試；更新後 CI 以精確 PR head 為準。


最新本機候選（2026-11-13）：`feature/hr-member-request-notifications` 已整合 main `52b0d7c` 並解決 PR #22 衝突，完成會員送審站內通知、可靠 LINE 入列／重試與可重跑會員流程。Node 20：110 通過；真實 PostgreSQL＋受控傳輸：13 通過；桌機／390px Chromium：16 通過，均無失敗／跳過。本機容器已重建並運作，入口 http://localhost:8088/hr/login 。審查與限制：[MEMBER_NOTIFICATION_REVIEW](docs/MEMBER_NOTIFICATION_REVIEW.md)；唯一操作入口：[LOCAL_REVIEW](docs/LOCAL_REVIEW.md)。

本輪 schema／fixture 僅在明確授權的隔離 DB 套用，先備份並實際驗證還原；未發真實 LINE、未改 secrets；已授權更新 Draft PR [#22](https://github.com/ccae3214/kolecion/pull/22)，不合併 main／部署。CI 與可合併性以精確 PR head 讀回為準。`npm audit --omit=dev` 回報 15 項警告（含 critical），未修復、不列通過；lint／型別仍跳過。新 E2E 只代表會員閉環，不是全站驗收。本次另先備份／實際還原後套用 main 的 onboarding_seen 欄位；測試保留新版首頁與首次導覽。下方 11/11 內容與舊 Python 驗證命令為歷史，只有本輪 LOCAL_REVIEW 的指令是現行操作入口。

最新進度（2026-11-11）：已查證 #17 是 main → wei，squash 後 tree 與當時 main 相同，未發現該同步造成退版。之後均從最新 main 建 feature/fix branch，PR 回 main，不直接寫 main。本輪基底 `3772bcf`，修正工人／雇主與會員資料一致性及已批准的保留管理者 Email 防護；Node 85、既有 Chromium 26／撤回 15／新整合 20 通過，無失敗。本機 app 已恢復 http://localhost:8088/hr/login；未合併 main、未部署。本次合作人入口：[LINKED_RECORD_REVIEW](docs/LINKED_RECORD_REVIEW.md)。

以下 PR #12 為歷史快照，已合併，不代表目前分支或新版測試狀態。

歷史 PR #12：https://github.com/ccae3214/kolecion/pull/12 。已在 feature 分支整合 main `e0e5a71` 並解決五個內容衝突；先備份／實際還原查核，再執行已批准的隔離 DB 遷移。Node 55 項、Chromium 既有回歸 26 項＋撤回專項 15 項通過，Docker build 成功。只更新 PR，不合併 main、不部署；最新 CI 以 PR checks 為準。main 已恢復 CI／Deploy workflows，合併可能自動部署。

合作人審查入口：[docs/REVIEW_REPORT.md](docs/REVIEW_REPORT.md)，包含推薦撤回規則、資料／鎖定設計、實測矩陣與未驗風險。推薦錯誤時使用「撤回推薦」，不刪除工作者本人。

## 本機接手驗收入口（B 三流程與推薦撤回）

目前以 feature 分支整合 main，使用獨立測試站，並完成 B：仲介關係目錄、角色化工作起點、需求與配對五階段、新會員申請／待審指引。網站已在本機重建，仍不連真實 LINE／Google。
使用 Windows 瀏覽器開啟 <http://localhost:8088/hr/login>；帳號、密碼讀取方式、WSL 操作、環境變數與實際驗證結果只看 [docs/LOCAL_REVIEW.md](docs/LOCAL_REVIEW.md)。
本輪工作紀錄見 [docs/TASK_LOG.md](docs/TASK_LOG.md)，完整實測見 [docs/VERIFICATION_REPORT.md](docs/VERIFICATION_REPORT.md)，唯一計畫主檔為 [docs/ROADMAP.md](docs/ROADMAP.md)，檔案地圖見 [docs/PROJECT_MAP.md](docs/PROJECT_MAP.md)。

此站只含虛構資料，未連真實 LINE／Google。本次已授權開 PR，尚不合併或部署；2026-11-10 main 整合後重新驗證 Node 55 項、Chromium 既有回歸 26 項＋撤回專項 15 項通過，GitHub CI 狀態另以 PR 為準。下方原有部署／TLS／Fly.io 說明不作本輪本機啟動依據；設定差異與未驗項目見 LOCAL_REVIEW。

## 克雷迅人力管理

`/`（首頁，亦可由 `/hr` 進入）是克雷迅人力仲介管理系統；DEMO 商店與展示、NOTE 筆記模組已移除，資料儲存在 Docker PostgreSQL，不載入範例案件。可管理雇主／客戶、工作者、承辦人、案件、文件上傳與審核、體檢訓練進度及工作待辦。必要文件屬於工作者、不屬於案件：工作者一建立就會有 22 項文件清單（含上傳、審核、補件紀錄），之後不論配到哪個雇主、有幾個案件都共用同一份，不必重傳。其中「新護照」與「PSA出生證明（附收據）」是前置文件，兩者核准後才能安排體檢及訓練；其餘文件（含體檢 Medical）與體檢、訓練同步追蹤。7 項條件式文件（PSA 結婚證明、子女 PSA 出生證明、CENOMAR、ARC、Health Card、DMW Info Sheet、出生逾 10 年補登證明）會依工作者履歷（婚姻狀況、子女人數、海外／台灣工作經歷）自動判斷是否適用；履歷資訊不足或無法推導的（如補登證明）預設不適用，由仲介覆核。仲介手動調整過的適用狀態不會被自動覆寫，履歷更新時只會重新套用尚未收件、且未經手動調整的文件。案件只會依職類多出「必備證照」（例如家庭看護、機構看護工需要 Caregiving NC2），工作者還沒有證照時，用「未開始→訓練中→考照中→已取得」追蹤取證進度，證照取得前案件不會進入完成階段。

## Docker Deploy Verify

Run the full containerized verification flow:

```powershell
npm run docker:verify
```

The script will:

1. Build the Docker images
2. Recreate the containers
3. Verify the homepage responds with `200`
4. Verify `/api/hr/admin-audit` responds with `401` when unauthenticated
5. Print recent app logs

Environment variables used by Docker verification:

- `NEXTAUTH_URL`
- `APP_ORIGIN`
- `NEXTAUTH_SECRET`
- `ADMIN_EMAILS`
- `HR_ADMIN_EMAILS` (optional; comma-separated Google/Gmail accounts granted HR administrator access)
- `HR_ADMIN_LINE_USER_IDS` (root HR administrators allowed to manage system administrator accounts)
- `OIDC_CLIENT_ID`
- `OIDC_CLIENT_SECRET`
- `OIDC_ISSUER`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`
- `POSTGRES_DB`
- `DATABASE_URL`

`POSTGRES_PASSWORD` has no default: `docker compose` refuses to start without it, and the app refuses to start without `DATABASE_URL` (there is no built-in connection string). `APP_ORIGIN` / `NEXTAUTH_URL` must be the public origin users type in the browser (for example `https://your-domain`), because the same-origin check for HR writes only trusts those two values and the request URL, never `X-Forwarded-Host`.

If they are not already set, the script falls back to safe local verification defaults.

To grant HR system administrator access by Google/Gmail login, set `HR_ADMIN_EMAILS` to a comma-separated list of email addresses. Existing `ADMIN_EMAILS` remains supported. `HR_ADMIN_LINE_USER_IDS` is the root administrator allowlist: only these LINE users can create, read, update, or delete other system administrator accounts. Add at least one trusted LINE User ID there before granting the system administrator member type; ordinary HR administrators cannot promote accounts to that type.

## Secure environment configuration

This project uses an `.env` file for sensitive values so they are not hard-coded in `docker-compose.yml`.

- Keep `.env` out of version control.
- `.gitignore` already excludes `.env` and `.env.*`.
- Use `.env.example` as a template for production values.

## Google sign-in setup

The HR login and registration page already supports Google through NextAuth. Google sign-in is enabled when both `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` are set. Configure a Google OAuth 2.0 web client with this authorized redirect URI:

```text
https://<your-public-domain>/api/auth/callback/google
```

For local development, use the exact origin configured by `NEXTAUTH_URL`, for example `http://localhost:3000/api/auth/callback/google`. Add the matching origin to the OAuth client's authorized JavaScript origins if Google Cloud requests one. The redirect URI must match the app's public URL exactly, including scheme, host, port, and path.

Set the values in the ignored local `.env` file (or the equivalent secret settings in your hosting provider):

```env
NEXTAUTH_URL=https://<your-public-domain>
NEXTAUTH_SECRET=<a-long-random-secret>
OIDC_CLIENT_ID=<google-oauth-client-id>
OIDC_CLIENT_SECRET=<google-oauth-client-secret>
OIDC_ISSUER=https://accounts.google.com
```

Keep the client secret and `NEXTAUTH_SECRET` private. Restart the app after changing them (`docker compose up -d --build app` for Docker). When configured, the Google button appears on `/hr/login` and `/hr/login?register=1`; successful sign-in returns to `/`.

## HTTPS and TLS with Let's Encrypt

The docker-compose stack includes automatic certificate management via **Certbot**.

### Automated HTTPS Setup

1. **Configure environment variables** in `.env`:
   ```env
   LETSENCRYPT_EMAIL=your_email@example.com
   LETSENCRYPT_DOMAIN=yourdomain.com
   ```

2. **Run the initialization script** (one-time setup):
   ```powershell
   # Windows PowerShell
   .\scripts\init-certbot.ps1
   
   # Or specify domain/email as parameters
   .\scripts\init-certbot.ps1 -Domain yourdomain.com -Email you@example.com
   ```
   
   Or for Linux/macOS:
   ```bash
   bash ./scripts/init-certbot.sh
   ```

3. **Start the full stack**:
   ```powershell
   docker-compose up -d
   ```

### How It Works

- **Nginx** listens on ports 80 and 443; redirects HTTP → HTTPS
- **Certbot service** runs continuously and:
  - Automatically renews expiring certificates daily
  - Uses webroot validation (no downtime during renewal)
  - Stores certificates in Docker volume `letsencrypt`
- **ACME challenges** handled via `/.well-known/acme-challenge/` routing

### Certificate Locations

- **Inside containers**: `/etc/letsencrypt/live/{domain}/`
- **On host**: `./certs/live/{domain}/`

### Troubleshooting

Check Certbot logs:
```powershell
docker-compose logs certbot
```

Manually renew certificates:
```powershell
docker-compose run --rm certbot renew
```


## Fly.io Deploy

This project includes a starter [fly.toml](fly.toml) for a single-machine Fly.io deployment with a persistent volume for SQLite.

Before first deploy:

1. Install and log in to `flyctl`
2. Change the `app` name in `fly.toml`
3. Update `APP_ORIGIN` and `NEXTAUTH_URL` in `fly.toml`
4. Create a volume in your target region:

```powershell
fly volumes create data --region hkg --size 5
```

5. Set secrets:

```powershell
fly secrets set NEXTAUTH_SECRET=your-long-random-secret ADMIN_EMAILS=you@example.com OIDC_CLIENT_ID=... OIDC_CLIENT_SECRET=... OIDC_ISSUER=https://accounts.google.com
```

6. Deploy:

```powershell
fly deploy
```

Fly volume and configuration references:

- [Fly app configuration docs](https://fly.io/docs/reference/configuration/)
- [Fly volumes docs](https://fly.io/docs/volumes/volume-manage/)
- [Fly SQLite guidance](https://fly.io/docs/js/prisma/sqlite/)

## LINE Messaging API 人力會員查詢

- Webhook URL：`https://kolecion.cc/api/line/webhook`，在 LINE Developers 的 Messaging API channel 啟用 Use webhook 並執行 Verify。
- `.env` 需設定 `LINE_MESSAGING_CHANNEL_SECRET` 與 `LINE_MESSAGING_CHANNEL_ACCESS_TOKEN`；這兩項來自 Messaging API channel，和 LINE Login channel 的 Client ID／Secret 不同。
- LINE 官方帳號只能設定一個 Webhook URL；將入口改為本系統後，無法辨識為人力會員問題的訊息會轉送至 `LINE_LEGACY_WEBHOOK_URL`（舊 Vercel Bot）處理，避免舊 Bot 流程中斷。
- Messaging API channel 與 LINE Login channel 必須位於同一個 LINE Provider，否則兩者的 LINE User ID 不同，無法對應 `hr_members.line_user_id`。
- Bot 支援「說明」、「我的案件／案件進度」、「文件／護照／PSA」、「體檢與訓練」、「待辦事項」等查詢；依會員角色限制查詢 PostgreSQL 資料，只支援官方帳號一對一聊天，不在群組回覆個人案件資料。
- 未綁定會員會收到登入與申請類型說明；尚待審核的會員只會看到審核狀態。Webhook 驗證失敗或資料未設定時不會提供會員資料。
- 修改 `.env` 後執行 `docker compose up -d --force-recreate app` 套用 Messaging API 設定。

## LINE 記帳機器人（另一個官方帳號）

- 另一個官方帳號的記帳＋每日帳單提醒機器人，是獨立容器 `accounting-bot`（原始碼在 `accounting-bot/`），資料存在自己的 SQLite volume，不使用 HR 的 PostgreSQL。
- Webhook URL：`https://kolecion.cc/line/accounting/callback`（由 nginx 轉送到容器），在該官方帳號的 Messaging API channel 啟用 Use webhook 並執行 Verify。
- `.env` 需設定 `ACCOUNTING_LINE_CHANNEL_SECRET` 與 `ACCOUNTING_LINE_CHANNEL_ACCESS_TOKEN`；這是**另一個** Messaging API channel，不可與上面 HR 官方帳號的 `LINE_MESSAGING_*` 混用。
- 首次部署：`docker compose up -d --build accounting-bot`，再執行 `docker compose up -d --force-recreate nginx`（`nginx.conf` 是單一檔案掛載）。指令與用法見 [accounting-bot/README.md](accounting-bot/README.md)。
- 圖片記帳（傳發票／轉帳截圖／帳單照片自動辨識，確認後入帳）需要在 `.env` 設定 `ACCOUNTING_ANTHROPIC_API_KEY`（Anthropic API 金鑰，按用量計費）；沒設定時只停用這個功能，其他不受影響。群組預設不辨識圖片，可用 `ACCOUNTING_IMAGE_IN_GROUPS=1` 開啟。詳見 [accounting-bot/README.md](accounting-bot/README.md)。
