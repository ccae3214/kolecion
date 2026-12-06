# PROJECT_MAP｜目前 main 整合候選的專案地圖

## 審查修復與交辦

- `docs/REVIEW_HANDOFF_4_5_7.md`：送審通知重試、HR 查詢分頁、Notebook／部署健康檢查交接，僅文件。
- `scripts/restore-db.mjs`、`tests/hr-restore-safety.test.mjs`：只建新還原庫、不刪庫及失敗測試。
- `accounting-bot/backup_sqlite.py`、`test_backup_sqlite.py`：SQLite 一致性備份、並行去重驗證。
- `src/lib/hr-chat-room-access.js`、`tests/hr-shared-room-access.test.mjs`：共享身分鍵與房間規則，不更改授權條件。
- `src/lib/hr-training-evidence.js`、`hr-training-auto-sync.js`、`tests/hr-training-background-sync.test.mjs`：名單與背景工作共用訓練證據；寫回由背景工作負責。


## 聊天室通知與訊息切換

- `src/components/HrCallNotify.jsx`、`HrCallNotify.module.css`：通知狀態燈、單次點按、錯誤與測試通知。
- `src/components/HrChat.jsx`、`HrChat.module.css`：響應式標題列、聊天室資料請求與切換。
- `scripts/test-hr-chat-ui.mjs`：用真實元件與 CSS 測 Chromium／WebKit，推播與聊天室 HTTP 為測試替身，不啟動正式 app 或資料庫。

## 手機底部選單相容性

- `scripts/test-hr-mobile-nav.mjs`：在隔離站透過 credential session 測實際會員頁，Chromium／WebKit 各 20 組；涵蓋 4 角色、320–667px、橫向與三語、底欄不溢出、按鈕尺寸與尾端鍵盤可達。合計 40 通過；不是 iOS／Android 實機驗收。


本輪修復複驗：37 通過／0 失敗／3 受阻，尚待真人與實機驗收。見[報告](HR_ACCEPTANCE_REPORT.md)。逐筆證據：`docs/review/hr-acceptance-recheck.json`。


## 本輪：完整後台驗收（不含推播）

- `compose.acceptance.yaml`：全新隔離 app／PostgreSQL，loopback 8092、internal network，不提供 LINE／推播 secrets。
- `scripts/prepare-hr-acceptance.mjs`：產生僅供新隔離站使用的本機測試密鑰，0600、不印值、不覆寫既有檔案。
- `scripts/acceptance-viewer.mjs`：固定轉送隔離 app 的本機 HTTP 入口；沒有任意代理目標、不支援通話 WebSocket。
- `scripts/acceptance-bootstrap.mjs`：僅接受指定隔離 DB；建立虛構資料，新 cohort 只追加、不重設舊會員。
- `scripts/test-hr-acceptance.mjs`：40 筆案例的真實 Chromium／授權 HTTP／PostgreSQL 執行器；失敗與受阻分開，原始證據在忽略的 test-results。
- `docs/HR_ACCEPTANCE_CASES.md`、`.csv`：案例、實際結果及證據索引；不是全站放行或母語核准。
- `docs/HR_ACCEPTANCE_REPORT.md`：實際命令、五類缺陷定位、限制與重跑方式。
- `docs/review/hr-acceptance-results.json`：40 筆最終結果與歷輪計數（已脫敏）。
- `docs/review/hr-acceptance-render-error.png`、`hr-acceptance-demand-created.png`：真實虛構資料畫面，前者僅裁切上方。
- 本機 `.env.acceptance.local` 被 Git／Docker 排除；不可提交。


## 現行工作：雇主手機初選卡片（PR 驗證候選）

使用者測試入口與逐步操作：[EMPLOYER_SHORTLIST_TESTING](EMPLOYER_SHORTLIST_TESTING.md)。以下歷史狀態不取代本輪驗證。

