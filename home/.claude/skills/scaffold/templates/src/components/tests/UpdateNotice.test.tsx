import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { RegisterSWOptions } from "vite-plugin-pwa/types"

vi.mock("virtual:pwa-register", () => ({ registerSW }))
import { UpdateNotice } from "../UpdateNotice"
import { updateTiming } from "../updateTiming"
import { useHoldUpdates } from "../useHoldUpdates"

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("location", { reload: vi.fn() })
  update.mockReset().mockResolvedValue(undefined)
  check.mockReset().mockResolvedValue(undefined)
  registration = Object.assign(new EventTarget(), {
    active: fakeWorker("activated"),
    installing: null,
    waiting: null,
    update: check,
  }) as unknown as FakeRegistration
  // Workbox's own callbacks miss updates that another window activates quickly, so the notice
  // must follow the registration itself; this mock never calls them.
  registerSW.mockReset().mockImplementation((options: RegisterSWOptions) => {
    options.onRegisteredSW?.("/sw.js", registration as unknown as ServiceWorkerRegistration)
    return update
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, "visibilityState")
  Reflect.deleteProperty(document, "hidden")
  Reflect.deleteProperty(navigator, "userActivation")
})

it("checks for a new version on return to the foreground and while open", () => {
  render(<UpdateNotice />)
  expect(check).not.toHaveBeenCalled()
  hide()
  show()
  expect(check).toHaveBeenCalledOnce()
  act(() => vi.advanceTimersByTime(updateTiming.checkEvery))
  expect(check).toHaveBeenCalledTimes(2)
})

it("installs a waiting update silently once the page is hidden", async () => {
  startInUse()
  act(() => newVersion())
  expect(screen.queryByRole("complementary", { name: "App update" })).not.toBeInTheDocument()
  expect(update).not.toHaveBeenCalled()
  await act(async () => hide())
  expect(update).toHaveBeenCalledOnce()
  act(() => activateUpdate())
  expect(location.reload).toHaveBeenCalledOnce()
})

it("waits while unsaved work would be lost, then installs while still hidden", async () => {
  startInUse()
  act(() => newVersion())
  const guard = (event: Event) => event.preventDefault()
  window.addEventListener("beforeunload", guard)
  try {
    await act(async () => hide())
    expect(update).not.toHaveBeenCalled()
  } finally {
    window.removeEventListener("beforeunload", guard)
  }
  await act(async () => vi.advanceTimersByTime(updateTiming.hiddenRetry))
  expect(update).toHaveBeenCalledOnce()
})

it("keeps trying for an update found while hidden and saving", async () => {
  startInUse()
  hide()
  const guard = (event: Event) => event.preventDefault()
  window.addEventListener("beforeunload", guard)
  try {
    act(() => newVersion())
    expect(update).not.toHaveBeenCalled()
  } finally {
    window.removeEventListener("beforeunload", guard)
  }
  await act(async () => vi.advanceTimersByTime(updateTiming.hiddenRetry))
  expect(update).toHaveBeenCalledOnce()
})

it("installs on return after a long absence, before any input", async () => {
  startInUse()
  act(() => newVersion())
  // A frozen iPhone page runs no timers, so only its return can apply a blocked update.
  hideWhileSaving()
  freeze(updateTiming.longAbsence - 1)
  await act(async () => show())
  expect(update).not.toHaveBeenCalled()
  hideWhileSaving()
  freeze(updateTiming.longAbsence)
  await act(async () => show())
  expect(update).toHaveBeenCalledOnce()
})

it("installs an update found right after the app returns, until the first input", async () => {
  startInUse()
  hide()
  freeze(updateTiming.longAbsence)
  show()
  await act(async () => newVersion())
  expect(update).toHaveBeenCalledOnce()
})

it("does not interrupt input after a long absence", async () => {
  startInUse()
  hide()
  freeze(updateTiming.longAbsence)
  show()
  fireEvent.keyDown(window, { key: "a" })
  await act(async () => newVersion())
  expect(update).not.toHaveBeenCalled()
})

