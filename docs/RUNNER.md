# Self-hosted runner 現況與防漂移（第一性審查第 14 項）

## 現況（2026-12-24 定案文件化）

- Deploy runner 是 Windows self-hosted runner，**只用 Windows 服務一種啟動方式**，服務以 `NT AUTHORITY/SYSTEM` 執行。不要再用 `run.cmd` 手動啟動，也不要讓 PPPoE 排程腳本啟動 runner——兩種啟動方式的身分不同（SYSTEM vs 使用者帳號），PATH、Docker 存取、檔案 owner 會隨啟動方式漂移，2026-12-23 的 Deploy 連環卡點（git dubious ownership → docker 指令找不到）就是這樣來的。
- 部署資料夾目前仍是使用者 OneDrive 下的 repo（根治是審查第 17 項專用 checkout，尚未做）。SYSTEM 身分靠兩個已套用的例外運作：
  - git：`git config --system --add safe.directory <部署路徑>`（system 層級，SYSTEM 讀得到；不要用 `--global`，那寫進使用者 profile）。
  - docker：Docker Desktop bin 目錄已加進 Machine PATH，cli-plugins 已複製到 SYSTEM 可讀位置。
- Docker Desktop 本身在使用者 session 執行；使用者未登入或 Desktop 未啟動時，Deploy 的 docker 步驟仍會失敗。這是現況限制，第 17 項根治時一併處理。
- docker-compose 的 Linux `runner` profile 已刪除（沒有任何 workflow 使用 `docker` label，卻掛 docker.sock 等同主機 root）。CI 用 GitHub-hosted，Deploy 用 Windows self-hosted，沒有第三種 runner。

## 防漂移檢查

改 runner 設定、重裝 Docker Desktop、換帳號、搬部署資料夾之後，逐項確認：

1. 服務身分：`Get-CimInstance Win32_Service -Filter "Name LIKE 'actions.runner%'" | Select-Object Name, StartName, State`——StartName 應為 LocalSystem、State 為 Running，且只有一個 runner 服務。
2. 沒有手動 runner：工作管理員確認沒有以使用者帳號跑的 `Runner.Listener.exe`（服務的那個除外）。
3. git 例外還在：`git config --system --get-all safe.directory` 含部署路徑。
4. docker 在 Machine PATH：`[Environment]::GetEnvironmentVariable('Path','Machine')` 含 Docker Desktop bin 目錄；改完 PATH 要重啟 runner 服務才載入。
5. GitHub repo → Settings → Actions → Runners 只有一個 runner 且 Idle；多出來的離線 runner 刪掉，避免 job 被派去不存在的機器。
6. PPPoE 排程腳本是 repo 最新版（`scripts/windows/pppoe-ddns.ps1` 已移除啟動 runner 的責任）；本機排程若指向舊副本，更新它。

## 本機操作清單（需 Ryan 本機執行，repo 改動不會自動生效）

- [ ] 更新本機排程工作指向的 pppoe-ddns.ps1 為 repo 最新版（或確認排程直接跑 repo 內腳本）。
- [ ] 確認沒有手動啟動的 run.cmd runner 在跑；有的話關掉，只留服務。
- [ ] GitHub Runners 頁面清掉離線的舊 runner（若有）。
- [ ] `.env` 的 `GITHUB_RUNNER_ACCESS_TOKEN` 若只為 compose runner 而設，可移除；token 本身依第 1 項輪替。