分支 `feature/employer-swipe-shortlist`，已授權測試後 push／開 PR，不合併或部署。採 A：滑動只做初選，最後確認才沿用既有選工 API；不新增 DB／權限。已整合 main `03eaa2d`，Node 20 HR 540／Chromium 元件 52 項通過，另對實際 UI 試用伺服器做 13 項 HTTP／瀏覽器檢查通過；均無失敗，Docker build 成功（既有 lint／型別跳過）。目前可用 http://localhost:8091/，僅虛構資料、不連 DB／LINE；不需帳密。完整登入／DB E2E 尚未驗，遠端 CI 以精確 PR head 為準。

本輪設計、重跑與限制：[EMPLOYER_SHORTLIST_REVIEW.md](EMPLOYER_SHORTLIST_REVIEW.md)。操作紀錄 PR #62 已由上游合併；以下舊候選與容器運作說明均屬歷史，不能當作完整 HR 站與 DB 已啟動；目前僅 UI 試用頁可用。

本輪新增：
- `compose.shortlist-preview.yaml`：只發布 loopback 8091 的獨立 UI 試用容器，沒有 DB／secret／provider 服務。
- `scripts/test-shortlist-preview.http.mjs`：實際試用伺服器的 HTTP／瀏覽器回歸，資料仍為 fixture。
- `docs/EMPLOYER_SHORTLIST_TESTING.md`：Windows 操作步驟與驗證界線。
- `docs/review/employer-shortlist-preview-en.png`：實際試用伺服器的手機英文截圖，含虛構資料警示。
- `scripts/test-employer-shortlist-ui.mjs --preview`：共用實際元件／CSS，新增受限模擬 HTTP 入口，非 production route。
- `src/components/HrEmployerShortlist.jsx`、`HrEmployerShortlist.module.css`：局部卡片／清單與待確認操作。
- `src/lib/hr-employer-shortlist.js`：純手勢、暫存投影與經歷顯示。
- `tests/hr-employer-shortlist.test.mjs`：單元與 Portal 接線回歸。
- `scripts/test-employer-shortlist-ui.mjs`：實際元件／CSS 的受控 Chromium 測試。
- `docs/EMPLOYER_SHORTLIST_REVIEW.md`：設計與自我審查／限制。
- `docs/review/employer-shortlist-mobile-zh.png`、`employer-shortlist-mobile-en.png`：最後受控元件截圖（虛構資料，不是完整登入網站）。
- 既有 `HrMemberPortal.jsx`：只替換雇主可選人選區並回傳既有送出結果；其他角色不改。

Skills 僅安裝於 Agent profile，不放入專案或 Docker runtime。


## 現行候選：仲介／訓練中心紀錄整合

基底 main `02b4a48`，分支 `fix/unified-organization-audit`。採 A（訓練中心帳號就是該中心管理者），管理員「操作紀錄」新增仲介／訓練中心查閱、搜尋與分頁；保留機構端原有隔離，補既有訓練中心紀錄的啟動遷移登記。Node 20 完整回歸 459 通過，專項 27 通過，受控 Chromium 元件檢查 20 通過，均 0 失敗／跳過；Docker build 成功（lint／型別原設定跳過）。未啟動 app／DB、未執行正式遷移或部署，真實登入／DB E2E 尚未驗；本輪只開 PR，不合併。

本輪可重跑指令、限制及人工流程：[AUDIT_LOG_REVIEW.md](AUDIT_LOG_REVIEW.md)。下方舊候選、已運作容器與 PR #22 狀態均為歷史，不代表這輪網站已啟動或正式放行。PR #62 首輪 CI 因 runner 缺 ffprobe，HR 458 通過／1 失敗、未執行雲端 build；記帳 Bot job 通過。已補 CI 安裝 ffmpeg／Python／unzip，不刪減測試；更新後 CI 以精確 PR head 為準。

### 本輪新增檔案

- `.github/workflows/ci.yml`：明確安裝既有 HR 影音／ZIP 測試所需工具，保留全部測試與 build。

- `src/app/api/hr/organization-audit/route.js`：全站管理員專用唯讀路由。
- `src/lib/hr-organization-audit.js`：登入／角色關卡、來源白名單、綁定搜尋參數、100 筆游標查詢。
- `src/components/HrOrganizationAuditLog.jsx`：管理員操作紀錄中的機構來源切換／查詢面板。
- `tests/hr-organization-audit.test.mjs`：handler 權限與查詢回歸。
- `scripts/test-organization-audit-ui.mjs`：受控 HTTP／空 CSS 的獨立 Chromium 元件檢查，不是登入 DB E2E。
- `docs/AUDIT_LOG_REVIEW.md`：本輪自我審查、重跑與放行限制。
- 既有 `HrManagement.jsx` 接入面板；`hr-migrations.js` 補登記既有訓練中心紀錄初始化，未新增 DDL。


