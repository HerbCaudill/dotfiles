/** Groups Whisper segments into readable paragraphs, breaking at pauses or after about 120 words. */
export function toParagraphs(
  /** Whisper's timed segments, in order. */
  segments: Segment[],
) {
  const paragraphs: string[] = []
  let current: string[] = []
  let words = 0
  let lastEnd = 0
  let previous = ""
  for (const segment of segments) {
    const text = segment.text.trim()
    // Whisper sometimes loops on one phrase over music or crosstalk; keep only the first copy.
    if (!text || text === previous) continue
    previous = text
    const pause = segment.start - lastEnd
    if (
      current.length &&
      (pause > PAUSE_SECONDS || (words > PARAGRAPH_WORDS && /[.?!]$/.test(current.at(-1)!)))
    ) {
      paragraphs.push(current.join(" "))
      current = []
      words = 0
    }
    current.push(text)
    words += text.split(/\s+/).length
    lastEnd = segment.end
  }
  if (current.length) paragraphs.push(current.join(" "))
  return paragraphs
}

const PAUSE_SECONDS = 1.2
const PARAGRAPH_WORDS = 120

/** A timed piece of a Whisper transcript. */
export type Segment = { start: number; end: number; text: string }
