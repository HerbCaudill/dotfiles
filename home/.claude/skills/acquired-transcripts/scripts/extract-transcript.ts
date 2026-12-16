import { decodeEntities } from "./decode-entities.ts"

/** Returns an acquired.fm episode page's transcript as Markdown, or an empty string if it has none. */
export function extractTranscript(
  /** The episode page's HTML. */
  html: string,
) {
  const section = html.indexOf('id="transcript"')
  if (section < 0) return ""
  const open = html.indexOf('class="episode-rich-text', section)
  if (open < 0) return ""
  const start = html.indexOf(">", open) + 1
  return toMarkdown(html.slice(start, findClosingDiv(html, start)))
}

/** Finds the `</div>` that closes the div whose content starts at `start`. */
function findClosingDiv(
  /** The page's HTML. */
  html: string,
  /** Index just past the opening tag. */
  start: number,
) {
  const tags = /<\/?div\b/gi
  tags.lastIndex = start
  let depth = 1
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[0].startsWith("</") ? -1 : 1
    if (depth === 0) return match.index
  }
  return html.length
}

/** Converts the rich-text HTML the site uses for transcripts into Markdown blocks. */
function toMarkdown(
  /** The rich-text block's inner HTML. */
  html: string,
) {
  return [...html.matchAll(/<(h[1-6]|p|ul|ol|blockquote)\b[^>]*>(.*?)<\/\1>/gis)]
    .map(([, tag, body]) => {
      const name = tag.toLowerCase()
      if (name === "ul" || name === "ol") return listItems(body, name === "ol")
      if (name === "blockquote") return `> ${inline(body)}`
      if (name.startsWith("h")) return `${"#".repeat(Number(name[1]))} ${inline(body)}`
      return inline(body)
    })
    .filter(block => block.replace(/[#>\s-]/g, ""))
    .join("\n\n")
}

/** Converts a list's items into Markdown list lines. */
function listItems(
  /** The list's inner HTML. */
  html: string,
  /** Whether to number the items. */
  ordered: boolean,
) {
  return [...html.matchAll(/<li\b[^>]*>(.*?)<\/li>/gis)]
    .map(([, item], index) => `${ordered ? `${index + 1}.` : "-"} ${inline(item)}`)
    .join("\n")
}

/** Converts inline HTML (links, bold, italics, line breaks) into Markdown text. */
function inline(
  /** Inline HTML. */
  html: string,
) {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<a\b[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gis, "[$2]($1)")
      .replace(/<(strong|b)\b[^>]*>(.*?)<\/\1>/gis, "**$2**")
      .replace(/<(em|i)\b[^>]*>(.*?)<\/\1>/gis, "*$2*")
      .replace(/<[^>]+>/g, ""),
  ).trim()
}
