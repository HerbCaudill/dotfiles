---
name: mini
description: "Operate the always-on Windows mini PC (mini): commands, setup, scheduled tasks, repo sync, and builds/tests. Not the Parallels VM (devresults-vm)."
---

# Mini (Windows mini PC)

An always-on Windows 11 Pro mini PC that hosts coding agents, especially for DevResults backend work, which needs Windows. AMD Ryzen 9 7940HS, 32 GB RAM, 1 TB SSD. Herb's account is the local administrator `MINI\herb`.

For user-facing previews, complete the MacBook delivery required by global AGENTS.md before reporting ready. For running sites, tunnel and verify the intended page from the Mac. For standalone HTML files, copy and open the file on the Mac when browser delivery is requested.

## Connecting

The machine is on Herb's tailnet as `mini`. The Mac's Home Manager SSH config has `mini` (port 22) and `mini-backup` (port 2222) entries. Both log in as `herb` with the Mac's ed25519 key. If the primary connection fails, try `ssh mini-backup` before asking Herb to intervene.

- **SSH** uses Windows OpenSSH Server. The default shell is Windows PowerShell 5.1; `pwsh` (7) is also installed. Admin keys live in `C:\ProgramData\ssh\administrators_authorized_keys`, which must be readable only by Administrators and SYSTEM.
- **Backup SSH** is the independent `sshd-backup` service on port 2222. Its Microsoft GitHub release binaries live in `C:\Program Files\OpenSSH-Backup\<release>` and its config and host key live in `C:\ProgramData\agent-access\backup`. It references the same authorized keys as the primary server and accepts key authentication only. Removing the Windows OpenSSH feature does not remove this service or its binaries.
- **Remote Desktop** is on. Herb uses the Windows App on the Mac with the host `mini`.
- Tailscale runs unattended, so the machine stays reachable after a reboot with nobody signed in.
- **Reaching the Mac:** `ssh mac` logs in as `herbcaudill@herbs-macbook-pro` with mini's `herb@mini` key. The host entry is in `home/.ssh/config.windows`, which the installer below copies to mini's `~/.ssh/config`. It can't be a link: Windows OpenSSH silently ignores a config other users can read, and files under `C:\Code` are readable by Authenticated Users. Re-run the installer after changing it. The Mac side – Remote Login, the authorized key, and no sleep on the power adapter – is in `nix/darwin/default.nix`. The Mac is unreachable while it sleeps, such as on battery or with the lid closed.
- **Starting T3 threads across machines:** each machine runs `tailscale serve --bg 3773`, which exposes its T3 server on the tailnet at `https://mini.tailcf8536.ts.net` and `https://herbs-macbook-pro.tailcf8536.ts.net`. Claude Code on each machine has a user-level MCP server for the other: `t3-mini` on the Mac and `t3-mac` on the mini. Both the serve and the MCP entry are recreated when missing, by `nix/home/t3-bridge.nix` on the Mac and `scripts/windows/install-t3-bridge.ps1` on the mini. Its `t3_thread_launch` and related tools act on the other machine's T3. Only Claude threads started after the server was added can see these tools. From an older thread, run a headless `claude -p` with the prompt on stdin and `--allowedTools "mcp__t3-mini__t3_thread_launch,…"`, because `--allowedTools` takes a variable number of arguments and swallows a trailing prompt. Launching a thread in a scratch project or a project with no default model requires an explicit `modelSelection`; get the model IDs from that server's `orchestrator_capabilities`. Codex does not have these servers. The sign-in expires after 30 days and has no refresh token. Check when each one runs out in the serving machine's `~/.t3/userdata/statev2.sqlite`: `select client_label, expires_at from auth_sessions where client_label like 'Claude Code (t3-%'`. To renew `t3-mini`, run `claude mcp login t3-mini` on the Mac. To renew `t3-mac`, the login must run on the mini, but Herb approves in the MacBook's browser, and the page then redirects to `localhost:46732` on the MacBook. Tunnel that port to the mini's listener and give the login a terminal: from the mini, run `tail -f /dev/null | ssh -tt mac 'ssh -tt -L 46732:localhost:46732 mini "claude mcp login t3-mac"' > login.log` in the background, take the authorize URL from `login.log`, and `ssh mac "open '<url>'"`. Clicking "Sign in" in T3's banner, or approving without the tunnel, fails silently. Herb approves with Full access. If the page asks for a pairing code, generate it on the machine that serves the page: on the Mac for `t3-mac`, on the mini (`ssh mini 't3 auth pairing create --ttl 15m'`) for `t3-mini`.

## Running commands

Quoting through SSH into PowerShell breaks easily. Use these patterns:

- **One-liners:** `ssh mini 'Get-Service sshd'`.
- **Several single-line statements:** pipe them to `powershell -NoProfile -Command -`. Stdin mode runs line by line, so a multi-line block such as `foreach { ... }` silently does nothing.
- **Anything with blocks, loops, or tricky quoting:** write a `.ps1` locally, copy it with `scp script.ps1 mini:C:/Users/herb/setup/`, then run `ssh mini 'powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\herb\setup\script.ps1'`.

SSH sessions are elevated, so admin changes work directly. An SSH session's PATH is fixed when the session starts. After installing something, start a new session or rebuild PATH from the registry:

```powershell
$env:Path = "$HOME\AppData\Local\mise\shims;" + [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
```

Windows ends child processes when the SSH session closes. For long work such as a big install, register a scheduled task and poll a log file instead of holding the session open. Run it as SYSTEM for machine-wide installers, or as `herb` with S4U for jobs that need Herb's profile.

UAC stays enabled (`EnableLUA=1`), with administrator elevation requests approved without prompting (`ConsentPromptBehaviorAdmin=0`) under `HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System`. Local agents can request an elevated process with `Start-Process -Verb RunAs` without Herb approving a dialog. This does not elevate an already running process; start an elevated shell when needed.

winget works over SSH. Pass `--accept-source-agreements --accept-package-agreements --disable-interactivity`.

## Layout

- `C:\Code` holds all repos, laid out like `~/Code` on the Mac. `C:\Users\herb\Code` is a junction to it, so `~/Code/...` paths from shared instructions resolve.
- `C:\Code\DevResults\devresults` is the DevResults application checkout. Other DevResults org repos (`e2e`, `viberesults`, `x3`, `toolkit`, `sdk`, `DevResults.wiki`, and so on) sit beside it in `C:\Code\DevResults`. `gh-sync` clones and pulls the ones pushed to GitHub in the last 30 days; older ones were cloned once and are not synced. It pulls the application repo but never pushes it.
- `C:\Code\HerbCaudill\*` holds Herb's repos, kept current by `gh-sync`.
- `C:\Users\herb\setup` holds setup scripts and logs.

## Dotfiles and agent config

`C:\Code\HerbCaudill\dotfiles` is a normal clone with `core.autocrlf=false`. Only the agent config applies on Windows. `scripts/windows/install-claude-shared-config.ps1 -RepoRoot C:\Code\HerbCaudill\dotfiles` symlinks the shared global instructions and skills into `~/.claude` and `~/.codex`, plus the Claude status line and `~/.ssh/config`. Because these are symlinks into the clone, a pull updates them. The mini keeps its own `~/.claude/settings.json` (it runs in `bypassPermissions` mode), so the installer copies only the repo file's `env` and `statusLine` keys into it. Rerun the installer when the list of linked items changes or when those keys change. The copied `CLAUDE_CODE_ENABLE_CFC=1` turns on Claude in Chrome for every session, including T3's. The extension it drives is in the mini's regular Chrome profile (Default, signed in to Herb's Google account, with 1Password), not the Agent Chrome profile that `install-agent-chrome.ps1` starts, whose Claude extension is not signed in. The mini's `~/.claude.json` records that browser as `chromeExtension.pairedDeviceId`. Both the mini's and the Mac's Chrome are on the same Claude bridge, so if a session ever reports two browsers or lands on the Mac's, select the Windows one with `select_browser`. The confirmation-screen option (`switch_browser`) tends to be answered from the Mac, where Herb is sitting. Regular Chrome is not started at logon, so it has to be open for the tools to work. Nix, launchd, and macOS-only sections do not apply.

Antigravity runs the `writer` role. Its CLI, `agy`, was installed with Google's `install.ps1` to `%LOCALAPPDATA%\agy\bin` (on the user PATH) and is signed in to Herb's Google account; the installer above links the shared instructions and skills into `~/.gemini/config`. T3's `antigravity` provider points at that binary through `providerInstances.antigravity.config.binaryPath` in `~/.t3/userdata/settings.json`, so it works without T3's managed ACP runtime and without a T3 restart to refresh PATH. `agy` 1.5+ serves ACP itself (`agy acp`). Check it with `llm run --role writer` and with T3's `orchestrator_capabilities`, which lists any provider constraint.

## Repo sync

The `gh-sync` scheduled task runs `home/.local/bin/gh-sync` from the dotfiles clone through Git Bash every 15 minutes, the same schedule as the macOS launchd agent. Its log is `%LOCALAPPDATA%\gh-sync.log`. It runs as `herb` with S4U, so it cannot read Windows Credential Manager. GitHub CLI must be signed in with `gh auth login --insecure-storage`, followed by `gh auth setup-git`. Re-register the task with `scripts/windows/register-gh-sync-task.ps1` from an elevated shell.

`gh-sync` also runs `bd sync` in each pushable repo whose beads database has a Dolt remote, so issues travel between machines on each repo's `refs/dolt/data`. `bd sync` shells out to the `dolt` CLI, so `C:\Program Files\Dolt\bin` must be on the user PATH. beads comes from winget (`GasTownHall.Beads`); the `beads-upgrade` task upgrades it daily and at sign-in. Re-register that task with `scripts/windows/register-beads-upgrade-task.ps1`; it logs to `%LOCALAPPDATA%\beads-upgrade.log`.

