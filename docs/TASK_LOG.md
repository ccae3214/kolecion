# TASK_LOG｜Kolecion 本機接手紀錄

## 審查項 1、2、6、8

- 還原只建新的暫時庫，另加 SQLite 快照；文字記帳放在同筆交易去重，不補登舊事件或改舊資料。
- 聊天室回歸接入 CI；共用聊天、通話、推播身分和房間規則。訓練狀態移到背景同步，不由名單讀取推進。
- [4、5、7 交辦](REVIEW_HANDOFF_4_5_7.md) 當時僅交文件、不改實作；三項其後已完成（2026-12-29 核對 main `0f0eea1`，證據見該文件狀態更新）。第 3 項訓練中心資料來源部分完成，尚未完全統一。


## 本輪：聊天室通知與訊息切換

- 從 main `0388610` 在獨立工作目錄建立 `fix/hr-chat-notification-toggle`；原選工分支的未提交驗收檔不動。
- 直接點「通知」切換本裝置網頁推播，保留首次瀏覽器授權、相容性指引與測試通知。取消訂閱收到伺服器錯誤時，不再顯示已關閉；不改 LINE 備援。
- 重現切換聊天室後，上一個聊天室慢回應會覆蓋訊息與成員。改為取消舊請求，畫面只採用目前聊天室資料。[重跑與限制](VERIFICATION_REPORT.md#本輪聊天室通知與訊息切換)。

本輪修復複驗：37 通過／0 失敗／3 受阻，尚待真人與實機驗收。見[報告](HR_ACCEPTANCE_REPORT.md)。逐筆證據：`docs/review/hr-acceptance-recheck.json`。

## 2026-11-28：後端 schema 檢查與調整（PR #103、#105、#106，已合併並部署）

- #103：履歷照片改為加密存到 `hr_worker_photos`（正式機 23 張已搬移，`resume_profile` 不再有明文照片）；已核准文件打包下載改為逐份串流。
- #105：系統管理員與仲介操作紀錄新增 `before_data`／`after_data`，記下工作者、雇主、仲介、會員、案件的改前／改後有變動欄位；後台可展開查看。
- #106：`hr_case_requirements`、`hr_staff`、`schema_migrations` 封存到 `hr_archive`（不刪資料）；移除全空的 `hr_cases.assigned_staff_id`；新增 `hr_document_types` 與 `type_key`；補 33 個外鍵索引；6 個狀態欄位加 CHECK。
- 每次合併前都有備份並驗證可還原；#106 先在還原的正式機副本上演練，確認資料內容不變。部署後唯讀確認正式機狀態正確。
- 說明文件：[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)。尚未處理的項目列在該文件最後一節。

## 本輪：使用者要求先完整驗收，再交付 test case PR

使用者已明確批准新建隔離 DB／schema 初始化、虛構資料及本機測試密鑰。測試基底為 main `69871560d89af96d60e48b0f6087d46cca3f7887`，獨立分支 `test/hr-acceptance-cases`，不修改原選工分支或另一邊推播。

已建 `tk-hr-acceptance` 專案，新 DB volume 與 internal network；不重設既有 DB／帳號、不使用 LINE／Google secrets、關閉到期推播排程。每輪除測試 admin 沿用外都追加新 cohort，保留中途失敗及原始證據。既有 Node 20 完整回歸 575 通過，真實案例的不同結果見 [HR_ACCEPTANCE_REPORT](HR_ACCEPTANCE_REPORT.md)。產品程式、schema 定義及權限政策未修改；新 schema 只由既有 initializer 套入已批准的新 DB。PR 僅交付測試工具、案例、證據與缺陷報告，不表示產品修復或正式放行。


## 現行工作：雇主手機初選卡片（PR 驗證候選）

使用者測試入口與逐步操作：[EMPLOYER_SHORTLIST_TESTING](EMPLOYER_SHORTLIST_TESTING.md)。以下歷史狀態不取代本輪驗證。

分支 `feature/employer-swipe-shortlist`，已授權測試後 push／開 PR，不合併或部署。採 A：滑動只做初選，最後確認才沿用既有選工 API；不新增 DB／權限。已整合 main `03eaa2d`，Node 20 HR 540／Chromium 元件 52 項通過，另對實際 UI 試用伺服器做 13 項 HTTP／瀏覽器檢查通過；均無失敗，Docker build 成功（既有 lint／型別跳過）。目前可用 http://localhost:8091/，僅虛構資料、不連 DB／LINE；不需帳密。完整登入／DB E2E 尚未驗，遠端 CI 以精確 PR head 為準。

本輪設計、重跑與限制：[EMPLOYER_SHORTLIST_REVIEW.md](EMPLOYER_SHORTLIST_REVIEW.md)。操作紀錄 PR #62 已由上游合併；以下舊候選與容器運作說明均屬歷史，不能當作完整 HR 站與 DB 已啟動；目前僅 UI 試用頁可用。


## 現行候選：仲介／訓練中心紀錄整合

基底 main `02b4a48`，分支 `fix/unified-organization-audit`。採 A（訓練中心帳號就是該中心管理者），管理員「操作紀錄」新增仲介／訓練中心查閱、搜尋與分頁；保留機構端原有隔離，補既有訓練中心紀錄的啟動遷移登記。Node 20 完整回歸 459 通過，專項 27 通過，受控 Chromium 元件檢查 20 通過，均 0 失敗／跳過；Docker build 成功（lint／型別原設定跳過）。未啟動 app／DB、未執行正式遷移或部署，真實登入／DB E2E 尚未驗；本輪只開 PR，不合併。

本輪可重跑指令、限制及人工流程：[AUDIT_LOG_REVIEW.md](AUDIT_LOG_REVIEW.md)。下方舊候選、已運作容器與 PR #22 狀態均為歷史，不代表這輪網站已啟動或正式放行。PR #62 首輪 CI 因 runner 缺 ffprobe，HR 458 通過／1 失敗、未執行雲端 build；記帳 Bot job 通過。已補 CI 安裝 ffmpeg／Python／unzip，不刪減測試；更新後 CI 以精確 PR head 為準。


## PR #22：遵循 main 的衝突整合與驗證（目前候選）

- 本輪依使用者「遵循 main」確認，整合 main `52b0d7cfda4aaf378c8232c4fcec62d34f49d789`，僅更新 feature／同一 Draft PR；不合併 main、不部署。
- 衝突解法：`.gitignore` 保留測試與私密產物排除；`HrManagement.jsx` 保留 main 新手導覽／導航標記與通知功能，語言入口仍在側欄避免遮擋；`hr-translations.jsx` 同時保留 inline 模式與 `data-tour`。首頁 `/`、展示 `/demo`、新版履歷選項與上游其他行為照 main，不還原舊版。
- 先停止 app、`pg_dump -Fc`，實際 `createdb`／`pg_restore --exit-on-error` 至獨立驗證 DB。7 組備份／還原計數相符：會員 250、工人 97、雇主 10、仲介 12、案件 34、需求 45、文件 2134。dump SHA-256：`6b797099570c41ea9925c78501a8c5c01088c6f8bfcc952783f8e2c049c5d28c`；dump／還原 DB 均保留、不進 Git。
- 經本次授權啟動 main 初始化後，與備份的 public 全欄位 catalog 比對僅新增 `hr_members.onboarding_seen`（jsonb、NOT NULL、default `{}`），無移除／改變欄位；教育程度既有資料轉換 SQL 未執行。沒有調整認證、權限或 secrets。
- Docker build 成功；重建僅 app，running image 與候選 tag 均為 `sha256:f430c77ec85644f48aaf2c6dca13dbffd408c9594eec1f7a72ed6ede192c82e4`。build 仍跳過 lint／型別，Browserslist 警告未修。
- 實跑：Docker Node 20 `npm run test:hr` 110 通過；真實隔離 PostgreSQL＋受控傳輸 `node --test scripts/test-notification-store.mjs` 13 通過；完整 `npm run test:e2e` 桌機／390px Chromium 16 通過。三組最終均 0 失敗／0 跳過；Playwright `.last-run.json` 為 passed、failedTests 空。
- 保留失敗紀錄：初次單一 E2E 1 失敗（登入舊預期 `/hr`，main 已改 `/`）；調整後完整 14 通過／2 失敗（錯將菲律賓仲介導覽當成中文 admin 導覽）。依實際角色與 main 中英導覽調整 fixture helper，正常 UI 點略過並驗證 POST／伺服器 seen 紀錄，再完整 16 通過。原通知／取消／核准／拒絕／去重／編輯保護斷言皆保留，沒有停用導覽或改驗收門檻。
- HTTP：匿名 `/` 307（前往登入）、`/demo` 200、匿名通知 401。`git diff --check` 工作區及相對最新 main 的本次修改通過；合併前 `git diff --cached --check` exit 2，僅列上游 `src/app/demo/page.jsx` 搬移的既有尾端空白，保留原檔、不冒稱全 staged diff 通過。
- 精確合併 commit／push／GitHub 可合併性與 CI 以 PR #22 發佈後讀回為準。真實 LINE／Google、iPhone／WebView、正式 migration 與完整新手導覽／其他業務矩陣未驗；audit 既有 15 項警告未重新稽核或修復。以下較早未整合／等待授權／未發佈狀態均為歷史。

## PR #22 衝突整合中（尚未提交／推送）

- 已 fetch main `52b0d7c`，於 feature 分支執行 `git merge --no-commit --no-ff origin/main`；三個衝突已在本機解決並 stage：`.gitignore` 保留測試／私密產物排除；`HrManagement.jsx` 保留新版新手導覽及通知修復的側欄語言入口；`hr-translations.jsx` 合併 inline 模式與 `data-tour`。
- `git diff --name-only --diff-filter=U` 已無未解衝突；Docker Node 20 `npm run test:hr` 實跑 110 通過／0 失敗／0 跳過。
- `git diff --check` 工作區通過；`git diff --cached --check` exit 2，指出上游 `src/app/demo/page.jsx` 搬移內容既有尾端空白，未擅自修改上游頁面來掩蓋結果。
- 啟動前比對 initializer：main 新增 `hr_members.onboarding_seen JSONB NOT NULL DEFAULT '{}'::jsonb`；隔離 DB catalog 唯讀確認目前無此欄位。新 app 尚未建置／啟動，避免自動 schema 異動。等待使用者批准先備份／驗證還原，再只對 `kolecion_review` 套用此 main 既有新增欄位。
- 尚未重跑整合後 DB／E2E／CI、未提交 merge、未 push 更新 PR；原已驗證 app 仍運作，非整合後新版。正式環境、權限與 secrets 未變；教育程度資料轉換腳本未執行。

## PR 發佈候選與上游差異

- 使用者已授權提交本輪驗證紀錄、push `feature/hr-member-request-notifications` 並建立以 `main` 為目標的 PR；不授權 main 合併或部署。
- 發佈前明確 fetch `refs/heads/main:refs/remotes/origin/main`，最新上游為 `52b0d7c`，已超過受測整合基底 `7093129`。包含首頁搬移、新手導覽、履歷欄位與翻譯等更新；本輪不在發佈流程混入整合或程式修改。
- 以 Draft PR 交付受測候選與可重跑流程；與最新 main 的整合、合併可行性及精確 head CI 須由 GitHub PR 實際狀態確認。下方「未 push／PR」描述的是各輪驗證當時狀態，不是發佈後的即時狀態。

## 重開機後接續驗證（候選 1f3d22c）

- 本輪確認工作分支 `feature/hr-member-request-notifications`、起始工作區乾淨；未修改產品程式，也未 fetch／整合新的 main。
- app／PostgreSQL 原為 exited，使用既有 Compose `start --wait review-postgres app` 恢復，沒有重建 image、重設 volume、變更 secrets 或新增 schema。原 app image 與候選 image 一致，啟動後讀回兩個服務運作中、DB healthy。
- 實際重跑：Docker Node 20 `npm run test:hr` 為 110 通過；`node --test scripts/test-notification-store.mjs` 真實隔離 PostgreSQL＋受控傳輸 13 通過；`npm run test:e2e` 桌機／手機 Chromium 16 通過。三組均 0 失敗、0 跳過；E2E 約 58.7 秒。只建立／處理虛構測試資料，不發真實 LINE。
- HTTP 讀回 `/hr/login` 200、匿名 `/api/hr/notifications` 401；`git diff --check` 通過。原始 Playwright 產物只留本機忽略目錄，既有版控截圖／機器摘要未被重寫。
- 未重新 build、audit、驗證遠端 CI／真實 LINE／iPhone／WebView；歷史依賴警告與 lint／型別跳過限制不變。未 push、開 PR、合併或部署；人工入口仍為 `http://localhost:8088/hr/login`。

## 2026-11-13：會員通知與流程回歸，本機交付

- 已取得本輪新通知表／索引、既有 main schema 與虛構 fixture 的本機隔離授權；先 dump、實際還原、7 組關鍵計數一致，未刪 DB／table，未更動 secrets。
- 起於 809259b，交付前 fetch 並整合最新 main 7093129；保留記帳 Bot／HR 語系更新，解決 gitignore 衝突時僅明確開放 root scripts／tests 追蹤，不回退上游產品。
- 完成有效全站 admin 站內摘要、5 秒前景輪詢／focus、正確會員入口、編輯草稿保護、同交易入列、收件去重、有限重試／lease 與安全紀錄。Email-only／仲介管理者不發 LINE。
- Docker Node 20：110 通過；真實 PostgreSQL＋明確受控傳輸：13 通過；桌機／390px Chromium：16 通過，均 0 失敗／跳過。提醒量測 4325ms／4666ms，不是正式或 LINE SLO。
- 初輪 7 個 E2E 失敗經定位／Origin fixture 修正及手機面板修正後完整重跑；截圖再抓到語言按鈕遮擋，將管理後台語言工具移到側欄頂部，加入 hit-test／語言入口 viewport 檢查再全數通過，沒有弱化斷言。
- 本機 app 已重建並保留；新增未申請／待審虛構帳號供人工確認，不刪歷史。來源與數據看 MEMBER_NOTIFICATION_REVIEW.md、review/member-notification-results.json。
- npm production audit exit=1：15 項（3 moderate／8 high／4 critical），未自動升級修復；lint／型別跳過。真實 provider、iPhone、其他完整業務閉環／全站安全與遠端 CI 未驗。
- 已保存本機 feature commits；未 push、未開 PR、未合併 main、未部署、未發真實 LINE。


## 2026-11-12：權限盤點與可重跑流程測試討論

- 使用者選通知 A 輕量可靠版、確認會員送審觸發，收件人先釐清現有系統管理權限；仍在討論、不執行 schema／產品／LINE 變更。
- 再 fetch main，仍為 809259b。讀 hr-access、HR API、訓練中心、互貿認證角色關卡，補 NOTIFICATION_DISCOVERY.md 現況矩陣；分清環境 LINE 最高管理者、全站 admin、所屬仲介管理者與一般業務角色。
- 現況注意：環境白名單優先於 DB active；訓練中心自有課程按 center_id 隔離，但候訓工人名單目前全域符合條件，不能宣稱已按中心分派隔離。未查正式帳號名單或改權限。
- 本機來源映射＋DB替身探針11通過／0失敗，沒有真實DB／API權限測試。查證Playwright官方Test Agents、CLI skill、API testing、Trace Viewer與axe整合文件；一個舊文件URL404後改正確官方URL取得內容，未安裝或執行第三方套件。
- 使用者要的是跨角色業務流程自動回歸，不是單純看UI；建議固定E2E＋AI探索協助，預期與測試閘門不可由healer自行放寬。策略尚未選定，未寫新產品計畫或宣稱新版E2E通過。

## 2026-11-12：最新 main／通知與 UI 測試需求查核

- 明確 fetch main 至 809259b；#18 已合併（31a9dd1）。從該 main 建 review/admin-notifications，只改查核與文件狀態，未實作產品；舊 linked-record store 比對仍一致。
- 2940321 刪 scripts、f3dcae2 刪 tests；實際工作樹也沒有 .scripts／.tests 替代目錄。node --test tests/hr-linked-record-store.test.mjs 回 exit=1、Could not find；屬驗證入口失效，不是產品斷言失敗。CI 只有網站 build 與記帳 pytest，無 HR 回歸。
- 閱讀 README、ROADMAP、LOCAL_REVIEW、PROJECT_MAP、VERIFICATION_REPORT、AGENCY_CERTIFICATION 與 accounting-bot README；前述多處仍引用不存在的腳本，已加現況警示，歷史測試不外推。
- 程式確認 HrReminders 每30秒抓HR／chat，沒有待審會員類型；任一API失敗清空提醒。主會員清單靠載入／手動／focus 更新，10秒只是節流非輪詢。member-request 送審沒有通知管理者的呼叫；現有 LINE push 是核准後通知申請人，記帳 Bot 是另一帳號不可混用。
- NOTIFICATION_DISCOVERY.md 記錄精確快照、來源位置與界線；未量測正式站延遲、未跑新版UI、未接觸新增DB initializer，現有容器維持原版運作。
- 使用者正在探討通知與UI／UX測試委託；方案、觸發點、收件人及執行範圍未確認，不先寫產品計畫／程式。未push、開PR、部署、改DB或發LINE。

## 2026-11-11：main 基底修正／防退版查核（歷史）

- #17 已合併，方向 main → wei，head 2d56a90、squash cded102，兩者 tree 相同（diff exit=0）；109 檔是相對舊 wei 累積差異，未發現該同步使 main 退版。最初假設 mergeCommit^2 查詢失敗，查明是 squash 後以精確 tree 比對修正判讀，不臆測人員動機。
- 新 main=3772bcf（含 4f66df6 自動更新、CSP／nonce），從 origin/main 建 fix/hr-linked-record-consistency；使用者指定之後 PR 目標 main，不在 main 直接寫程式、不再為此同步 wei。
- 使用者本次明確批准僅隔離 kolecion_review：先備份／實際還原，再套用 main 既有 trigger；另批准一般工人／雇主不可改用保留管理者 Email，不變更既有合法管理者登入。7 組備份／還原計數一致，保留 dump 與驗證 DB；不進 Git。
- 本次用共同 client／transaction 修正 5 個正向分支及反向 member-profile，保留原角色／機構範圍、LINE-only 與無會員空聯絡資料；移除舊分段 sync helper，補英文錯誤文字。沒有新增 DDL／migration、修改 secrets、部署或碰正式資料。
- 最終 Node 85／既有 Chromium 26／撤回 15／新整合 20 全通過；真實 PostgreSQL 正反向故障注入皆回滾，兩個並行 HTTP 對同 Email 得 200/409 且無部分寫入；CSP、focus 更新／編輯器跳過更新亦驗。build 成功，image 讀回一致，本機 app 運作中。
- 中途 fixture Email 同名、漏填既有必填姓氏、重整後錯分頁定位造成失敗，補足測試輸入與真實 PATCH 斷言後完整重跑，未刪斷言。自我審查將 callback 內原驗證移到交易前，補非法 name/type HTTP 無寫入及回傳 id 防護。
- 合作人入口 LINKED_RECORD_REVIEW.md（自我審查，不是獨立核准）；摘要 review/linked-record-results.json。既有 E2E 自動改寫的大圖另存測試證據後還原，避免混入 PR。精確 PR head／CI 由 PR 讀回，不借用舊 checks。
- 未驗：真實 LINE／Google、iPhone／WebView、正式資料、真實附件、破壞性刪除、完整安全／壓力矩陣、真實 outage。lint／型別原設定跳過；文件適用性／案件階段 resync 保留既有 commit 後 follow-up。

## 前輪更新：推薦撤回與合作人審查（歷史）

- 已依使用者確認，新增所屬菲律賓仲介在安排面試前撤回推薦；保留工人、履歷、文件與推薦歷史，阻擋跨機構、雇主來源、已面試／錄用、結束需求及過時寫入。
- 本輪凍結整合基底 main `e0e5a71`，仍在 feature/local-review-onboarding／PR #12；不合併 main、不部署、不新增 schema。本次操作權限範圍已另外確認，不擴充其他角色代撤回權限。
- 實測：Node 55 通過、0 失敗、0 跳過；既有 Chromium 回歸 26 通過；推薦撤回專項 15 通過，兩組瀏覽器 pageerror=0；最終 Docker build 成功並重建 app。錯誤角色、跨機構、重試、資料保留及真實 PostgreSQL 並行互斥均已驗。
- 舊 image 先重現缺按鈕；新專項中途因測試 UI 未填說明卻預期有說明而失敗，補上實際輸入後完整重跑，未刪除斷言。
- 使用既有 rejected＋append-only notes 事件表示撤回，含伺服器時間與 member ID；不是新的獨立防竄改稽核。已撤回同一 route 不提供重新啟用，改推其他人選；細節及 NULL 歷史來源假設見 REVIEW_REPORT。
- 合作人入口：[REVIEW_REPORT.md](REVIEW_REPORT.md)。這是實作者自我審查＋執行證據，不是獨立 reviewer 核准。GitHub CI／head 以 PR 讀回為準，不預填成功。
- 未驗：真實 LINE／Google／通知、iPhone／WebView、完整多機構矩陣、真實附件、正式資料與完整壓力／重試矩陣；lint／型別仍被原 build 設定跳過。

## 前輪整合與驗證紀錄（歷史）

## 最新狀態：整合 main 756b2b8 的本機候選

PR：https://github.com/ccae3214/kolecion/pull/12 。已在 feature 分支解決五個內容衝突並整合 main `6caf5df`，再納入測試期間新增的 main `aaab5fa`（操作稽核與會員類型保護），未合併到 main、未部署；GitHub head／CI／Draft 狀態以 PR 讀回為準。下方較早的「有衝突／等待遷移授權／沒有 workflows／19 或 20 項測試」都是歷史紀錄。

- 使用者明確批准先備份再遷移，只操作 Docker `kolecion-local-review` 的 `kolecion_review`。
- 停止 app 後 `pg_dump -Fc` 備份到 Agent profile 的獨立 backups 目錄（不進 Git）；實際 `createdb`／`pg_restore --exit-on-error` 至獨立驗證 DB，6 組關鍵計數一致：會員 18、工人 10、案件 10、需求 7、必要文件 220、送件 0。保留原 dump 與還原驗證 DB，不刪 volume。
- 啟動新版後讀回：舊 `hr_case_requirements` 已遷移為 `hr_worker_documents`、存在 `hr_case_certifications`；上述會員／工人／案件／需求計數不變，文件仍 220、送件仍 0。此資料集沒有已上傳文件，不能推論真實附件歷史遷移通過。
- 保留 main：工作摘要、會員所屬仲介與訓練中心選項、送審成功提示、工作者層級文件、履歷與審核元件。相對 main 的 HR API 差異僅 pendingApproval 旗標；不重寫其 schema、權限或認證政策。
- main 已改為雇主直接選工，或管理者指派菲律賓機構後由該機構推薦；不恢復已移除的台灣仲介手動轉交 API。B 導覽改為需求建立→仲介分工→挑選／推薦→面試→錄用。
- `node --test tests/hr-workflow.test.mjs scripts/test-hr-requirements.mjs`：35 通過、0 失敗、0 跳過（B 23＋main 文件規則 12）。
- Docker build 成功；僅重建 app 後，`<playwright-python> scripts/verify-local-review.py`：26 通過、0 失敗、pageerror=0。兩條配對路徑皆 UI 操作及 API 讀回；工人與待審帳號為 fixture，不冒稱真實註冊。
- 額滿需求在雇主、菲律賓仲介與管理者桌面／手機配對控制停止操作；台灣仲介保留新版追蹤頁。Node 仍涵蓋取消與過時 open 額滿投影。
- 新會員沿用 main 的完整類型＋所屬仲介表單，加入重讀狀態；不採用舊版只有角色選擇的表單。舊自動測試的手動轉交改測管理者指派，是配合 main 已變更的流程，並額外驗證雇主直接選工，不減少配對閉環斷言。
- 測試中途曾因管理端桌面不是 article、新會員 select 巢狀 label、必要文件需展開 B 階段而失敗；修正定位／展開後完整重跑通過。`git diff --check` 曾發現空白，已修正並重跑。
- `node --check scripts/local-review-bootstrap.mjs`／Python compile 通過；bootstrap 對既有 DB 以預期非零拒絕，不重設帳號。配合新版 initializer 更新抽取與 migration 相依注入；本輪未重跑全新空 DB 的初始化，不能宣稱冷啟動已驗收。
- 最後完整瀏覽器測試後隔離資料累計：會員 25、工人 22、案件 21、需求 20、文件 484、送件 0；含歷史及中途測試紀錄，不把它們都算成單次成功測試建立。
- 留給使用者：工人 `DEMO-手動推薦測試工人-A`（ID 10）、需求 `DEMO-手動推薦驗收`（ID 16，open 且已指派菲律賓機構）；畫面已選得到且推薦按鈕啟用，未提交推薦、未錄用。
- main 已恢復 CI／Deploy workflows；CI 僅 build，合併 main 可能觸發部署，未獲授權不合併。lint／型別仍依既有設定跳過，Browserslist 過時警告未處理。
- 未驗：真實 LINE／Google／通知、iPhone／WebView、完整跨機構拒絕、agency admin 全流程、真實文件上下載、並行錄用、全新環境初始化與正式備份還原。僅本機小型資料集的備份還原與遷移已測；不是正式放行。

- 額外逐筆查核原有會員／工人／案件／需求的識別與關係仍在。初次以文件 ID 必須完全不變查核失敗，原因是 main migration 原本就會合併重複文件；進一步確認原 220 列含 22 列重複、共 198 組工作者／文件／狀態，全部仍存在，無遺漏。文件 ID 不保證保留，不能用總列數相同取代此語意查核。
- main `aaab5fa` 的稽核 endpoint 已驗 admin 200、worker 403、匿名 401，並確認 hr_admin_audit_log 已建立；未驗稽核寫入的所有 action。最新 main 的 schema／權限／稽核程式原樣保留。
- 完整 staged diff 檢查曾指出 upstream 補丁檔自帶的尾端空白（先前 admin-search-bars.patch，後來 admin-audit-log.patch）；未擅改補丁內容。最終相對 aaab5fa 的 PR diff、工作區 diff 檢查通過；這不是縮減產品測試。

- 後續重新開啟同一 Draft PR 以刷新計算時，讀回 base 已是 `756b2b8`，因此前述 PR dirty 不能直接斷言為 GitHub 平台錯誤；先前 base 資訊已過時。已再整合此 main 更新、保留新增的管理端刪除功能與稽核（未執行任何刪除），解決 1 個管理頁衝突後，重建並完整重跑 Node 35／Chromium 26 全通過。
- 最終驗證基底固定為 `756b2b8`，其後若團隊再更新 main，須另外判斷差異，不把這份結果自動外推至未測版本。最後 image `sha256:a150c8200bac63ee56c761c04f3c2cd5fe3e1667723183d0333fe6244c91618a`。

## 以下為歷史紀錄

## 手動推薦 fixture 與最新 main 整合前檢查

- 使用者已同意補可推薦工人並整合 main 到 PR 分支；明確 fetch 後，最新 main 為 `6caf5df`。
- 在既有隔離 review app 以菲律賓仲介 session 呼叫既有 API，新增 `DEMO-手動推薦測試工人-A`（worker ID 10）；API 讀回確認 active、尚無案件，Chromium 重整後 1 個推薦下拉可見該工人。未實際推薦／錄用，保留給手動驗收。
- 第一次畫面檢查因 API 新增後頁面未重整而失敗；腳本補重整後重跑通過，沒有重複新增 fixture。
- 整合前發現 main 帶有新的自動 schema 遷移：文件由案件轉到工人、建立案件證照、合併文件與新增會員欄位。尚未執行 merge、重建新版 app 或讓遷移接觸 review DB；須先取得本次隔離 DB migration 的明確批准，建議先備份並驗證備份再執行。
- main 的 `6caf5df` 已恢復 CI／Deploy workflows；前輪「main 沒有 workflows」僅適用當時快照。未合併到 main、未部署、未 push。


## 2026-11-10 PR 候選重新驗證

- 使用者已授權提交、push 與建立 PR；來源 `feature/local-review-onboarding`，目標 `main`。下方「未 commit／push」為前輪歷史，實際發佈與 CI 狀態以 GitHub PR 為準；本輪不合併、不部署。
- 更正同步判斷：一般 `git fetch origin` 受本機 refspec 限制，沒有更新 main；改用 `git fetch origin refs/heads/main:refs/remotes/origin/main` 後確認最新 main 為 `f26ea46`，已包含近期文件模型與頁面重構。PR 有 5 個內容衝突（API、登入頁、HrManagement、HrMemberPortal、翻譯），保留 Draft，不自動覆蓋團隊更新。以下 local test 只驗證 e939b40 基底的 B 候選，不代表最新 main 整合通過。main 已移除 `.github` 目錄，因此本 PR 目前沒有 CI checks；前述部署 workflow 是舊基底狀態，非最新 main 現況。
- 本輪實跑 `node --test tests/hr-workflow.test.mjs`：19 通過、0 失敗、0 跳過；Docker Compose build 成功（lint／型別仍依既有設定跳過）。
- 重建僅 app 並讀回 image 一致後，重新執行 `scripts/verify-local-review.py`：20 通過、0 失敗、pageerror=0；配對五步皆由 UI 操作、逐步 API 讀回。前置工人／待審會員仍為 fixture。
- 只新增隔離虛構測試資料，不重設 DB／volume；先前資料計數及 image ID 是歷史快照，不代表目前累計。
- 驗收使用 localhost:8088，不連真實 LINE／Google。完整跨機構拒絕、真實文件、通知、iPhone、備份還原與既有安全缺口未因此放行。
- 注意：既有 Deploy workflow 在 push main 時可能觸發 self-hosted 部署；本 PR 不應在本機驗收前合併，也未修改該 workflow。


## 2026-11-05 B 三流程整理（本機已驗證，未發佈）

- 使用者選定 B，依 `ROADMAP.md` 沿用現有資料模型與權限，完成仲介關係目錄、角色工作起點、獨立配對分頁與五階段導覽、新會員未申請／已送審指引。
- 新增 `src/lib/hr-workflow.js`、`src/components/HrJourney.jsx`／CSS 與 `HrAgencyDirectory.jsx`；修改既有 HR 管理／會員頁、登入頁與翻譯。API 僅修正 pendingApproval 旗標，不新增核准／權限或 schema。
- 需求額滿／取消保留唯讀紀錄，不再顯示轉交、推薦或面試／錄用操作；後端完整狀態機與安全問題不在本輪。
- 實際 `node --test tests/hr-workflow.test.mjs`：19 通過、0 失敗、0 跳過。
- 最終 Docker build 通過，image `kolecion-review:workflow-b`；僅重建 app，保留原資料庫與 volume，網站仍為 <http://localhost:8088/hr/login>。
- `scripts/verify-local-review.py` 最終 20 通過、0 失敗。六角色登入與角色確認；仲介搜尋／篩選／詳情；390px；由 UI 完成建立需求→轉介→推薦→面試→錄用，逐步 API 讀回；新會員 UI 選角送審與重新整理；pageerror=0。
- 瀏覽器測試中途三次因語言載入／accessible name／select 巢狀 label 定位失敗，修正測試定位後通過；最後產品小幅補完後重新 build 並完整重跑。沒有略過產品斷言。
- 虛構工人與 pending 會員是隔離 fixture，不把 fixture 建立宣稱成真實註冊 UI。最終讀回累計會員 16、工人 7、案件 8、需求 3；不將所有既有資料都當成本輪建立。
- 另保留 `review.guide@example.invalid` 為未申請的新會員體驗帳號；原 review.new 已送審。密碼維持從本機忽略環境檔讀取，不貼聊天。
- 同步 README、LOCAL_REVIEW、ROADMAP、VERIFICATION_REPORT、PROJECT_MAP；新截圖 b- 前綴，保留前輪歷史圖。
- 未 commit／push／merge main／部署。未改 secrets、認證政策、管理權限、schema 或正式資料；只使用前輪已授權的隔離虛構 DB。
- 未驗：真人 LINE／Google、iPhone／LINE WebView、Filipino、agency admin 全流程、完整跨機構拒絕、上下載、通知、並行競爭與備份還原。lint／型別仍被 build 設定跳過。前輪 worker 審核越權、ACME 私鑰與依賴風險仍待獨立處理。

## 2026-11-04 合併 main、建立隔離測試站與操作檢查

- 已依使用者確認，fetch 最新 main／wei，將 origin/main 快轉合併進本機 wei：ed3c2ab → e939b40；無衝突、沒有額外 merge commit。main 未修改、未 push。
- 本輪本機配置在 `feature/local-review-onboarding`，與本機 wei 同 HEAD；所有新文件／配置尚未 commit。前輪地圖與比較報告保留。
- 使用者另核准產生本機隨機 secrets、獨立 PostgreSQL schema 與虛構測試帳號。新增 `compose.review.yaml`、`scripts/local-review-bootstrap.mjs`，以 `.env.review.local`（Git／Docker 排除）保存 secrets。
- Docker Desktop 容器 `kolecion-review-app`／`kolecion-review-postgres` 已啟動，網站 <http://localhost:8088/hr/login>。不啟動 DDNS、notebook、Nginx，不連真實 LINE／Google。
- 實際 build 通過；公開 HTTP 200／200，匿名 HR API 401；6 個角色經 Chromium 登入，HR API 皆 200，捕獲 pageerror=0。
- 已用真實隔離 PostgreSQL 與各角色登入 session API 驗證建立需求、轉介、推薦、錄用；三次 POST 201、一次 PATCH 200，逐步讀回，最終建立 case 5、需求 filled。不是全按鈕 UI E2E。
- 測試資料目前會員 14、案件 5、需求單 1。bootstrap 防重跑測試按預期拒絕（exit 1），前後計數均 `14|5|1`。
- 實際畫面發現：新會員尚未選類型卻顯示已申請且無選角入口；filled 需求仍出現在仲介待轉交／推薦區；登入頁仍顯示未設定 provider 按鈕。尚未修改產品、認證或權限程式。
- 使用者指定優化主題：仲介管理頁面、工人／雇主配對、新會員指引。已在 `LOCAL_REVIEW.md` 提出 A／B／C 方案與取捨；待選定方向，不另先建立執行計畫。
- 本輪問題與修復：WSL Docker credential helper 無法執行，以暫存空 config 匿名拉取公開 PostgreSQL image，未改原登入／憑證設定；首次 bootstrap 在 DB 尚未起來時失敗，改先 up --wait 後通過。
- 新有效入口為 `LOCAL_REVIEW.md`，截圖放 `docs/review/`，PROJECT_MAP 同輪更新。前輪比較報告標為 ed3c2ab 時點歷史。
- 未做：push／merge main／部署、真實資料、LINE／Google 真人、iPhone、完整跨機構權限、安全缺口修正、文件上下載閉環、lint／型別檢查、Windows 瀏覽器與重啟持久化驗收。
