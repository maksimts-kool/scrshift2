# System-tray front end for the SCR real-time companion on Windows.
#
# Starts the companion (node.exe server.mjs) hidden and shows a tray icon for
# it: a coloured dot for the state (green = in SCR, amber = waiting for the
# game, red = problem), a tooltip, and a right-click menu with the companion's
# version and status, links to the shift generator, the companion's own log
# and the Roblox log folder, an update check, and quit (which stops the
# companion).
# Only built-in Windows Forms - nothing to install. Started by
# "Start Companion.bat"; keep this file ASCII (PowerShell 5.1 reads it as ANSI).

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Join-Path $here 'node.exe'
$server = Join-Path $here 'server.mjs'
$port = if ($env:RT_PORT) { $env:RT_PORT } else { '8788' }
$api = "http://127.0.0.1:$port/api/rt"
$site = 'https://scrshift2.vercel.app'
$releases = 'https://github.com/maksimts-kool/scrshift2/releases'
$script:version = $null
$script:appLog = $null
$script:update = $null       # last update-check result from the companion
$script:toldUpdate = $null   # version already announced in a balloon
$script:check = $null        # a "Check for updates" running in the background
$logDir = Join-Path $env:LOCALAPPDATA 'Roblox\logs'

# replace an instance that's already running (started twice)
try {
    Invoke-RestMethod -Method Post -Uri "$api/quit" -TimeoutSec 2 | Out-Null
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 150
        try { Invoke-RestMethod -Uri "$api/status" -TimeoutSec 1 | Out-Null } catch { break }
    }
} catch {}

$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $node
$psi.Arguments = '"' + $server + '"'
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardError = $true
$script:proc = [System.Diagnostics.Process]::Start($psi)

function New-StateIcon([int]$r, [int]$g, [int]$b) {
    $bmp = New-Object System.Drawing.Bitmap 32, 32
    $gr = [System.Drawing.Graphics]::FromImage($bmp)
    $gr.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $gr.Clear([System.Drawing.Color]::Transparent)
    $fill = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, $r, $g, $b))
    $gr.FillEllipse($fill, 0, 0, 31, 31)
    $white = [System.Drawing.Brushes]::White
    $gr.FillRectangle($white, 10, 6, 12, 17)      # train body
    $gr.FillRectangle($fill, 12, 9, 8, 5)         # windscreen
    $gr.FillEllipse($fill, 11, 17, 3, 3)          # lamps
    $gr.FillEllipse($fill, 18, 17, 3, 3)
    $gr.FillRectangle($white, 12, 24, 8, 2)       # skirt
    $gr.Dispose()
    return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}

$script:icons = @{
    ready   = New-StateIcon 46 158 79
    waiting = New-StateIcon 224 155 26
    problem = New-StateIcon 211 59 59
}

$script:tray = New-Object System.Windows.Forms.NotifyIcon
$script:tray.Icon = $script:icons.waiting
$script:tray.Text = 'SCR companion - starting'
$script:tray.Visible = $true

