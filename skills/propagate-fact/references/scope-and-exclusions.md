# Scope, Exclusions, and Classification cues

Read this at Steps 3–4. Two jobs: (A) which paths to NEVER touch, and (B) how to tell a
CURRENT-STATE claim (update) from a DATED-HISTORICAL one (preserve).

## A. Path exclusions — what to skip when grepping/editing

### HARD-EXCLUDE (never grep, never show, never edit) — frozen/immutable-by-purpose
These are photographs of the past or machine state; editing one is corruption, not update.
- `**/backups/**` — any backups directory (for example dated ones like
  `backups/config_pre_YYYYMMDD/`).
- Any dir or file whose name contains a **frozen-snapshot marker**: `_pre_`, `_old`, `_bak`,
  `.bak`, `_backup`, `-backup`, `_snapshot`, or a trailing date stamp on a *copy* dir
  (`*_YYYYMMDD`, `*_YYYY-MM-DD`, `*_mon01_YYYY`). (A dated *report* filename that IS the
  live doc is not a backup — judge by whether it's a COPY of another file. When unsure,
  treat as PRESERVE and show it, don't hard-hide.)
- `.git/`, `node_modules/`, `.venv/`, `__pycache__/`, `dist/`, `build/`, `.next/` — vcs and
  generated/vendored trees. Never source-of-truth for a human-set fact.
- Lock/generated files: `package-lock.json`, `poetry.lock`, `*.min.js`.

### SOFT-EXCLUDE (skip by default, but COUNT and offer) — superseded but not frozen
- `**/archives/**`, `docs/archives*/`, `**/old/**`, `**/deprecated/**`. Report a COUNT
  ("N archive hits — historical, skipped; say 'include archives' to review") rather than
  listing every hit. Nothing hidden; the preview just stays readable. If the user says include
  them, treat each as a normal hit to classify (most will be DATED-HISTORICAL → preserve).

### IN-SCOPE (grep normally) — the live tree
Everything else under the scoped project root: `*.md` (incl. the live `CLAUDE.md`), `*.py`,
`*.ts/.tsx/.js`, `*.json` config, `.env*`, `*.txt` prompts/transfer docs, `*.yaml/.yml`,
`*.sql`, and your shared rules and memory files when scope = memory/"everywhere".
For `.env*` and other secret-bearing files, show only the matched line in the dry-run (no
surrounding block), and mask any other secret-looking value in it as `<secret>`.

**Scope discipline:** default to the current session's project root. "Everywhere" = the
project + your shared rules and memory files + the relevant per-project `CLAUDE.md`s — but STILL
with every hard/soft exclusion above. Never widen to your whole projects root or
drive unless the user explicitly says so (that pulls in every project's backups and archives).

## B. Classify a hit: CURRENT-STATE (update) vs DATED-HISTORICAL (preserve)

The axis is **what the sentence is doing**, not the file's age. A months-old doc can hold a
current-state claim (update it); a brand-new changelog can hold a dated record (preserve it).

### CURRENT-STATE → propose UPDATE
Present-tense assertion of how things work NOW, in a descriptive copy (a doc, a prompt, memory).
- Verb tense: **is / are / uses / set to / defaults to / must be / currently** (present).
- A **prompt or doc** copy of the live value: a system prompt saying "the free trial is
  14 days", a CLAUDE.md "Current settings" line. (The config/env line the system itself reads,
  such as `TRIAL_DAYS = 14`, is AUTHORITATIVE-CONFIG, below.)
- Examples:
  - `TRIAL_DAYS = 14  # free-trial length` → AUTHORITATIVE-CONFIG (flag; update only if the user asked)
  - "The app **offers** a 14-day free trial." → UPDATE
  - "Plan limits: the seat limit **is** 5." → UPDATE

### DATED-HISTORICAL → PRESERVE (skip by default)
Past-tense or explicitly dated statement of what was true at a point in time. Rewriting it
falsifies the record.
- Verb tense: **was / were / set it to / changed to / `on <date>` / at launch / originally /
  used to** (past + a time anchor).
- A **log / changelog / decision log / history** entry, or a dated incident writeup.
- Examples:
  - "On `<date>` we **set** the free trial **to** 14 days." → PRESERVE (it was 14 days then)
  - A decision-log entry: "chose a 14-day trial because…" → PRESERVE
  - "At launch the seat limit **was** 5." → PRESERVE
- Optional (only if the user asks): APPEND a new dated entry to the log noting the change
  (`free trial 14 → 30 days`) — that's adding history, not rewriting it. Never do
  this silently; propose it.

### AUTHORITATIVE-CONFIG → FLAG (loudest)
The single file the system actually reads for this value (env/config `.py`/`.env`/settings).
- If the user already changed the real source: it should already read NEW. If it still reads
  OLD → flag "source-of-truth still says `<OLD>` — did your change actually land?" (a real bug:
  docs ahead of code).
- If the user asked you to change the source too: it's the highest-stakes edit (alters live
  behavior). Flag it separately in the dry-run; never bundle it silently with doc edits.

### UNSURE → show it, never guess
If tense/intent is genuinely ambiguous (e.g. "free trial: 14 days" with no verb — could be a
current spec table OR a historical snapshot), mark UNSURE and show the context. A silent
wrong update (falsified history) or silent skip (stale live value) is the exact failure this
skill exists to prevent — surfacing beats guessing.

## Bare-value safety
Never match the OLD value alone (`14`, `14 days`, "Sam" appear in thousands of unrelated
spots). Every match must co-occur with a label variant (Step 2) on the same line or within
the same small block, and every proposed edit is shown with context and approved. When in
doubt about whether a matched `14` is THIS fact, mark UNSURE.
