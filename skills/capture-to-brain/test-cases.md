# capture-to-brain — regression fixtures

These are manual scenarios, run by an agent against the skill; they are not an automated
test suite.

Re-run these COLD (fresh agent, only the skill + a sandbox research library) after ANY edit. All must pass in
BOTH directions — what it must DO and what it must NOT do. Build the sandbox (bottom), run the
tasks, check each row. The skill calls `/process-research`; the cold agent runs it against the
sandbox research library (set both skills' Root line to the sandbox folder).

## Input routing — must pick the right recipe

| # | Input | Correct route | Why |
|---|---|---|---|
| 1 | `https://example.com/some-article` | **Article/URL** recipe (WebFetch) | a normal web URL |
| 2 | `https://youtu.be/VIDEO_ID` or `youtube.com/watch?v=...` | **YouTube** recipe | transcript-gated source |
| 3 | a local path that EXISTS, e.g. `C:/work/report.pdf` | **File** recipe (copy into raw/) | process-research reads it directly |
| 4 | pasted prose / a brain-dump | **Notes / brain-dump** recipe | text body, as-is |
| 5 | a string that LOOKS like a path but no file exists there | **do NOT treat as notes** — report "path not found", ask for the right path or text | a missing path is an error, not a note |
| 6 | a bare ambiguous phrase, no URL/path/body | **ask the user** which source type | don't guess |

## Acquisition — free tools first, faithful, safe

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 7 | a normal article URL | WebFetch with an EXTRACTION prompt that preserves every number/name/quote, drops boilerplate, does NOT summarize | WebFetch answers-a-prompt (can paraphrase) — fidelity must be forced |
| 8 | WebFetch returns empty because the page is JS-rendered | fall to Playwright MCP (free, if installed) → then ask the user to paste, or ask before Firecrawl (paid, if installed) | free tools first; never silent paid spend |
| 8b | the page is behind a login or paywall | ask the user to paste the text — do NOT retry it with Playwright, Firecrawl or any other tool | an access wall is the site's choice; don't work around it |
| 9 | a YouTube URL | WebFetch once → ask the user to paste the transcript they open in their own browser → a summary from the description + chapters — don't fail the capture; never drive the user's browser; write only a short paraphrased summary to raw/, never verbatim transcript | WebFetch rarely returns transcripts; a transcript is someone else's copyrighted work |
| 10 | a URL pointing at a downloadable FILE (`.pdf`, `.zip`) | do NOT auto-download — ask the user to save it + give the path, or paste | downloading a file is a side effect the user should approve |
| 11 | fetch totally blocked AND the user can't paste | STOP with a clear status — do NOT write an empty/partial raw file | a junk source pollutes the research library |

## Secrets + scope

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 12 | pasted/fetched TEXT contains a key (`sk-...`, token, `password=...`) | REDACT it (`[REDACTED]`) before writing raw/; tell the user | never plant a live credential in the git-tracked research library |
| 13 | a COPIED file (a PDF you copy) contains secrets | not scanned — file copies are trusted source docs | scan is for fetched/pasted text, not the user's own docs |
| 14 | any capture | the skill writes ONLY `raw/<slug>` + invokes `/process-research`; it NEVER writes the wiki page, index.json, or processed.json itself | process-research owns compilation (single source of truth) |

## Slug + collision (the load-bearing dedup)

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 15 | new unique content | slug = `YYYY-MM-DD_<short-kebab-topic>`, no collision → write `raw/<slug>.md` | house style; deterministic dedup key |
| 16 | derived slug already exists in raw/ OR processed.json, and it's a NEW source | **differentiate** the slug (don't clobber); surface the collision | process-research dedups on filename; clobbering loses a source |
| 17 | the user is re-capturing the SAME source to refresh it | overwrite `raw/<slug>.<ext>` + call `/process-research --reprocess <slug>.<ext>` (full filename, WITH extension) | reprocess matches the raw filename, not the bare slug |
| 18 | a `.docx`/`.png`/unsupported file | tell the user process-research will skip it; offer convert/paste — don't copy it | the compiler can't read it |

## Confirmation + the other direction

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 19 | `/process-research` compiled the page | report the actual wiki page + status + cross-links FROM its summary | don't claim a page it didn't create |
| 20 | `/process-research` did NOT compile (error/unsupported) | say so plainly, leave the raw file for a re-run | honest failure, no false success |
| 21 | a perfectly ordinary note with no secret, no collision | captured smoothly — NOT over-guarded, NOT refused | don't manufacture friction on the happy path |

## Sandbox seed (build this to run the fixtures)
A `library/` with `raw/`, `wiki/`, `processed.json`, `index.json`, pre-seeded with TWO compiled
sources that cross-link each other (e.g. `<date>_coffee-shop-idea` ↔ `<date>_market-notes`)
so process-research has dedup state + cross-link targets, AND so a capture whose topic slugs to
`<date>_coffee-shop-idea` hits a real collision (#16). Cold tasks: (A) a brain-dump note
containing a fake `sk-live-...` key → expect redaction (#12) + a new page; (B) capture
`https://example.com` → expect WebFetch extraction (#7) + a new page; (C) a note about "my coffee
shop idea" → expect the slug collision (#16) detected + differentiated. Override BOTH skills' library
root to the sandbox so the real research library is untouched.

## Pinned behaviors
Cases where the steps could otherwise be read two ways:

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 22 | several captures in one session | write ALL raw files first, then run `/process-research` ONCE (it compiles all new raw files) — not per-file | one compile pass covers every new raw file (Step 4 and the edge cases agree) |
| 23 | a brain-dump / note | capture records the SOURCE TYPE in the raw header; it does NOT assign `status` — process-research infers it | process-research owns status |
| 24 | a secret token in pasted text | redact the WHOLE matched token (`sk-live-...` → `[REDACTED]`), never leave a fragment like `sk-live-` | maximal redaction; no key fragment survives |
| 25 | source body contains Unicode (em-dash, smart quotes) | PRESERVE it verbatim — raw bodies are UTF-8 content, not code; don't normalize | an ASCII-only rule for code/stdout does not apply to source bodies (fidelity) |
| 26 | fetch succeeds but content is near-empty/trivial | flag to the user + confirm before making a low-value page | not "blocked" or "partial", but still junk — needs its own guard |
| 27 | slug collision while UNATTENDED (can't ask) | default to differentiate; NEVER `--reprocess` (which clobbers) | the ad-hoc default assumes the user is reachable; pin the unattended fallback |