To get a local Mac branch onto the machine without GitHub, push over SSH: `git push --receive-pack='git receive-pack' mini:C:/Code/DevResults/devresults <branch>`. The target repo needs `receive.denyCurrentBranch updateInstead` to update a checked-out branch.

## Shared agent transcripts

The private `HerbCaudill/agent-transcripts` clone at `C:\Code\HerbCaudill\agent-transcripts` shares compressed text JSONL conversations with the MacBook. Readable conversation and tool text are retained; binary payloads are replaced with markers, and raw logs remain untouched. Its local Git config sets `agentTranscripts.machine` to `mini`. The `agent-transcripts-sync` scheduled task runs every 15 minutes under Herb's account with S4U, using PowerShell 7 and the newest supported Node installed by mise. It uploads mini's snapshot and retrieves the shared branch; no SSH connection to the MacBook is needed. Its log is `%LOCALAPPDATA%\agent-transcripts-sync.log`.

For a manual run, invoke `scripts/windows/sync-agent-transcripts.ps1` in the dotfiles clone. Re-register the task with `scripts/windows/register-agent-transcripts-task.ps1`. The read-agent-sessions skill can query `--machine macbook`, `--machine mini`, or `--machine all` from this clone while either computer is offline. Use `--machine local` for live mini sessions. See `docs/agent-transcripts.md` in dotfiles for recovery.

## Personal automation

The managed Tasks peer runs as the interactive `tasks-agent` task in Herb's automatically signed-in desktop session. S4U and SSH clients connect to that same peer; they do not need the Mac. Use the `tasks` skill for space checks, converged reads and receipt recovery. Never copy or reset its storage to resolve a transport failure. Windows clients use a revision-bound, hash-checked CLI bundle outside the immutable release to avoid pnpm junction failures over elevated SSH.

