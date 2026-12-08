---
name: devresults
description: "Use only for the DevResults application repo (primary Mac checkout ~/Code/DevResults/DevResults), never sibling repos."
---

# DevResults

## Scope

This skill applies only to the DevResults application repository at `~/Code/DevResults/DevResults` and its worktrees or clones. Do not trigger it merely because another repository is somewhere under `~/Code/DevResults`.

## Overview

DevResults is a Windows-native .NET/SQL Server application. Keep builds, tests, IIS Express and SQL Server verification on the selected Windows host. Prefer the mini for native agent work that must continue when the Mac sleeps; load the `mini` skill. Existing primary VM and paired Mac/VM workflows remain available. Never move work into a shared primary checkout to avoid environment setup.

## Quick Reference

| Need                       | Default approach                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Work in the repo           | Edit in a separate macOS clone and sync to Windows with `drsync`, or SSH to `devresults-vm` for Windows-only work                 |
| Query dev SQL Server       | Use the `sql-server-dev` skill from macOS                                                                                         |
| Run the web app            | Use IIS Express in the Windows VM                                                                                                 |
| Test browser behavior      | Open the VM-hosted app URL from macOS when reachable                                                                              |
| Verify logged-in app state | Use Herb's logged-in Chrome through Browse (see `browser-use`) — don't fight cookie auth with curl/bearer tokens on non-API pages |
| Edit files                 | Prefer a separate macOS clone synced with `drsync`; never edit through the mounted Windows checkout                               |
| Repo instructions          | Read `AGENTS.md` from the DevResults repo root                                                                                    |
| Repo-specific skills       | Check `.claude/skills` inside the DevResults repo                                                                                 |
| Common repo commands       | Use `drsync <command>` from a macOS clone, or `dr <command>` for Windows-only commands                                            |

## Editing customer instances through the web UI

To modify a customer instance through the web UI, temporarily enable **DevResults Staff can edit** in the instance's settings. Staff login alone does not grant edit access. Check and record the original setting before changing it, make only the authorized customer changes, and verify that they persisted. Restore the original staff-edit setting when finished and verify that restoration; if it was disabled before the work, leave it disabled afterward.

## Hard Rule: Never Use macOS Mounts for Repo Files

When working on DevResults from macOS, do not read, edit, patch, format, test, stage, commit, or run git against repo files through `/Volumes/[C] Windows 11/...` or any other Parallels shared-folder path.

If a DevResults path begins with `/Volumes/`, stop and switch to the Windows VM:

```bash
dr git status --short
```

Do not use `apply_patch` against the mounted Windows checkout. It can create AppleDouble `._*` files and disturb line endings. All source edits must happen inside the Windows VM.

It is OK to edit DevResults from a separate macOS clone that is not under `/Volumes`. Use Git to bridge that clone to the Windows VM checkout; Windows remains the source of truth for builds, tests, IIS Express, SQL Server behavior, and final verification.

## SSH

The macOS SSH config has:

```sshconfig
Host devresults-vm
    HostName 10.211.55.3
    User herbcaudill
```

Check connectivity with:

```bash
ssh devresults-vm '$PSVersionTable.PSVersion.ToString(); hostname; whoami; Get-Location'
```

The default SSH shell is Windows PowerShell 5.1, so use PowerShell syntax for remote commands.

## Personal isolated environments with `drenv`

### Native mini environments

Use `drenv --host mini` for independent agent environments on the mini. Native mini calls and Mac calls use the same authoritative Windows registry and operation locks. The mini controller runs requests through Task Scheduler, so a disconnected Mac or SSH client does not stop an operation. Use `drenv --host mini request <request UUID>` to inspect a submitted operation, or repeat the identical command to attach to its active request. On the mini, the installed command is `%USERPROFILE%\.local\bin\drenv.cmd`; native calls default to mini. Set `DRENV_HOST` only when a different persistent default is wanted.

```sh
drenv --host mini create my-change --source 'C:\Code\DevResults\devresults' --snapshot 'C:\DevResultsEnvironments\snapshots\dev-20261208\snapshot.json' --vibe-source 'C:\Code\DevResults\viberesults'
drenv --host mini start my-change
drenv --host mini status my-change
drenv --host mini url my-change
```

