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
    await other.keyboard.press("Shift")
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
  run: (origin: string, release: (page: Page) => Promise<void>) => Promise<void>,
) {
  // Chrome bypasses request interception when fetching an updated worker.
  let released = false
  const server = createServer(async (request, response) => {
    try {
      const upstream = await fetch(new URL(request.url!, baseURL))
      response.statusCode = upstream.status
      response.setHeader("Content-Type", upstream.headers.get("content-type") ?? "text/plain")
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
  /** Publish the new worker and wait until the browser holds it in waiting. */
  const release = async (page: Page) => {
    released = true
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration()
      await registration!.update()
    })
    await expect
      .poll(() =>
        page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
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
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  // A start counts as unnoticed until the first input.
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