起始基底 main `809259b`，已整合／驗證 main `52b0d7c`，工作分支 `feature/hr-member-request-notifications`。使用者已批准本輪新增通知表及必要索引、僅在本機隔離 DB 套用 main 既有 schema 與虛構資料測試；先備份／實際驗證還原。已另外授權 push／更新 Draft PR #22，不含正式 LINE、secrets、main 合併或部署。

## main 52b0d7c 整合保留

- src/components/HrOnboardingTour.jsx、HrOnboardingTour.module.css、src/lib/hr-onboarding.js、src/app/api/hr/onboarding/route.js：上游新手導覽與 seen 紀錄；src/lib/hr-access.js 由 main 增加 onboarding_seen，僅於本次批准的隔離 DB 套用。
- src/app/page.jsx：首頁改為 HR；DEMO 展示模組已自目前專案移除。
- scripts/migrate-education-levels.sql、src/lib/hr-resume-fields.js、hr-resume-import.js：main 的教育選項與可選舊資料轉換；SQL 本輪未執行。
- tests/e2e/member-notifications.spec.mjs：登入預期精確改為 main 的 /；依角色正常操作中英導覽並檢查持久化，保留原 8×2 通知案例。
- 上游新增的 PDF 由 main 原樣整合，未做內容校對；不作本輪產品／合規驗收依據。

## 本輪新增／恢復：會員送審閉環（Draft PR #22）

- src/lib/hr-notifications.js：通知表初始化、送審共同交易、有效 admin 收件、租約／重試與 LINE 安全結果分類。
- src/app/api/hr/notifications/route.js：全站 admin 專用、同 snapshot 待審摘要。
- src/components/HrMemberRequestNotifications.jsx、src/components/HrMemberRequestNotifications.module.css：獨立前景輪詢、失敗保留結果與待審入口。
- src/app/api/hr/member-request/route.js、src/components/HrManagement.jsx：送審入列、通知入口及登入後深連結。
- scripts/hr-notification-worker.mjs、Dockerfile、compose.review.yaml：預設停用、明確開啟的背景投遞；本機無 LINE token。
- playwright.config.mjs、scripts/review-browser-proxy.mjs、tests/e2e/：桌機／手機 Chromium 的可重跑流程；proxy 僅測試時維持原本 localhost callback origin。
- tests/hr-linked-record-store.test.mjs、tests/hr-candidate-withdrawal.test.mjs、tests/hr-workflow.test.mjs、scripts/test-hr-requirements.mjs：從 #18 精確受測 Git 內容恢復原 85 項基線，未削弱斷言；最新 main 上已重跑 85 通過。
- package.json、package-lock.json：固定 Playwright Test 1.65.0；保留既有跨平台鎖定項，不順帶更新產品依賴。
- tests/hr-notifications.test.mjs、tests/support/review-fixtures.mjs、scripts/test-notification-store.mjs：新單元、隔離 fixture 與真實 PostgreSQL 失敗／併發驗證；110 項單元、13 項真實 DB、16 項桌機／手機 E2E 均通過。
- scripts/prepare-notification-review.mjs：保留 fresh／pending 虛構帳號，不重設既有資料。
- src/lib/hr-translations.jsx：可選 inline 語言工具，僅管理後台改為側欄頂部，避免遮擋通知；其他頁預設不變。
- docs/MEMBER_NOTIFICATION_REVIEW.md、docs/review/member-notification-results.json、docs/review/member-notifications-desktop.png、docs/review/member-notifications-mobile.png：本輪自我審查與安全證據。
- .github/workflows/ci.yml：加 HR 單元執行，未把尚未執行的遠端 CI 稱為通過。

