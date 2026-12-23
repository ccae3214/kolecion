# 版本化 DDL migration 規矩 / Versioned schema migrations

盲點 18：啟動遷移原本只有 `src/lib/hr-migrations.js` 的 41 步 `ensure*Schema`，每次開機全跑、沒有版本號。2026-12-23（#305）backfill 用了還沒建的欄位、啟動 migration 全有全無，正式站主資料與訓練中心先後讀取失敗；#306／#307 把每步隔離後，這份規矩把「之後的新 DDL」改走編號 migration，避免重演。

## 現在的機制（相容既有 ensure，不取代）

- **既有 41 步照常跑。** `MIGRATION_STEPS` 的 `ensure*Schema` 每次啟動冪等補齊，行為不變；版本化 runner 是疊加在最後一步（`schema-migrations`），不是重寫。
- **編號檔目錄**：`src/lib/schema-migrations/`，一支 migration 一個檔，檔名 `NNNN_說明.js`，`export default { version, name, sql }`，並在 `index.js` 依序登記。用 JS 模組不用 `.sql` 檔，是為了讓 Next 打包一定帶得到（fs 讀 `.sql` 在打包後路徑不保證存在）。
- **已套用紀錄表**：`public.schema_migrations`（`version` 主鍵、`name`、`checksum`、`baseline`、`execution_ms`、`applied_at`）。注意它和 `hr_archive.schema_migrations`（別的專案留下的封存表）是兩張表，不要混用。
- **runner**：`src/lib/schema-migration-runner.js`。advisory lock 排隊（727403，和啟動步驟的 727402 錯開），依編號順序套用；每支一個交易，DDL 與紀錄列在同一個交易提交；已套用的跳過；`lock_timeout` 5 秒，拿不到鎖快速失敗等下次重試，不在啟動時無限等長交易。

## 首次啟動會發生什麼（正式站）

1. ensure 41 步照常跑（和以前一樣）。
2. runner 建 `public.schema_migrations`（唯一新增的表），把 `0001_baseline_ensure_schema` 標記為已套用。**baseline 不執行任何 SQL、不重跑舊 DDL**——現有 schema 就是 baseline。
3. 之後每次啟動：查紀錄表，全部已套用就只剩一次查詢；有新編號才套用新編號。

全新資料庫也一樣：ensure 先建表，baseline 只標記。回退程式到舊版時，紀錄表和新欄位留著不用刪（見下方先加後用，舊程式本來就該能跑在新 schema 上）；runner 看到資料庫有程式沒有的版本只警告、不擋啟動。

## 新增 DDL 的規矩

1. **編號只增不改。** 已套用的 migration 永遠不編輯（runner 用 checksum 擋下，改了會報 `SCHEMA_MIGRATION_DRIFT` 並停止後續套用）。寫錯了就加一支新編號修正，不要改舊檔、不要手動刪紀錄列假裝沒套用過。
2. **新欄位先加後用，分兩次部署（expand → contract）。**
   - 第一次部署：只加欄位／表／索引（migration），程式還不讀寫它；欄位先可為 NULL 或帶預設值。
   - 第二次部署：程式開始用新欄位。確認穩定後，第三次才考慮加 NOT NULL、刪舊欄位、改名這類 contract 動作。
   - 理由：部署中途失敗或回退時，舊程式跑在新 schema 上不能壞；#305 的教訓就是「用」跑在「加」前面。同一支 PR 裡同時加欄位又讓程式依賴它，等於把兩次部署壓成一次，禁止。
   - 例外只有全新表＋全新功能且舊程式完全不碰它時，才可同一次部署，但 PR 說明要寫明為什麼安全。
3. **DDL 本身寫冪等。** `CREATE TABLE IF NOT EXISTS`、`ADD COLUMN IF NOT EXISTS`、約束用 `DO $$ ... EXCEPTION WHEN duplicate_object` 包。紀錄表已保證只跑一次，冪等是第二道防線（例如紀錄表被還原到較舊備份時重跑不炸）。
4. **先建後用，順序寫在同一支裡。** 一支 migration 裡先建欄位／表，再做引用它的 backfill 或約束；不准假設 ensure 步驟或別支 migration 之後會補。runner 排在 ensure 之後，所以 migration 可以引用 ensure 建的表；反過來 ensure 步驟不准引用還沒套用的 migration 欄位。
5. **交易邊界。** runner 一支一個交易，migration 裡不准自己寫 `BEGIN`／`COMMIT`／`ROLLBACK`，也不准 `CREATE INDEX CONCURRENTLY`（交易裡不能跑，runner 會在進資料庫前擋下）。大表加索引要嘛接受交易內建索引的鎖表時間（挑低峰、PR 說明估計列數），要嘛拆成手動維運步驟並記錄，不要偷渡。
6. **不做破壞性動作當第一步。** `DROP COLUMN`／`DROP TABLE`／改型別／改名一律走 contract 階段（先停用、觀察、再刪），且刪之前先備份（部署流程本來就先備份，見 `DATABASE_SCHEMA.md`）。

