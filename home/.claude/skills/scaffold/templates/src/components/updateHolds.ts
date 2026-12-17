/** Work in progress that holds app updates, each with what to tell someone who asks to update anyway. */
export const updateHolds = new Set<{
  /** What the fallback button says while this hold lasts. */
  message: string
}>()