The snapshot path is on the mini, including when the command runs on the Mac. Use `dev-20261208` (captured December 8, 2026, with the `loura` instance) for new `dev` environments on either host. Older `dev` snapshots carry stale `PseudonymTranslations` rows from an unmerged branch, which show "Activity" terms once legacy includes the pseudonym catalog. Omit `--vibe-source` for legacy-only work; use `--vibe-revision <ref>` to select its initial committed revision. Edit legacy source at `C:\DevResultsEnvironments\source\<id>` and VibeResults at `C:\DevResultsEnvironments\vibe\<id>`. Each has a private Git store and editable worktree. Each VibeResults worktree has its own dependency installation and copies of `.cert` and `.env.local`. Do not use `dr` or `drsync` for these worktrees; those helpers still target the primary VM checkout.

Commit legacy changes before `drenv --host mini sync <id>`. Sync builds and reconciles only the owned deployment and catalog and leaves the stack stopped. For legacy frontend iteration, start `drenv --host mini watch <id>` once: its limited scheduled watcher publishes successful builds without restarting IIS and survives the caller. Stop it through the environment lifecycle before backend work. VibeResults uses its normal live dev server. After committing dependency changes, explicitly run `drenv --host mini install-vibe <id>`, then start the stack; ordinary start and video preparation do not reinstall packages or move source revisions.

`url` returns both origins and SSH commands. Forward the assigned ports unchanged to view them from the Mac, then use the returned `https://example.viberesults.dev:<port>` and legacy URL. A local listener must be verified as the expected tunnel; never borrow an occupied port. Cookies ignore ports, so environments viewed side by side on `devlocal.us` share one sign-in; when Herb needs separate sessions, run `drenv --host mini route <id> --name <label>` instead, which serves `https://<instance>.<label>.localhost` through the managed Portless proxy until interrupted. Stopping a tunnel leaves the mini stack running. The new mini range is 30000–39999; primary sites, e2e lanes and existing VM allocations remain separate. See the [mini guide](../../../../scripts/devresults-environments/MINI.md) for installation, task privileges, recovery and verification evidence.

### Existing paired Mac/VM environments

Use `drenv` on the Mac when Herb asks for a personal isolated environment. It is installed by Home Manager from `~/Code/HerbCaudill/dotfiles/scripts/devresults-environments/drenv.ts`. The [user guide](../../../../scripts/devresults-environments/USAGE.md) contains commands and prerequisites; [lifecycle details](../../../../scripts/devresults-environments/LIFECYCLE.md) describe the ownership and recovery rules. This personal workflow does not require changes to tracked DevResults scripts, configuration, instructions or team workflows.

For a DevResults showcase, follow showcase's preference for an already-running primary local site to demonstrate existing behavior, or the live app for a suitable read-only demonstration. Verify the relevant old behavior and comparison conditions; the site need not run the exact code baseline. Do not switch, rebuild, restart, or sync into a shared primary or review runtime to prepare a showcase. Multiple showcases should reuse a suitable existing-behavior site rather than each building the baseline.

Prepare and verify the target before beginning the walkthrough, keeping its environment at the target revision. Choose `drenv` automatically when the demonstration needs private or resettable data, preparing the target could disturb an existing primary or review runtime, or baseline and target require different database schemas. Herb does not need to request isolation separately. Isolation applies to the environment that needs it; an isolated target does not require an isolated baseline. Use a suitable local environment for demonstrations that change records, permissions, or workflows.

For an isolated environment, use `drenv` instead of this skill's primary-checkout `dr`/`drsync` workflow. Reuse an environment already owned by the showcase when suitable; otherwise create one at the target revision after checking the snapshot and capacity prerequisites below. Create an exact baseline environment only when the comparison requires it. Queue expensive builds and restores within the VM's capacity. If a prerequisite for required isolation is missing, report it rather than falling back to a shared runtime.

```sh
drenv create example-change --source ~/Code/DevResults/DevResults --snapshot ~/.local/state/drenv/snapshots/dev-20261208/snapshot.json
drenv create inl-change --preset inl --source ~/Code/DevResults/DevResults --snapshot /absolute/path/to/coordinated-inl-snapshot.json
drenv start example-change
drenv open example-change
```

Creation always starts on Mac and freezes an explicit revision (`--revision`, default `HEAD`). The default data source is `dev` / `example`; `--preset inl` selects `dev-inl` / `inl`. Restore into the environment's own catalog. The required initial receipt covers an immutable SQL/blob snapshot captured while all source writers were coordinated and paused. Its Git revision is capture provenance, not a required match for the selected build. Create, sync and reset compare the real schema fingerprint and automatically run the application's existing DbRefresh against the private owned catalog only when it differs. Use `drenv refresh-db <id>` for explicit preparation. Do not change stored schema hashes or relax the post-refresh verification gate. Never implicitly stop, snapshot or mutate a foreign primary/review runtime. If that receipt or disk capacity is missing, report the concrete prerequisite and preserve existing resources.

