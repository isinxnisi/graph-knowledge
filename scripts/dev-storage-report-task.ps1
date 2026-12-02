param(
    [ValidateSet('Install', 'Status', 'Run', 'Open')][string]$Mode = 'Status',
    [ValidatePattern('^[A-Za-z0-9._-]+$')][string]$Distribution = 'Ubuntu',
    [ValidatePattern('^/home/[A-Za-z0-9_./-]+$')][string]$Repository = '/home/isinxnisi/1.projects/7.graph-knowledge'
)
$ErrorActionPreference = 'Stop'
$name = 'Plunode-DevStorageReport'
$description = 'Plunode: daily read-only development PC storage report.'
$folder = Join-Path $env:LOCALAPPDATA 'Plunode\dev-storage\monitor'
$configPath = Join-Path $folder 'location.json'
$reportPath = Join-Path $folder 'latest.html'

if ($Mode -eq 'Open') {
    Invoke-Item -LiteralPath $reportPath
    return
}

if ($Mode -eq 'Run') {
    $config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
    try {
        $runLock = [IO.File]::Open((Join-Path $folder 'report.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        if (($_.Exception.HResult -band 0xFFFF) -eq 32) { exit 0 }
        throw
    }
    try {
        & $config.python -B (Join-Path $folder 'dev_storage_report.py') --distribution $config.distribution --repository $config.repository --folder $folder *> (Join-Path $folder 'last-run.log')
        exit $LASTEXITCODE
    } finally { $runLock.Dispose() }
}

$current = Get-ScheduledTask -TaskPath '\' -TaskName $name -ErrorAction SilentlyContinue
if ($Mode -eq 'Install') {
    if ($current -and ($current.Description -ne $description -or $current.State -eq 'Running')) {
        throw 'The existing task is owned by another installation or is currently running.'
    }
    if ($Repository.Split('/') -contains '..') { throw 'Expected an absolute WSL project directory.' }
    $python = (Get-Command python.exe -CommandType Application | Select-Object -First 1).Source
    & $python -c 'import sys; sys.exit(sys.version_info < (3, 9))'
    if ($LASTEXITCODE -ne 0) { throw 'Windows Python 3.9 or later is required.' }
    & wsl.exe -d $Distribution --cd $Repository --exec /usr/bin/test -f scripts/dev_storage_report.py
    if ($LASTEXITCODE -ne 0) { throw 'The WSL storage probe could not be found.' }

    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    Copy-Item -LiteralPath $PSCommandPath -Destination (Join-Path $folder 'runner.ps1') -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'dev_storage_report.py') -Destination $folder -Force
    $launcher = Join-Path $folder 'launcher.wsf'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'work-status-launcher.wsf') -Destination $launcher -Force
    @{python=$python; distribution=$Distribution; repository=$Repository} | ConvertTo-Json | Set-Content -LiteralPath $configPath -Encoding UTF8
    $action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\wscript.exe') -Argument ('//B //NoLogo "' + $launcher + '"') -WorkingDirectory $folder
    $trigger = New-ScheduledTaskTrigger -Daily -At '12:45'
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
    if ($current) {
        $settings.Enabled = $current.Settings.Enabled
        Set-ScheduledTask -TaskPath '\' -TaskName $name -Action $action -Trigger $trigger -Settings $settings | Out-Null
    } else {
        Register-ScheduledTask -TaskPath '\' -TaskName $name -Description $description -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
    }
    $shortcutPath = Join-Path ([Environment]::GetFolderPath('Programs')) 'Plunode Storage Monitor.lnk'
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $reportPath
    $shortcut.WorkingDirectory = $folder
    $shortcut.Save()
    $current = Get-ScheduledTask -TaskPath '\' -TaskName $name
}
if ($current) {
    Get-ScheduledTaskInfo -TaskPath '\' -TaskName $name | Select-Object TaskName,LastRunTime,LastTaskResult,NextRunTime
    Write-Output $reportPath
} else {
    Write-Output 'Storage report task has not been installed.'
}