## Backfill 的規矩（watermark ＋ savepoint）

- **只跑一次，用 watermark。** 資料修正型 backfill 用既有的 `runVersionedMigration`（`src/lib/hr-migration-watermark.js`，水位表 `hr_migration_watermarks`）包裝，跑完寫水位；不准裸 `UPDATE` 每次開機重跑——重跑會把管理員手動更正／撤銷／結案的紀錄「復活」。
- **失敗用 savepoint 隔離。** backfill 放在交易裡時，先 `SAVEPOINT`，失敗 `ROLLBACK TO SAVEPOINT` 後降級記錄（事件名＋錯誤碼＋訊息），不准拖垮同交易後段的 DDL，也不准讓整步失敗擋住後面的啟動步驟（比照 TDOS backfill 的做法）。
- **可重入。** backfill 條件要寫成「只處理還沒處理的列」（例如 `WHERE new_col IS NULL`），中途失敗下次重跑能接續，不重複疊加備註或重複計數。
- **大量列分批。** 超過約一萬列的 backfill 分批更新（每批有上限），不要一支交易鎖整張表；批次進度靠 watermark／條件本身，不靠記憶體狀態。
- **自動修正要可分辨。** 自動改狀態／結案類的 backfill 在紀錄上留標記或原因，之後要還原只還原自動的那批；沒有標記的舊紀錄分不出來時，PR 說明要明說，不要承諾能乾淨還原。

## 失敗時會怎樣

- 單支 migration 失敗：該交易 rollback（DDL 和紀錄列一起消失，不會留半套），後面的編號不跑（可能相依），錯誤丟回啟動步驟層——readiness 標記失敗、log 有 `schema_migration_failed`（版本＋錯誤碼＋訊息），外層依既有機制重試；其餘 ensure 步驟已完成，**app 照常啟動**，不會整站讀不到資料。
- 修法：不要改已失敗的那支編號以外的東西去「繞」；失敗的編號還沒寫紀錄，可以修好同一支再部署（checksum 只比對已套用的）。已套用的才不准改。
- checksum 漂移（有人改了已套用的檔）：runner 報錯停止，不重跑、不自動修紀錄；把檔案改回原樣，或加新編號做修正。

## 測試要求

- 新 migration 附舊 schema 升級模擬：假設目標表存在但新欄位不存在，跑 runner 後欄位出現、紀錄寫入、第二次跑跳過（冪等）。範例見 `tests/schema-migrations.test.mjs` 的假資料庫。
- 只測全新資料庫不算數——#305 就是全新庫全綠、正式庫才炸。PR 說明要寫首次啟動影響（新增什麼表／欄位、會不會鎖表、backfill 列數量級）。

## 收斂計畫（第一性審查第 18 項）

目標：migration 是唯一 DDL 來源，ensure*Schema 逐步退場。分階段，每階段獨立 PR：

1. **階段一（已做）**：request 路徑不再呼叫 ensure*Schema。DDL 只在啟動 migration（`hr-migrations.js` 的步驟表）執行；`HR_STARTUP_MIGRATIONS=off` 時不再有「第一個請求補跑」的自癒，關閉啟動遷移等於明確接受 schema 不補齊。守衛測試：`tests/hr-big-items-guard.test.mjs`。
2. **階段二**：把 ensure 步驟逐支搬成編號 migration（一次一支、先搬無 backfill 的純 DDL），搬完的 ensure 函式刪除；每支附舊 schema 升級測試。
3. **階段三**：ensure 步驟表清空後，`hr-migrations.js` 只剩編號 migration runner 與 watermark backfill；新 DDL 一律新編號，不再新增 ensure 函式（守衛測試擋下）。
