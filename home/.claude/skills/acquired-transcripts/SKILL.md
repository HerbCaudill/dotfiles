---
name: acquired-transcripts
description: Update Herb's collection of Acquired podcast transcripts in the notes vault (documents/acquired), adding new episodes and transcribing any that acquired.fm lacks with Whisper. Use when Herb asks to update, refresh, or add Acquired transcripts.
---

# Acquired transcripts

The notes vault keeps one note per Acquired episode in `documents/acquired`, named `YYYY-MM-DD Title.md` so the folder sorts chronologically. Each note has frontmatter (`title`, `date`, `episode`, `url`, `description`, `tags`) and the transcript.

Most transcripts come from the episode pages on acquired.fm, with Ben's and David's lines labeled. In December 2026, 41 of 217 episodes had no transcript there, mostly from 2015–2019. Those notes hold machine transcripts made with Whisper (or, for 5 of them, copied from Podscripts), with a `transcript_source` frontmatter field and a line saying so. Machine transcripts have no speaker labels and include the sponsor ads added to the old episodes' audio.

## Update the collection

Run both steps on the MacBook, from the mini through `ssh mac` (see the [mini](../mini/SKILL.md) skill). Transcription needs the MacBook: it runs `mlx_whisper` on the GPU at about 50 times real time, while the mini has no usable GPU and manages about 4 times. Obsidian Sync carries the notes to the mini.

1. Save new official transcripts and list episodes without one. This reads every episode not already saved with an official transcript, about one page a second, so it takes a minute or two for a few new episodes and about 4 minutes from scratch. It also replaces a machine transcript when acquired.fm has since published an official one.

   ```sh
   node ~/.claude/skills/acquired-transcripts/scripts/acquired-transcripts.ts sync
   ```

2. If it lists episodes without a transcript, transcribe them. It downloads each episode's audio from the podcast feed, transcribes it and deletes the audio. An hour-long episode takes about a minute.

   ```sh
   node ~/.claude/skills/acquired-transcripts/scripts/acquired-transcripts.ts transcribe
   ```

Both commands take an optional folder argument, for trying them out without touching the vault. `sync` keeps its list of episodes without a transcript in `~/.cache/acquired-transcripts/missing.json`, which `transcribe` reads.

## Checks

After `transcribe`, look for Whisper loops. The script drops a phrase repeated in consecutive segments, but check any note where one sentence appears many times in a row, and trim it by hand.

## Background

- Podscripts (podscripts.co) has machine transcripts of the old episodes too, but its bot protection blocked the mini after 5 pages. Don't scrape it.
- The site's robots.txt allows fetching but asks that its content not be used for AI training. These notes are for Herb's own reading and search.
