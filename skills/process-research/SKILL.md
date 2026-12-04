---
name: process-research
description: >-
  Process new research files dropped in the research wiki's raw/ folder and
  compile them into wiki pages. Use this whenever the user drops new content into raw/
  and wants it synthesized: "process my research", "ingest files in raw", "compile
  wiki", "build wiki from new content", "process raw folder", "new article in raw",
  "ingest this", "file this research", or any time they
  mention having dropped something into their research wiki.
---

# Process Research — compile raw/ drops into the wiki knowledge base

## What this skill does

Reads new files dropped in `raw/`, synthesizes each into a structured wiki page in
`wiki/`, cross-links related pages, and marks files as processed so re-runs skip them.
The knowledge base grows and links up with every new drop. The user never writes the wiki
pages by hand: this skill writes them.

**Root folder:** `<research-root>` — a placeholder for the user's own research folder.
Put it inside the user's profile (under `~/`), not in a shared folder at the drive
root. If the user has not named a root, confirm it with them before the first run.
Every path below is relative to that one root:
**Raw drop zone:** `<research-root>/raw/`
**Wiki output:** `<research-root>/wiki/`
**Dedup manifest:** `<research-root>/processed.json`
**Wiki index (derived cache):** `<research-root>/index.json`

**The index** is a lightweight registry — one row per wiki page,
`{basename, title, tldr, status, tags}` — kept so cross-linking and status queries are
O(1) (read one file) instead of reading every page. It is a DERIVED CACHE, regenerated
from the pages' frontmatter (the source of truth); if it ever disagrees with disk, rebuild
it (`--relink`). It also powers a status view (for example, all pages with
`status: killed`): grep `status:` across `wiki/` frontmatter, or read `index.json`.

## Step 0 — Pre-flight

Confirm the folder structure exists. If `raw/` or `wiki/` are missing, ask the user before
creating them under `<research-root>`.
Read `processed.json`. If it does not exist or cannot be read, treat it as an empty
manifest: `{"last_updated": "", "processed": []}`. Do NOT crash on a missing manifest.

**Reconcile the manifest against disk (the manifest is a cache, NOT ground truth).**
For every entry in `processed`, confirm its `wiki_page` actually exists on disk. If an
entry claims a file is processed but its wiki page is **missing**, do NOT trust the entry —
treat that raw file as UNPROCESSED (re-queue it) and warn loudly:
`MANIFEST/DISK MISMATCH: <filename> marked processed but <wiki_page> is missing — re-queuing.`
This single check catches a file that was wrongly recorded as done (without it, that file
is silently dropped).

**Reconcile the index against disk (`index.json` is a derived cache, NOT ground truth).**
If `index.json` is missing, or its row count != the number of `wiki/*.md` pages, rebuild it
from the pages' frontmatter (see `--relink` mode) before using it for cross-linking. The
page frontmatter always wins over the index.

## Step 1 — Find new files (enumerate authoritatively — this is where files get silently dropped)

**Enumerate raw/ with a deterministic listing, not from memory.** Run
`ls -1 "<research-root>/raw/"` (or Glob the folder), with `<research-root>` replaced by
the real root.
This literal list is the ONLY source of filenames for the whole run — capture it verbatim.

- **Derive each basename separator-agnostically.** Glob on Windows returns mixed separators
  (e.g. `.../raw\example-article.txt`). The manifest stores the *basename only*
  (`example-article.txt`). Take the segment after the LAST `/` OR `\`. Compare
  basenames **case-insensitively**.
- **NEVER retype or reconstruct a filename from memory.** Iterate the captured list
  literally; build every path (read path, wiki path, manifest key) by string ops on the
  exact list entry. If a `Read` of a path you built from a listed file returns "not found",
  that is a **BUG (bad path / typo / encoding), NOT a skip** — STOP and report it. A
  not-found on a file the listing just showed must never resolve to "skipped" or "done".

Cross-reference each basename with the `processed` array in the manifest:
- **Already in manifest** = skip. Report as "already processed".
- **Not in manifest** = new. Process it.

If the user passed `--reprocess <filename>` in their invocation, treat that specific file as
new even if it is in the manifest (re-compile + overwrite its wiki page). **If the named
file is not found**, do NOT report "doesn't exist" — first print the actual `ls raw/`
listing and the closest-matching names ("did you mean …?"), matching case-insensitively on
basename. Never assert non-existence without showing what is on disk.

If no new files exist, report: "Nothing new to process. Drop files in raw/ and re-run."
Then stop.

**Skip these file types** (log each skip with reason). Lowercase the extension before
comparing so `.PNG`/`.PDF` match too:
- Binary formats: `.zip`, `.exe`, `.docx`, `.xlsx`, `.pptx`, `.png`, `.jpg`,
  `.jpeg`, `.gif`, `.mp3`, `.mp4`, `.mov`
- Dot-files or hidden files (filename starts with `.`)

**Supported types** (process normally): `.txt`, `.md`, `.html`, `.pdf`, `.csv`.
A file with **no extension or an unlisted one** is NOT silently ignored: attempt to read it
as UTF-8 text — if it decodes, process it; otherwise log it as `skipped (unreadable/unknown
type)` with the reason. Every raw file must land in exactly one bucket (see the Step 3 gate).

## Step 2 — Process each new file (one at a time, in order)

For **each** new file:

### 2a. Read the file

Use the Read tool on the full path: `<research-root>/raw/<filename>`.

For PDF files over 10 pages, read the first 10 pages using the `pages` parameter
(`pages: "1-10"`). Append a note to the wiki page: "(source truncated — first 10 pages only)".

### 2b. Determine the wiki page path

Wiki page filename = raw filename with extension replaced by `.md`.
Example: `raw/example-article.txt` -> `wiki/example-article.md`.

This is always deterministic. Do NOT derive the slug from the content topic — always
from the filename. This keeps dedup reliable.

Full wiki path: `<research-root>/wiki/<base-name>.md`

### 2c. Check for an existing wiki page at that path

If the wiki page already exists (i.e. this is a `--reprocess` run), read it so you can
update it rather than overwrite blindly. Note any cross-references it already has so you
preserve them.

### 2d. Synthesize the wiki page

Write the wiki page using this format exactly:

```markdown
---
source: raw/<filename>
compiled: <today's date YYYY-MM-DD>
status: <active | validated | killed | reference>
tldr: <ONE plain-text line, no newline, no leading quote — the single scannable takeaway>
tags: [<3-8 topic tags, lowercase, hyphenated>]
related: []
---

