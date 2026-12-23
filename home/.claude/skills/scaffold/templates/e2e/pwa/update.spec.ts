import { expect, test, type Page } from "@playwright/test"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

test("installs an update while each window is hidden, once its draft is gone", async ({
  page,
  context,
  baseURL,
}) => {
  await withReleases(baseURL!, async (origin, release) => {
    await startInUse(page, origin)
    const other = await context.newPage()
    await other.goto(origin)
    await touch(other)
    await addDraft(other)
    await mark(page)
    await mark(other)

    await release(page)
    await Promise.all([page.waitForEvent("load"), hide(page)])
    expect(await isMarked(page)).toBe(false)
    expect(await isMarked(other)).toBe(true)

    // The draft's leave guard must hold the hidden window across its retries.
    await other.evaluate(() => {
      const counter = window as unknown as { leaveChecks: number }
      counter.leaveChecks = 0
      addEventListener("beforeunload", () => counter.leaveChecks++)
    })
    await hide(other)
    await expect
      .poll(() => other.evaluate(() => (window as unknown as { leaveChecks: number }).leaveChecks))
      .toBeGreaterThanOrEqual(2)
    expect(await isMarked(other)).toBe(true)
    await expect(other.getByRole("complementary", { name: "App update" })).toHaveCount(0)
    await Promise.all([other.waitForEvent("load"), clearDraft(other)])
    expect(await isMarked(other)).toBe(false)
  })
})

test("reloads a window whose update another window activated at once", async ({
  page,
  baseURL,
}) => {
  await withReleases(baseURL!, async (origin, release) => {
    await startInUse(page, origin)
    await mark(page)
    // Workbox would report the waiting worker only after a short timer, and never once it is gone.
    await release(page, { activateAtOnce: true })
    expect(await isMarked(page)).toBe(true)
    await Promise.all([page.waitForEvent("load"), hide(page)])
    expect(await isMarked(page)).toBe(false)
  })
})

test("reloads a window whose update activated before the app was watching", async ({
  page,
  baseURL,
}) => {
  await withReleases(baseURL!, async (origin, release) => {
    // Hold back the registration, as a slow start would, until the new worker is active.
    await page.addInitScript(() => {
      const register = ServiceWorkerContainer.prototype.register
      const held = new Promise<void>(resolve => Object.assign(window, { startWatching: resolve }))
      ServiceWorkerContainer.prototype.register = async function (...options) {
        const registration = await register.apply(this, options)
        await held
        return registration
      }
    })
    await startInUse(page, origin)
    await mark(page)
    await release(page, { activateAtOnce: true })
    await page.evaluate(() => (window as unknown as { startWatching: () => void }).startWatching())
    await Promise.all([page.waitForEvent("load"), hide(page)])
    expect(await isMarked(page)).toBe(false)
  })
})

test("leaves a window in use alone when another window installs the update", async ({
  page,
  context,
  baseURL,
}) => {
  await withReleases(baseURL!, async (origin, release) => {
    await startInUse(page, origin)
    const other = await context.newPage()
    await other.goto(origin)
    await touch(other)
    await mark(other)
    await release(page)
    // Workbox reports the waiting worker on a short timer, then offers to reload by itself.
    await other.waitForTimeout(1000)
    await Promise.all([page.waitForEvent("load"), hide(page)])
    await other.waitForTimeout(1000)
    expect(await isMarked(other)).toBe(true)
    await Promise.all([other.waitForEvent("load"), hide(other)])
    expect(await isMarked(other)).toBe(false)
  })
})

test("reloads a window that no worker controlled yet", async ({ page, baseURL }) => {
  await withReleases(baseURL!, async (origin, release) => {
    // A first visit stays uncontrolled, so the browser reports no controller change to it.
    await page.goto(origin)
    await expect(page).toHaveTitle(appTitle)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
    await touch(page)
    await mark(page)
    await release(page)
    await Promise.all([page.waitForEvent("load"), hide(page)])
    expect(await isMarked(page)).toBe(false)
  })
})

test("offers the update button when a draft keeps the app in the foreground", async ({
  page,
  baseURL,
}) => {
  await page.clock.install()
  await withReleases(baseURL!, async (origin, release) => {
    await startInUse(page, origin)
    await addDraft(page)
    await mark(page)
    await release(page)
    const notice = page.getByRole("complementary", { name: "App update" })
    // Workbox reports the waiting worker on a short timer; run it before the long wait.
    await page.clock.fastForward("01:00")
    await page.clock.fastForward("58:00")
    // Let the page render whatever the elapsed hour's timers produced before checking.
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)))
    expect(await notice.count()).toBe(0)
    await page.clock.fastForward("03:00")
    await expect(notice.getByRole("button", { name: "Update now" })).toBeVisible()
    const bounds = await notice.boundingBox()
    const viewport = page.viewportSize()!
    expect(bounds!.x).toBeLessThan(viewport.width / 2)
    expect(bounds!.y).toBeGreaterThan(viewport.height / 2)

    await notice.getByRole("button", { name: "Update now" }).click()
    await expect(notice.getByRole("alert")).toHaveText(
      "Finish saving your changes, then try again.",
    )
    expect(await isMarked(page)).toBe(true)
    await clearDraft(page)
    await Promise.all([
      page.waitForEvent("load"),
      notice.getByRole("button", { name: "Update now" }).click(),
    ])
    expect(await isMarked(page)).toBe(false)
  })
})