Edit and commit in `~/Code/DevResults/environments/<id>`. For frontend source changes, use the watch workflow below. When a full deployment is needed, use `drenv sync <id>` and `drenv start <id>`. Sync targets only the mapped native Windows worktree at `C:\DevResultsEnvironments\source\<id>` and leaves it stopped after rebuilding and schema verification. Existing `dr`/`drsync` retain their primary-checkout behavior; do not use them as the sync destination for a `drenv` worktree.

`start` manages the complete IIS/Azurite process tree. `open` uses normal Chrome with the accepted shared-cookie behavior. Ports are dynamically allocated; do not add fixed lanes or separate browser profiles. `status <id>` inspects live supervisor state, while `status` alone lists stored state. `snapshot <id>` captures only owned stopped data; `reset <id>` restores its original creation snapshot; `remove <id>` removes only verified owned resources. Both reset and removal discard owned data, so use them only within the requested scope.

Only when an exact baseline build is necessary and capacity prevents keeping both environments available, reuse one owned environment sequentially. Explain the constraint and expected transition before stage 1, record baseline evidence, build the target with `sync`, then `reset` to the immutable original snapshot before starting and validating the target. This fallback avoids simultaneous 40 GB INL catalogs and prevents baseline edits from carrying into the target. Refresh is reconciliation, not a complete reverse migration; extra unused columns may remain.

Use `recover <id>` for a provably abandoned operation, then retry the original command. Never bypass ownership checks by editing receipts or deleting ambiguous locks. Report which real build, schema, startup and cross-environment checks ran. A paired source fixture, a passing helper suite or a printed URL does not prove a working useful-data environment.

## `dr` Helper

From macOS, use `dr` to run commands from `C:\Code\DevResults` inside the Windows VM:

```bash
dr git status --short
dr pnpm test
dr git add DevResults/Web/Scripts/ng/directives/ReportTemplateIndex.html
dr git commit -m "ReportTemplateIndex: shrink template thumbnails"
```

For patch-style edits, apply the patch inside Windows:

```bash
dr git apply --whitespace=nowarn -
```

Pipe the patch on stdin. After applying, immediately run:

```bash
dr git status --short
```

## Windows Command Quoting

The `dr` helper is convenient for simple commands, but nested PowerShell quoting can break easily, especially with `$env:...`, pipes, script blocks, JSON, XML, regexes, or complex one-liners.

For anything beyond a simple command, prefer direct SSH:

```bash
ssh devresults-vm 'Get-ChildItem C:\Code\DevResults'
```

For longer commands, put the PowerShell in a temporary `.ps1` script and run it through SSH:

```bash
ssh devresults-vm 'powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\script.ps1'
```

If a `dr` command fails with strange quoting or parameter-binding errors, do not keep retrying small quoting variations. Switch to direct `ssh devresults-vm '...'` or a script file.

## `drsync` Helper

From a separate macOS DevResults clone, use `drsync` when you want to edit with normal macOS tools but execute in the Windows VM:

```bash
drsync git status --short
drsync pnpm test
drsync just build-client
```

`drsync` treats local commits as save points:

1. Refuses to run from `/Volumes/...`.
2. Finds the current macOS branch.
3. Refuses to sync if the Windows checkout has uncommitted changes.
4. Commits any local macOS changes with message `wip`.
5. Pushes `HEAD` to the matching WIP branch on `origin`.
6. Fetches and fast-forwards the Windows checkout to the WIP branch.
7. Runs the requested command inside `C:\Code\DevResults`.

Branch mapping inserts `wip` after the owner namespace: `herb/some-feature` syncs through `herb/wip/some-feature`. Existing WIP branches, such as `herb/wip/some-feature`, stay unchanged.

WIP commits are the logical equivalent of file saves. Before final delivery, squash or rewrite the WIP commits into a reasonable commit history on the real feature branch, such as `herb/some-feature`, then run verification from Windows and push that feature branch. Do not leave final work only on `herb/wip/...`.

For editor save hooks, use `drsync --background` instead of `drsync`. Background mode records a pending sync request and starts one detached worker per macOS clone. The worker waits for a short quiet period, runs one sync at a time, and queues a follow-up sync if more saves happen while it is running.

