/** One agent tool the mini keeps current, and how to upgrade it. */
export type UpgradeStep = {
  name: string
  command: string
  args: string[]
  /**
   * Executables that hold the tool's files open while they run. Windows refuses to replace a running executable, and
   * npm can leave a half-removed package behind when it tries, so the upgrade waits for a run when none is running.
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
    lockedBy: ["bd.exe"],
  },
  {
    name: "codex",
    command: "npm",
    args: ["install", "-g", "@openai/codex@latest"],
    lockedBy: ["codex.exe"],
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
  /** Image names of the processes running now, such as `codex.exe`. */
  runningProcesses: string[],
): { run: UpgradeStep[]; skipped: { name: string; reason: string }[] } {
  const run: UpgradeStep[] = []
  const skipped: { name: string; reason: string }[] = []
  for (const step of UPGRADE_STEPS) {
    const blocker = runningProcesses.find(process =>
      step.lockedBy.some(locked => locked.toLowerCase() === process.toLowerCase()),
    )
    if (blocker) skipped.push({ name: step.name, reason: `${blocker} is running` })
    else run.push(step)
  }
  return { run, skipped }
}