Herb's Gmail triage runs here as two S4U tasks from the dotfiles clone: `email-processing` hourly from 07:00 to 23:00 and `email-processing-propose` daily at 06:30, both logging to `%LOCALAPPDATA%\email-processing.log`. The hourly run is log-only until Herb says to switch archiving on. Re-register both with `scripts/windows/register-email-processing-tasks.ps1` from an elevated shell, adding `-Archive` for the switch. The `email-processing` skill covers commands, data and approvals.

`C:\Code\HerbCaudill\leo` owns the Windows job runner at `scripts/windows/runBriefingJob.ps1`. `Inbox intake` runs hourly through S4U; `Inbox research` is an independent S4U task with no fixed runtime limit. `Morning briefing` runs daily at 07:00 in the interactive desktop for Obsidian and authenticated Agent Chrome. The Mac morning LaunchAgent is disabled after the verified mini publication. Check `C:\Users\herb\setup\mini-migration-status.md` for the separate evidence and parity cutover gates; do not enable duplicate morning jobs.

Obsidian Sync is the mini's sole vault sync method at `C:\Code\HerbCaudill\notes`; Windows gh-sync excludes that repository. The mini never commits the vault; the Mac's `obsidian-sync` job does. Obsidian Git is off on the mini through its "Disable on this device" setting, which lives in Obsidian's local storage and doesn't sync. The checkout's `core.hooksPath` points at `scripts/windows/notes-git-hooks`, which refuses commits, merges and pushes there and logs each attempt to `~/.local/state/notes-vault/git-blocked.log` for Leo's heartbeat. Signal reads use sigtop's Windows key store. Browser sources use the dedicated Agent Chrome profile on loopback9223. The Mac retains an hourly source-only job through its existing Full Disk Access launcher: undated Reminders go to Tasks, and recent Apple Messages are exported to the mini. A sleeping Mac leaves a stale Messages artifact, which the briefing must label stale.

The Windows communications lane explicitly configures its pinned Chrome DevTools MCP connection to Agent Chrome; it does not depend on global Codex MCP registration. From the `leo` repo, `pnpm browser:health` checks existing account renderers without activating tabs. The morning runner logs this check and continues if a browser source is unavailable. A responsive renderer does not establish sign-in, completed sync, or full history. See `leo/docs/windows-briefing.md` for the connection settings. Follow the browser-use and messaging skills for recovery and data-access discovery; keep experimental readers outside the production briefing until approved.

## DevResults toolchain

The machine has Visual Studio 2026 Professional with the ASP.NET, .NET desktop, and .NET Framework 4.8 components, plus Git, PowerShell 7, GitHub CLI, mise (which provides Node and just), pnpm through corepack, NuGet, and SSMS. Developer Mode and long paths are on. Run repo commands from `C:\Code\DevResults\devresults` with `just`, following the repo's `AGENTS.md`. `.env.local` points `just` at Visual Studio's MSBuild and VSTest. The `setup-check` skill in the DevResults repo verifies the toolchain.

SQL Server 2025 Standard Developer runs as the default instance (`Server=.`), and `MINI\herb` is sysadmin. `sqlcmd` is not installed; from PowerShell, use `System.Data.SqlClient.SqlConnection` with `Integrated Security=true`.

