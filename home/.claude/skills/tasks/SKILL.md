---
name: tasks
description: "Read or change Herb's personal Tasks board through its managed CLI and persistent peer. For an item-by-item review, use task-review."
---

# Tasks

This is the default skill for Herb’s personal tasks. The enrolled space is `B7CSO2L6KYNN4HZBSBNHP3LC3SA7PYNJO`; verify it with `tasks status` before working. Use this skill for task requests, including capture, review and completion. Repository development issues still use Beads.

Use `tasks` for board reads and writes. It connects to one local peer and works with every Tasks browser window closed. On the mini, the peer runs in Herb's automatically signed-in Windows session and does not depend on the Mac being awake. A disconnected Remote Desktop session is sufficient. On the Mac, its local peer requires the Mac to be awake. Never open, copy into, reset or repair the peer's SQLite files as part of a normal task command.

The canonical public Tasks origin is `https://tasks.herbcaudill.com`. When presenting, storing or constructing a task or project link, use that origin with the typed query parameter returned by Tasks, such as `https://tasks.herbcaudill.com/?task=<id>` or `https://tasks.herbcaudill.com/?project=<id>`. Never expose a Vercel deployment hostname. Use ordinary HTTPS links; Chrome may route them into the installed app when link capturing is enabled, but do not construct Chrome-specific or machine-specific app links.

Run `tasks --help` for names and options. `tasks status` reports the actual serving peer and space; `tasks-agent status` reports only the release and launchd job. If the service is stopped, run `tasks-agent start` and check `tasks status` again. If still unavailable, inspect startup/binding diagnostics and defer. Never create a replacement identity or choose another space to bypass a failure.

Read with `tasks inbox`, `tasks next-steps`, `tasks active`, `tasks snoozed`, `tasks get --input target.json`, or the other named views. Snoozed contains only task rows, including tasks hidden by their project's date. When Herb says "Tasks" as a place, he means the `other` view: open tasks that are neither in Inbox nor in a project. Move a task there with `reorder-task`, `projectId: null` and `status: "open"`. Completed tasks remain in ordinary views with `status: "done"`; filter them out when selecting unfinished work. In a sequential project, only the first unfinished task is available; project views list the later tasks with `waiting: true`, so filter those out too when selecting available work. Next steps and tag-filtered views already leave them out. Make a project sequential, or not, with `update-project` and `changes: { "sequential": true | false }`. Keep them when deduplicating prior actions or reviewing completion history. Use stable task/project IDs. Paginate with the returned continuation and the same query; a changed result set requires refreshing after conflict. Use `--timezone Europe/Madrid` for scheduled work.

Pass JSON through `--input -` or a private UTF-8 file. Keep multiline descriptions and invitation credentials out of shell arguments. For example, once capture is authorized:

```sh
tasks capture --request-id source-event-001 --input capture.json
```

Input shapes that are known to work (verified on the mini, December 19, 2026; `--help` doesn't list fields, and the release docs below are only on the Mac):

| Command | Input |
| --- | --- |
| `get` | `{ "kind": "task" \| "project", "id": "<id>" }` |
| `update-task` | `{ "taskId": "<id>", "changes": { "title": "…" } }` |
| `reorder-task` (move to Tasks) | `{ "taskId": "<id>", "projectId": null, "status": "open", "position": "after" }` (rejected without `position`) |
| `complete`, `delete-task` | `{ "taskId": "<id>" }` |
| `hide-until` | `{ "taskId": "<id>", "date": "YYYY-MM-DD" }` |
| `save-description` | `{ "target": "task", "id": "<id>", "base": "<current text>", "text": "<full new text>", "editorId": "…", "submissionId": "<request ID>" }` |

An `invalid` status means the shape is wrong, not that the target is missing. On Windows, call `tasks` from PowerShell or through `cmd /c tasks.cmd`; Git Bash doesn't find the `.cmd` shim by name.

`capture.json` contains `{ "title": "Arrange the visit", "eventKey": "source-event-001" }`. Preserve the same request ID, event key and complete input across retries. A different intended write needs a new request ID; never reuse an event key with changed input. Capture, project creation and promotion require event keys.

Use only writes authorized by the current task or workflow. Ordinary authorized writes need no extra per-write confirmation. Clarify an unclear target or destructive intent before dispatch. Do not infer permission to enroll, migrate, activate scheduled writers or delete storage from permission to edit a task.

Read the full JSON response, especially its status, affected/created IDs and actual read-back records. Exit codes are 0 for ok/saved, 2 invalid, 3 conflict, 4 unavailable and 5 unconfirmed. Stdout is structured output; stderr is diagnostic. `saved` confirms local durability, not delivery to an independent browser.

After a lost reply or `unconfirmed`, run `tasks inspect --request-id <original ID>`. Keep the original receipt and any returned draft. Use `tasks retry --request-id <original ID>` only after reviewing its current evidence; uncertain reorders and other non-idempotent transitions require a new reviewed request with current preconditions. Never interpret uncertainty or a locally missing record as proof that a prior mutation did not happen.

Receipt results are historical. Their nested observation time is preserved after restart even if records changed later. The outer metadata and inspection evidence are current observations of this replica; read the record again when current fields matter.

For descriptions, fetch the current text and retain its full observed `base`. Submit `text`, `editorId` and a stable `submissionId` through `save-description`. Preserve concurrent text and the recoverable draft on conflict. Supply `expected` guards when another mutation depends on reviewed values.

Choose freshness explicitly. `local` may be stale while offline. `edge-upload` proves only the outbound barrier named in its metadata. `converged` returns unavailable unless independent freshness can actually be established; reconciliation or deduplication that requires it must defer. A successful `sync` alone is not evidence of independent browser fields.

Do not fall back automatically to Google Tasks or operate dual writers. Migration/source-ID mapping and workflow activation require their separate reviewed procedures. The selected release at `~/Library/Application Support/Tasks/current/docs/tasks-cli.md` documents the complete protocol and conservative recovery rules.
