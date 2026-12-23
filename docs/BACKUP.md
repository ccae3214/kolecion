# 資料庫備份與還原 / Database backup & restore

## 先看這裡 / Start here

- **誤刪會員帳號：** 到「會員帳號」頁最下方的「已刪除帳號」，按「還原」即可，不需要備份檔。
  **Deleted a member by mistake:** open *Member Accounts* → *Deleted accounts* and press *Restore*. No backup file needed.
- **其他資料不見、或資料庫壞掉：** 用下面的備份檔還原。
  **Anything else lost, or a broken database:** restore from a backup file as described below.
- **部署前會自動備份。** 合併到 `main` 觸發部署時，流程會在重啟服務之前先備份並驗證；備份失敗就中止部署，網站繼續跑舊版。備份只存在部署電腦的 `backups\`，請另外複製到別處。
  **Deploys back up automatically.** The deploy workflow takes and verifies a backup before restarting services; if it fails, the deploy aborts and the site keeps running the old version. Backups stay on the deploy machine's `backups\`, so copy them elsewhere.
- **備份壞掉又必須緊急修復：** GitHub → Actions → Deploy → Run workflow，勾選 `skip_backup`；事後請立刻手動 `npm run db:backup`。
  **Backup broken but you must ship a fix:** Actions → Deploy → Run workflow with `skip_backup` ticked, then run `npm run db:backup` by hand afterwards.

## 備份 / Back up

在專案資料夾執行（需要 Docker Desktop 已啟動）：
Run in the project folder (Docker Desktop must be running):

```powershell
npm run db:backup
```

- HR 備份檔存在 `backups\`，檔名以 `kolecion_db_` 開頭；DEMO／NOTE 備份檔名以 `saas_demo_content_` 開頭。
  Files go to `backups\`; HR backups start with `kolecion_db_`, DEMO/NOTE backups with `saas_demo_content_`.
- DEMO/NOTE 資料庫是選填的：`.env` 設了 `DEMO_NOTES_DATABASE_NAME` 但這台 PostgreSQL 沒有該資料庫時，備份會印出警告並略過它，HR 備份照常完成；不使用的話請刪掉那一行，或加 `--skip-demo-notes`。
  The DEMO/NOTE database is optional: if `DEMO_NOTES_DATABASE_NAME` is set but the database does not exist, the backup warns and skips it while the HR backup completes normally. Remove the line or pass `--skip-demo-notes` if you do not use it.
- 預設保留最新 14 份，可用 `npm run db:backup -- --keep 30` 調整；也可以用 `--out D:\backup` 改存到別的硬碟。
  The newest 14 are kept by default; change it with `--keep 30`, or store elsewhere with `--out D:\backup`.
- `.env` 設定 `DEMO_NOTES_DATABASE_NAME` 時，備份也會包含同一 PostgreSQL 伺服器上的 DEMO／NOTE 獨立資料庫；HR 仍使用 `DATABASE_URL` 指向的資料庫。
- 備份完成後會自動驗證檔案能讀取；失敗時不會留下半成品，也不會刪掉舊備份。
  Each backup is verified after it is written. On failure no partial file is left and old backups are not pruned.
- R2 upload is optional. With no `CLOUDFLARE_R2_*` settings, backups remain local. If any R2 setting is present, all four required keys must be set or the command stops before dumping:
  `CLOUDFLARE_R2_ACCOUNT_ID`, `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`.

### Cloudflare R2 off-site copy

1. In Cloudflare, create a **private R2 bucket**. Do not enable public access or a public custom domain.
2. Create an R2 API token scoped to this bucket with **Object Read & Write only**. Do not grant account administration or bucket-management permissions. Save the S3 Access Key ID and Secret Access Key; the Cloudflare DNS token is not an R2 credential.
3. Add the following to the deployment computer's ignored `.env` (values are shown in `.env.example` as blank names only):

   ```env
   CLOUDFLARE_R2_ACCOUNT_ID=<Cloudflare account ID>
   CLOUDFLARE_R2_BUCKET=<private bucket name>
   CLOUDFLARE_R2_ACCESS_KEY_ID=<R2 S3 access key ID>
   CLOUDFLARE_R2_SECRET_ACCESS_KEY=<R2 S3 secret access key>
   CLOUDFLARE_R2_PREFIX=backups
   ```

4. Run `npm run db:backup` once and confirm it logs an R2 key, byte size, and SHA-256 after the local `pg_restore --list` check. The uploader uses the account's R2 S3 endpoint, a timestamped unique object key and conditional create (`If-None-Match: *`), then downloads the new object and recomputes its SHA-256 and size. A failed upload or read-back verification exits with an error; the completed local dump remains available.
5. In Windows Task Scheduler, configure the same deployment computer to run the daily command below at **17:00**, with the project's repository root as **Start in**. Ensure it runs as the same Windows account that can access Docker Desktop, the repository `.env`, the public key, and the local `backups\` directory. Do not install the task until the bucket and all four required credentials are configured and a manual upload is verified.

### Encrypted `.env` copy

The `.env` file contains R2 credentials and `HR_DOCUMENT_ENCRYPTION_KEY`; never upload it as plaintext. Create an RSA key pair and keep the private key in a separate, protected location—not in the repository or R2 bucket. Pass only the public PEM file to the backup command:

```powershell
npm.cmd run db:backup -- --keep 30 --skip-demo-notes --env-public-key C:\path\to\backup_public.pem
```

The command encrypts `.env` in memory with AES-256-GCM, wraps the random data key with the RSA public key (OAEP/SHA-256), then uploads the ciphertext to `backups/environment/` and verifies its size and SHA-256 by reading it back. The R2 object contains no plaintext `.env`; keep the matching private key separately so the backup can be recovered.

To decrypt an `.env.enc` object downloaded from R2, choose a new output path that does not already exist:

```powershell
node scripts\env-backup-crypto.mjs --decrypt .\backup.env.enc --private-key C:\path\to\backup_private.pem --out .\restored.env
```

The `--skip-demo-notes` option backs up only the primary database. Use it only when the optional `DEMO_NOTES_DATABASE_NAME` database is not present on this host.

Remote keys are immutable timestamped objects and this script never deletes remote objects. Do not add an R2 lifecycle expiration rule if the goal is to keep historical backups; use R2 storage/lifecycle review and a separate, explicit retention policy before enabling any deletion. Local backup retention remains controlled by the existing `--keep` option.

### Recover from R2

Download the chosen private object from the R2 dashboard (or an approved S3-compatible client) to this repository's `backups\` directory. Verify the download against the SHA-256 logged by the backup job, then use the existing safe restore flow:

```powershell
Get-FileHash .\backups\kolecion_db_<timestamp>.dump -Algorithm SHA256
npm run db:restore -- .\backups\kolecion_db_<timestamp>.dump
```

`db:restore` validates the archive and restores it into a new temporary `restore_*` database; it never overwrites the live database. Keep `HR_DOCUMENT_ENCRYPTION_KEY` backed up separately from the database archives or encrypted documents will not be decryptable.

### 每天自動備份（Windows）/ Daily automatic backup (Windows)

用系統管理員身分開啟 PowerShell，執行一次即可（每天下午 5:00；使用目前 repository 路徑）：
Run once in an administrator PowerShell (every day at 17:00; uses the current repository path):

```powershell
$ProjectRoot = (Resolve-Path .).Path
$Npm = (Get-Command npm.cmd).Source
$Cmd = (Get-Command cmd.exe).Source
$PublicKey = 'C:\path\to\backup_public.pem'
$Action = New-ScheduledTaskAction -Execute $Cmd -Argument ('/c ""{0}" run db:backup -- --keep 30 --skip-demo-notes --env-public-key "{1}""' -f $Npm, $PublicKey) -WorkingDirectory $ProjectRoot
$FirstRun = (Get-Date).Date.AddDays(1).AddHours(17)
$Trigger = New-ScheduledTaskTrigger -Daily -At $FirstRun
$Principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'Kolecion_DB_Backup' -Action $Action -Trigger $Trigger -Principal $Principal -Settings $Settings -Description 'Daily verified PostgreSQL and encrypted environment backup to R2' -Force
```

The task runs as the registering account while that account is signed in; `StartWhenAvailable` catches a missed 17:00 run after the next sign-in. That account must be able to access Docker Desktop, `.env`, the public key, and R2. Check Task Scheduler's **Last Run Result** and the R2 upload verification output. `--skip-demo-notes` is only appropriate when the optional database is absent.

> **請定期把 `backups\` 複製到另一顆硬碟或雲端。** 備份和資料庫放在同一台電腦，電腦壞掉時兩者會一起消失。
> **Copy `backups\` to another drive or cloud storage regularly.** If backups live on the same computer as the database, a disk failure takes both.

## 還原 / Restore

還原**不會**覆蓋正式資料庫，而是還原到一個暫時資料庫，讓你查看並找回需要的資料：
Restoring never overwrites the live database. It restores into a temporary database so you can inspect it and recover what you need:

```powershell
npm run db:restore -- backups\kolecion_db_20261126-045932.dump
```

預設產生唯一的 `restore_` 名稱，先預檢備份再建庫。也可指定 `--db restore_review`；名稱已存在就停止、不覆蓋。請用輸出提供的查看指令。還原失敗不會自動刪除新庫。

This creates a new, uniquely named `restore_` database after validating the archive. An explicitly specified name must not exist. Use the psql command printed by the script. Failed restores never trigger automatic deletion.

例：找出被刪的會員 / Example — find a deleted member:

```sql
SELECT id, email, line_user_id, display_name, role, worker_id, employer_id, agency_id
FROM hr_members WHERE display_name ILIKE '%名字%';
```

暫時副本含原始個資。用完後請由管理員核對實際資料庫名稱及保留需求，依核准的清理流程處置；工具不會替你刪庫。

## 很重要：加密金鑰 / Important: the encryption key

上傳的文件（工作者文件、雇主文件、仲介證書）與履歷照片在資料庫裡都是加密的。**請另外保管 `.env` 裡的 `HR_DOCUMENT_ENCRYPTION_KEY`**（不要放進備份資料夾或 GitHub）。
遺失這把金鑰，即使備份還在，文件與照片也無法解開。
Uploaded documents (worker, employer, agency) and resume photos are encrypted in the database. **Keep `HR_DOCUMENT_ENCRYPTION_KEY` from `.env` somewhere safe and separate** (not in the backup folder or on GitHub). Without it the documents and photos cannot be decrypted, even if the backup is intact.

### 換新環境 / Moving to a new environment

1. 舊環境的 `.env` 還在：把舊的 `HR_DOCUMENT_ENCRYPTION_KEY` 原封不動複製到新的 `.env`，**不要產生新的**。
   If you still have the old `.env`, copy the old `HR_DOCUMENT_ENCRYPTION_KEY` into the new `.env` unchanged. **Do not generate a new one.**
2. 舊金鑰找不回來，或是全新資料庫：產生新金鑰 `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`，寫進 `.env`。
   If the old key is lost, or the database is brand new, generate a new key with the command above and put it in `.env`.
3. 重建並重啟 app：`docker compose up -d --build app`。 / Rebuild and restart the app.
4. 檢查金鑰能不能解開資料庫裡的檔案（只讀）：`docker compose exec app node scripts/check-document-key.mjs`。
   Check that the key decrypts the files in the database (read-only).
   顯示「無法解密」的檔案是用舊金鑰加密的，找不回舊金鑰就只能請使用者重新上傳。
   Files reported as failed were encrypted with the old key; without it they must be uploaded again.

還原備份會一併還原 `hr_archive` schema 裡封存的舊表（見 [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)「封存的舊表」）。
Restoring a backup also restores the archived tables in the `hr_archive` schema.

備份檔含有個資與加密後的文件，已加入 `.gitignore` 與 `.dockerignore`，不會被提交或打包進映像檔。
Backups contain personal data and encrypted documents; `backups/` is excluded from git and Docker images.


## 備份心跳告警（盲點 12-1）

備份成功時，腳本把時間寫進資料庫 `hr_system_meta`：`last_backup_at`（PostgreSQL）、
`last_r2_backup_at`（R2 上傳驗證成功）、`last_sqlite_backup_at`（記帳 SQLite 快照）。
app 的 `backup-heartbeat` job 每 6 小時檢查一次，任一項超過 36 小時沒有成功紀錄
（每日 17:00 備份漏跑一天就會觸發），就通知系統管理員（站內收件匣＋網頁推播＋
email 備援），24 小時內不重複告警。系統狀態頁的 job 清單看得到 `backup-heartbeat`
上次執行結果。

- R2／SQLite 只要曾經成功過，之後停掉就會被抓到；從未成功但確定有啟用時，
  在 `.env` 設 `HR_BACKUP_R2_EXPECTED=1`／`HR_BACKUP_SQLITE_EXPECTED=1` 強制檢查。
- 門檻可用 `HR_BACKUP_HEARTBEAT_MAX_AGE_HOURS` 調整；`HR_BACKUP_HEARTBEAT=off` 停用。
- 每日排程建議加 `--require-accounting`，記帳快照失敗時排程直接顯示錯誤。

## 記帳 Bot 的 SQLite

`npm run db:backup` 已併入記帳 SQLite（盲點 12-2）：在 accounting-bot 容器內用
`/app/backup_sqlite.py` 建一致性快照（含 WAL、`integrity_check`），取出到
`backups\accounting_<時間>.sqlite3`，有 R2 設定時一併上傳到 `backups/accounting/`
並驗證 SHA-256，保留份數同 `--keep`。預設快照失敗只警告不擋 PostgreSQL 備份
（心跳逾門檻會告警）；`--require-accounting` 改為失敗中止，`--skip-accounting` 略過。
還原演練與保管方式請見 [accounting-bot/README](../accounting-bot/README.md#sqlite-備份)。
