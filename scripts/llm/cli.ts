import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve as resolvePath } from "node:path"
import { parseArgs } from "node:util"
import { INSTRUCTIONS_PATH } from "./constants.ts"
import { executeInvocation } from "./executeInvocation.ts"
import { HARNESSES } from "./harnesses.ts"
import { parseRoles } from "./parseRoles.ts"
import { resolveRole } from "./resolveRole.ts"
import { COUNCIL_ROLE_PREFIX, runCouncil, type CouncilResult } from "./runCouncil.ts"
import { runLlm } from "./runLlm.ts"
import type { Role, Sandbox } from "./types.ts"

/** Run the `llm` command line. */
async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (command === "run") return run(args)
  if (command === "council") return council(args)
  if (command === "resolve") return resolve(args)
  if (command === "roles") return printRoles()
  console.error(USAGE)
  process.exitCode = 2
}

/** Run a prompt from standard input and print the final message. */
async function run(
  /** Command line arguments. */
  args: string[],
) {
  const { values } = parseArgs({
    args,
    options: {
      cwd: { type: "string" },
      image: { multiple: true, type: "string" },
      role: { type: "string" },
      sandbox: { type: "string" },
      schema: { type: "string" },
      timeout: { type: "string" },
      web: { type: "boolean" },
    },
  })
  const { output, role } = await runLlm(
    {
      cwd: values.cwd,
      images: values.image?.map(path => resolvePath(path)),
      prompt: readFileSync(0, "utf8"),
      role: readRoleName(values.role),
      sandbox: (values.sandbox ?? "read-only") as Sandbox,
      schemaPath: values.schema,
      timeoutMs: values.timeout ? Number(values.timeout) : undefined,
      web: values.web,
    },
    { execute: executeInvocation, harnesses: HARNESSES, roles: readRoles() },
  )
  console.error(`llm ${describeRole(role)}`)
  process.stdout.write(output)
}

/**
 * Hold a council on a brief from standard input. Writes every answer to a run folder and prints
 * an index of the files, so the caller can read them and write the synthesis.
 */
async function council(
  /** Command line arguments. */
  args: string[],
) {
  const { values } = parseArgs({
    args,
    options: { cwd: { type: "string" }, out: { type: "string" }, timeout: { type: "string" } },
  })
  const brief = readFileSync(0, "utf8")
  const roles = readRoles()
  const result = await runCouncil(
    { brief },
    {
      ask: async (role, prompt) => {
        console.error(`llm council: asking ${describeRole(role)}`)
        const { output } = await runLlm(
          {
            cwd: values.cwd,
            prompt,
            role: role.name,
            sandbox: "read-only",
            timeoutMs: values.timeout ? Number(values.timeout) : undefined,
            web: true,
          },
          { execute: executeInvocation, harnesses: HARNESSES, roles },
        )
        console.error(`llm council: ${role.name} answered`)
        return output
      },
      roles,
    },
  )
  const outDir = values.out ? resolvePath(values.out) : mkdtempSync(join(tmpdir(), "llm-council-"))
  process.stdout.write(writeCouncil(outDir, brief, result))
  if (result.rounds.length < 2) process.exitCode = 1
}

/** Write a council's brief and answers to a folder and return an index of the files. */
function writeCouncil(
  /** Folder to write to. */
  outDir: string,
  /** The brief the members answered. */
  brief: string,
  /** The council's answers. */
  result: CouncilResult,
): string {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, "brief.md"), brief)
  const lines = [`Council run: ${outDir}`]
  result.rounds.forEach((round, index) => {
    const roundDir = join(outDir, `round-${index + 1}`)
    mkdirSync(roundDir, { recursive: true })
    lines.push("", `Round ${index + 1}`)
    for (const { error, output, role } of round) {
      const member = role.name.slice(COUNCIL_ROLE_PREFIX.length)
      const label = `${member} (${role.model})`
      if (output === undefined) {
        lines.push(`- ${label}: failed: ${error}`)
        continue
      }
      const path = join(roundDir, `${member}.md`)
      writeFileSync(path, output)
      lines.push(`- ${label}: ${path}`)
    }
  })
  if (result.rounds.length < 2)
    lines.push("", "Fewer than two members answered, so there was no round 2.")
  return `${lines.join("\n")}\n`
}

/** Print a role's harness, model and effort as JSON. */
function resolve(
  /** Command line arguments. */
  args: string[],
) {
  const { values } = parseArgs({ args, options: { role: { type: "string" } } })
  console.log(JSON.stringify(resolveRole(readRoles(), readRoleName(values.role))))
}

/** Print every role. */
function printRoles() {
  for (const role of readRoles()) console.log(describeRole(role))
}

/** Read the model roles table from the global agent instructions. */
function readRoles(): Role[] {
  return parseRoles(readFileSync(INSTRUCTIONS_PATH, "utf8"))
}

/** Check that a role was given. */
function readRoleName(
  /** The raw argument. */
  value: string | undefined,
): string {
  if (value === undefined) throw new Error("--role is required")
  return value
}

/** Format a role for logs. */
function describeRole(
  /** The role to describe. */
  role: Role,
): string {
  return `${role.name}: ${role.harness} ${role.model} ${role.effort}`
}

const USAGE = `Usage:
  llm run --role <name> [--image file]... [--sandbox mode] [--schema file] [--cwd dir] [--timeout ms] [--web] < prompt
  llm council [--cwd dir] [--out dir] [--timeout ms] < brief
  llm resolve --role <name>
  llm roles`

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
