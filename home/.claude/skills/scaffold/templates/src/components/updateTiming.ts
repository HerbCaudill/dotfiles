/** How often and how patiently the app looks for, installs, and finally offers updates. */
export const updateTiming = {
  /** Interval between update checks while the app stays in the foreground. */
  checkEvery: 10 * 60_000,
  /** Time away after which a return, before any input, is a quiet moment to reload. */
  longAbsence: 10 * 60_000,
  /** How long a start or return counts as unnoticed if nobody touches the app. */
  returnGrace: 10_000,
  /** Delay between attempts while the page is hidden and a save is still finishing. */
  hiddenRetry: 1_000,
  /** Wait after which an update that found no quiet moment gets the button. */
  offerAfter: 60 * 60_000,
}
