param(
    [Parameter(Mandatory)][ValidatePattern('^/[^"\r\n]+$')][string]$Node
)

$ErrorActionPreference = 'Stop'
$taskName = 'Plunode-ProductManagement'
$description = 'Start local Plunode product management at Windows sign-in.'
$existing = Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing -and $existing.Description -ne $description) { throw "Task name already in use: $taskName" }

$repo = Convert-Path -LiteralPath (Join-Path $PSScriptRoot '../..')
if ($repo -notmatch '^\\\\(?:wsl\.localhost|wsl\$)\\([A-Za-z0-9._-]+)\\(.+)$') {
    throw 'Run the installer from the WSL repository in Windows PowerShell.'
}
$distribution = $Matches[1]
$linuxRepo = '/' + $Matches[2].Replace('\', '/')
$wsl = Join-Path $env:SystemRoot 'System32\wsl.exe'
$expectedNode = (Get-Content -LiteralPath (Join-Path $repo '.nvmrc') -Raw).Trim().TrimStart('v')
$actualNode = & $wsl -d $distribution --exec $Node --version
if ($LASTEXITCODE -ne 0 -or "$actualNode".Trim() -ne "v$expectedNode") {
    throw "Select a persistent WSL Node v$expectedNode executable with -Node."
}
$python = & python -c 'import sys; print(sys.executable)'
if ($LASTEXITCODE -ne 0 -or -not $python) { throw 'Windows Python is required.' }
$pythonw = Join-Path (Split-Path -Parent $python.Trim()) 'pythonw.exe'
if (-not (Test-Path -LiteralPath $pythonw -PathType Leaf)) { throw 'Windows pythonw.exe is required.' }
$launcher = Convert-Path -LiteralPath (Join-Path $PSScriptRoot 'start.py')
$arguments = '-B "{0}" "{1}" "{2}" "{3}"' -f $launcher, $distribution, $linuxRepo, $Node
$action = New-ScheduledTaskAction -Execute $pythonw -Argument $arguments -WorkingDirectory $env:USERPROFILE
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskPath '\' -TaskName $taskName -Description $description -Action $action `
    -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskPath '\' -TaskName $taskName
