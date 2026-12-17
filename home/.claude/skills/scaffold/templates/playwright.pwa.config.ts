import { defineConfig, devices } from "@playwright/test"
import { createHash } from "node:crypto"

// Each checkout previews on its own port, so other apps and worktrees never answer in its place.
const port =
  Number(process.env.PW_PWA_PORT) ||
  20_000 + (createHash("sha1").update(process.cwd()).digest().readUInt16BE(0) % 10_000)
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: "./e2e/pwa",
  // Each test caches the whole app offline, more than once.
  timeout: 120_000,
  workers: 1,
  use: { baseURL, trace: "on-first-retry" },
  projects: [{ name: "production-chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm build && pnpm preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 300_000,
  },
})
