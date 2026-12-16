/** Decodes the HTML entities that appear in acquired.fm pages and the podcast feed. */
export function decodeEntities(
  /** Text containing HTML entities. */
  text: string,
) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: keyof typeof NAMED) => NAMED[name])
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }
