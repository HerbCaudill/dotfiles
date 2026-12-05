import { expect, test } from "vitest"
import { runCouncil } from "../runCouncil.ts"
import type { Role } from "../types.ts"

const roles: Role[] = [
  { effort: "high", harness: "claude", model: "claude-opus-5-5", name: "default" },
  { effort: "xhigh", harness: "claude", model: "claude-fable-5-2", name: "council-claude" },
  { effort: "xhigh", harness: "codex", model: "gpt-6.2-astra", name: "council-codex" },
  { effort: "xhigh", harness: "antigravity", model: "gemini-4-neon", name: "council-gemini" },
]

test("asks every council role, then shows each one the others' answers without names", async () => {
  const positions: Record<string, string> = {
    "council-claude": "Rent",
    "council-codex": "Buy",
    "council-gemini": "It depends",
  }
  const prompts: Record<string, string[]> = {}
  const result = await runCouncil(
    { brief: "Should we rent or buy?" },
    {
      ask: async (role, prompt) => {
        prompts[role.name] = [...(prompts[role.name] ?? []), prompt]
        return `${positions[role.name]} (round ${prompts[role.name]!.length})`
      },
      roles,
    },
  )

  expect(Object.keys(prompts)).toEqual(["council-claude", "council-codex", "council-gemini"])
  const [first, second] = prompts["council-codex"]!
  expect(first).toContain("Should we rent or buy?")
  expect(second).toContain("Should we rent or buy?")
  expect(second).toContain("Buy (round 1)")
  expect(second).toMatch(/Member A[\s\S]*Rent \(round 1\)/)
  expect(second).toMatch(/Member B[\s\S]*It depends \(round 1\)/)
  expect(second).not.toMatch(/claude|gemini|fable|neon/i)

  expect(result.rounds.map(round => round.map(answer => answer.output))).toEqual([
    ["Rent (round 1)", "Buy (round 1)", "It depends (round 1)"],
    ["Rent (round 2)", "Buy (round 2)", "It depends (round 2)"],
  ])
})

test("reports a member that fails and leaves it out of round 2", async () => {
  const result = await runCouncil(
    { brief: "Question" },
    {
      ask: async role => {
        if (role.name === "council-codex") throw new Error("You've hit your usage limit")
        return `${role.name} answer`
      },
      roles,
    },
  )

  expect(result.rounds[0]!.find(answer => answer.role.name === "council-codex")).toMatchObject({
    error: "You've hit your usage limit",
  })
  expect(result.rounds[1]!.map(answer => answer.role.name)).toEqual([
    "council-claude",
    "council-gemini",
  ])
})

test("skips round 2 when fewer than two members answered", async () => {
  const result = await runCouncil(
    { brief: "Question" },
    {
      ask: async role => {
        if (role.name !== "council-claude") throw new Error("down")
        return "only answer"
      },
      roles,
    },
  )

  expect(result.rounds).toHaveLength(1)
})

test("refuses to run without at least two council roles", async () => {
  await expect(
    runCouncil({ brief: "Question" }, { ask: async () => "answer", roles: roles.slice(0, 2) }),
  ).rejects.toThrow(/council/)
})
