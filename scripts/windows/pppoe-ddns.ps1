# 開機（登入）後自動撥 PPPoE 固定 IP，撥上或 IP 變動時立刻叫 cloudflare-ddns 容器更新 kolecion.cc。
# Auto-dial the PPPoE fixed-IP connection after logon, then trigger an immediate Cloudflare DDNS update.
#
# 順序是「先撥號、再更新 DDNS」：cloudflare-ddns 容器不跟著 Docker 開機自動啟動（docker-compose.yml 沒設 restart），
# 撥上之後才由這裡把它啟動並更新，避免開機時先把 DNS 改成路由器的 IP。
#
# 撥號後也會確認 GitHub Actions self-hosted runner（C:\actions-runner\run.cmd）有在跑，沒跑就在背景啟動，
# 這樣合併到 main 後的自動部署（.github/workflows/deploy.yml）開機後就能用。
#
# 由排程工作「Kolecion PPPoE DDNS」在開機時執行，之後每 5 分鐘檢查一次（斷線自動重撥、runner 掛了自動重啟）。
# 帳號密碼不放在這裡：請先用「寬頻連線」手動連一次並勾選「儲存這個使用者名稱及密碼」，腳本會沿用。
# 注意：rasdial.exe 只給連線名稱時不會讀已存帳密（會送出空帳號、ISP 回 691），所以這裡直接呼叫 RasDial API，
# 由 RasGetEntryDialParams 取得已存帳密（密碼只是 Windows 給的代號，看不到明文）再交給 RasDial。
#
# 用法：
#   pppoe-ddns.ps1                 # 檢查／撥號／啟動 runner／更新
#   pppoe-ddns.ps1 -RunnerDir ''   # 不管 runner
#   pppoe-ddns.ps1 -Install        # 建立排程工作（開機時 + 每 5 分鐘；需輸入 Windows 密碼）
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
$PhonebookCandidates = @(
    (Join-Path $env:APPDATA 'Microsoft\Network\Connections\Pbk\rasphone.pbk'),
    (Join-Path $env:ProgramData 'Microsoft\Network\Connections\Pbk\rasphone.pbk')
)
$Phonebook = $PhonebookCandidates[0]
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
    $startup = New-ScheduledTaskTrigger -AtStartup
    $startup.Delay = 'PT1M'
    $repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
    $taskUser = "$env:USERDOMAIN\$env:USERNAME"
    $credential = Get-Credential -UserName $taskUser -Message '輸入此 Windows 帳號密碼，供排程在未登入時於開機執行'
    if (-not $credential) { throw '未提供 Windows 帳號認證，沒有建立排程。' }
    $principal = New-ScheduledTaskPrincipal -UserId $credential.UserName -LogonType Password -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($startup, $repeat) -Settings $settings `
        -Principal $principal -User $credential.UserName -Password $credential.GetNetworkCredential().Password `
        -Description '開機時自動撥 PPPoE 固定 IP、啟動 GitHub Actions runner，並立即更新 Cloudflare kolecion.cc DNS' -Force | Out-Null
    Write-Output "已建立開機排程工作「$TaskName」。紀錄檔：$LogFile"
    return
}

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output "已移除排程工作「$TaskName」。"
    return
}

# 用電話簿裡存好的帳密撥號。回傳 RAS 錯誤碼（0 = 成功）。
# 用舊版（Win2000/XP 版）RASDIALPARAMS 結構：Win7 版多出的 dwIfIndex/szEncPassword 在這台會讓 RasDial 回 632（結構大小錯誤）。
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KolecionRasDialer {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct RASDIALPARAMS {
        public int dwSize;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)] public string szEntryName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 129)] public string szPhoneNumber;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 129)] public string szCallbackNumber;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)] public string szUserName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)] public string szPassword;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 16)] public string szDomain;
        public int dwSubEntry;
        public IntPtr dwCallbackId;
    }
    [DllImport("rasapi32.dll", CharSet = CharSet.Unicode)]
    static extern int RasGetEntryDialParams(string pbk, ref RASDIALPARAMS p, out bool passwordSaved);
    [DllImport("rasapi32.dll", CharSet = CharSet.Unicode)]
    static extern int RasDial(IntPtr ext, string pbk, ref RASDIALPARAMS p, int notifierType, IntPtr notifier, out IntPtr hConn);
    [DllImport("rasapi32.dll", CharSet = CharSet.Unicode)]
    static extern int RasHangUp(IntPtr hConn);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct RASENTRYNAME {
        public int dwSize;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)] public string szEntryName;
        public int dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 261)] public string szPhonebookPath;
    }
    [DllImport("rasapi32.dll", CharSet = CharSet.Unicode)]
    static extern int RasEnumEntries(string reserved, string pbk, IntPtr entries, ref int cb, out int count);

    // 用 API 列電話簿項目，名稱由 Windows 回傳，不經檔案編碼猜測（中文名不會亂碼）
    public static string[] ListEntries(string pbk) {
        int size = Marshal.SizeOf(typeof(RASENTRYNAME));
        int cb = size * 16;
        IntPtr buf = Marshal.AllocHGlobal(cb);
        try {
            Marshal.WriteInt32(buf, size);
            int count;
            int rc = RasEnumEntries(null, pbk, buf, ref cb, out count);
            if (rc == 603) { // ERROR_BUFFER_TOO_SMALL
                Marshal.FreeHGlobal(buf);
                buf = Marshal.AllocHGlobal(cb);
                Marshal.WriteInt32(buf, size);
                rc = RasEnumEntries(null, pbk, buf, ref cb, out count);
            }
            if (rc != 0) return new string[0];
            var names = new System.Collections.Generic.List<string>();
            for (int i = 0; i < count; i++) {
                var e = (RASENTRYNAME)Marshal.PtrToStructure(IntPtr.Add(buf, i * size), typeof(RASENTRYNAME));
                if (!string.IsNullOrEmpty(e.szEntryName)) names.Add(e.szEntryName);
            }
            return names.ToArray();
        } finally { Marshal.FreeHGlobal(buf); }
    }

    // -1 = 沒有已存的帳號或密碼
    public static int DialSaved(string pbk, string entry) {
        var p = new RASDIALPARAMS();
        p.dwSize = Marshal.SizeOf(typeof(RASDIALPARAMS));
        p.szEntryName = entry;
        bool saved;
        int rc = RasGetEntryDialParams(pbk, ref p, out saved);
        if (rc != 0) return rc;
        if (!saved || string.IsNullOrEmpty(p.szUserName)) return -1;
        IntPtr h;
        rc = RasDial(IntPtr.Zero, pbk, ref p, 0, IntPtr.Zero, out h);
        if (rc != 0 && h != IntPtr.Zero) RasHangUp(h);
        return rc;
    }
}
'@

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