it("installs a waiting update as the app starts, before any input", async () => {
  render(<UpdateNotice />)
  await act(async () => newVersion())
  expect(update).toHaveBeenCalledOnce()
})

it("counts input that came before the notice mounted", async () => {
  Object.defineProperty(navigator, "userActivation", {
    configurable: true,
    value: { hasBeenActive: true },
  })
  render(<UpdateNotice />)
  await act(async () => newVersion())
  expect(update).not.toHaveBeenCalled()
})

it("does not treat a first visit's worker as an update", async () => {
  registration.active = null
  const first = fakeWorker("installing")
  registration.installing = first
  render(<UpdateNotice />)
  await act(async () => {
    setState(first, "installed")
    setState(first, "activated")
  })
  registration.active = first
  expect(update).not.toHaveBeenCalled()
  expect(location.reload).not.toHaveBeenCalled()
  await act(async () => newVersion())
  expect(update).toHaveBeenCalledOnce()
})

it("reloads once saving finishes after another window activates the update", async () => {
  startInUse()
  act(() => newVersion())
  const guard = (event: Event) => event.preventDefault()
  window.addEventListener("beforeunload", guard)
  try {
    hide()
    act(() => vi.advanceTimersByTime(updateTiming.hiddenRetry * 40))
    act(() => activateUpdate())
    expect(location.reload).not.toHaveBeenCalled()
  } finally {
    window.removeEventListener("beforeunload", guard)
  }
  act(() => vi.advanceTimersByTime(updateTiming.hiddenRetry))
  expect(location.reload).toHaveBeenCalledOnce()
})

it("leaves this window open when another window activates an update", () => {
  startInUse()
  act(() => newVersion())
  act(() => activateUpdate())
  expect(update).not.toHaveBeenCalled()
  expect(location.reload).not.toHaveBeenCalled()
  hide()
  expect(location.reload).toHaveBeenCalledOnce()
})

it("offers the update button after a long wait in the foreground", async () => {
  startInUse()
  act(() => newVersion())
  act(() => vi.advanceTimersByTime(updateTiming.offerAfter - 1))
  expect(screen.queryByRole("button", { name: "Update now" })).not.toBeInTheDocument()
  act(() => vi.advanceTimersByTime(updateTiming.checkEvery))
  expect(screen.getByRole("status")).toHaveTextContent("An update is ready.")
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update now" })))
  expect(update).toHaveBeenCalledOnce()
  expect(screen.getByRole("button", { name: "Updating…" })).toBeDisabled()
  act(() => activateUpdate())
  expect(location.reload).toHaveBeenCalledOnce()
})

it("keeps unsaved work open until the existing leave guard clears", async () => {
  offerUpdate()
  const guard = (event: Event) => event.preventDefault()
  window.addEventListener("beforeunload", guard)
  try {
    fireEvent.click(screen.getByRole("button", { name: "Update now" }))
    expect(update).not.toHaveBeenCalled()
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Finish saving your changes, then try again.",
    )
  } finally {
    window.removeEventListener("beforeunload", guard)
  }
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update now" })))
  expect(update).toHaveBeenCalledOnce()
})

it("keeps new unsaved work open if it appears while the worker activates", async () => {
  offerUpdate()
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update now" })))
  const guard = (event: Event) => event.preventDefault()
  window.addEventListener("beforeunload", guard)
  try {
    act(() => activateUpdate())
    expect(location.reload).not.toHaveBeenCalled()
    expect(screen.getByRole("alert")).toHaveTextContent("Finish saving your changes")
  } finally {
    window.removeEventListener("beforeunload", guard)
  }
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update now" })))
  expect(location.reload).toHaveBeenCalledOnce()
  expect(update).toHaveBeenCalledOnce()
})

it("holds updates for work that should not make leaving ask first", async () => {
  const { rerender } = render(<Game playing />)
  fireEvent.pointerDown(window)
  act(() => newVersion())
  await act(async () => hide())
  expect(update).not.toHaveBeenCalled()
  const leaving = new Event("beforeunload", { cancelable: true })
  window.dispatchEvent(leaving)
  expect(leaving.defaultPrevented).toBe(false)
  rerender(<Game playing={false} />)
  await act(async () => vi.advanceTimersByTime(updateTiming.hiddenRetry))
  expect(update).toHaveBeenCalledOnce()
})

