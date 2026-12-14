param(
  [string]$RepoRoot = "C:\Code\HerbCaudill\dotfiles",
  [int]$IntervalHours = 4
)

# Registers the agent-harness-upgrade task, which runs scripts/agent-harness-upgrade/upgradeAgentHarnesses.ts every
# $IntervalHours and at sign-in to keep beads, Codex, Pi and Claude Code current. It replaces the old beads-upgrade
# task. winget needs an interactive user session, so the task runs as the signed-in user rather than S4U.
# Logs go to ~/.local/state/agent-harness-upgrade/upgrade.log.

$ErrorActionPreference = "Stop"

$node = (& mise.exe which node).Trim()
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $node)) { throw "Node runtime not found" }
$script = Join-Path $RepoRoot "scripts\agent-harness-upgrade\upgradeAgentHarnesses.ts"
if (-not (Test-Path -LiteralPath $script)) { throw "Upgrade script not found at $script" }
$state = Join-Path $env:USERPROFILE ".local\state\agent-harness-upgrade"
New-Item -ItemType Directory -Force $state | Out-Null
$log = Join-Path $state "upgrade.log"

# The scheduled task starts without the mise shims on PATH, and npm needs them to find node.
$command = "`$env:Path = '$env:LOCALAPPDATA\mise\shims;' + `$env:Path; & '$node' --experimental-strip-types --disable-warning=ExperimentalWarning '$script' *>> '$log'; exit `$LASTEXITCODE"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"$command`""
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$triggers = @(
  New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours $IntervalHours)
  New-ScheduledTaskTrigger -AtLogOn -User $user
)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -StartWhenAvailable -AllowStartIfOnBatteries

Register-ScheduledTask -TaskName "agent-harness-upgrade" -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force | Out-Null
Unregister-ScheduledTask -TaskName "beads-upgrade" -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Registered agent-harness-upgrade to run every $IntervalHours hours and at sign-in; log: $log"
