import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Role } from "./types.ts"

/**
 * Put a question to every council role. In round 1 each member answers on its own. In round 2
 * each member reads the others' answers, labeled by letter rather than model so no one defers to
 * a name, and revises its own. A member that fails is reported and left out of later rounds.
 */
export async function runCouncil(
  /** What the caller asked for. */
  request: CouncilRequest,
  /** Roles and side effects. */
  dependencies: RunCouncilDependencies,
): Promise<CouncilResult> {
  const { ask, roles } = dependencies
  const members = roles.filter(role => role.name.startsWith(COUNCIL_ROLE_PREFIX))
  if (members.length < 2)
    throw new Error(
      `The model roles table needs at least two ${COUNCIL_ROLE_PREFIX}* roles to hold a council`,
    )

  const round1 = await askEach(members, ask, () => fill(ROUND_1_PROMPT, { brief: request.brief }))
  const answered = round1.filter(answer => answer.output !== undefined)
  if (answered.length < 2) return { rounds: [round1] }

  const round2 = await askEach(
    answered.map(answer => answer.role),
    ask,
    role =>
      fill(ROUND_2_PROMPT, {
        brief: request.brief,
        otherAnswers: answered
          .filter(answer => answer.role !== role)
          .map((answer, index) => `## Member ${LETTERS[index]}\n\n${answer.output}`)
          .join("\n\n"),
        ownAnswer: answered.find(answer => answer.role === role)!.output!,
      }),
  )
  return { rounds: [round1, round2] }
}

/** Ask every member at once and record each answer or failure. */
function askEach(
  /** The members to ask. */
  members: Role[],
  /** Run a prompt with a role. */
  ask: RunCouncilDependencies["ask"],
  /** Build the prompt for a member. */
  getPrompt: (role: Role) => string,
): Promise<CouncilAnswer[]> {
  return Promise.all(
    members.map(role =>
      ask(role, getPrompt(role)).then(
        output => ({ output, role }),
        (error: unknown) => ({
          error: error instanceof Error ? error.message : String(error),
          role,
        }),
      ),
    ),
  )
}

/** Replace each `{{name}}` placeholder in a prompt. */
function fill(
  /** The prompt template. */
  template: string,
  /** Values by placeholder name. */
  values: Record<string, string>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => values[name] ?? "")
}

/** Roles whose names start with this sit on the council. */
export const COUNCIL_ROLE_PREFIX = "council-"

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
const ROUND_1_PROMPT = readFileSync(join(import.meta.dirname, "councilRound1.prompt.md"), "utf8")
const ROUND_2_PROMPT = readFileSync(join(import.meta.dirname, "councilRound2.prompt.md"), "utf8")

export type CouncilRequest = {
  /** The question and the context the members need. */
  brief: string
}

export type RunCouncilDependencies = {
  /** Run a prompt with a role and return its final message. */
  ask: (role: Role, prompt: string) => Promise<string>
  /** The model roles table. */
  roles: Role[]
}

export type CouncilResult = {
  /** Each round's answers, in roles table order. */
  rounds: CouncilAnswer[][]
}

export type CouncilAnswer = {
  /** Why the member gave no answer. */
  error?: string
  /** The member's final message. */
  output?: string
  /** The member. */
  role: Role
}