// HELPERS

/** Serve the app through a proxy that can publish a changed service worker. */
async function withReleases(
  /** The production preview being proxied. */
  baseURL: string,
  /** The test, given the proxy origin and a function that publishes and detects a release. */
  run: (origin: string, release: Release) => Promise<void>,
) {
  // Chrome bypasses request interception when fetching an updated worker.
  let released = false
  const server = createServer(async (request, response) => {
    try {
      // Pass every request through, so saves reach the app's server as they would in production.
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk as Buffer)
      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers))
        if (value !== undefined && !hopHeaders.has(name)) headers.set(name, String(value))
      const upstream = await fetch(new URL(request.url!, baseURL), {
        method: request.method,
        headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
        redirect: "manual",
      })
      response.statusCode = upstream.status
      upstream.headers.forEach((value, name) => {
        // fetch already decoded the body.
        if (!hopHeaders.has(name) && name !== "content-encoding") response.setHeader(name, value)
      })
      const body = Buffer.from(await upstream.arrayBuffer())
      response.end(
        released && request.url === "/sw.js"
          ? Buffer.concat([body, Buffer.from("\n// New worker version\n")])
          : body,
      )
    } catch {
      response.writeHead(502).end()
    }
  })
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  /** Publish the new worker and wait until the browser holds it in waiting or has activated it. */
  const release: Release = async (page, { activateAtOnce = false } = {}) => {
    released = true
    await page.evaluate(async activateAtOnce => {
      const registration = (await navigator.serviceWorker.getRegistration())!
      Object.assign(window, { previousWorker: registration.active })
      await registration.update()
      const worker = registration.installing ?? registration.waiting
      if (!activateAtOnce || !worker) return
      // Skip waiting the moment it installs, as a window hidden at that moment would.
      await new Promise<void>(resolve => {
        const installed = () => {
          if (worker.state !== "installed") return
          worker.removeEventListener("statechange", installed)
          worker.postMessage({ type: "SKIP_WAITING" })
          resolve()
        }
        worker.addEventListener("statechange", installed)
        installed()
      })
    }, activateAtOnce)
    // A new worker skips waiting by itself when no window is under the old one's control.
    await expect
      .poll(() =>
        page.evaluate(async activateAtOnce => {
          const registration = await navigator.serviceWorker.getRegistration()
          const previous = (window as Window & { previousWorker?: ServiceWorker }).previousWorker
          const replaced = registration?.active !== previous
          return activateAtOnce ? replaced : !!registration?.waiting || replaced
        }, activateAtOnce),
      )
      .toBe(true)
  }
  try {
    await run(origin, release)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    )
  }
}

/** Load the app under a controlling worker, then use it so it is no longer starting. */
async function startInUse(
  /** The page to start. */
  page: Page,
  /** The proxy origin. */
  origin: string,
) {
  await page.goto(origin)
  // Another app previewing on the same port would otherwise pass these tests in this one's place.
  await expect(page).toHaveTitle(appTitle)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await touch(page)
}

/** Touch the app once it is listening. A start counts as unnoticed until the first input. */
async function touch(
  /** The page to touch. */
  page: Page,
) {
  // The page finishes loading before React mounts the app, and listeners follow the first render.
  await expect(page.locator("#root")).not.toBeEmpty()
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)))
  await page.keyboard.press("Shift")
}

/** Represent an editor's normal leave guard without adding an editor to the starter app. */
async function addDraft(
  /** The page that holds the draft. */
  page: Page,
) {
  await page.evaluate(() => {
    Object.assign(window, { updateDraft: "Keep this draft" })
    addEventListener("beforeunload", event => {
      if ((window as Window & { updateDraft?: string }).updateDraft) event.preventDefault()
    })
  })
}

/** Finish the draft so leaving no longer loses it. */
async function clearDraft(
  /** The page that holds the draft. */
  page: Page,
) {
  await page.evaluate(() => Object.assign(window, { updateDraft: "" }))
}

/** Tag the current document so a reload is detectable. */
async function mark(
  /** The page to tag. */
  page: Page,
) {
  await page.evaluate(() => Object.assign(window, { updateTestWindow: "original" }))
}

/** Whether the page still shows the tagged document. */
function isMarked(
  /** The page to inspect. */
  page: Page,
) {
  return page.evaluate(() => "updateTestWindow" in window)
}

/** Report the page as hidden, as switching apps or tabs would. */
async function hide(
  /** The page to hide. */
  page: Page,
) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" })
    Object.defineProperty(document, "hidden", { configurable: true, value: true })
    document.dispatchEvent(new Event("visibilitychange"))
  })
}

const appTitle = "{{PROJECT_TITLE}}"
/** Headers that describe one connection, or would let the preview skip sending a changed worker. */
const hopHeaders = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "keep-alive",
  "if-none-match",
  "if-modified-since",
])

type Release = (
  /** The page that asks the browser to check for the new worker. */
  page: Page,
  /** Whether to activate the new worker the moment it installs. */
  options?: { activateAtOnce?: boolean },
) => Promise<void>
