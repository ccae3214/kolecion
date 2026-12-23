# 資料庫結構與檔案儲存 / Database schema & file storage

HR 系統的 PostgreSQL 資料庫（`kolecion_db`）目前的結構重點：檔案怎麼存、資料表怎麼變更、操作紀錄記什麼、哪些舊表被封存。
最後更新：2026-12-23（版本化 DDL migration，盲點 18）。

> 想看完整欄位定義：`docker compose exec postgres pg_dump -U postgres -d kolecion_db --schema-only`。
> 平常沒有資料庫管理畫面；資料庫只開在本機 `127.0.0.1:5433`，可以用 DBeaver、TablePlus 等工具連線（帳密在 `.env`）。

## 資料表變更怎麼套用 / How schema changes are applied

- **不需要手動執行 SQL。** app 啟動時會依序執行 `src/lib/hr-migrations.js` 的 `MIGRATION_STEPS`（`CREATE … IF NOT EXISTS`、`ALTER … ADD COLUMN IF NOT EXISTS`、資料搬移），每一步都可以重複執行。
- 合併到 `main` → `.github/workflows/deploy.yml` 在本機的 self-hosted runner 重建並重啟 app → 啟動時自動套用。
- **部署前會自動備份。** `deploy.yml` 在重啟服務之前執行 `node scripts/backup-db.mjs --keep 30`；備份失敗會中止部署，網站繼續跑舊版。備份只存在部署電腦本機，仍請定期複製到另一顆硬碟或雲端（見 [BACKUP.md](BACKUP.md)）。緊急情況可手動 Run workflow 並勾選 `skip_backup`。
- 新增的遷移函式要命名為 `ensure*Schema` 並登記到 `MIGRATION_STEPS`；`src/app` 的請求路徑不可以自己寫 `CREATE`／`ALTER`（`tests/hr-migrations.test.mjs` 會檢查）。
- **新 DDL 走版本化 migration**（盲點 18）：編號檔在 `src/lib/schema-migrations/`，已套用紀錄在 `public.schema_migrations`（和下方封存的 `hr_archive.schema_migrations` 是兩張表），啟動步驟最後由 runner 依序、各自交易套用；首次啟動只建紀錄表並標記 `0001` baseline，不重跑舊 DDL，既有 ensure 步驟照常跑。規矩（新欄位先加後用分兩次部署、backfill watermark＋savepoint）見 [SCHEMA_MIGRATIONS.md](SCHEMA_MIGRATIONS.md)。沒有自動回滾；要回復請用備份（見下方「回復方式」）。

## 檔案儲存 / File storage

所有上傳的檔案都存在 PostgreSQL 的 `bytea` 欄位，用 `HR_DOCUMENT_ENCRYPTION_KEY` 做 **AES-256-GCM** 加密（每個檔案各自隨機 IV，另存驗證標籤與明文的 SHA-256，下載時驗證完整性）。

| 資料表 | 內容 | 允許格式 | 上限 |
|---|---|---|---|
| `hr_document_files` | 工作者文件（每次上傳一個版本，對應 `hr_document_submissions`） | PDF、JPG、PNG（看檔案內容判斷，不信任副檔名） | 10 MB |
| `hr_employer_documents` | 雇主文件（核准函） | PDF、JPG、PNG | 10 MB |
| `hr_agency_certificates` | 仲介證書 | PDF、JPG、PNG | 10 MB |
| `hr_worker_photos` | 履歷照片（每位工作者一張，PR #103 起） | JPG、PNG | 約 1.5 MB（裁切後） |

- **履歷照片（PR #103）**：以前是明文 base64 放在 `hr_workers.resume_profile.photoDataUrl`。現在加密存到 `hr_worker_photos`（存原始位元組、記錄 `key_version`）；API 仍收送 `photoDataUrl`，前端不受影響。正式機原有 23 張已在 2026-11-28 搬移完成，`resume_profile` 裡不再有照片。沒設定金鑰的環境（本機開發）仍存在 JSONB。
- **打包下載 ZIP（PR #103）**：`/api/hr/workers/[id]/documents-zip` 改用 `createZipStream`（`src/lib/zip-store.js`），一次只解密一份文件就送出，記憶體用量約等於一份文件；第一份先驗證，金鑰錯誤時回 500。
- **金鑰**：遺失金鑰，所有文件與照片都無法解開；金鑰外洩，所有檔案都會曝光。請另外保管，不要放進備份資料夾或 GitHub。目前所有檔案共用一把金鑰（`key_version` 欄位目前只在 `hr_worker_photos` 有，供日後換金鑰使用）。

## 操作紀錄的改前／改後資料 / Audit before/after (PR #105)

