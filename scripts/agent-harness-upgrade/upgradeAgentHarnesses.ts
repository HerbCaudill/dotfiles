/*
Keeps the mini's agent tools current: beads, Codex, Pi and Claude Code. The Mac's counterpart is
home/.local/bin/update-agent-harnesses. A tool whose executable is running is left for a later run, because Windows
won't replace a running executable. scripts/windows/register-agent-harness-upgrade-task.ps1 schedules it.
*/
import { spawnSync } from "node:child_process"

import { isMainModule } from "../isMainModule.ts"
import { planUpgrades, upgradeSucceeded } from "./planUpgrades.ts"

function log(message: string): void {
  console.log(`[${new Date().toISOString()}] ${message}`)
}

/** Executable paths of the running processes. */
function runningProcesses(): string[] {
  const { stdout } = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-Command", "(Get-CimInstance Win32_Process).ExecutablePath"],
    { encoding: "utf8" },
  )
  return stdout.split(/\r?\n/).filter(Boolean)
}

function main(): number {
  const { run, skipped } = planUpgrades(runningProcesses())
  for (const { name, reason } of skipped) log(`skipped ${name}: ${reason}`)

  let failures = 0
  for (const step of run) {
    log(`starting ${step.name}`)
    // npm and winget are .cmd shims or app aliases on Windows, which only a shell resolves.
    const result = spawnSync(step.command, step.args, { stdio: "inherit", shell: true })
    if (upgradeSucceeded(step, result.status)) log(`finished ${step.name}`)
    else {
      failures++
      log(`failed ${step.name} (exit ${result.status ?? result.error?.message})`)
    }
  }
  log("agent harness upgrades complete")
  return failures === 0 ? 0 : 1
}

if (isMainModule(import.meta.url)) process.exit(main())