it("explains what holds the update when the button is clicked", () => {
  render(<Game playing />)
  fireEvent.pointerDown(window)
  act(() => newVersion())
  act(() => vi.advanceTimersByTime(updateTiming.offerAfter + updateTiming.checkEvery))
  fireEvent.click(screen.getByRole("button", { name: "Update now" }))
  expect(update).not.toHaveBeenCalled()
  expect(screen.getByRole("alert")).toHaveTextContent("Finish this game, then try again.")
})

it("offers a retry when activating the update fails", async () => {
  update.mockRejectedValueOnce(new Error("Update unavailable"))
  offerUpdate()
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update now" })))
  expect(screen.getByRole("alert")).toHaveTextContent("Could not install the update. Try again.")
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update now" })))
  expect(update).toHaveBeenCalledTimes(2)
})

// HELPERS

/** Render the notice as an app that someone has already started using. */
function startInUse() {
  render(<UpdateNotice />)
  fireEvent.pointerDown(window)
}

/** Reach the fallback button for an update that never found a quiet moment. */
function offerUpdate() {
  startInUse()
  act(() => newVersion())
  act(() => vi.advanceTimersByTime(updateTiming.offerAfter + updateTiming.checkEvery))
}

/** Background the page, as a browser that keeps running it would. */
function hide() {
  setVisibility("hidden")
  document.dispatchEvent(new Event("visibilitychange"))
}

/** Background the page while a save is still pending. */
function hideWhileSaving() {
  const guard = (event: Event) => event.preventDefault()
  window.addEventListener("beforeunload", guard)
  hide()
  window.removeEventListener("beforeunload", guard)
}

/** Let wall-clock time pass without running timers, as on a frozen page. */
function freeze(
  /** Milliseconds that pass. */
  duration: number,
) {
  vi.setSystemTime(Date.now() + duration)
}

/** Bring the page back to the foreground. */
function show() {
  setVisibility("visible")
  document.dispatchEvent(new Event("visibilitychange"))
}

/** Override the document's reported visibility. */
function setVisibility(
  /** Visibility to report. */
  state: DocumentVisibilityState,
) {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
  Object.defineProperty(document, "hidden", { configurable: true, value: state === "hidden" })
}

/** An app whose game in progress holds updates. */
function Game({
  playing,
}: {
  /** Whether a game is in progress. */
  playing: boolean
}) {
  useHoldUpdates(playing, "Finish this game, then try again.")
  return <UpdateNotice />
}

/** Publish a new version, which the browser installs and holds in waiting. */
function newVersion() {
  const worker = fakeWorker("installing")
  registration.installing = worker
  registration.dispatchEvent(new Event("updatefound"))
  registration.installing = null
  registration.waiting = worker
  setState(worker, "installed")
}

/** Let the waiting worker take over, as skip-waiting from any window does. */
function activateUpdate() {
  const worker = registration.waiting!
  registration.waiting = null
  registration.active = worker
  setState(worker, "activating")
  setState(worker, "activated")
}

/** A service worker in the given lifecycle state. */
function fakeWorker(
  /** The worker's state. */
  state: ServiceWorkerState,
) {
  return Object.assign(new EventTarget(), { state }) as unknown as FakeWorker
}

/** Move a worker to a new lifecycle state and announce it. */
function setState(
  /** The worker that changes. */
  worker: FakeWorker,
  /** The worker's new state. */
  state: ServiceWorkerState,
) {
  worker.state = state
  worker.dispatchEvent(new Event("statechange"))
}

// MOCKS

const { registerSW, update, check } = vi.hoisted(() => ({
  registerSW: vi.fn(),
  update: vi.fn(),
  check: vi.fn(),
}))

let registration: FakeRegistration

type FakeWorker = EventTarget & { state: ServiceWorkerState }

type FakeRegistration = EventTarget & {
  active: FakeWorker | null
  installing: FakeWorker | null
  waiting: FakeWorker | null
  update: () => Promise<void>
}
