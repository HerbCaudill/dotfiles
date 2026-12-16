import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vitest"

test("gh-sync reports a failed Beads remote lookup and continues syncing Git", () => {
  const home = mkdtempSync(join(tmpdir(), "gh-sync-"))
  try {
    const repo = join(home, "Code/HerbCaudill/example")
    mkdirSync(join(repo, ".git"), { recursive: true })
    mkdirSync(join(repo, ".beads"))
    const env = { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` }
    writeFileSync(
      join(home, "gh"),
      '#!/bin/sh\nif [ "$3" = HerbCaudill ]; then echo example; fi\n',
      { mode: 0o755 },
    )
    writeFileSync(join(home, "git"), '#!/bin/sh\nif [ "$3" = branch ]; then echo main; fi\n', {
      mode: 0o755,
    })
    writeFileSync(join(home, "bd"), "#!/bin/sh\necho 'schema version mismatch' >&2\nexit 1\n", {
      mode: 0o755,
    })

    const output = execFileSync("bash", ["home/.local/bin/gh-sync"], { env, encoding: "utf8" })

    expect(output).toContain("Beads remote lookup failed for example: schema version mismatch")
    expect(output).toContain("Syncing HerbCaudill/example")
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
