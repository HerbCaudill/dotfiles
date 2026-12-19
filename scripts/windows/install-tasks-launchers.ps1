param([string]$RepoRoot = 'C:\Code\HerbCaudill\dotfiles')
$ErrorActionPreference = 'Stop'
$env:Path = "$env:USERPROFILE\AppData\Local\mise\shims;" + $env:Path
$node = (& mise which node).Trim()
if ((& $node --version) -notlike 'v24.*') { throw 'Tasks requires Node 24.' }
$bin = Join-Path $env:USERPROFILE '.local\bin'
New-Item -ItemType Directory -Path $bin -Force | Out-Null
foreach ($entry in @(@{Name='tasks'; Source='windowsCli.ts'}, @{Name='tasks-agent'; Source='windowsMain.ts'})) {
  $source = Join-Path $RepoRoot "scripts\tasks-agent\$($entry.Source)"
  Set-Content -LiteralPath (Join-Path $bin "$($entry.Name).cmd") -Encoding ascii -Value '@echo off', "`"$node`" `"$source`" %*"
  # Git Bash and other POSIX shells don't run .cmd files by bare name, so each launcher also gets a shell script.
  $posix = "#!/bin/sh`nexec `"$($node -replace '\\', '/')`" `"$($source -replace '\\', '/')`" `"`$@`"`n"
  [IO.File]::WriteAllText((Join-Path $bin $entry.Name), $posix, [Text.UTF8Encoding]::new($false))
}
Write-Output "Installed tasks and tasks-agent launchers for cmd, PowerShell and POSIX shells in $bin."