function Open-AppLog {
    if ($script:appLog -and (Test-Path $script:appLog)) { Start-Process notepad.exe $script:appLog }
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$script:versionItem = New-Object System.Windows.Forms.ToolStripMenuItem 'SCR companion'
$script:versionItem.Font = New-Object System.Drawing.Font($script:versionItem.Font, [System.Drawing.FontStyle]::Bold)
$script:versionItem.add_Click({
    if ($script:version) { Start-Process "$releases/tag/companion-v$($script:version)" } else { Start-Process $releases }
})
[void]$menu.Items.Add($script:versionItem)
$script:statusItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Status: Starting...'
$script:statusItem.add_Click({ Open-AppLog })
[void]$menu.Items.Add($script:statusItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$open = New-Object System.Windows.Forms.ToolStripMenuItem 'Open shift generator'
$open.add_Click({ Start-Process $site })
[void]$menu.Items.Add($open)
$script:appLogItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Open companion log'
$script:appLogItem.Enabled = $false
$script:appLogItem.add_Click({ Open-AppLog })
[void]$menu.Items.Add($script:appLogItem)
$logs = New-Object System.Windows.Forms.ToolStripMenuItem 'Open Roblox log folder'
$logs.add_Click({ if (Test-Path $logDir) { Start-Process explorer.exe $logDir } })
[void]$menu.Items.Add($logs)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$script:updateItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Check for updates'
$script:updateItem.add_Click({
    if ($script:update -and $script:update.available) { Start-Process $script:update.url }
    else { Start-UpdateCheck }
})
[void]$menu.Items.Add($script:updateItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$quit = New-Object System.Windows.Forms.ToolStripMenuItem 'Quit companion'
$quit.add_Click({ Stop-Companion })
[void]$menu.Items.Add($quit)
$script:tray.ContextMenuStrip = $menu
$script:tray.add_MouseClick({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Start-Process $site }
})

function Set-State([string]$state, [string]$text) {
    $script:tray.Icon = $script:icons[$state]
    $tip = "SCR companion - $text"
    if ($script:update -and $script:update.available) { $tip = "SCR companion - update v$($script:update.latest) - $text" }
    if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }   # NotifyIcon limit
    $script:tray.Text = $tip
    $script:statusItem.Text = "Status: $text"
}

function Set-Update($upd) {
    if (-not $upd) { return }
    $script:update = $upd
    if ($script:check) { return }   # label stays "Checking..." until that finishes
    if ($upd.available) {
        $script:updateItem.Text = "Download update v$($upd.latest)..."
        if ($upd.latest -ne $script:toldUpdate) {
            $script:toldUpdate = $upd.latest
            $script:tray.ShowBalloonTip(8000, "SCR companion v$($upd.latest) is out",
                "You have v$($upd.current). Right-click the tray icon to download it.",
                [System.Windows.Forms.ToolTipIcon]::Info)
        }
    } else {
        $script:updateItem.Text = 'Check for updates'
    }
}

# GitHub can take a few seconds: ask the companion in a background runspace so
# the menu doesn't freeze; Update-Status picks up the answer
function Start-UpdateCheck {
    if ($script:check) { return }
    $ps = [System.Management.Automation.PowerShell]::Create()
    [void]$ps.AddScript({
        param($url)
        try { Invoke-RestMethod -Method Post -Uri $url -TimeoutSec 20 }
        catch { [pscustomobject]@{ failed = $_.Exception.Message } }
    }).AddArgument("$api/update-check")
    $script:check = @{ ps = $ps; handle = $ps.BeginInvoke() }
    $script:updateItem.Text = 'Checking for updates...'
    $script:updateItem.Enabled = $false
}

function Complete-UpdateCheck {
    if (-not $script:check -or -not $script:check.handle.IsCompleted) { return }
    $res = $script:check.ps.EndInvoke($script:check.handle) | Select-Object -First 1
    $script:check.ps.Dispose()
    $script:check = $null
    $script:updateItem.Enabled = $true
    if (-not $res -or $res.failed -or $res.update.error) {
        $why = 'no answer'
        if ($res -and $res.failed) { $why = $res.failed } elseif ($res) { $why = $res.update.error }
        $script:updateItem.Text = 'Check for updates'
        $script:tray.ShowBalloonTip(6000, "Couldn't check for updates", $why, [System.Windows.Forms.ToolTipIcon]::Warning)
        return
    }
    if ($res.update.available) {
        $script:toldUpdate = $null   # they asked: announce it again
    } else {
        $script:tray.ShowBalloonTip(5000, 'SCR companion is up to date',
            "v$($res.update.current) is the newest version.", [System.Windows.Forms.ToolTipIcon]::Info)
    }
    Set-Update $res.update
}

function Stop-Companion {
    $script:timer.Stop()
    if (-not $script:proc.HasExited) { $script:proc.Kill() }
    $script:tray.Visible = $false
    $script:tray.Dispose()
    [System.Windows.Forms.Application]::Exit()
}

function Update-Status {
    if ($script:proc.HasExited) {
        $err = $script:proc.StandardError.ReadToEnd()
        if ($err.Length -gt 200) { $err = $err.Substring($err.Length - 200) }
        if (-not $err) { $err = "exit code $($script:proc.ExitCode)" }
        if ($script:appLog) { $err = "$err`nDetails: $($script:appLog)" }
        $script:tray.ShowBalloonTip(8000, 'SCR companion stopped', $err, [System.Windows.Forms.ToolTipIcon]::Error)
        Start-Sleep -Seconds 8
        Stop-Companion
        return
    }
    try {
        $st = Invoke-RestMethod -Uri "$api/status" -TimeoutSec 1
    } catch {
        Set-State 'waiting' 'Starting...'
        return
    }
    $script:version = $st.version
    $script:appLog = $st.appLog
    $script:appLogItem.Enabled = [bool]$st.appLog
    if ($st.version) { $script:versionItem.Text = "SCR companion v$($st.version)" }
    Complete-UpdateCheck
    Set-Update $st.update
    $summary = if ($st.summary) { $st.summary } else { $st.phase }
    switch ($st.phase) {
        'ready'   { Set-State 'ready' $summary }
        'waiting' { Set-State 'waiting' $summary }
        'no-log'  { Set-State 'problem' $summary }
        'stopped' { try { Invoke-RestMethod -Method Post -Uri "$api/start" -TimeoutSec 1 | Out-Null } catch {} }
        default   { Set-State 'problem' $summary }
    }
}

$script:timer = New-Object System.Windows.Forms.Timer
$script:timer.Interval = 3000
$script:timer.add_Tick({ Update-Status })

# wait for the server to come up, then switch the log reader on
for ($i = 0; $i -lt 40; $i++) {
    if ($script:proc.HasExited) { break }
    try { Invoke-RestMethod -Method Post -Uri "$api/start" -TimeoutSec 1 | Out-Null; break } catch { Start-Sleep -Milliseconds 100 }
}
Update-Status
$script:timer.Start()
$script:tray.ShowBalloonTip(5000, 'SCR companion is running',
    "It sits in the tray (bottom right) - real time works while it's there. Right-click it to quit.",
    [System.Windows.Forms.ToolTipIcon]::Info)

[System.Windows.Forms.Application]::Run()
