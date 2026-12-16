/*
Keeps a folder of Acquired podcast transcripts current.

  node acquired-transcripts.ts sync [dir]        Saves acquired.fm's transcripts and lists episodes without one.
  node acquired-transcripts.ts transcribe [dir]  Transcribes those episodes with mlx_whisper (Apple Silicon only).

`dir` defaults to documents/acquired in Herb's notes vault.
*/
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { decodeEntities } from "./decode-entities.ts"
import { extractTranscript } from "./extract-transcript.ts"
import { toParagraphs, type Segment } from "./to-paragraphs.ts"

/** Runs the command named on the command line. */
async function main() {
  if (command === "sync") return sync()
  if (command === "transcribe") return transcribe()
  console.error("Usage: node acquired-transcripts.ts sync|transcribe [dir]")
  process.exit(1)
}

/** Saves every official transcript not yet in the folder, replacing machine transcripts, and records episodes without one. */
async function sync() {
  const notes = readNotes()
  const sitemap = await fetchText("https://www.acquired.fm/sitemap.xml")
  const urls = [
    ...new Set(sitemap.match(/https:\/\/www\.acquired\.fm\/episodes\/[^<\s]+/g) ?? []),
  ].sort()

  const missing: Episode[] = []
  let saved = 0
  for (const url of urls) {
    const existing = notes.get(url)
    if (existing && !existing.machine) continue
    const html = await fetchText(url)
    await sleep(FETCH_DELAY_MS)
    const episode = parseEpisode(url, html)
    const transcript = extractTranscript(html)
    if (transcript.length < MIN_TRANSCRIPT_CHARS) {
      if (!existing) missing.push(episode)
      continue
    }
    if (existing) rmSync(join(dir, existing.file))
    writeNote(episode, transcript)
    saved++
  }

  const audio = missing.length ? matchAudio(missing, await fetchText(FEED_URL)) : []
  writeFileSync(MISSING_PATH, JSON.stringify(audio, null, 2))
  console.log(
    `Episodes: ${urls.length}. Official transcripts saved: ${saved}. Without a transcript: ${audio.length}.`,
  )
  for (const episode of audio)
    console.log(`  ${episode.date} ${episode.title}${episode.audio ? "" : " (no audio found)"}`)
  if (audio.length)
    console.log(`Run "transcribe" on the MacBook to fill these in. List: ${MISSING_PATH}`)
}

/** Transcribes the episodes `sync` found without a transcript and saves them as machine transcripts. */
async function transcribe() {
  if (!existsSync(MISSING_PATH)) throw new Error('Run "sync" first.')
  const episodes: Episode[] = JSON.parse(readFileSync(MISSING_PATH, "utf8"))
  const notes = readNotes()
  for (const episode of episodes) {
    if (notes.has(episode.url) || !episode.audio) continue
    const audioPath = join(CACHE_DIR, `${episode.slug}.mp3`)
    const jsonPath = join(CACHE_DIR, `${episode.slug}.json`)
    const response = await fetch(episode.audio)
    if (!response.ok) throw new Error(`${response.status} ${episode.audio}`)
    writeFileSync(audioPath, Buffer.from(await response.arrayBuffer()))

    const whisper = spawnSync(
      "mlx_whisper",
      [
        audioPath,
        "--model",
        WHISPER_MODEL,
        "--language",
        "en",
        "--initial-prompt",
        WHISPER_PROMPT,
      ].concat(["--output-format", "json", "--output-dir", CACHE_DIR, "--verbose", "False"]),
      { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] },
    )
    rmSync(audioPath)
    if (whisper.status !== 0)
      throw new Error(`mlx_whisper failed on ${episode.slug}:\n${whisper.stderr.slice(-2000)}`)

    // Python's json module writes NaN for some segment scores, which JSON.parse rejects.
    const { segments } = JSON.parse(
      readFileSync(jsonPath, "utf8").replace(/:\s*NaN\b/g, ": null"),
    ) as {
      segments: Segment[]
    }
    rmSync(jsonPath)
    writeNote(
      episode,
      `${MACHINE_NOTE}\n\n${toParagraphs(segments).join("\n\n")}`,
      `whisper ${WHISPER_MODEL}`,
    )
    console.log(`Transcribed ${episode.date} ${episode.title}`)
  }
}

/** Maps each note's episode URL to its file name and whether it holds a machine transcript. */
function readNotes() {
  return new Map(
    readdirSync(dir)
      .filter(file => file.endsWith(".md"))
      .flatMap(file => {
        const text = readFileSync(join(dir, file), "utf8")
        const url = text.match(/^url: (.+)$/m)?.[1]
        return url ? [[url, { file, machine: /^transcript_source: /m.test(text) }] as const] : []
      }),
  )
}