# Runner 與 PPPoE 撥號互相獨立：即使電話簿缺失或網路撥號失敗，也要先確保部署 runner 在線。
try { Start-Runner } catch { Write-Log "啟動 runner 失敗：$_" }

# 項目名稱一律用 RasEnumEntries API 列舉，不解析電話簿檔案：
# rasphone.pbk 編碼依建立方式而異（UTF-8/Big5 都有），自己讀中文名必亂碼 → 623。
$found = $null
foreach ($candidate in $PhonebookCandidates) {
    if (-not (Test-Path $candidate)) { continue }
    $names = [KolecionRasDialer]::ListEntries($candidate)
    Write-Log "電話簿 $candidate 項目：$($names -join '、')"
    if ($Entry) {
        if ($names -contains $Entry) { $found = $candidate; break }
    } elseif ($names.Count -gt 0) {
        # 沒指定就用第一個項目；共用電話簿通常只有寬頻連線
        $Entry = $names[0]; $found = $candidate; break
    }
}
if (-not $found) { Write-Log "找不到撥號項目「$Entry」（查過：$($PhonebookCandidates -join '、')）"; exit 1 }
$Phonebook = $found
Write-Log "使用撥號項目「$Entry」（電話簿：$Phonebook）"

$mutex = New-Object System.Threading.Mutex($false, 'Global\KolecionPppoeDdns')
if (-not $mutex.WaitOne(0)) { exit 0 }
try {
    # 1. 撥號（已連線就跳過）
    $dialed = $false
    $pppIp = Get-PppAddress
    if (-not $pppIp) {
        for ($i = 1; $i -le $DialRetries -and -not $pppIp; $i++) {
            $code = [KolecionRasDialer]::DialSaved($Phonebook, $Entry)
            Start-Sleep -Seconds 3
            $pppIp = Get-PppAddress
            if ($pppIp) { break }
            if ($code -eq -1) {
                Write-Log "「$Entry」沒有已儲存的帳號密碼：請手動連一次並勾選儲存密碼。"
                break
            }
            Write-Log "撥號「$Entry」失敗（第 $i 次，RAS 代碼 $code，電話簿 $Phonebook）"
            if ($code -eq 623) {
                Write-Log '623 = 電話簿裡找不到這個項目名稱，重試沒用：確認連線名稱與電話簿一致，或手動連一次「寬頻連線」並儲存密碼。'
                break
            }
            # 691/734 也可能是重開機後 ISP 那邊舊連線還沒釋放，不要中斷，照常重試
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
    if (-not ($dialed -or $ForceUpdate -or $publicIp -ne $lastIp)) {
        # IP 沒變也要確認 DDNS 容器在跑：它沒有 restart policy（避免開機時搶在撥號前更新），
        # Docker 重啟後只會由這裡補啟動。容器啟動時自己會更新一次 DNS。
        & docker info *> $null
        if ($LASTEXITCODE -eq 0 -and (& docker inspect -f '{{.State.Running}}' $Container 2>$null) -ne 'true') {
            Push-Location $RepoDir
            try { & docker compose up -d cloudflare-ddns *> $null } finally { Pop-Location }
            Write-Log "DDNS 容器沒在跑，已在 PPPoE 連線下啟動（$Container）"
        }
        exit 0
    }

    # 4. 撥號完成後才等 Docker 起來、啟動 DDNS 容器，然後立刻更新一次
    #    （容器沒有 restart policy，開機時不會自己搶在撥號前更新）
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
