This repo manages global configuration files with **Nix**, using `nix-darwin` for macOS system state and `home-manager` for user-level config.

## Global and project instructions

`home/.claude/AGENTS.md` is the shared global agent instructions file. Home Manager links it into `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`, Antigravity's `~/.gemini/config/AGENTS.md`, and T3 Code's Antigravity provider config (`~/.t3/userdata/providers/antigravity/<sha256("antigravity")>/config/AGENTS.md`). Likewise, `home/.claude/skills` is linked into Claude, Codex, Pi, and Antigravity via `nix/home/files.nix`. Only selected durable Claude config files are linked; runtime state such as transcripts, cache, telemetry, and backups should stay outside the repo. The root `AGENTS.md` in this repo is project-specific instructions for working within this repo.

## Key commands

```bash
# Apply the full macOS + home configuration. (Requires root. Run this after any changes to the configuration.)
pnpm nix:rebuild

# Run unit tests for repo-managed automation scripts
pnpm test

# Format the repo
pnpm format
```

Agents may run `pnpm nix:rebuild` themselves after changes that need the live macOS or Home Manager configuration to take effect. Run it in an interactive terminal/PTY so `sudo` can prompt the user for Touch ID or a password; do not ask the user to run it manually just to handle sudo.

## Structure

- `flake.nix` — top-level flake
- `nix/darwin/` — nix-darwin modules
- `nix/home/` — home-manager modules
- `home/` — source assets linked into `~/`
  - `.claude/` — durable Claude config, skills, and agents
  - `.local/bin/` — CLI scripts and wrappers
  - `.pi/agent/settings.json` — Pi settings
  - `.config/bd/config.yaml` — Beads defaults
  - `.oh-my-zsh/custom/themes/herb.zsh-theme` — custom theme source
  - `iterm2/` — repo-managed iTerm assets
- `scripts/` — repo automation and tests

## CLI scripts (`home/.local/bin/`)

These are installed into `~/.local/bin` by Home Manager rather than a custom symlink script.

### Headless LLM calls

`llm` runs a prompt with the harness, model and effort of a role from the model roles table in `home/.claude/AGENTS.md`. See `docs/llm.md`.

### Worktree helpers (Bash)

| Command                   | Description                                                |
| ------------------------- | ---------------------------------------------------------- |
| `wt <branch> [base]`      | Create worktree with new branch                            |
| `wtt <branch>`            | Create worktree tracking existing branch                   |
| `wtcd [branch]`           | Output worktree path (no args = main repo)                 |
| `wtls`                    | List worktrees with branch names and dirty markers         |
| `wtrm <branch> [-f] [-k]` | Remove worktree and optionally its branch                  |
| `wtclean`                 | Interactively remove worktrees for merged branches         |
| `wtclone <url> [name]`    | Clone repo optimized for worktrees (bare + git file setup) |
| `_wt_dir`                 | Helper: outputs worktree directory path for current repo   |

### Other tools

