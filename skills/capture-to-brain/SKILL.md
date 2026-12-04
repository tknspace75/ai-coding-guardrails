---
name: capture-to-brain
description: >-
  Capture anything into the user's research library in one step — an article/URL, a YouTube video, a
  voice/brain-dump, pasted notes, or a PDF/file. Cleans the input into a proper raw/ source
  file (or copies the file), then runs /process-research to compile it into a wiki page. Use
  when the user says: "capture this", "add this to my research library", "save this article/video
  to the library", "brain-dump this", "feed the library", "capture-to-brain", or "ingest this" (a URL,
  PDF or notes).
---

# Capture to the research library — the one-step inflow front-end to the research library

## Why this exists

The research library only compounds if it gets FED, but feeding it by hand — craft a well-formed
file in `raw/` with the right slug, then run `/process-research` — is fiddly enough that it
doesn't happen. This skill collapses that into one trigger: hand it an article, a video, a
brain-dump, some notes, or a file, and it produces a clean `raw/` source and compiles it.

**Scope (do NOT overstep):** this skill is a thin INFLOW front-end. It (1) acquires/cleans the
input, (2) writes ONE good `raw/<slug>` source file, (3) calls `/process-research`. It does
**NOT** write the wiki page, cross-link, assign status/tldr, or touch the index — `process-research`
owns all of that (it's the single source of truth for compilation + the Fidelity rule). Don't
duplicate it.

**Paths (the research library):**
- Root: `<your library root>` (for example `C:/work/notes-base/`). Set it by replacing the
  placeholder on this line with your own folder, and point `process-research` at the same root.
- Drop zone: `raw/` · Compiled: `wiki/` · Dedup manifest: `processed.json` · Registry: `index.json`
- House-style slug: `YYYY-MM-DD_<short-kebab-topic>` (e.g. `<date>_build-framework-notes`).

## Before you start — load fresh + track every step
1. **Run from a FRESH `Skill`-tool load, not from memory** — this skill changes.
2. **Track the run** (a `TaskCreate` per step 0–5 or a checklist). State: *"NOT complete until the
   raw source is written, /process-research has run, and the result is confirmed."*
3. The **Completion gate** at the end catches a skipped step.

## Step 0 — Pre-flight + route the input type

If the Root line above is still the `<your library root>` placeholder, or that folder does not exist,
STOP and ask the user for their root — never create a root on a guess. Otherwise confirm `raw/`
exists under it (create `raw/` if missing — never crash). Read
`processed.json`'s `processed[].filename` list (for the Step-3 collision check).

Identify what the user handed you and route to the matching recipe in `references/sources.md`:
- a **YouTube** URL (`youtube.com/...` or `youtu.be/...`) → **YouTube** recipe
- any other **http(s) URL** → **Article/URL** recipe
- a **local file path** that exists with a process-research-supported extension
  (`.pdf .txt .md .html .csv`) → **File** recipe
- otherwise, **pasted text** → **Notes / brain-dump** recipe (if they called it a brain-dump or it's
  clearly their own thinking, record that in the raw header as a brain-dump; otherwise a note). You do
  NOT assign a `status` — process-research infers it from the source; you only record what KIND of
  source it is in the header.

If it's genuinely ambiguous (e.g. a bare phrase with no URL/path/obvious body), **ask the user** which
of the above it is — don't guess. If the input LOOKS like a file path but no file exists there, do
NOT treat the path string as notes — tell the user the path wasn't found and ask for the correct path
or the text.

## Step 1 — Acquire the content (free tools first; see references/sources.md)

Per the routed recipe. The load-bearing rules:
- **Article/URL:** `WebFetch` with an EXTRACTION prompt (it answers a prompt with a small model, it
  does NOT return raw HTML) — ask it to return the full main content, **preserving every number,
  name, quote, and claim exactly**, dropping only nav/boilerplate, **not summarizing**. If WebFetch
  returns empty because the page renders with JavaScript → try **Playwright MCP** (free; optional —
  if it is not installed, skip this step). If still empty → ask the user to paste the text, or, if
  **Firecrawl** is installed (optional), ask before using it (paid — never run it without their OK).
  If the page is behind a login or paywall → do not try another tool; ask the user to paste the text.
  Keep the source URL.
- **YouTube:** WebFetch and third-party transcript sites usually fail on transcripts. Follow the
  order in `references/sources.md`: try WebFetch once (free), then **ask the user to open the
  transcript in their own browser and paste it**, and if they can't, summarize from the video's
  description + chapter list — do not fail the capture. Never drive the user's browser yourself.
  Keep the video URL + title.
  **Copyright:** a transcript is someone else's work; write only a short paraphrased summary of it
  to `raw/`, never verbatim transcript text.
- **File:** do NOT inline its text — it gets COPIED in Step 3 (process-research reads PDFs, etc.).
- **Notes / brain-dump:** use the pasted text as-is.

## Step 2 — Secrets guard (never persist a pasted key)

Scan the acquired text for secret patterns (`sk-...`, `ghp_...`, `AKIA...`, long hex/JWT, or
`api_key=/token=/secret=/password=` lines). If any are present, do NOT write them to `raw/`:
**redact them** (`[REDACTED]`) and tell the user you did, or stop and ask. A capture should never
plant a live credential in the research library (it's git-tracked and synced). File copies (PDFs etc.)
are trusted source docs — this scan is for fetched/pasted TEXT.

## Step 3 — Slug + write the raw source (collision-safe)

Derive the slug: `YYYY-MM-DD_<short-kebab-topic>` (date = today; topic = a concise ≤~6-word
kebab-case descriptor from the title/content). **Collision check** — is `<slug>.<ext>` already in
`raw/` (ls it) OR is `<slug>.*` already a `filename` in `processed.json`?
- **If it's a genuine UPDATE of that same source** (the user re-capturing to refresh it): keep the
  slug, overwrite the existing `raw/<slug>.<ext>`, and plan to call
  `/process-research --reprocess <slug>.<ext>` in Step 4 — pass the **full raw filename WITH
  extension** (process-research matches `--reprocess` on the raw filename, not the bare slug).
- **Otherwise differentiate** — append a distinguishing word or `-2` so you never clobber an
  existing source. Surface the collision to the user; default to a fresh non-colliding slug unless they
  say it's a re-capture. (If running unattended with no way to ask, default to **differentiate** —
  NEVER `--reprocess`, which would overwrite the existing source.)

Then write the source:
- **Text inputs** (article / YouTube summary / notes / brain-dump) → write `raw/<slug>.md`:
  ```
  Source: <URL, or "voice brain-dump", or "pasted notes", or "YouTube: <url>">
  Captured: <YYYY-MM-DD>

  <the cleaned content>
  ```
  (No frontmatter, no wiki formatting — `process-research` synthesizes the wiki page from this raw
  text. Just give it a faithful, complete source.)
- **File inputs** → COPY the file into `raw/<slug>.<original-ext>` (preserve the extension so
  process-research compiles it; a PDF stays `.pdf`). Do not transcode.

## Step 4 — Compile via /process-research (don't write the wiki page yourself)

Invoke the `process-research` skill — **load it via the Skill tool and carry out its steps** (it's
instructions you execute, not a one-shot command): plain `/process-research` (it auto-discovers the
new raw file), or `/process-research --reprocess <slug>.<ext>` (the full raw filename) for an update.
**If you captured SEVERAL items this session, write ALL their raw files first, then run
`/process-research` ONCE** — it compiles every new raw file in a single pass (don't run it per
file). For a single capture, run it after writing the one raw file. It compiles the raw source → a
wiki page, cross-links it, assigns status/tldr, and updates the manifest + index. Let it do its job.

## Step 5 — Confirm what landed

Report concretely (read process-research's own summary — do NOT claim success it didn't report):
```
Captured to the research library.

Source type: <article URL | youtube | file | notes | brain-dump>
Raw source:  raw/<slug>.<ext>   (secrets redacted: yes/no)
process-research: compiled wiki/<slug>.md  (status: <...>, <N> cross-links)  | OR: <its failure, surfaced>
```
If `/process-research` did NOT compile it (e.g. unsupported type, a read error), say so plainly and
leave the raw file in place for a re-run — never report a wiki page that wasn't created.

## Edge cases
- **Multiple items at once** (e.g. 3 URLs): capture them one at a time (one slug each); a single
  `/process-research` run at the end compiles all the new raw files.
- **Fetch totally blocked + the user can't paste:** stop with a clear status; do not write an empty or
  half-fetched raw file (a junk source pollutes the research library).
- **Fetch SUCCEEDED but the content is near-empty / trivial** (a contentless page, a stub): don't
  silently make a low-value wiki page — flag it to the user and confirm before capturing.
- **Unsupported file type** (e.g. `.docx`, `.png`): tell the user process-research will skip it; offer
  to convert/paste the text instead. Don't copy a file the compiler can't read.
- **Re-capture of an existing source:** that's the `--reprocess <slug>.<ext>` path (full raw filename),
  not a new slug.

## What NOT to do
- Do NOT write/edit the wiki page, index.json, or processed.json yourself — `/process-research` owns
  those. You only create the raw source + invoke it.
- Do NOT persist a fetched/pasted secret into `raw/` (Step 2).
- Do NOT clobber an existing raw slug — differentiate or `--reprocess` (Step 3).
- Do NOT claim a wiki page was created unless process-research reported it (Step 5).
- Do NOT run a paid tool (Firecrawl) without the user's OK; free tools first.
- Do NOT auto-download a file from a URL — downloading a file is a side effect the user should approve. If a URL
  points at a downloadable file (`.pdf`, `.zip`, etc.), ask them to save it and give the local path,
  or paste the text. (WebFetch reading a normal web page is fine — that's not a download.)

## Scheduling (ad-hoc by design)
It runs ad hoc (the user invokes it). It's built so a scheduler COULD call it later (e.g.
auto-capture a daily newsletter), but **do not wire any live scheduled run without telling the user
first** (a scheduled run changes the research library).

## Completion gate — not done until validated (loop if not)
Confirm with one line of evidence each: (1) loaded fresh; (2) input routed to the right recipe;
(3) content acquired (or paste fallback used) — no empty/junk source written; (4) secrets scanned;
(5) raw source written collision-safe (or `--reprocess`), AND `/process-research` actually ran; (6)
the result (wiki page or failure) was confirmed from process-research's own output. Any missing →
not done; fix + re-run gate.

## Codex route

For the YouTube path, follow the same order as Step 1: fetch the page once for its title and
description, then ask the user to paste the transcript they open in their own browser, then use the
description fallback. Do not open or drive the user's browser with computer use. A route test is
read-only and must not write to `raw/` or invoke `process-research`.
