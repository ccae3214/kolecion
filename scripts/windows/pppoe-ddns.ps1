# 開機（登入）後自動撥 PPPoE 固定 IP，撥上或 IP 變動時立刻叫 cloudflare-ddns 容器更新 kolecion.cc。
# Auto-dial the PPPoE fixed-IP connection after logon, then trigger an immediate Cloudflare DDNS update.
#
# 撥號後也會確認 GitHub Actions self-hosted runner（C:\actions-runner\run.cmd）有在跑，沒跑就在背景啟動，
# 這樣合併到 main 後的自動部署（.github/workflows/deploy.yml）開機後就能用。
#
# 由排程工作「Kolecion PPPoE DDNS」在登入時執行，之後每 5 分鐘檢查一次（斷線自動重撥、runner 掛了自動重啟）。
# 帳號密碼不放在這裡：請先用「寬頻連線」手動連一次並勾選「儲存這個使用者名稱及密碼」，rasdial 會沿用。
#
# 用法：
#   pppoe-ddns.ps1                 # 檢查／撥號／啟動 runner／更新
#   pppoe-ddns.ps1 -RunnerDir ''   # 不管 runner
#   pppoe-ddns.ps1 -Install        # 建立排程工作（登入時 + 每 5 分鐘）
#   pppoe-ddns.ps1 -Uninstall      # 移除排程工作
param(
    [string]$Entry = '',
    [string]$RunnerDir = 'C:\actions-runner',
    [string]$Container = 'kolecion-cloudflare-ddns-1',
    [int]$DialRetries = 5,
    [int]$DockerWaitSeconds = 300,
    [switch]$ForceUpdate,
    [switch]$Install,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$TaskName = 'Kolecion PPPoE DDNS'
$RepoDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$StateDir = Join-Path $env:LOCALAPPDATA 'Kolecion'
$LogFile = Join-Path $StateDir 'pppoe-ddns.log'
$StateFile = Join-Path $StateDir 'pppoe-ddns.last-ip'
$Phonebook = Join-Path $env:APPDATA 'Microsoft\Network\Connections\Pbk\rasphone.pbk'
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

function Write-Log([string]$Message) {
    $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Message
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
    Write-Output $line
    # 只留最後 2000 行
    $all = Get-Content -Path $LogFile -Encoding UTF8
    if ($all.Count -gt 2500) { $all | Select-Object -Last 2000 | Set-Content -Path $LogFile -Encoding UTF8 }
}

if ($Install) {
    $conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
    $psArgs = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    $action = New-ScheduledTaskAction -Execute $conhost -Argument $psArgs -WorkingDirectory $RepoDir
    $logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    $logon.Delay = 'PT20S'
    $repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
    $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($logon, $repeat) -Settings $settings `
        -Principal $principal -Description '登入後自動撥 PPPoE 固定 IP、啟動 GitHub Actions runner，並立即更新 Cloudflare kolecion.cc DNS' -Force | Out-Null
    Write-Output "已建立排程工作「$TaskName」。紀錄檔：$LogFile"
    return
}

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output "已移除排程工作「$TaskName」。"
    return
}

# 沒指定就用電話簿裡第一個 PPPoE 項目
if (-not $Entry) {
    if (-not (Test-Path $Phonebook)) { Write-Log "找不到撥號電話簿 $Phonebook"; exit 1 }
    $current = $null
    foreach ($line in Get-Content -Path $Phonebook -Encoding UTF8) {
        if ($line -match '^\[(.+)\]$') { $current = $Matches[1]; continue }
        if ($current -and $line -match '^Device=.*PPPOE') { $Entry = $current; break }
    }
    if (-not $Entry) { Write-Log '電話簿裡沒有 PPPoE 連線項目'; exit 1 }
}

function Get-PppAddress {
    $ip = Get-NetIPAddress -InterfaceAlias $Entry -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
    if ($ip) { return $ip.IPAddress }
    return $null
}

function Get-PublicIp {
    foreach ($url in 'https://cloudflare.com/cdn-cgi/trace', 'https://1.1.1.1/cdn-cgi/trace') {
        try {
            $body = (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 10).Content
            if ($body -match '(?m)^ip=(\d+\.\d+\.\d+\.\d+)') { return $Matches[1] }
        } catch { }
    }
    try { return (Invoke-RestMethod -Uri 'https://api.ipify.org' -TimeoutSec 10).Trim() } catch { return $null }
}

# GitHub Actions runner 沒在跑就用 run.cmd 在背景啟動（run.cmd 自己會處理 runner 更新後的重啟）
function Start-Runner {
    if (-not $RunnerDir) { return }
    $runCmd = Join-Path $RunnerDir 'run.cmd'
    if (-not (Test-Path $runCmd)) { Write-Log "找不到 runner：$runCmd"; return }
    $dir = [Regex]::Escape($RunnerDir.TrimEnd('\'))
    $alive = Get-CimInstance Win32_Process -Filter "Name='Runner.Listener.exe' OR Name='cmd.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -match "^$dir\\" -or $_.CommandLine -match "$dir\\run(-helper)?\.cmd" }
    if ($alive) { return }
    $conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
    Start-Process -FilePath $conhost -ArgumentList @('--headless', 'cmd.exe', '/c', "`"$runCmd`"") `
        -WorkingDirectory $RunnerDir -WindowStyle Hidden
    Write-Log "已在背景啟動 GitHub Actions runner（$runCmd）"
}

$mutex = New-Object System.Threading.Mutex($false, 'Global\KolecionPppoeDdns')
if (-not $mutex.WaitOne(0)) { exit 0 }
try {
    # 1. 撥號（已連線就跳過）
    $dialed = $false
    $pppIp = Get-PppAddress
    if (-not $pppIp) {
        for ($i = 1; $i -le $DialRetries -and -not $pppIp; $i++) {
            $out = & rasdial.exe $Entry /phonebook:$Phonebook 2>&1 | Out-String
            $code = $LASTEXITCODE
            Start-Sleep -Seconds 3
            $pppIp = Get-PppAddress
            if ($pppIp) { break }
            Write-Log "撥號「$Entry」失敗（第 $i 次，代碼 $code）：$($out.Trim() -replace '\s+', ' ')"
            if ($code -eq 691 -or $code -eq 649) {
                Write-Log '帳號密碼錯誤或未儲存：請手動連一次「寬頻連線」並勾選儲存密碼。'
                break
            }
            Start-Sleep -Seconds ([Math]::Min(10 * $i, 30))
        }
        if (-not $pppIp) {
            # 撥不上還是要讓 runner 跑起來（可以走路由器的網路）
            try { Start-Runner } catch { Write-Log "啟動 runner 失敗：$_" }
            exit 2
        }
        $dialed = $true
        Write-Log "已撥上「$Entry」，PPPoE IP：$pppIp"
    }

    # 2. 網路確定了才啟動 runner，避免剛連上就因為換預設路由而斷線
    try { Start-Runner } catch { Write-Log "啟動 runner 失敗：$_" }

    # 3. 確認對外 IP
    $publicIp = $null
    for ($i = 0; $i -lt 6 -and -not $publicIp; $i++) {
        $publicIp = Get-PublicIp
        if (-not $publicIp) { Start-Sleep -Seconds 5 }
    }
    if (-not $publicIp) { Write-Log '查不到對外 IP（網路可能還沒通）'; exit 3 }
    if ($publicIp -ne $pppIp) {
        Write-Log "警告：對外 IP $publicIp 不是 PPPoE IP $pppIp（流量可能還走路由器，請確認撥號連線有勾「使用遠端網路的預設閘道」）"
    }

    $lastIp = if (Test-Path $StateFile) { (Get-Content -Path $StateFile -Raw).Trim() } else { '' }
    if (-not ($dialed -or $ForceUpdate -or $publicIp -ne $lastIp)) { exit 0 }

    # 4. 等 Docker 起來，確保 DDNS 容器在跑，然後立刻更新一次
    $deadline = (Get-Date).AddSeconds($DockerWaitSeconds)
    while ($true) {
        & docker info *> $null
        if ($LASTEXITCODE -eq 0) { break }
        if ((Get-Date) -gt $deadline) { Write-Log 'Docker 還沒啟動，下次再更新'; exit 4 }
        Start-Sleep -Seconds 10
    }
    $running = (& docker inspect -f '{{.State.Running}}' $Container 2>$null)
    if ($running -ne 'true') {
        Push-Location $RepoDir
        try { & docker compose up -d cloudflare-ddns *> $null } finally { Pop-Location }
        Start-Sleep -Seconds 5
    }
    $result = & docker exec $Container /etc/cont-init.d/50-ddns 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        Write-Log "DDNS 更新失敗：$($result.Trim() -replace '\s+', ' ')"
        exit 5
    }
    Set-Content -Path $StateFile -Value $publicIp -Encoding ASCII
    Write-Log "Cloudflare 已更新（$lastIp → $publicIp）：$($result.Trim() -replace '\s+', ' ')"
}
finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
