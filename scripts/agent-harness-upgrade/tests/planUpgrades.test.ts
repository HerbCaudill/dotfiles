import { describe, expect, it } from "vitest"

import { planUpgrades } from "../planUpgrades.ts"

describe("planUpgrades", () => {
  it("skips a tool while a process that locks its files is running", () => {
    const plan = planUpgrades(["explorer.exe", "Codex.exe", "node.exe"])

    expect(plan.skipped).toEqual([{ name: "codex", reason: "Codex.exe is running" }])
    expect(plan.run.map(step => step.name)).toEqual(["beads", "pi", "claude"])
  })

  it("upgrades every tool when nothing holds them open", () => {
    const plan = planUpgrades(["explorer.exe"])

    expect(plan.skipped).toEqual([])
    expect(plan.run.map(step => step.name)).toEqual(["beads", "codex", "pi", "claude"])
  })
})