With the VS Code Run on Save extension, configure the macOS DevResults clone like this:

```json
{
  "emeraldwalk.runonsave": {
    "commands": [
      {
        "match": ".*",
        "cmd": "drsync --background"
      }
    ]
  }
}
```

Background sync logs are written under `~/.local/state/drsync/`.

## Frontend work: keep watch mode running

Frontend source work, including CSS, Angular templates, and client-side TypeScript or JavaScript, must use watch mode throughout implementation and review. Do not run a full site rebuild, `drenv sync`, or an IIS restart after each change, commit, review batch, or assistant turn. Committing and pushing do not require stopping watch mode.

For a paired environment under `~/Code/DevResults/environments/<id>`, start `drenv watch <id>` once the environment is running, or reuse its existing watcher. Saved browser-source edits in the native Mac worktree are transferred to a private Windows Vite watch workspace and successful builds are published to the existing runtime without stopping IIS. Wait for `Published client`, then refresh the target page and verify it. The paired Windows Git checkout remains clean at the deployed baseline; the running client includes the saved development overlay. Keep the watcher running while Herb reviews and sends follow-up changes, including between turns. Report verification against the published overlay accurately; it is sufficient for frontend review and does not require a full deployment to finish each request.

A full sync and restart is required for backend, dependency, build configuration, or non-source asset changes that watch mode cannot publish. It may also be done once for a specifically needed committed deployment after the overall frontend review is finished, but ending a turn or pushing a commit is not such a requirement. Before a necessary lifecycle operation, explain why the site must be interrupted, stop watch with Ctrl+C, then run `drenv sync <id>` followed by `drenv start <id>`. Resume watch mode if frontend iteration will continue. Do not apply `drsync` to paired environment worktrees. See [watch usage](../../../../scripts/devresults-environments/USAGE.md#watch-frontend-edits).

For the primary checkout, run Windows `just watch` (the Vite `build --watch` recipe) once and keep it alive while syncing frontend edits with `drsync`. Confirm the existing watcher belongs to the intended checkout before starting another. Prefer the paired-environment workflow when iterating on uncommitted Mac edits. No Vite dev server or hot reload replaces the IIS backend.

## Primary-checkout working pattern

The primary VM checkout (`C:\Code\DevResults`) is shared. It serves the VM site at `*.devlocal.us:8443` and is the backend for the VibeResults review server that `prepare-for-feedback` runs on the Mac. Switching its branch or rebuilding it breaks other agents' work and Herb's review session. Use a `drenv` environment for branch work by default. Use the primary checkout only when Herb asks for it or no other agent depends on it, and before you finish, put it back on `main`, rebuild, and confirm the login page loads.

1. Start in a separate macOS DevResults clone, not the mounted `/Volumes/...` path.
2. Read the repo root `AGENTS.md` before making changes.
3. Check the repo's `.claude/skills` directory and use any relevant repo-specific skills.
4. Edit, inspect, and stage changes in the macOS clone.
5. Use `drsync <command>` to save, push, sync, and run Windows-side commands.
6. Keep builds, tests, IIS Express, SQL Server behavior, and final browser verification tied to the Windows checkout.
7. Before reporting work complete, run `drsync git status --short --branch` or another `drsync` verification command from the macOS clone so the Windows checkout is synced and confirmed clean.
8. For UI or client work, browser-verifiable client freshness is also a completion gate: sync with `drsync`, run `drsync just build-client` unless an active `just watch` process is already rebuilding the client, then verify the target `*.devlocal.us` page in the browser so Herb and the agent can both see the updated Windows VM-served client.
9. Use `dr <command>` when you intentionally need a Windows-only command that should not sync macOS changes first.

## Backend Changes and IIS Express Freshness

After changing backend code that affects the running web app, especially API controllers, dependency injection registrations, models, `Web.config`, project files, or shared `DevResults.Core` / `DevResults.Api` code, run:

```bash
drsync just msbuild-app
```

before browser verification or asking Herb to test on `*.devlocal.us`.

Building `DevResults.Api`, `DevResults.Core`, or a test project is not enough for the VM-served IIS Express app. The running site loads assemblies from `DevResults\bin`, and `just msbuild-app` is the build that refreshes those assemblies.

## After Pulls, Rebases, and Merges

When a pull, rebase, merge, branch switch, or dependency update changes server-side project files, `packages.config`, `*.csproj`, `*.vbproj`, `Web.config`, `packages/`, or generated T4 outputs, refresh the Windows build output before trusting IIS Express:

```bash
dr just nuget
dr just msbuild-app
```

This prevents stale `DevResults\bin` assemblies from crashing app startup with binding errors such as `Could not load file or assembly 'Azure.Core'`. After the build, verify the target URL with a browser or `Invoke-WebRequest` before reporting the app is usable.

## Local TLS for `*.devlocal.us`

`*.devlocal.us` is served by IIS Express/HTTP.sys in the Windows VM using a local Let's Encrypt wildcard certificate. Cloudflare is only used for DNS-01 validation through Posh-ACME; the certificate itself is stored in the VM's LocalMachine certificate store and bound to `0.0.0.0:443`.

When Chrome shows certificate warnings for `*.devlocal.us`, first check the served certificate from macOS:

```bash
printf '' | openssl s_client -connect inl.devlocal.us:443 -servername inl.devlocal.us -showcerts 2>/tmp/devlocal_sclient.err | openssl x509 -noout -subject -issuer -dates -ext subjectAltName
```

On the VM, inspect the local cert and HTTP.sys binding:

```powershell
Get-ChildItem Cert:\LocalMachine\My | Where-Object { $_.Subject -like "*devlocal*" } | Select-Object Subject,Issuer,NotBefore,NotAfter,Thumbprint
netsh http show sslcert ipport=0.0.0.0:443
```

The DevResults wiki documents renewal by re-running the TLS setup script from an elevated Windows PowerShell prompt:

```powershell
cd C:\Code\DevResults
powershell -ExecutionPolicy Unrestricted .\ConfigureTls.ps1
```

Use the Cloudflare API token from 1Password when prompted. The certificate expires about every 3 months, so this is expected recurring maintenance.

## Concurrent runtime port allocation

Keep the established runtime lanes separate. Do not solve a collision by reusing another lane's server or by setting Playwright's `reuseExistingServer`; each process must prove it owns the server and data it expects.

| Lane                           | Windows HTTPS |            macOS/front-end port | Runtime and data                    |
| ------------------------------ | ------------: | ------------------------------: | ----------------------------------- |
| Primary DevResults             |         `443` |          VibeResults dev `9443` | `C:\Code\DevResults`, `dev`         |
| Legacy e2e                     |         `443` |                   tunnel `8443` | `C:\Code\e2e-runtime`, `e2e`        |
| VibeResults parity             |         `444` | tunnel `8444`, front end `9444` | `C:\Code\vibe-runtime`, `e2e-vibe`  |
| VibeResults fixture Playwright |          none |                front end `9445` | local deterministic fixtures        |
| Report convergence             |       `44400` |                  direct `44400` | `C:\Code\report-runtime`, `dev-inl` |

VibeResults normal development and legacy e2e can share Windows port `443` because they intentionally use the same primary backend; the macOS listeners remain distinct. Override VibeResults development with `APP_HTTPS_PORT`, its fixture suite with `APP_E2E_PORT`, and e2e tunnels with `HTTPS_PORT` plus the matching `DEVRESULTS_HTTPS_PORT`. Report commands use `BASE_URL=https://inl.devlocal.us:44400`. If a default port is occupied, first identify the owner with `lsof -nP -iTCP:<port> -sTCP:LISTEN` on macOS or `Get-NetTCPConnection -LocalPort <port> -State Listen` on Windows.

If renewing over SSH, note that the saved Posh-ACME `pluginargs.json` may fail to decrypt with `Key not valid for use in specified state` because DPAPI state differs from the original interactive Windows session. In that case, prefer the documented elevated PowerShell flow. If a remote workaround is necessary, back up `C:\Users\herbcaudill\AppData\Local\Posh-ACME\LE_PROD\3184500871\devlocal.us\pluginargs.json`, renew with a fresh Cloudflare token, bind the returned thumbprint to `0.0.0.0:443`, then restore the original encrypted `pluginargs.json` so the token is not left on disk in plain form.

## Guardrails

- Do not make the mounted Windows checkout your macOS working tree. Use a separate macOS clone when editing from macOS.
- Never write through the mounted `C:` volume. macOS can create AppleDouble sidecar files like `._Web.config`; if they appear during a task, delete only those generated sidecars before finishing.
- Avoid Parallels shared folders for git-owned source if line endings, casing, or path behavior matter.
- Do not normalize line endings broadly unless the user explicitly asks for a dedicated normalization change.
- Do not assume Unix shell syntax works over SSH; the login shell is PowerShell.
- Keep SQL credentials out of skill files and command output.
