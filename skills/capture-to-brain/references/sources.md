# Sources — per-input acquisition recipes + slug & secrets discipline

## Contents
- 1. Article / URL
- 2. YouTube
- 3. Local file (PDF / txt / md / html / csv)
- 4. Notes / pasted docs
- 5. Voice / brain-dump
- Slug derivation (Step 3)
- Secrets scan (Step 2) — patterns to catch in fetched/pasted TEXT

Read this at Step 1. Each recipe ends with the SAME handoff: a faithful, complete source ready for
Step 3 (write `raw/<slug>.md`) → Step 4 (`/process-research`). The research library's value depends on the raw
source being COMPLETE and FAITHFUL (process-research's Fidelity rule carries the source's numbers/
verdicts forward — so if you drop them here, they're gone). **Preserve the source text faithfully,
including Unicode punctuation** (em-dashes, accents, smart quotes): a raw source body is CONTENT
read by process-research as UTF-8, NOT executable code — so preserve Unicode in source bodies and
do not normalize or alter the source's characters, numbers, or wording.

## 1. Article / URL

1. **`WebFetch`** the URL. WebFetch does NOT return raw HTML — it runs your prompt against the page
   with a small model and can lightly paraphrase. So prompt it to maximize fidelity:
   > "Return the full main article/content text, cleaned of nav/ads/boilerplate. Preserve EVERY
   > number, name, date, quote, and specific claim exactly as written. Do NOT summarize, shorten,
   > or editorialize — reproduce the substance in full."
2. **If WebFetch returns empty because the page is clearly JS-rendered** → try the
   **Playwright MCP** (`mcp__playwright__*`, free; optional — if it is not installed, skip to step 3)
   to load + read the page text. **If the page is behind a login or paywall**, do not try another
   tool — ask the user to paste the article text.
3. **If still empty** → ask the user to paste the article text, OR, if **Firecrawl** is installed
   (optional), ask before using it (`mcp__firecrawl-mcp__*` — PAID, costs credits; never run it
   without their explicit OK).
4. Always keep the **source URL** for the raw header. If the content looks truncated or the fetch
   clearly only got a fragment, say so — don't silently capture a partial article.

(WebFetch caveat: if it reports a redirect to another host instead of the page, re-call it with the
redirect URL. Check the tool's own description for its current behavior; it can change between versions.)

## 2. YouTube

**Order (the same one SKILL.md Step 1 gives):** (a) try `WebFetch` on the video URL once (free; it
may return the title, description and chapter list, but usually not the transcript); (b) ask the
user to open the transcript in their own browser (YouTube's "Show transcript") and paste it;
(c) if they can't, summarize from the video's description + chapter list (step 2). WebFetch and
third-party transcript services do not reliably return transcripts. Never open or drive the user's
browser yourself (no browser-automation or computer-use tool) to get one.

1. **Copyright — never skip this:** a transcript is the ENTIRE spoken content of someone else's
   copyrighted video. Read it transiently (fine — that's just watching + note-taking), but only ever
   WRITE a substantially-shorter paraphrased summary (a couple hundred words: specific techniques/
   tools/claims mentioned) to `raw/`. Never write verbatim transcript text, and never a long verbatim
   excerpt, to any file.
2. If the user can't paste the transcript: summarize from the video's own description +
   chapter/timestamp list as WebFetch returned them — this is copyright-safer anyway (never touches
   the transcript) and is usually good enough. If THAT also comes up empty, stop with a clear status
   (see SKILL.md edge cases) rather than write an empty source.

## 3. Local file (PDF / txt / md / html / csv)

Do NOT inline the text. In Step 3 you COPY the file into `raw/<slug>.<original-ext>` so
process-research compiles it directly (it reads PDFs — first 10 pages of long ones — and the other
text types). Preserve the extension. If the file is an **unsupported type** (`.docx`, `.xlsx`,
`.png`, etc.), process-research will skip it — tell the user and offer to convert or have them paste the
text instead; don't copy a file the compiler can't read.

## 4. Notes / pasted docs

Use the pasted text as-is for the body. Light cleanup only (strip obvious chat cruft); never alter
facts/numbers. Source header = "pasted notes".

## 5. Voice / brain-dump

The user's OWN thinking (dictated/recorded → transcript they paste, or a transcript file path). Use it
verbatim as the body — do NOT polish their voice into something else; the value is THEIR framing. Source
header = "voice brain-dump". (process-research will likely assign `status: active` or `reference`.)

## Slug derivation (Step 3)

`YYYY-MM-DD_<short-kebab-topic>` — today's date + a concise, descriptive, ≤~6-word kebab topic from
the title/content. Examples: `<date>_build-framework-notes`,
`<date>_competitor-pricing-teardown`. Lowercase, hyphen-separated, no spaces/punctuation. Keep
it specific enough to be self-explanatory in a file list (it's also the wiki page slug).

**Collision check (load-bearing — process-research keys dedup on the raw filename):** before
writing, confirm `<slug>.<ext>` is NOT already in `raw/` (Glob/ls) and `<slug>.*` is NOT already a
`filename` in `processed.json`. On collision: `--reprocess` if it's the same source being refreshed,
else differentiate the slug — prefer a short DESCRIPTIVE distinguisher that's self-explanatory in a
file list (e.g. `-second-review`) over a bare `-2`. Never overwrite an existing raw file by
accident.

## Secrets scan (Step 2) — patterns to catch in fetched/pasted TEXT

Redact before writing to `raw/` (replace the WHOLE matched token with `[REDACTED]` — never leave a
fragment of the key), and tell the user:
- `sk-[A-Za-z0-9_\-]{16,}` (OpenAI/Anthropic-style), `ghp_`/`gho_[A-Za-z0-9]{16,}` (GitHub),
  `xox[baprs]-...` (Slack), `AKIA[0-9A-Z]{16}` (AWS), `0x[0-9a-fA-F]{40,}` (long hex key),
  `eyJ...\....\....` (JWT), and `api_key|secret|token|password|bearer = <value>` lines.
This is lighter than mine-sessions (a capture is usually research, not a transcript), but a pasted
credential must never land in the git-tracked, synced research library. (File copies are trusted source
docs — scan applies to fetched/pasted text, not to a PDF you copy.)
