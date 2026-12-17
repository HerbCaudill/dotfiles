import { useEffect } from "react"
import { updateHolds } from "./updateHolds"

/**
 * Hold app updates while `held` is true, for work a reload would lose that should not make the browser
 * ask before closing the tab, such as a game in progress or a half-typed word. Drafts and pending saves
 * use a `beforeunload` guard instead, which holds updates too.
 */
export function useHoldUpdates(
  /** Whether a reload now would lose work. */
  held: boolean,
  /** What the fallback button says when someone asks to update anyway. */
  message = "Finish what you're doing, then try again.",
) {
  useEffect(() => {
    if (!held) return
    const hold = { message }
    updateHolds.add(hold)
    return () => {
      updateHolds.delete(hold)
    }
  }, [held, message])
}