唯一操作入口：LOCAL_REVIEW.md；計畫：ROADMAP.md；進度：TASK_LOG.md；實證：VERIFICATION_REPORT.md。COMPARISON_WITH_LINE_HR_PILOT.md 是 ed3c2ab 的歷史快照，不能當最新功能或安全現況。

## 本輪新增：現況查核

- docs/NOTIFICATION_DISCOVERY.md：新會員通知的觸發／更新機制、docs 失效路徑、歷史驗證界線，沒有已批准產品決策。
- src/components/HrReminders.jsx、src/lib/use-auto-refresh.js：既有提醒輪詢與focus節流，本輪未修改。
- src/app/api/hr/member-request/route.js、src/lib/hr-line-bot.js：既有送審／核准通知，尚無新申請通知管理者，本輪未修改。
- src/components/HrTrainingCenterWorkspace.jsx、src/app/api/hr/training-center/route.js：main 新增訓練中心入口／API，本輪未驗。
- src/components/HrAgencyCertifications.jsx、src/app/api/hr/agency-certifications/route.js、src/lib/hr-agency-certification*.js：main 新增互貿認證，規則看 AGENCY_CERTIFICATION.md；測試入口警示見該文件。
- accounting-bot/、accounting-bot/README.md：另一官方帳號、獨立容器／SQLite 的帳單機器人，不混用 HR 通知。

## 歷史新增：會員／工人／雇主一致性（部分測試檔已被 main 刪除）

- src/lib/hr-linked-record-store.js：正反向共同交易、member-first 鎖定、租戶查核、Email 與保留地址驗證、錯誤 rollback/release。
- tests/hr-linked-record-store.test.mjs：30 個新增單元／交易替身測試；與既有 55 合計 85。
- scripts/verify-linked-records.py：固定隔離容器／DB，20 項真實 UI／API／PostgreSQL 故障與併發驗證，包含 main 自動更新／CSP 保留檢查。
- docs/LINKED_RECORD_REVIEW.md：本輪合作人自我審查、merge 方向／tree 查核、完成項目、手動步驟與殘餘風險。
- docs/review/linked-record-results.json：從實際 log 解析的最終摘要，不含憑證。
- src/app/api/hr/route.js：本輪 5 個正向編輯與反向 member-profile 接線；既有角色／機構限制、推薦與主流程保留。
- src/lib/hr-translations.jsx：本輪驗證／保留 Email／作用範圍錯誤的英文對照。

## 架構與執行環境

- Next.js App Router／React／Auth.js／pg，`server.js` 啟動 HTTP＋Socket.IO。
- WSL 操作 Docker Desktop；Windows 只用瀏覽器。驗收使用 compose.review.yaml 的隔離 app／PostgreSQL，localhost:8088；不啟動正式 compose 的 Nginx、DDNS 或 notebook。
- 本機 secrets 在忽略檔 .env.review.local，不在本地圖列值、不進 Git。備份 dump 位於 Agent profile 外部 backups 目錄，不在 repository。
- HR 角色及權限沿用 main，包含 training_center／system_admin／admin_scope；這些不是 B 自行新增政策。

## 網頁入口

| 路徑 | 程式／責任 |
| --- | --- |
| /hr/login | src/app/hr/login/page.jsx、login.module.css：沿用 main 新登入 UI，僅顯示已設定 provider |
| / 與 /hr | src/app/page.jsx（首頁）重用 src/app/hr/page.jsx：依身分分流管理端／會員端 |
| /hr/workers/[id] | src/app/hr/workers/[id]/page.jsx：main 的工作者進度入口 |
| /hr/login | src/app/hr/login/page.jsx：HR 登入 |
| /、/hr | src/app/page.jsx、src/app/hr/page.jsx：HR 首頁及角色分流 |
| /hr/workers/[id] | src/app/hr/workers/[id]/page.jsx：工作者進度 |

DEMO 商店／展示、NOTE 筆記頁面與相關 API 已從執行專案移除；已保存的可攜式快照需從另外保存的資料夾複製，不再由此專案重新匯出。

## 本輪新增檔案：推薦撤回