Builds and unit tests need no database: `just nuget`, `just msbuild DevResults.sln -t:Build -p:Configuration=Debug -v:minimal`, `just vstest <test dlls>`, `just build-client`, and `just test` all pass there. The primary site runs at `https://<instance>.devlocal.us:8443` on the mini, from IIS Express on HTTP port 80 and HTTPS loopback port 8443, with Azurite for blob storage. Tailscale owns the mini’s tailnet port 443 for T3. On the Mac, the managed `devlocal-mini` DNS/tunnel service resolves `*.devlocal.us` to `127.0.0.2` and forwards port 443 to the mini’s 8443, so the usual portless HTTPS URLs work. Isolated `drenv` environments keep their own allocated ports and private data; forward legacy ports on Mac `127.0.0.2` and VibeResults ports on `127.0.0.1`, without redirecting them to the primary site. The `DevResults site` scheduled task runs the managed supervisor from dotfiles' `scripts/windows/primary-site` (see its README), which starts one Azurite on the primary data folder, checks it, then starts IIS Express; its `status.json` and logs are in `%LOCALAPPDATA%\devresults-site`. It starts one minute after boot. If the site is down, start it with `Start-ScheduledTask 'DevResults site'`. To stop it, stop the task and end the Azurite and IIS PIDs in `status.json`. Never start another Azurite on ports 10000–10002. The first request after a build takes about 90 seconds to compile. The IIS Express config at `.vs\DevResults\config\applicationhost.config` and the Let's Encrypt `devlocal.us` certificate came from the VM. The primary certificate is now bound to `127.0.0.1:8443`; update that binding as well when renewing it. The certificate expires 2026-12-24; renew it with the repo's `ConfigureTls.ps1`, which needs the Cloudflare API token.

Scheduled tasks must call `C:\Program Files\PowerShell\7\pwsh.exe`, the machine-wide install. The Store-style `pwsh` alias under `WindowsApps` does not resolve in S4U tasks.

The `dev` and `e2e` databases were restored from the Parallels VM on 2026-10-15, and `DevResults\SecureSettings.config` was copied from it. To refresh a database, back it up on the VM `WITH COPY_ONLY, COMPRESSION`, copy the `.bak` through the Mac to a path without spaces, grant `NT SERVICE\MSSQLSERVER` read access, and restore it with `MOVE` to the default data folder.

## Isolated DevResults and VibeResults stacks

Use `drenv` for parallel agent work rather than sharing the main checkout or backend. The managed native entry point is `%USERPROFILE%\.local\bin\drenv.cmd`. It defaults to mini; from the Mac use `drenv --host mini`. Both submit to the same mini registry at `C:\DevResultsEnvironments\registry`. See [the mini environment guide](../../../../scripts/devresults-environments/MINI.md) and the `devresults` skill for commands.

Each environment has legacy source in `C:\DevResultsEnvironments\source\<id>`, an optional VibeResults worktree in `C:\DevResultsEnvironments\vibe\<id>`, and private deployed files, SQL, blobs, cache, temp and mail under `C:\DevResultsEnvironments\runtime\<id>`. Worktrees use private Git stores. VibeResults receives its own `node_modules` and copies of `.cert` and `.env.local` from the selected source checkout. Never link its dependency tree to the primary checkout.

The `drenv mini controller` scheduled task handles elevated SQL, HTTP.sys and task registration. Dependency installs, legacy client watch and VibeResults servers use limited S4U tasks under Herb. Elevated SSH cannot reliably traverse pnpm junctions created by a limited process: Windows error 448 means "untrusted mount point." Use the managed workers instead of running `pnpm install` or a dev server over SSH. They use machine-wide PowerShell 7 and explicit `mise exec node@24 --`; .NET Framework schema checks use a separate Windows PowerShell 5 subprocess with its own module path.

Requests survive SSH disconnection. The CLI prints a request UUID; `drenv --host mini request <UUID>` reads its receipt. Repeating an identical command attaches to an active request. One expensive lifecycle operation runs at a time to bound RAM use; independent runtime tasks run concurrently. Logs live beside the source ownership receipts (`<worktree>.drenv-source`), and `status <id>` reports both sides and the client watcher. Do not delete locks or kill all Node/IIS processes to recover an environment.

The mini's heavy test capacity is reserved for DevResults parity verification (Herb, 2026-11-17): the e2e lanes, the parity build/record permit and SQL Server. Other `devresults-next` work on the mini may edit and commit in its own worktree, but runs builds, Storybook, Vitest browser runs and Playwright on the MacBook. Never work in the shared checkout `C:\Code\DevResults\devresults-next` or in parity's own clone `C:\Code\DevResults\parity`, and never ask the parity coordinator for the permit.

