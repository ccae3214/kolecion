# 專案審查交接｜4、5、7

> **狀態更新（2026-12-29，核對基準 main `0f0eea1`）：4、5、7 三項已完成**，以下原交辦內容保留為歷史脈絡。
> - 第 4 項：通知 outbox 已掛進 app 每分鐘重試（`src/instrumentation-node.js`、`src/lib/hr-outbox-job-store.js`），有積壓指標、超門檻（預設 900 秒）告警管理員、系統狀態頁健康指標。LINE 通道已停用取消（`src/lib/hr-notifications.js` channel_removed），現行 web＋email，備援是 email。
> - 第 5 項：HR 角色範圍已寫進 SQL（`src/lib/hr-read-scope.js`），活動／文件歷史分頁限縮後才截斷，排序有穩定第二鍵（`src/app/api/hr/route.js` view=activity/submissions）；tests/hr-read-scope.test.mjs、tests/hr-payload-split.test.mjs 本機 22 項通過。
> - 第 7 項：正式 docker-compose.yml 與 nginx 已無 notebook；deploy.yml 驗 /api/health（DB SELECT 1＋migration 狀態，`src/lib/hr-readiness.js`）與公開入口 https://kolecion.cc/api/health，失敗自動 rollback。
> - 第 3 項訓練中心資料來源部分完成：hr_training_centers 主表已建、外鍵已指向它，但仍有讀取與聊天室關聯使用 hr_members 舊 ID（見 docs/DATABASE_SCHEMA.md），尚未完全統一。
> - 仍未完成：聊天通知真機驗證（實機登入、原生授權對話框、手機鎖屏接收無驗證紀錄）；Filipino LANG-02 獨立校對、LANG-05 實體手機、LANG-08 新手任務仍受阻，驗收證據停在舊 main 37 通過／0 失敗／3 受阻，現行 main 無重跑紀錄。

基準：本輪開工時的 main `e4773cb`。審查原始證據出自 `956f6bf`；開工前請比對最新 main。此文件是交辦與驗收清單，不代表三項已實作或通過。請分開交付，避免把排程、查詢權限與部署放進同一張 PR。

## 4｜LINE 送審通知重試

- 問題：`src/app/api/hr/member-request/route.js` 送審後會立即嘗試，但只處理這次寫入的通知；`src/lib/hr-notifications.js` 支援待送與重試，`scripts/hr-notification-worker.mjs` 和 `compose.review.yaml` 有流程。正式 Compose 未見獨立 worker。最新 main 新增 SMTP；請把 LINE 與 Email 分開觀察，不假定同樣的重試路徑與節流規則。
- 先請維運查現場是否已有容器或排程、多久執行一次，只記錄待送筆數、最老時間、結果與服務名稱，不貼密鑰、個資或正式訊息內容。若已有 worker，不重複新增；補健康指標及責任歸屬即可。
- 若沒有：提案使用單一明確 worker、故障可重啟、有積壓告警；沿用既有領取與租期，不把重送改成無上限。站內通知和外部推播分開驗收。正式配置或憑證變更須核准後執行。
- 驗收：隔離 DB 與替身傳輸測首次 503、程序重啟後重試成功、兩個 worker 不會同時領同筆、永久錯誤可觀察、provider 已收而程序在落回執前中止時的處理。若供應商無法去重，清楚註記不能保證恰好一次。

## 5｜HR 查詢先限縮，再分頁

- 問題：`src/app/api/hr/route.js` 的文件送件與案件活動先按全系統排序並截斷，再以 JS 依角色篩資料；高流量機構可把別家資料擠出結果。這是漏顯示與防護順序問題，不是確認跨機構外洩。
- 先修文件歷史與案件活動。把目前合法角色與關聯條件寫入 SQL，由伺服器身分決定資料範圍，不採信前端傳來的機構 ID。排序要有穩定第二鍵（如時間＋ID），游標與頁數預設寫清楚；保留既有管理員、仲介委派及雇主／工作者可見範圍。其他大查詢另開 PR。
- 驗收：兩家虛構仲介及跨角色 fixture，B 的紀錄多於舊全域上限、全部比 A 新，A 仍能翻到自己的紀錄；檢查 B 不出現在 A 的 payload，空結果與未知角色維持拒絕或既有空集合；同時間戳分頁不重複、不漏頁。對代表資料量用 `EXPLAIN` 確認沒有不必要全表搬運。若需新索引或調整既有可見範圍，先核准。

## 7｜Notebook 改選配，部署驗證 DB 可服務

- 問題：`docker-compose.yml` 的 notebook 依賴 repo 外 build context 和 `.env`；nginx 跟著依賴它。全新 checkout 曾執行 `docker compose config --quiet` 因外部 `.env` 不存在失敗。`nginx.conf` 未見 notebook 代理路徑；改前仍要確認現場是否另有掛載、連線或運維依賴。
- 建議把 notebook 移到選配 Compose，而不是讓 HR 的 nginx 依賴它；維持既有啟用者的可用入口，不改 PostgreSQL 或 SQLite 的 named volumes。避免在正式環境以測試刪容器或資料卷。
- `deploy.yml` 固定部署已審查 SHA，區分首頁存活與 DB 可服務。用不回傳連線細節的 readiness 檢查必要 schema／migration 是否可用；未達健康條件不可標為部署成功。不要把本來可重試的遷移錯誤吞掉後當成成功，也不要讓探針做寫入。
- 驗收：全新 checkout 不含 notebook 仍可解析核心 Compose、在隔離環境啟動並驗角色登入；啟用選配後 notebook 可用，HR 不受它失敗影響。模擬 DB 斷線、缺必要 schema、錯誤部署 SHA，readiness 或部署應失敗；正常版本必須讀回正確 SHA。不要拿首頁 HTTP 200 當正式驗收。

## 範圍與回報

本交接不含還原防呆、記帳去重、聊天室瀏覽器 CI、共用聊天室身分與訓練進度寫入位置（由另一支修復分支處理）；第 3 項訓練中心主資料來源遷移也不在本交辦。請回報實際改動、執行命令、通過／失敗、未驗的現場假設與 rollout 前需要核准的事項。