- src/lib/hr-candidate-withdrawal.js：純狀態／顯示與既有 notes 事件標記。
- src/lib/hr-candidate-withdrawal-store.js：伺服器交易、機構／來源與狀態判定、鎖定、冪等。
- src/components/HrRecommendationHistory.jsx：撤回按鈕、歷史與 readonly 結束需求。
- tests/hr-candidate-withdrawal.test.mjs：20 項單元／交易替身測試。
- scripts/verify-recommendation-withdrawal.py：固定隔離環境，15 項 UI／真實 DB／HTTP 授權及競爭查核。
- docs/REVIEW_REPORT.md：合作人用自我審查、實測證據與放行限制。
- docs/review/recommendation-withdrawal.png：390px 寬度撤回歷史截圖，僅虛構資料。

## HR 主要程式

| 路徑 | 責任 |
| --- | --- |
| src/app/api/hr/route.js | schema initializer、HR 讀寫、雇主需求／直接選工、管理者指派、菲律賓推薦、面試／錄用；B 待審旗標，另有本輪批准的撤回 action、來源欄位與防復活保護 |
| src/lib/hr-access.js、src/auth.js、src/lib/security.js | main 的身分、session、角色與 request 保護；既有角色不變；本輪另經批准限定菲律賓仲介撤回 action |
| src/components/HrManagement.jsx／module.css | 保留 main 管理搜尋、履歷、文件審核等；接入仲介目錄、流程與桌面／手機額滿控制 |
| src/components/HrMemberPortal.jsx | main 會員表單與所屬機構、工作摘要、履歷、文件、選工；B 加工作起點、獨立配對分頁與待審重讀 |
| src/components/HrAgencyDirectory.jsx | 仲介名稱／國家／類型搜尋、台菲篩選、授權資料的關係詳情 |
| src/components/HrJourney.jsx／HrJourney.module.css | 工作起點與五階段流程投影；移除舊未使用 MembershipGuide，申請只保留 main 完整表單 |
| src/lib/hr-workflow.js | 純呈現狀態、容量／終止需求與機構關係，不授予權限、不寫資料 |
| src/lib/hr-translations.jsx、src/context/LanguageContext.jsx | main 中英翻譯及 B 流程字串，並非三語完整替代 |
| src/components/HrDocumentReviewList.jsx | main 新版行動文件審核清單 |
| src/components/HrResumeFieldControl.jsx、HrPhotoCropper.jsx／CSS、HrFilePicker.jsx／CSS | main 履歷欄位、裁切與檔案選擇 |
| src/lib/hr-resume-fields.js、hr-resume-import.js | main 履歷選項與 PDF 匯入 |
| rust/resume-pdf/、src/lib/hr-resume-pdf-server.js、src/app/api/hr/resume-import/route.js | 履歷 PDF 解析：Rust 執行檔（文字層、掃描檔 Tesseract OCR、照片）＋Node 子行程橋接＋API；欄位辨識仍在 hr-resume-import.js |
| src/components/HrWorkerProgress.jsx／CSS、HrWorkerProgressLink.jsx | main 工作者進度頁與入口 |
| src/lib/hr-worker-progress.js、hr-worker-progress-text.js、hr-worker-stages.js | main 工作者進度狀態、日期規則、分階段文字 |
| src/components/HrReminders.jsx／CSS、HrChat.jsx／CSS | main 提醒、補資料入口及聊天；不等同已驗證的外部通知送達 |
| src/lib/use-hr-dialog.js | main 對話框工具 |
| src/lib/hr-line-bot.js、src/app/api/line/webhook/route.js | main LINE 查詢／圖文選單等；本機未設定外部 provider、不作真人驗收 |

## 文件模型與 API