| Command                  | Description                                                                                                                                                          | Language |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `agent-transcripts-sync` | Sync compressed Claude Code, Codex, and Pi JSONL conversations through the private `HerbCaudill/agent-transcripts` repository                                        | Node.js  |
| `drsync`                 | Save the current macOS DevResults clone to a WIP branch, sync the Windows VM checkout, and run a Windows-side command                                                | Node.js  |
| `github-pr-task-sync`    | Poll GitHub notifications and capture assigned/review-requested PRs in Tasks                                                                                         | Node.js  |
| `gws-delegated`          | Run GWS commands with a short-lived domain-wide delegated token for Herb                                                                                             | Node.js  |
| `update-agent-harnesses` | Update Claude Code, Pi, Codex, and pnpm                                                                                                                             | Zsh      |
| `beads`                  | Wrapper for `bd`                                                                                                                                                     | Shell    |
| `gh-sync`                | Sync `~/Code/HerbCaudill` with all HerbCaudill repos, and `~/Code/DevResults` with DevResults repos pushed in the last 30 days, including each repo's beads database | Bash     |
| `gh-upload`              | Upload images and videos through a repo's web editor in the signed-in browser (via `browse`) and print GitHub's attachment tags or URLs, without posting anything    | Node.js  |
| `serena`                 | Invoke Serena CLI                                                                                                                                                    | Python   |
| `serena-mcp-server`      | Start the Serena MCP server                                                                                                                                          | Python   |
| `index-project`          | Invoke Serena's project indexing                                                                                                                                     | Python   |
| `morning-briefing`       | Run the repo-owned multi-agent briefing pipeline, save it to the daily note, and create a pinned Codex task                                                          | Node.js  |
| `tslsp`                  | Type-aware TypeScript code intelligence via tsgo; self-installs into `~/.local/share/tslsp` with npm (pnpm's global layout breaks its tsgo lookup)                   | Bash     |

## Windows Parallels Claude setup

A LaunchAgent in `nix/darwin/default.nix` watches `home/.claude` and runs `scripts/windows/install-claude-shared-config-from-mac.sh` when repo-managed Claude config changes. The macOS wrapper uses `prlctl` to run the PowerShell installer against `C:\Users\herbcaudill\.claude`, linking native Windows Claude to the repo-managed global instructions, agents, skills, and status line through the Parallels `\\Mac\Home\Code\HerbCaudill\dotfiles` shared folder. If running from inside Windows, use `scripts/windows/install-claude-shared-config.ps1`; use its `-Copy` flag only when Windows cannot create symlinks.

## Windows mini PC

The always-on Windows mini PC (`mini` on the tailnet, a Minisforum) keeps a plain clone of this repo at `C:\Code\HerbCaudill\dotfiles`. Only the agent config applies there: `scripts/windows/install-claude-shared-config.ps1 -RepoRoot C:\Code\HerbCaudill\dotfiles` links the shared instructions and skills into `~/.claude` and `~/.codex`. It also copies the `env` and `statusLine` keys of `home/.claude/settings.json` into the mini's own `settings.json`; that `env` block's `CLAUDE_CODE_ENABLE_CFC=1` is what gives non-interactive sessions, including T3's, the Claude in Chrome tools. `scripts/windows/register-gh-sync-task.ps1` schedules `gh-sync` through Git Bash, which also keeps that clone current. `.gitattributes` keeps `gh-sync` and `*.sh` LF so Git Bash can run them. The `mini` skill covers access and operation.

## Installing shared agent skills

Use `npx skills add ... -g --copy` when you want a third-party skill written into the shared global skills directory managed by this repo.

```bash
npx skills add https://github.com/googleworkspace/cli \
  --skill gws-gmail \
  -g -a claude-code --copy -y
```

Because `~/.claude/skills` is an out-of-store symlink back into `home/.claude/skills`, this updates the repo-managed files directly and the same skill becomes available to Codex and pi through their linked paths.

## Issue Tracking

This project uses **bd** (beads) for issue tracking.

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --status in_progress  # Claim work
bd close <id>         # Complete work
```

## GitHub PR task sync

The installed `github-pr-task-sync` wrapper uses `scripts/tasks-workflows/pr/` to capture PRs in the enrolled Tasks Inbox. GitHub sends a new notification update for every comment, push or review, so it skips an update while an unfinished task already links the same PR URL. Its launchd job runs every 60 seconds with Node 24, `TASKS_SPACE_ID` from the managed peer binding and `TASKS_FRESHNESS=converged`. The private checkpoint at `~/.local/share/github-pr-task-sync/state.json` preserves existing event keys and request receipts. Failures stop the batch without resetting its cursor or falling back to Google. Logs remain at `/tmp/github-pr-task-sync.log`.

## Agent harness updates

The dotfiles repo manages automated harness updates with:

- `update-agent-harnesses`, a Zsh script that updates pnpm, Codex, Pi, and Claude Code directly
- a nix-darwin `launchd` agent in `nix/darwin/default.nix` that runs it at 9:20, 15:20, and 21:20 and logs to `/tmp/update-agent-harnesses.log`

Upgrade Beads manually on both machines together. Back up the databases first and check the release notes for schema changes. Migrate each shared database on one machine only and pull the result on the other.

The mini's counterpart is `scripts/agent-harness-upgrade/upgradeAgentHarnesses.ts`, scheduled by `scripts/windows/register-agent-harness-upgrade-task.ps1`. It upgrades Codex, Pi and Claude Code every four hours and at sign-in, and skips a tool while its executable is running, because Windows won't replace a running executable.

## Morning workflow automation

Personal task work uses the shared `tasks` skill and managed CLI. The `task-review` skill defaults to Inbox. The peer starts at login and restarts after exit. See [Tasks agent](docs/tasks-agent.md).

The hourly `process-inbox` and 07:00 `morning-briefing` jobs use the Briefings repository’s Tasks client with the managed space binding and converged freshness. The briefing invokes `task-review` with `views: ["inbox"]`. Capture and description intentions preserve request identities across retries. Pending legacy journals resolve exact import provenance and retain their originals; completed historical research receipts are preserved. See `briefings/docs/tasks-integration.md` for recovery rules.

The old Tickler mover is no longer installed or scheduled. Tasks Snoozed visibility changes with the calendar date without a mutation. Historical Google helper source and tests remain for reference, not as active personal workflows. The `gws-tasks` skill is restricted to explicitly requested legacy access.

## Email processing

`scripts/email-processing/` is Herb's Gmail triage job: Gmail history discovery, Jev answers to the questions in `jevQuestions.json`, the rules in `decideFromJevAnswers.ts`, verified thread-level label changes and an append-only decision log. It runs on the mini as Windows scheduled tasks, not on the Mac. Unsubscribes and new Gmail filters are only proposed, as Tasks Inbox items, and carried out by `email-processing approve` after Herb approves. The `email-processing` skill documents commands, policy and data; `plans/004-jev-email-job.md` has the design. `runJevDryRun.ts`, `serveJevReview.ts` and the report scripts are the read-only tuning tools behind the vault note `documents/Unsubscribing from marketing email.md`.

## Claude chat sync

`nix/home/claude-chats.nix` runs `scripts/claude-chats/runClaudeChatSync.ts` nightly at 03:00 and logs to `/tmp/claude-chat-sync.log`. Headless Codex clicks **Export data** in the signed-in Chrome (`requestExport.prompt.md`). The script then polls Gmail for the "ready" email, opens the manifest and conversations links in separate Chrome tabs, updates `chats/` in the notes vault by chat ID, and commits only that folder. Export links are single-use and Chrome allows one automatic download per tab, so each link is opened once in its own tab and never retried. Chats that match a secret pattern are withheld and reported in a macOS notification. Other export files are not downloaded.

## Agent transcript archive

The dotfiles repo manages transcript archiving with:

- `agent-transcripts-sync`, which compresses JSONL conversations from `~/.claude`, `~/.codex`, and `~/.pi` into per-machine directories in `~/Code/HerbCaudill/agent-transcripts`, commits them, and synchronizes the private GitHub repository
- a nix-darwin `launchd` agent in `nix/darwin/default.nix` that runs `agent-transcripts-sync` every 15 minutes and logs to `/tmp/agent-transcripts-sync.log`

Codex active and archived session JSONL files are included. SQLite databases are excluded. A Windows scheduled task runs the same writer on mini every 15 minutes. The read-agent-sessions skill reads all machines from the local archive clone, including offline. See [Shared agent transcripts](docs/agent-transcripts.md) for enrollment, formats, and recovery.

## Agent session notes

`scripts/agent-session-notes/runAgentSessionNotes.ts` turns archived sessions into readable Markdown in the vault's `sessions/` folder, one note per conversation. The Windows task `agent-session-notes` runs it on mini at 02:00 and logs to `%LOCALAPPDATA%\agent-session-notes.log`; register it with `scripts/windows/register-agent-session-notes-task.ps1`. Mini is the only writer. It writes files and never touches Git, because Obsidian Sync owns that vault. Notes leave out tool traffic, subagent logs, automated runs and duplicate logs, and wait until a session has been quiet for a day. The filter for automated runs matches opening prompts, because the archive doesn't record how a session started, so add new automated prompts to `AUTOMATED_PROMPTS` in `planSessionNotes.ts`. Sessions that match a secret pattern are withheld and logged by ID. The `sessions` qmd collection indexes the folder; the `notes` collection ignores it. Mini's qmd config is machine-local, so its `index.yml` has to be changed by hand to match `nix/home/qmd.nix`.

## Lightweight workflow for trivial dotfile edits

For trivial, localized edits such as adding a shell alias, changing a small config value, or fixing a typo:

- edit the relevant file directly
- do not use planning or brainstorming workflows
- do not run repo-wide tests or formatters unless they are relevant to the touched file
- run `pnpm nix:rebuild` only when the change needs to take effect immediately
- do not update `README.md` or instruction files unless the change affects durable guidance
- prefer the smallest possible verification step, if any

- `flake.nix` is the top-level entry point for the environment
- `nix/darwin/default.nix` owns machine-level macOS configuration such as launchd agents
- `nix/home/` owns user-level config such as zsh, git, packages, and file mappings
- `home/` stores repo-owned source assets like Claude skills, custom scripts, and JSON/YAML config files
- Home Manager uses out-of-store symlinks for live repo-owned assets, so edits in this repo show up directly in `~/`
- Extra harness links are declared in `nix/home/files.nix` (`~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`, skills links, etc.)