/** Reads an episode's title, date, label and description from its page. */
function parseEpisode(
  /** The episode page's URL. */
  url: string,
  /** The episode page's HTML. */
  html: string,
): Episode {
  const section = html.slice(html.indexOf('id="transcript"'))
  const heading = section.slice(0, section.indexOf("</h2>"))
  const title =
    decodeEntities(heading.match(/<h2[^>]*>([^<]*)$/)?.[1] ?? "").trim() ||
    decodeEntities(
      html.match(/<meta content="([^"]*) \| Acquired" property="og:title"/)?.[1] ?? "",
    ).trim()
  const label = [...heading.matchAll(/class="font-display">([^<]*)</g)]
    .map(([, text]) => decodeEntities(text).trim())
    .filter(text => text && text !== "transcript" && text !== "·")
    .join(" ")
    .replace(/\s*\|\s*/, ", ")
  return {
    url,
    slug: url.split("/").pop()!,
    title,
    date: html.match(/"datePublished":"(\d{4}-\d{2}-\d{2})/)?.[1] ?? "",
    label,
    description: decodeEntities(
      html.match(/<meta content="([^"]*)" name="description"/)?.[1] ?? "",
    ).trim(),
  }
}

/** Finds each episode's audio in the podcast feed by title and publication date. */
function matchAudio(
  /** Episodes to look up. */
  episodes: Episode[],
  /** The feed's XML. */
  feed: string,
) {
  const items = [...feed.matchAll(/<item>(.*?)<\/item>/gs)].map(([, item]) => ({
    title: decodeEntities(
      item.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/s)?.[1] ?? "",
    ),
    date: new Date(item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] ?? 0).toISOString().slice(0, 10),
    audio: item.match(/<enclosure[^>]*url="([^"]+)"/)?.[1] ?? "",
  }))
  return episodes.map(episode => {
    const best = items
      .map(item => ({
        item,
        score: wordOverlap(episode.title, item.title) - daysApart(episode.date, item.date) / 30,
      }))
      .sort((a, b) => b.score - a.score)[0]
    return { ...episode, audio: best && best.score > 0.5 ? best.item.audio : undefined }
  })
}

/** Writes an episode's note, named by date and title so the folder sorts chronologically. */
function writeNote(
  /** The episode. */
  episode: Episode,
  /** The transcript as Markdown. */
  body: string,
  /** Where a machine transcript came from; omitted for acquired.fm's own transcripts. */
  source?: string,
) {
  const frontmatter = [
    `title: ${JSON.stringify(episode.title)}`,
    `date: ${episode.date}`,
    episode.label && `episode: ${JSON.stringify(episode.label)}`,
    `url: ${episode.url}`,
    episode.description && `description: ${JSON.stringify(episode.description)}`,
    source && `transcript_source: ${source}`,
    "tags: [acquired, transcript]",
  ].filter(Boolean)
  const fileName = `${episode.date} ${episode.title
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()}.md`
  writeFileSync(
    join(dir, fileName),
    `---\n${frontmatter.join("\n")}\n---\n\n# ${episode.title}\n\n${body}\n`,
  )
}

/** Fetches a URL as text, failing on an error status. */
async function fetchText(
  /** The URL. */
  url: string,
) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.text()
}

/** Scores how many words two titles share, from 0 to 1. */
function wordOverlap(
  /** One title. */
  a: string,
  /** The other title. */
  b: string,
) {
  const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
  const [first, second] = [words(a), words(b)]
  return (
    [...first].filter(word => second.has(word)).length /
    Math.max(1, Math.min(first.size, second.size))
  )
}

/** Counts the days between two ISO dates. */
function daysApart(
  /** One date. */
  a: string,
  /** The other date. */
  b: string,
) {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

/** Waits for a number of milliseconds. */
function sleep(
  /** How long to wait. */
  ms: number,
) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// CONSTANTS

const VAULT_DIR =
  process.platform === "win32"
    ? "C:/Code/HerbCaudill/notes"
    : join(homedir(), "Code/HerbCaudill/notes")
const [command, dirArgument] = process.argv.slice(2)
const dir = dirArgument ?? join(VAULT_DIR, "documents/acquired")
const CACHE_DIR = join(homedir(), ".cache/acquired-transcripts")
const MISSING_PATH = join(CACHE_DIR, "missing.json")
const FEED_URL = "https://feeds.transistor.fm/acquired"
const FETCH_DELAY_MS = 1000
const MIN_TRANSCRIPT_CHARS = 2000
const WHISPER_MODEL = "mlx-community/whisper-large-v3-turbo"
const WHISPER_PROMPT =
  "Welcome to Acquired, the podcast about great technology companies. I'm Ben Gilbert. I'm David Rosenthal."
const MACHINE_NOTE =
  "*Machine transcript made with Whisper from the episode audio. It has no speaker labels and may contain mistakes.*"

// TYPES

/** An Acquired episode, as read from its acquired.fm page. */
type Episode = {
  url: string
  slug: string
  title: string
  date: string
  label: string
  description: string
  audio?: string
}

// RUN

mkdirSync(dir, { recursive: true })
mkdirSync(CACHE_DIR, { recursive: true })
await main()