- src/lib/hr-requirements.js：main 的文件適用性、前置文件、案件證照。
- src/lib/hr-worker-documents-schema.js：main 的案件→工作者文件遷移、重複文件合併及案件證照；B 不修改此 SQL。
- src/app/api/hr/documents/route.js、documents/[submissionId]/route.js：main 的加密上傳／授權查看與審核資料。
- src/app/api/hr/agency-workers/[id]/route.js：main 的機構工作者進度 API。
- src/app/api/hr/workers/[id]/resume-photo/route.js：main 履歷照片 API；照片讀自加密表 `hr_worker_photos`，尚未搬移的才讀 JSONB。
- src/lib/hr-worker-photo.js：履歷照片的加密存取與舊照片搬移（PR #103）；履歷寫入點都經過 `_shared.js` 的 `persistWorkerPhoto`。
- src/app/api/hr/workers/[id]/documents-zip/route.js、src/lib/zip-store.js：已核准文件打包下載，`createZipStream` 一次只解密一份（PR #103）。
- src/lib/hr-audit-snapshot.js、src/components/HrAuditChanges.jsx：操作紀錄的改前／改後快照與「查看變更內容」（PR #105）。
- src/lib/hr-schema-normalize.js：封存舊表、文件種類代碼、外鍵索引、狀態約束（PR #106，啟動遷移最後一步）。說明見 [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)。
- src/app/api/hr/member-request/route.js：main 會員類型＋所屬機構送審；不回復舊的只選角色政策。
- src/app/api/hr/chat/route.js：聊天室資料。
- 重要表：hr_members／hr_agencies／hr_workers／hr_employers；hr_job_orders→hr_job_order_agencies→hr_job_order_routes→hr_job_order_candidates→hr_cases；hr_worker_documents→hr_document_submissions／files／reviews；hr_document_types（文件種類代碼）；hr_worker_photos（加密履歷照片）；hr_case_certifications；工作者／案件進度與聊天表。已停用的 hr_case_requirements、hr_staff、schema_migrations 封存在 `hr_archive` schema。
- 某些登入 GET 也會執行 schema／資料更新，不是純讀。遷移前先取得指定 DB 授權；本輪只改已批准的 review DB，正式 DB 未動。

## 本機工具與驗證

- compose.review.yaml：固定 project、容器與 volume 的隔離測試站，不修改原部署拓樸。
- scripts/local-review-bootstrap.mjs：限定 review DB 的初始化；已有會員即拒絕重灌；更新為 main initializer 與 migration 相依注入，來源標記失配即拒絕。
- scripts/seed-hr-role-tests.js：main 的虛構資料 seed，含寫資料／重設密碼行為，不可當唯讀測試任意執行。
- scripts/verify-local-review.py：固定本機及 project 的 Playwright；六角色、兩條配對 UI、API 讀回、新會員、文件頁、390px、稽核 endpoint 授權、未耗盡的手動 fixture。
- tests/hr-workflow.test.mjs：B 投影與 main 功能保留回歸，23 項。
- scripts/test-hr-requirements.mjs：main 文件適用性／證照測試，12 項。
- docs/review/b-*.png：本輪重新產生的虛構資料畫面；無 b- 前綴圖片是前輪歷史。
- .github/workflows/ci.yml／deploy.yml：main e0e5a71 恢復的 CI build／self-hosted 部署；不由 B 改動，PR checks 及部署必須分開判讀。

- src/lib/hr-audit.js、src/app/api/hr/admin-audit/route.js：e0e5a71 的管理者稽核 wrapper、查詢與 schema；原樣保留，已驗端點 admin／非 admin／匿名授權，未全面驗稽核寫入。

## main 併入的新檔／移除

上述工作者進度、履歷元件、worker document migration、HR agency-workers API、rich menu 圖片（public/line-rich-menus/*）等均由 main 帶入。main 的既有輔助檔 unify-hr-terms.mjs 不在本輪執行；不能因檔案存在就宣稱已套用。main 分批刪除 admin-search-bars.patch、fix-member-role-change.patch、apply-worker-progress-feature.mjs、google-login-fix.patch、admin-audit-log.patch 與 scripts/cleanup-orphan-duplicates.sql，沿用其清理。e0e5a71 的管理端刪除功能原樣保留，但本輪沒有執行刪除。

main 已刪除舊 ACME 帳戶憑證目錄、certbot_www/.gitkeep、舊展示圖片；沿用其刪除，不復原或複製私鑰。既有 Git 歷史是否含敏感資料及是否需撤銷／輪替須另評估，不能因目前檔案刪除就宣稱歷史乾淨。

原部署 docker-compose.yml／nginx.conf／.env.example 及一般商店、筆記、品牌檔案均沿用 main。本輪沒有新建其他產品目錄或啟動其外部服務。