The primary `DevResults site` and `VibeResults dev` tasks remain separate. Do not restart them, reuse 443/9443, touch the e2e lanes on 20415/20615/21415, or modify `C:\Users\herb\setup\mini-migration.md` to prepare an isolated stack. `drenv url <id>` returns assigned origins and Mac SSH forwards. Forward both HTTPS ports unchanged for side-by-side viewing; closing a forward does not stop the remote stack.

## Maintenance

- Windows Update installs automatically and may reboot only on Sundays at 4 AM. Active hours are 6 AM to midnight, and feature updates wait 90 days. These are set as policy under `HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate`.
- Maintenance restart (Herb, November 9, 2026): the AMD graphics driver leaks kernel memory every time a process starts. AMD is aware of the bug but has no fix yet. Until a fix ships, `mini-maintenance-restart` runs nightly at 02:00. It checks AMD's release notes for a newer Adrenalin release and leaves a line in `~/.local/state/mini-maintenance/notices.md` when one appears; it never installs drivers. Once the mini has been up for 60 hours, it disables `Leo heartbeat`, asks every running T3 session to pause, waits up to 45 minutes for sessions, job tasks, builds and tests to finish, and then restarts. If anything is still busy, it resumes the sessions and tries again the next night. `mini-maintenance-resume` runs 3 minutes after startup: it starts `VibeResults dev` and `Obsidian desktop`, tells the paused sessions to continue and enables the heartbeat again. When Herb asks for a restart now, `Start-ScheduledTask mini-maintenance-restart-now` does the same pause, wait and restart, skipping the night window and the uptime and desktop checks; if work is still busy after 45 minutes it resumes the sessions and doesn't restart. Code: `scripts/maintenance/restart.ts` (`dry-run` reports without acting); register with `scripts/windows/register-maintenance-tasks.ps1` from an elevated shell; log: `~/.local/state/mini-maintenance/maintenance.log`. Remove all three tasks once a driver without the leak is installed.
- AMD Adrenalin 26.11.2 (driver 32.0.32029.2010) was installed on November 20, 2026 (Herb asked), after a restart cleared pending file renames that made the installer refuse with error 206. Its release notes list the leak as a known issue, so it may not fix it. Right after the restart the nonpaged pool was 673 MB, against 2.5 GB after 40 hours on the old driver. If it stays flat across a few days of normal work, the leak is fixed and the maintenance tasks can go. To install a driver silently, extract the installer with 7-Zip and run `Setup.exe -INSTALL -LOG <path>` as SYSTEM from a scheduled task. Swapping the display driver kills the `T3 desktop` process, and neither the watchdog nor `mini-maintenance-resume` restarts it, so start that task afterward.
- T3 watchdog (Herb, November 19, 2026): the mini's T3 server has hung twice with the process alive but answering nothing, even locally, which the Mac shows as a disconnected mini. On November 19 its Node I/O thread pool stuck in kernel waits, so file reads, logging and DNS lookups all stalled; the trigger wasn't found. The `t3-watchdog` task probes `http://127.0.0.1:3773/.well-known/t3/environment` every minute and, after five minutes without an answer, logs diagnostics and restarts the `T3 desktop` task. That ends any agent turns in progress. It stands aside during the maintenance restart. After three restarts in three hours it stops and leaves a line in `~/.local/state/mini-maintenance/notices.md`. Code: `scripts/t3-watchdog/`; register with `scripts/windows/register-t3-watchdog-task.ps1` from an elevated shell; log: `~/.local/state/t3-watchdog/watchdog.log`, which records only changes.
- The machine never sleeps or hibernates on AC power.
- Microsoft Defender excludes `C:\Code` and its junction `C:\Users\herb\Code` (Herb, November 18, 2026), along with SQL Server data, e2e and Playwright caches, `C:\DevResultsEnvironments` and `~\.t3\worktrees`. The exclusions were added by hand with `Add-MpPreference -ExclusionPath`; no script manages them. Without the `C:\Code` exclusion, Defender used about three cores scanning `node_modules` during parity builds, which helped stall the mini's T3 server long enough for the Mac to drop its connection. Check with `(Get-MpPreference).ExclusionPath`.
- Agents may reboot without asking only when the mini is idle: nobody signed in over Remote Desktop (including disconnected sessions), no other agent sessions, and no builds or tests running. SSH, Tailscale, and the scheduled tasks come back without a sign-in. Do not reboot when any check is uncertain. Leo has one separate standing permission, for when memory is blocking e2e; its conditions are in `leo/Goals.md` in the vault, and no one else may use it.

