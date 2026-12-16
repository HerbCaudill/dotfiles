import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { extractTranscript } from "../extract-transcript.ts"
import { toParagraphs } from "../to-paragraphs.ts"

describe("extractTranscript", () => {
  test("turns the episode page's transcript into Markdown", () => {
    const html = `<div class="episode-rich-text">show notes, not transcript</div>
      <article id="transcript" class="popup-section episode-transcript"><h2>LEGO</h2>
      <div class="episode-rich-text mb-2xl w-richtext"><h3>Start</h3>
      <p>Ben: It&#x27;s the <strong>number one</strong> tire maker &amp; more.</p>
      <p>David: See <a href="https://example.com/a?b=1&amp;c=2">this</a>.</p>
      <ul><li>One</li><li>Two</li></ul></div>
      <div class="episode-rich-text">carve outs</div></article>`

    assert.equal(
      extractTranscript(html),
      [
        "### Start",
        "Ben: It's the **number one** tire maker & more.",
        "David: See [this](https://example.com/a?b=1&c=2).",
        "- One\n- Two",
      ].join("\n\n"),
    )
  })

  test("returns an empty string when the page has no transcript", () => {
    const html = `<article id="transcript"><div class="episode-rich-text w-richtext"></div></article>`
    assert.equal(extractTranscript(html), "")
  })
})

describe("toParagraphs", () => {
  test("starts a new paragraph at a pause and drops a phrase Whisper repeats", () => {
    const segments = [
      { start: 0, end: 2, text: " Welcome to Acquired." },
      { start: 2.1, end: 4, text: " I'm Ben." },
      { start: 6, end: 7, text: " We'll see you next time." },
      { start: 7, end: 8, text: " We'll see you next time." },
      { start: 8, end: 9, text: " We'll see you next time." },
    ]

    assert.deepEqual(toParagraphs(segments), [
      "Welcome to Acquired. I'm Ben.",
      "We'll see you next time.",
    ])
  })
})
