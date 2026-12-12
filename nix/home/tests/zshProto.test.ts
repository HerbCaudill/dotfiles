import { spawnSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "vitest"

describe("zsh proto hook", () => {
  test("lets scripts that use nounset change directory", () => {
    const hook = join(process.cwd(), "nix/home/zsh-proto.zsh")
    const target = mkdtempSync(join(tmpdir(), "zsh-proto-"))

    // Strict scripts source the hook through ~/.zshenv, then trigger chpwd with cd.
    const result = spawnSync(
      "zsh",
      ["-f", "-c", `source "${hook}"; set -u; cd "${target}"; echo reached`],
      { encoding: "utf8", env: { ...process.env, PROTO_HOME: join(target, ".proto") } },
    )

    expect(result.stderr).not.toContain("parameter not set")
    expect(result.stdout).toContain("reached")
  })
})