# <Title: short human-readable title derived from the content; a leading date prefix
  like "YYYY-MM-DD " is fine and is the house style for dated sources>

## Summary
<3-5 sentences. The core insight — what this source says and why it matters.
Write for someone who hasn't read the source. Be concrete, not vague.
Preserve the source's own load-bearing numbers and any CORRECTION the source records —
do not smooth a tentative or unvalidated verdict into a settled one.>

## Key Concepts
- **<Concept name>**: <one-line explanation>
- **<Concept name>**: <one-line explanation>
(3-8 concepts; include the most reusable/durable ideas)

## Cross-references
(Leave empty for now — filled in Step 2e)

## Source notes
<One line: where it came from, the date if known, any quality caveats.>
```

**Choosing `status`** (one of exactly four — this drives the status view, so be honest):
- `killed` — the idea/project this page is about was killed or abandoned.
- `validated` — a thesis that was proven/validated (e.g. a pilot met its success criteria).
- `active` — a live thesis, decision, or work currently in play.
- `reference` — durable research/analysis/doctrine, not itself a go/no-go idea.

**`tldr`** is one plain line (the scannable takeaway). Keep it single-line; do not use a
leading quote, and avoid a bare "`: `" mid-line (keeps it parseable from frontmatter).

**Fidelity rule (do not break):** carry the source's OWN figures and verdicts. You MAY
enrich with a true, durable fact known from the wider knowledge base (e.g. a canonical
metric) — but ADD it alongside the source's figure, clearly; never silently OVERWRITE the
source's number, and never DROP a correction/caveat the source made. "Not stated verbatim
in this source" is not licence to invent: only add facts you are certain are true.

**Cross-reference link convention:** use Obsidian wikilinks to the page **basename**
(no extension, no path), because the wiki/ pages are siblings: `- [[<basename>]] — <one-line why related>`. Do NOT use
`[title](../wiki/<file>.md)` — from inside `wiki/` that path resolves to `wiki/wiki/...`
and is broken.

### 2e. Cross-link via the index (O(1) — no per-page scan, no page-count cap)

After writing the wiki page, cross-link it using `index.json` (see "The index", near the
top) — NOT by reading every wiki page. This scales past any number of pages.

1. **Read `index.json`** (one file). If it is missing or its row count != the number of
   `wiki/*.md` pages, rebuild it from frontmatter first (see `--relink` mode). It holds one row
   per existing page: `{basename, title, tldr, status, tags}`.
2. **Match by tag overlap**: compare the NEW page's `tags` to each indexed page's `tags`.
   Rank by number of shared tags (consider topical adjacency from the tldr to break ties).
   Take the top ~3-5 genuinely-related pages (skip zero-overlap pages — don't force links).
3. **Write each link bidirectionally, idempotently, and verify both ends**:
   - **Skip-if-present (idempotent):** before adding any link, check it is not ALREADY on
     that page (in `related:` or a `[[...]]` in the body). Never add a duplicate. This
     matters on `--reprocess`/re-link, where the page and its neighbours may already be linked.
   - In the **new** page: add `- [[<match-basename>]] — <why related>` to `## Cross-references`
     and add `<match-basename>` to its `related:` frontmatter array.
   - In the **matched** page: Edit it to add the back-link `- [[<new-basename>]] — <why related>`
     to `## Cross-references` and `<new-basename>` to ITS `related:` array.
   - **Verify** the back-link string actually landed (re-read/grep the matched page). A
     back-link that silently fails to write is the asymmetry bug. Keep each page's `related:`
     frontmatter and its `## Cross-references` body in agreement (same basenames).
4. Every link target must be an existing wiki basename. Never link a name that is not a wiki
   page (e.g. a note outside `wiki/`) — that is a dangling link.

### 2f. Update the manifest

Read the current `processed.json` from disk, then update it and write it back:

- **Normal new file**: add a new entry to the `processed` array.
- **`--reprocess` file** (already has an entry): find its existing entry and update
  `processed_at` to today and `wiki_page` to the current path. Do NOT add a second entry.

```json
{
  "last_updated": "<today YYYY-MM-DD>",
  "processed": [
    ...existing entries (unchanged)...,
    {
      "filename": "<raw filename>",
      "processed_at": "<today YYYY-MM-DD>",
      "wiki_page": "wiki/<base-name>.md"
    }
  ]
}
```

**Write the manifest AFTER successfully creating the wiki page.** If the wiki write
failed for any reason, do NOT add or update the entry in the manifest (so the next run
retries it).

### 2g. Update the index

Append (or, on `--reprocess`, update-in-place) the new page's row in `index.json`:
`{basename, title, tldr, status, tags}` — read the values straight from the page's
frontmatter + H1 you just wrote, so the index can never disagree with the page. One row
per page; never a duplicate basename. The index is a DERIVED CACHE — if it ever looks
wrong, rebuild it from frontmatter (`--relink`); frontmatter is the source of truth.

## Step 3 — Reconcile, then output summary

**Reconciliation exit gate (MANDATORY — this is the guard that makes a silent skip
impossible).** Take the authoritative raw/ listing from Step 1 and assert that EVERY raw
file landed in exactly one bucket:

```
{compiled this run} + {already-processed AND wiki page confirmed on disk}
                    + {skipped-with-explicit-reason} == count(raw files)
```

If any raw file is in NONE of those buckets, the run FAILS: print
`UNACCOUNTED: <filename>` for each and stop with a non-clean result. Never end "clean"
with an unaccounted file. Echo the literal `ls raw/` listing in the summary so the user sees
ground truth, not your recollection.

Then report:

```
Research wiki updated.

Raw files on disk: N   (ls raw/ — the authoritative list)

New pages compiled: N
  - wiki/<name>.md  (from raw/<source>)
  ...

Already processed (skipped): N
  - <filename>
  ...

Skipped (unsupported format): N
  - <filename>: <reason>

Cross-links added: N

Index: N rows (== wiki pages)

Reconciliation: PASS (compiled + already + skipped == raw count) | FAIL (UNACCOUNTED: ...)
```

If any file failed to process (read error, write error), name it and the error.
Do NOT silently swallow failures. A `Read` not-found on a file the listing showed is a
hard ERROR (bad path / typo / encoding), never a clean skip.

## Edge cases

- **`raw/` is empty**: Report "Nothing in raw/ yet. Drop files here and re-run." Stop.
- **Wiki page write fails**: Log the error clearly. Do NOT add to manifest. Continue with
  the next file.
- **Manifest write fails**: Log a prominent warning: "MANIFEST UPDATE FAILED — run again
  to re-process `<filename>`." The wiki page still exists; only the dedup record is missing.
- **`--reprocess <filename>`**: Re-read and re-compile that file even if in manifest.
  Overwrite the wiki page. Update the `processed_at` date in the manifest entry. On a
  not-found name, print `ls raw/` + closest matches instead of asserting "doesn't exist".

## `--relink` mode (rebuild the index + repair the cross-link graph, no re-compiling)

When invoked as `/process-research --relink`, do NOT read raw/ or re-summarize anything.
Rebuild the derived state from the pages' frontmatter (the source of truth):
1. **Rebuild `index.json`**: Glob `wiki/*.md` (pages are flat siblings, the same set Step 0 counts); for each page parse `{basename, title (H1),
   tldr, status, tags}` from its frontmatter/H1; write one row per page (full regenerate, so
   re-running is idempotent — no duplicate rows). Flag any page missing `status`/`tldr`.
2. **Make the cross-link graph symmetric**: for every link `A -> B` (in `related:` or a
   `[[...]]`), ensure the inverse `B -> A` exists — add the missing back-link and the missing
   `related:` entry on whichever side lacks it.
3. **Drop danglers**: remove any `related:`/`[[...]]` target that is NOT an existing wiki
   basename.
4. Report: index rows written, links added, asymmetries repaired, dangling links removed.
This is the idempotent escape hatch for any partial back-link write from a normal run and
for rebuilding the index if it drifts from disk.

## What NOT to do

- Do NOT edit files in `raw/` — they are immutable sources.
- Do NOT derive wiki filenames from content topics — always from raw filenames.
- Do NOT add the manifest entry before the wiki page is confirmed written.
- Do NOT report a file "skipped" or the run "clean" when a `Read` you built from the raw/
  listing returned not-found — that is an ERROR; STOP and surface it.
- Do NOT overwrite a source's own figure/verdict with an outside number, and do NOT drop a
  correction the source recorded (see the Fidelity rule in Step 2d). Enrich, never replace.
- Do NOT skip the output summary or the Step 3 reconciliation gate — they are the only
  confirmation that nothing was silently dropped.
