/** One agent tool the mini keeps current, and how to upgrade it. */
export type UpgradeStep = {
  name: string
  command: string
  args: string[]
  /**
   * Folders the tool's executables run from. Windows refuses to replace a running executable, and npm can leave a
   * half-removed package behind when it tries, so the upgrade waits for a run when nothing in these folders is running.
   * A folder rather than an image name, because other installs reuse the name: the Codex desktop app runs its own
   * `codex.exe` all day.
   */
  lockedBy: string[]
}

export const UPGRADE_STEPS: UpgradeStep[] = [
  {
    name: "beads",
    command: "winget",
    // Only the beads package: a blanket `winget upgrade --all` could restart SQL Server or Visual Studio mid-run.
    args: [
      "upgrade",
      "--id",
      "GasTownHall.Beads",
      "--exact",
      "--scope",
      "user",
      "--silent",
      "--accept-source-agreements",
      "--accept-package-agreements",
      "--disable-interactivity",
    ],
    lockedBy: ["\\GasTownHall.Beads"],
  },
  {
    name: "codex",
    command: "npm",
    args: ["install", "-g", "@openai/codex@latest"],
    lockedBy: ["\\node_modules\\@openai\\codex\\"],
  },
  {
    name: "pi",
    command: "npm",
    args: ["install", "-g", "@earendil-works/pi-coding-agent@latest"],
    lockedBy: [],
  },
  // The native installer keeps each version in its own folder, so it can upgrade while sessions run.
  { name: "claude", command: "claude", args: ["update"], lockedBy: [] },
]

/** Split the upgrade steps into those safe to run now and those blocked by a running process. */
export function planUpgrades(
  /** Executable paths of the processes running now. */
  runningProcesses: string[],
): { run: UpgradeStep[]; skipped: { name: string; reason: string }[] } {
  const run: UpgradeStep[] = []
  const skipped: { name: string; reason: string }[] = []
  for (const step of UPGRADE_STEPS) {
    const blocker = runningProcesses.find(path =>
      step.lockedBy.some(folder => path.toLowerCase().includes(folder.toLowerCase())),
    )
    if (blocker) skipped.push({ name: step.name, reason: `${blocker} is running` })
    else run.push(step)
  }
  return { run, skipped }
}