- `hr_admin_audit_log`、`hr_agency_audit_log` 有 `before_data`、`after_data`（JSONB，可為空）。
- 透過網頁 `/api/hr` 對工作者、雇主、仲介、會員帳號、案件的新增、編輯、刪除、變更類型，都會在操作前後拍快照（`src/lib/hr-audit-snapshot.js`），只存**有變動的欄位**；履歷、雇主補充資料等 JSONB 欄位再往下比一層。刪除存完整的改前資料，新增存完整的改後資料。
- 不記錄密碼、LINE ID、履歷照片、時間戳記；過長的文字會截斷，單筆約 30 KB 以內。
- 後台「操作紀錄」每一筆可展開「查看變更內容」（`src/components/HrAuditChanges.jsx`）。
- 2026-11-28 之前的舊紀錄沒有前後資料（兩欄為 NULL）。
- 尚未涵蓋：LINE 機器人上的管理操作、訓練中心操作紀錄（`hr_tc_audit_log`）。

## 文件種類代碼 / Document type keys (PR #106)

- `hr_document_types`：25 種工作者文件的固定代碼（例如 `passport_new`、`psa_birth`、`nbi_clearance`），內容由 `src/lib/hr-requirements.js` 的 `WORKER_DOCUMENT_KEYS` 維護，啟動時同步。**代碼上線後不要再改。**
- `hr_worker_documents.type_key`：指向 `hr_document_types.key`。新增或改名時由資料庫 trigger（`hr_worker_documents_type_key`）自動帶入；管理者自訂的額外文件不在對照表裡，維持 NULL。
- 程式目前仍以顯示名稱 `hr_worker_documents.name` 判斷文件種類；`type_key` 是為了以後改文件名稱時資料不會對不上。

## 約束與索引 / Constraints & indexes (PR #106)

狀態欄位的 CHECK（允許的值與程式的定義一致）：

| 約束 | 允許的值 |
|---|---|
| `hr_employers_employer_type_check` | `home_care`、`factory`、`domestic_helper`、`nursing_home`、`other` |
| `hr_worker_documents_applicability_source_check` | `auto`、`manual` |
| `hr_cases_medical_status_check`、`hr_worker_health_training_medical_status_check` | `MEDICAL_STATUSES`（`src/lib/hr-worker-progress.js`） |
| `hr_cases_training_status_check`、`hr_worker_health_training_training_status_check` | `TRAINING_STATUSES`（同上） |

- **新增狀態值時**：要同時改程式的清單與這裡的約束（`src/lib/hr-schema-normalize.js` 的 `STATUS_CHECKS`），否則寫入會被資料庫擋下。
- 外鍵欄位都已有索引（命名為 `<表>_<欄位>_idx`，清單在 `FOREIGN_KEY_INDEXES`）。
- `hr_worker_documents` 的主鍵、約束、序列名稱已改為 `hr_worker_documents_*`（這張表原本叫 `hr_case_requirements`）。

## 費用與請款 / Fees & invoices

- `hr_invoices`：請款單。`agency_id` 是案件負責的台灣仲介；`case_id` 用 `ON DELETE SET NULL`，另存 `case_label` 名稱快照，案件刪除後財務紀錄仍在。`amount` 是新臺幣整數；`invoice_number` 格式 `INV-年月-流水號`。
- `hr_invoice_payments`：收款（可分次）。請款單的「已收金額」是未作廢收款的加總，狀態（未收／部分收款／已收清／逾期）都是算出來的，沒有另外存。
- 請款單與收款**不提供刪除**，只能作廢（`voided_at`、`voided_by`、`void_reason`）；有未作廢收款的請款單要先作廢收款才能作廢。
- 只有系統管理者與台灣仲介（限自己機構負責的案件）可以讀寫；操作會寫入系統管理員／仲介操作紀錄。程式在 `src/lib/hr-billing*.js`、`src/app/api/hr/billing/route.js`。

## 在台工作者管理 / Workers in Taiwan

- `hr_placements`：每個案件最多一筆「入境後」紀錄（沒有紀錄＝在職、尚未設定任何資料）。`case_id` 唯一，案件刪除時一併刪除（這是作業紀錄；法定留存的通報單據另在 `hr_agency_records`）。
  - `permit_end_on`、`renewal_status`（`pending`／`filed`／`approved`／`declined`）：聘僱許可到期日與期滿續聘進度。
  - `status`（`active`／`transferred`／`terminated`／`absconded`／`completed`）、`ended_on`、`end_note`、`notice_sent_on`：在台聘僱結束事由與「已書面通報」的日期。約束 `hr_placements_end_consistent`：在職一定沒有結束日與通報日，已結束一定有結束日。
