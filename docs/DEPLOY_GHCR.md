# 部署形狀：GHCR 映像＋專用 checkout（第一性審查第 16、17 項）

## 目標形狀

- CI 在 merge 到 main 時 build app 與 accounting-bot 映像，推到 GHCR，tag 為 `sha-<commit>`（另加 `latest` 方便人工查看）。
- 正式機 Deploy 不再 build：pull 觸發該次 workflow 的 commit SHA 映像，部署的就是被 merge 的那一份，不多不少。
- 部署資料夾改為專用 checkout `C:\kolecion-deploy`，不在 OneDrive、不與日常開發共用；狀態檔（備份、失敗 log）放 `C:\kolecion-state`。
- Rollback 維持 `:previous` 標記機制不變。

## 為什麼

舊形狀三個病：CI build 的映像丟掉、正式機重 build（Rust 12-14 分鐘且產物未必與 CI 驗證的相同）；部署資料夾是開發者的 OneDrive repo（身分、同步、未提交變更都干擾部署，2026-12-23 連環卡點）；`git pull` 拉的是「當下最新 main」而非觸發部署的 commit，連續 merge 時部署內容與 workflow 紀錄對不起來。

## 切換步驟（Ryan 本機，一次性）

1. 套用 workflow patch（ci.yml 加 GHCR push job、deploy.yml 改 pull SHA＋專用目錄），推到 main。第一次 CI push 會建立 GHCR package；到 GitHub repo → Packages 確認兩個 package 與 repo 連結、權限為 private 即可（Deploy 用 GITHUB_TOKEN 登入 pull）。
2. 本機建專用 checkout（PowerShell，管理員）：
   - `git clone https://github.com/ccae3214/kolecion.git C:\kolecion-deploy`
   - 複製 `.env` 到 `C:\kolecion-deploy\.env`（不進 git）。
   - `git config --system --add safe.directory C:/kolecion-deploy`
   - 建 `C:\kolecion-state`，備份腳本的輸出目錄指到這裡（或先維持 repo 內，之後再搬）。
3. 手動 Run workflow 一次 Deploy，確認 pull SHA 映像、健康檢查、公開入口都綠。
4. 之後日常開發 repo 與部署完全分離；舊 OneDrive repo 不再被 Deploy 觸碰。

## 回退

切換失敗時 revert workflow patch 即回到「正式機 build＋OneDrive 資料夾」舊形狀；映像 tag 與 compose 環境變數（APP_IMAGE 等）預設值維持本機名稱，不影響舊流程。

## 注意

- GHCR package 首次建立後，確認 Actions 的 GITHUB_TOKEN 有 packages write（ci.yml 已宣告）與 read（deploy.yml 已宣告）。
- Docker Desktop 仍綁使用者 session（見 docs/RUNNER.md）；這點不因 GHCR 改變，長期根治是把正式站搬離個人電腦。
