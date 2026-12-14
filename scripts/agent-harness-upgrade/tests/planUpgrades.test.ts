import { describe, expect, it } from "vitest"

import { planUpgrades, upgradeSucceeded, UPGRADE_STEPS } from "../planUpgrades.ts"

const npmCodex =
  "C:\\Users\\herb\\AppData\\Local\\mise\\installs\\node\\24.22.1\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe"
const desktopCodex =
  "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0\\app\\resources\\codex.exe"

describe("planUpgrades", () => {
  it("skips a tool while one of its own executables is running", () => {
    const plan = planUpgrades(["C:\\Windows\\explorer.exe", npmCodex])

    expect(plan.skipped).toEqual([{ name: "codex", reason: `${npmCodex} is running` }])
    expect(plan.run.map(step => step.name)).toEqual(["beads", "pi", "claude"])
  })

  it("ignores a same-named executable from another install, such as the Codex desktop app", () => {
    const plan = planUpgrades(["C:\\Windows\\explorer.exe", desktopCodex])

    expect(plan.skipped).toEqual([])
    expect(plan.run.map(step => step.name)).toEqual(["beads", "codex", "pi", "claude"])
  })
})

describe("upgradeSucceeded", () => {
  it("counts winget's no-applicable-update code as success for beads", () => {
    const beads = UPGRADE_STEPS.find(step => step.name === "beads")!

    expect(upgradeSucceeded(beads, 0x8a15002b)).toBe(true)
    expect(upgradeSucceeded(beads, 1)).toBe(false)
  })
})