- 名單不另存：已入境的案件由申辦進度的「實際入境」日期判斷（工作者層級與案件層級誰較新就用誰，與到期提醒一致）；入國通報、健檢、居留證等法定期限沿用 `src/lib/hr-post-arrival.js` 的規則，不在這張表重複存。
- 規則（`src/lib/hr-placement.js`）：期滿續聘依勞動部規定，屆滿前 4 至 2 個月是申請期間，逾期最晚在屆滿前補行（同一移工只能補行 1 次）；轉換雇主、終止聘僱、失聯依《就業服務法》第 56 條須在 3 日內書面通報（期滿返國不需要）。期限只加日曆日、不順延假日，所以顯示的日期只會比法定期限早。
- 只能「改回在職」（原因寫進操作紀錄），不提供刪除。只有系統管理者與台灣仲介（限自己機構負責的案件）可以讀寫；操作會寫入系統管理員／仲介操作紀錄（類型 `placement`）。程式在 `src/lib/hr-placement*.js`、`src/app/api/hr/post-arrival/route.js`、`src/components/HrPostArrival.jsx`。
- 真資料庫驗證：`scripts/test-placement-store.mjs`（跑完整啟動遷移後，對虛構資料實際執行名單與四個寫入操作，含並發；只肯連庫名以 `_test` 結尾的資料庫）。
- 畫面測試：`scripts/test-post-arrival-ui.mjs`（獨立 Chromium 元件測試、假 HTTP，不是登入後的完整 E2E）。

## 學員報名及同意書 / Student consent form

- `hr_worker_consents`：工人線上簽署的「學員報名及同意書」（表單編號 `KLC-CLT-001`）。`data` 存填寫的資料（姓名、護照號碼、聯絡方式、緊急聯絡人、課程類別、四個區塊的同意勾選），`signature_name` 是打字簽名、`signature_image` 是手寫簽名（PNG data URL），`lang` 是簽署時的介面語言。
- 同一位工人同一版表單只有一筆（`UNIQUE(worker_id, form_code, form_version)`）；簽署後**不提供修改或刪除**，只會隨工人資料一起刪除。表單改版時調高 `FORM_VERSION`，工人再簽新版。
- 只有工人本人可以簽署；系統管理者與訓練中心可以查看。程式在 `src/lib/hr-student-consent*.js`、`src/app/api/hr/student-consent/route.js`。

## 封存的舊表 / Archived tables (`hr_archive`)

PR #106 把確認不再使用的表移到 `hr_archive` schema。**資料沒有刪除**，備份與還原也會一起包含。

| 表 | 原因 | 筆數 |
|---|---|---|
| `hr_archive.hr_case_requirements` | 文件改為工作者層（`hr_worker_documents`）後留下的空表 | 0 |
| `hr_archive.hr_staff` | 舊的承辦人表，已由 `hr_cases.assigned_member_id` 取代 | 1（測試承辦人） |
| `hr_archive.schema_migrations` | 別的專案留下的紀錄，這個專案沒有用到 | 2 |

- `hr_cases.assigned_staff_id` 已移除（移除時全部為 NULL）。
- 要搬回：`ALTER TABLE hr_archive.<表> SET SCHEMA public;`
- 封存後觀察一段時間確定沒有需要，再決定是否真的刪除；刪除前請先備份。

## 回復方式 / Rolling back

1. 用合併前的備份還原到暫時資料庫查看（[BACKUP.md](BACKUP.md)「還原」），找回需要的資料。
2. 2026-11-28 的關鍵備份：
   - `backups/kolecion_db_20261128-045632.dump`：PR #103、#105、#106 之前。
   - `backups/kolecion_db_20261128-055651.dump`：照片已加密搬移、PR #106 之前。
3. 程式回退時，PR #103 搬走的照片不會自動回到 JSONB；舊版程式讀不到加密表裡的照片，需要從上面的備份取回。

## 現行資料來源與歷史快照

- 正式 PostgreSQL 的結構以 `src/lib/hr-migrations.js` 登記的遷移及其引用為準。`docs/archive/kolecion_db_schema.sql` 是歷史快照，`init.sql` 是保留的空 bootstrap，不是目前結構或正式還原來源。
- 進度以 `hr_worker_health_training`、`hr_worker_progress_steps` 為準；trigger 投影到未結案的 `hr_cases`、`hr_application_steps`，已結案保留原值。訓練名單讀取只計算顯示狀態；已啟動且完成遷移時，背景工作於啟動後約 1 分鐘第一次同步，之後每 15 分鐘用台北日期推進。保留文件資格及只往前推進。需要暫停時使用 `HR_TRAINING_STATUS_JOB=off`，不影響畫面顯示計算。
- 中心主資料已有 `hr_training_centers`；仍有讀取及聊天室關聯使用 `hr_members` 的舊 ID，不能把歷史快照當成目前全部讀取已統一。此次未更改中心外鍵或歷史保留規則。

## 尚未處理 / Not done yet
- 測試資料與真實資料在同一個資料庫，沒有標記；上線前需要另開測試環境或加 `is_test` 標記。
- 文件與照片存在資料庫裡，資料量變大（約上千位工作者）時再考慮搬到物件儲存（S3、R2、MinIO）。