### SSH repair watchdog

Run `scripts/windows/setup-agent-access.ps1` in the dotfiles clone from an elevated PowerShell 7 shell to install or refresh agent access. It preserves `C:\ProgramData\ssh`, installs the backup server, repairs the Windows capability, services and firewall rules, sets automatic startup and failure recovery, applies the UAC policy, and registers `agent-access-watchdog`. It does not reboot, including when Windows reports a pending restart.

The watchdog runs as SYSTEM at startup and every five minutes from a protected copy at `C:\ProgramData\agent-access\setup-agent-access.ps1 -RepairOnly`, independent of Git sync. It repairs both servers separately, so a Windows servicing failure does not prevent backup access. Setup must be rerun after updating the repo script to refresh this protected copy. Logs with UTC timestamps are at `C:\ProgramData\agent-access\watchdog.log` (previous log: `watchdog.log.1`, rotated at 10 MB).

```powershell
Get-Service sshd, sshd-backup
Get-ScheduledTask -TaskName agent-access-watchdog
Get-ScheduledTaskInfo -TaskName agent-access-watchdog
Get-Content C:\ProgramData\agent-access\watchdog.log -Tail 60
Start-ScheduledTask -TaskName agent-access-watchdog
```

To verify recovery, connect through `mini-backup`, ensure no other primary SSH sessions need the listener, stop `sshd`, and leave the scheduled task alone. Check that it starts `sshd` again within five minutes and records the repair. Never stop both servers together.

### Before rebooting

Run these from an elevated SSH session immediately before a proposed reboot:

```powershell
quser.exe
Get-NetTCPConnection -State Established -LocalPort 22,2222 -ErrorAction SilentlyContinue |
  Select-Object LocalPort, RemoteAddress, RemotePort, OwningProcess
Get-CimInstance Win32_Process |
  Where-Object {
    $_.Name -match '^(claude|codex|pi|MSBuild|VSTest.Console|testhost|dotnet|node|npm|pnpm|just|nunit|xunit|csc|vbcsccompiler)(\.exe)?$' -or
    $_.CommandLine -match 'playwright|vitest|vstest|[ /\\]pi[ /\\]|agent.*run|build-client'
  } | Select-Object ProcessId, ParentProcessId, Name, CommandLine
Get-ScheduledTask | Where-Object State -eq Running | Select-Object TaskPath, TaskName
```

Any signed-in user reported by `quser` blocks an unattended reboot; an RDP session marked `Disc` still counts. An explicit `No User exists` response is expected when idle; access-denied or other errors do not prove idleness. The only allowed SSH connection is your own maintenance session. Inspect matching processes and running tasks for agents, builds and tests; do not treat low CPU usage as proof that an agent is inactive. Account for local agents and background tasks as well as SSH connections. If there is other work or an ambiguous process, wait and check again.

After all checks pass, record a specific reason before restarting. Windows also records the comment in System event 1074:

```powershell
$reason = 'Agent maintenance: <specific reason>; idle checks passed, no RDP users or other agents/builds/tests.'
Add-Content C:\ProgramData\agent-access\reboots.log "$([DateTime]::UtcNow.ToString('o')) $reason"
shutdown.exe /r /t 0 /d p:4:1 /c $reason
```
