---
name: mine-sessions
description: >-
  Mine the user's own Claude Code session history (~/.claude/projects/*.jsonl) and propose
  improvements into the research-library review file. Three lenses: repeated tasks that should
  become skills; the CORRECTION LOOP (corrections they keep repeating across sessions,
  "I told you this before", re-explained preferences, turned into proposed rules-file rule
  updates); and WASTED EFFORT (Lens C: where Claude burns tokens and time, the same error in many
  sessions, files re-read again and again). Use when the user says: "mine my sessions", "analyze my
  session history", "suggest skills from how I work", "what should be a skill", "find skill gaps",
  "mine-sessions", "suggest ways to improve my system", "turn my corrections into rules", "which
  corrections keep repeating", "correction loop", "find repeated corrections", "where
  are you wasting tokens", "what errors keep happening", "run a retro", "look back at your own
  mistakes", "why are my sessions so slow / expensive", "wasted-effort look-back".
---

# Mine Sessions — turn how the user actually works into skill/system suggestions

## Second-agent route

If a second AI agent also runs this skill, it keeps its own transcript cursor
(`<library>/session-cursor-<agent>.json`) and never reads or overwrites
`session-cursor.json`, which remains Claude's cursor. The review file and
`decisions.json` are still shared outputs, so before writing either, verify that no
other `mine-sessions` or `improve-system` run is writing the same file. There is no lock for
those outputs; if a concurrent writer cannot be ruled out, stop before writing and report it.

## Why this exists

The single most relevant training data for improving the user's setup is **their own conversation
history in the terminal** — the tasks they repeat by hand are exactly the ones that should
become skills, and the corrections they repeat are exactly the friction to design out. Nothing
else mines this: `improve-system` reviews the research library; `forge-skill` only captures a lesson when
the user is already building a skill. This skill reads the session transcripts, finds **genuinely
repeated patterns**, and drops concrete suggestions into the **same review file** the user already
checks (`improve-system`'s `output/review-DATE.md`), as action-items they approve or reject.
Lens C looks the other way: at what Claude burns on its own, the same error
across many sessions or one file re-read again and again, so the cause gets fixed once instead
of paid for every run.

## Two cardinal rules (the whole skill fails unsafely if you break either)

1. **NEVER `Read` a raw `.jsonl` transcript.** They can reach **hundreds of MB**.
   Reading one blows the context window. You ONLY ever look at the small **digest**
   produced by the extraction script (Step 2). If you catch yourself about to `Read` a
   `*.jsonl`, STOP — run the script instead.
2. **NEVER let a secret reach the digest, a suggestion, or the chat.** Transcripts contain
   pasted keys/tokens and tool output. The extraction script REDACTS secret patterns before
   writing the digest, the digest lives in scratchpad (temp, never committed, never in the
   library), and suggestions cite a **short paraphrase**, never a verbatim prompt. (Never
   display a secret, even partially.)

**Paths:**
- Transcripts: `~/.claude/projects/<project-dir>/*.jsonl` — SKIP any dir whose
  name contains `Temp-claude-tmp-` (throwaway sessions) and SKIP any transcript **modified in
  the last 10 minutes** (`mtime > now - 600` seconds — likely an in-progress session still being
  written; a cold-agent-safe heuristic, since you can't reliably identify "the active session"
  otherwise). The real backstop against re-mining a growing file is the ledger+fingerprint dedup,
  not this heuristic.
- `<library>` = the research-library folder `improve-system` maintains.
- `<rules-file>.md` = your own auto-loaded rules file (not in this repo); `<rules-folder>` is
  the folder that holds it.
- Shared with `improve-system`: the review file `<library>/output/review-YYYY-MM-DD.md`
  and the decisions ledger `<library>/decisions.json`.
- This skill's own cursor: `<library>/session-cursor.json`.
- Scratchpad for the digest (temp, gitignored — never the library): use the session scratchpad dir.

## Before you start — load fresh + track every step
1. **Run from a FRESH `Skill`-tool load, not from memory** — this skill changes.
2. **Track the run** (a `TaskCreate` per step 0–5 or a checklist). State: *"NOT complete until
   the cursor is updated and the summary is printed."*
3. The **Completion gate** at the end catches a skipped step.

## Step 0 — Pre-flight: load state
- Load the cursor `session-cursor.json` → `{ "mined": [ {path, size, mtime} ], "last_run": "" }`.
  Missing → `{"mined":[],"last_run":""}`. Do NOT crash. **Format (pin it so two cold agents
  agree):** `size` = `int(os.stat(p).st_size)` (bytes); `mtime` = `int(os.stat(p).st_mtime)`
  (epoch seconds). Always store and compare these as INTEGERS — never an ISO string or a float —
  so the "grew since last mine" comparison is reliable across runs.
- Load the shared ledger `decisions.json` (for dedup). Missing → `{"decided":[],"suppress":[]}`.
- List existing skills once: `ls -1 ~/.claude/skills/` — so you never propose a
  skill that already exists.
- List the existing L1 behavior-rule TITLES once (L1 = your always-loaded rules files, such as
  `<rules-file>.md`; used for Lens B's new-vs-reinforcement check):
  `grep -E "^###? " "<rules-folder>/<rules-file>.md"`
  — titles only; grep a specific rule's BODY only when a correction candidate matches its title
  (`<rules-file>.md` is large — never read it whole here).

## Step 1 — Pick which transcripts to mine (NEW only, capped, no silent drop)

List `~/.claude/projects/*/*.jsonl`, EXCLUDING dirs containing `Temp-claude-tmp-`
and any file modified in the last 10 minutes (`mtime > now - 600`s; in-progress guard, above). A
transcript is **NEW** if its `(path)` is not in the cursor, OR its integer `size`/`mtime` is
greater than the cursor's record (the session grew). 

**Ordering (mtime is not a reliable recency signal):** sort
ALL new transcripts by file size DESCENDING, never by mtime. A bulk file move or copy can reset
many files' mtimes to "recent" regardless of real content age, so "most-recently-modified" stops
meaning anything, and file size is a far better proxy for signal anyway (on a real corpus, a
small share of the largest files carried nearly all typed-prompt content). Feed the FULL
size-sorted list to the extraction script (Step 2) — do NOT pre-cap the file count. The script's
own prompt cap (`MAX`, see Step 2) is what actually bounds a run's cost; it processes files in
the order given and marks any file it cuts off mid-way as incomplete (excluded from the `.done`
sidecar), so that file is automatically retried next run — never silently dropped. If there are
zero new transcripts, report "nothing new to mine" for Lenses A/B and skip Steps 2-3 for them,
but STILL run Lens C (Step 3, last part): it reads a rolling 30-day window, not the cursor, so
"nothing new" for A/B says nothing about C.

## Step 2 — Extract the redacted user-prompt digest (a SCRIPT — never read the raw file)

Read `references/extract.md` for the exact extraction recipe. In short: for each selected
transcript, run the Python extractor which streams the `.jsonl`, keeps ONLY the user's typed
prompts (`type == "user"` AND `message.role == "user"` AND `content` is a string; these field
names match text the Claude Code app inserts; it can change between versions), **redacts
secret patterns**, and writes a compact digest line per prompt (`[project] short-prompt`) to a
scratchpad file. You then read the **digest** (small), never the transcript. **The prompt cap
(`MAX`, default 4000) is the real cost lever for a run — not file count.** Pass
a higher value as the script's third argument for a deliberately bigger sweep (e.g. clearing a
backlog), or lower it for a cheaper run. If the digest hits the cap, the recipe notes it and the
cut-off file is retried next run (never silently dropped).

## Step 3 — Analyze the digest for GENUINELY repeated patterns (be conservative)

Read the prompt digest through TWO LENSES (see `references/extract.md` for both rubrics +
examples), then run Lens C, which has its own scanner and digest:

**Lens A — repeated tasks → a skill candidate:** the same kind of request appears **≥3 times**
(across different sessions, or clearly repeated). E.g. "convert this CSV to a markdown table", "write
release notes for `<version>`", "pull download stats for `<package>`". Cite the evidence (which
sessions / roughly how many times). Also capture **explicit improvement openings** the user stated.

**Lens B — the CORRECTION LOOP (repeated BEHAVIOR corrections → a durable rule):** the user
correcting how Claude WORKS, repeatedly, across sessions — "I told you this before", "no, I
told you to…", "why do you keep/always…", "stop `<doing X>`", re-explained preferences (for
example, a formatting preference stated again in a later session).
**Cluster by TOPIC, not exact phrasing**: corrections may be typed in a hurry, so
they may double words, run on, or drop words, and the same correction arrives worded differently
every time. ≥3 same-topic occurrences → a rule proposal.
- **BEHAVIOR corrections only** — how Claude communicates/works ("ask before running long commands",
  "don't ask me that again", "show me the diff before committing"). A CONTENT correction (fixing a fact:
  "no, the price is 450 dollars") is NOT a rule candidate — that's data, not process.
- **NEW-RULE vs REINFORCEMENT vs ESCALATION (check before writing — three outcomes, not two):**
  match the correction topic against the Step-0 rule-title list; on a plausible
  title match, grep that rule's body. If no rule covers it → a **NEW-RULE proposal** with the
  exact rule text to add. If the rule ALREADY EXISTS, do NOT reflexively write a text diff —
  first **count how many times it has already failed**, then pick by that count:

  **Counting prior failures — check THREE sources, not just the rule body.** The marker grep
  alone is not sufficient and will silently under-count (see the trap below):
  1. **Markers in the rule body:** grep for `RE-VIOLATED` (the marker this skill's
     REINFORCEMENT diffs add) and any other repeat-failure markers your rules file uses, for
     example `ESCALATED`, `hook-enforced`, `2nd instance`, `still failing`. (A long-lived rules
     file can carry such markers on many rules. That history only helps if it is read.)
  2. **Prior DECIDED proposals about this same rule:** check
     `<library>/decisions.json` and `output/resolved/review-*.md` for an
     earlier proposal carrying this rule's fingerprint. A previously REJECTED text-reinforcement
     is itself proof the rule failed before AND that the user already declined more words for it.
  3. **The rule's own body prose**, even without a marker string — phrases like "asked N times",
     "still failing", "had to ask again", or an occurrence count in the Why line.

  > **Why marker-only counting fails.** A rule can have failed many times with no marker in its
  > body: when the user REJECTS a text-reinforcement proposal in favour of a structural
  > fix, **no marker is ever written into the body.** An agent applying only source 1 then
  > classifies that rule as a first-time REINFORCEMENT, and keeps calling it a first
  > offence *forever*, so this whole escalation mechanism quietly cancels itself on the
  > exact rule that needs it most.
  > **A rejected proposal is evidence of failure, not absence of it.**

  - **FIRST failure of an existing rule (no markers yet)** → a **REINFORCEMENT diff**: add
    `RE-VIOLATED <date>` + sharpen its How-to-apply with the newly-cited miss. Never a duplicate
    new rule.
  - **SECOND OR LATER failure (any marker already present)** → **an ESCALATION proposal, NOT
    more text.** Per `upgrade-yourself`'s `references/enforcement-ladder.md` (read it — do not
    restate the ladder from memory, it changes): once a lesson has failed at one layer, filing it
    again at that same layer is not a fix. Re-writing the same note after it failed is self-deception.
    The proposal must name (a) the rule's CURRENT layer, (b) the specific
    STRONGER layer to move to, and (c) why that layer can actually catch this failure mode.

  **Classifying the current layer** (ladder summary — the reference file is authoritative):
  1a BLOCKING hook (PreToolUse deny / Stop block — the only truly deterministic layer) ·
  1b ADVISORY hook (injects text, Claude can ignore it — barely stronger than layer 3) ·
  2 skill-checklist edit · 3 auto-loaded rule (`<rules-file>.md` itself) · 4 a decisions log ·
  5 memory note. **A rule living in `<rules-file>.md` is layer 3.** A rule whose body says
  it is hook-enforced may still be layer 1b, which is NOT the top — check whether that hook blocks
  or merely injects.

  **If the stronger layer was ALREADY TRIED and REVERTED — do NOT mechanically re-propose it.**
  Read the rule body for a reverted/dead-end note before proposing anything. Some layers fail
  **for a structural reason, not a tuning one**: for example, a check that runs only after an
  action has already happened cannot prevent that action; it can only add a correction after
  the fact. A rule whose stronger layer was retired for a reason like that should say so in its
  body, naming the layer not to retry. Re-proposing a
  mechanism that was retired on principle is the same self-deception as re-writing a failed
  note, one rung removed. When every feasible rung is spent, **say so plainly in the proposal**
  ("this rule has hit its enforcement ceiling with current tooling; the remaining options are a
  new harness capability or accepting the current layer") rather than inventing a
  proposal-shaped answer. An honest ceiling beats a fake escalation.

  **The risk this split prevents:** without it, a rule that has already failed several times
  gets proposed again as a text-only REINFORCEMENT, and the structural fix is left for the user
  to find. Or a rule keeps failing while each new proposal adds more words at a layer that
  already failed, or re-proposes a layer already retired for a structural reason.
  This three-way split prevents both.

  **Still a PROPOSAL, never an action.** An escalation costs real interruption (a blocking gate
  fires on live work), so it goes in the review file for the user's approve/reject like everything
  else. Do NOT build hooks from this skill — that is `upgrade-yourself`'s job, after the user approves.

**Lens C — the wasted-effort look-back (Claude's own waste → a fix proposal):** read
`references/effort.md` and follow it. In short: run `scripts/effort_scan.py --out <scratchpad>/effort_digest.json`
plus `--ledger <library>/decisions.json` (streams the transcripts, never loads one;
~15-50 s), read the small JSON digest, and keep at most 5 Lens C proposals OPEN in the review file
at once (a run fills only the free slots; up to 3 errors + 2 re-reads) for (1) the same error in >= 3 sessions and (2) a file read WHOLE again >= 4 times in one
session with nothing new to see, for >= 100k wasted chars (ranged reads and read-before-edit never
count; edits made by unseen scripts may be missing, so never write "0 edits"). Each proposal names ONE fix target (a hook's message, a skill, a
script, or a Lens-B-style rule) from the fix-target table. Use the digest's `fingerprint`
unchanged. The user's own denials are not waste (the script drops them). If the user asks only for the
look-back ("where are you wasting tokens"), run only: Step 0's ledger load, Lens C, Step 4, and
Step 5's cleanup and summary (skip the skill list, the rule titles and the cursor); leave the A/B
cursor untouched. The summary also says how many proposals were skipped as already open and which
candidates look already fixed.

**Conservatism is the whole value.** A one-off request is NOT a pattern. Do NOT propose a skill
that already exists (you listed them in Step 0). If you can't cite ≥3 real occurrences, don't
propose it. Better to surface 2 solid suggestions than 10 speculative ones.

## Step 4 — Write suggestions into the SHARED review file (improve-system's format)

Fingerprints by lens: Lens A → `fingerprint = "skill-suggestion:" + <normalized-task-name>`;
Lens B → `fingerprint = "correction-rule:" + <normalized-topic-slug>` (lowercase, hyphenated).
**Derive the Lens-B slug from the RULE TITLE it would create or reinforce** — not from any one
phrasing. **Pinned transform:** REINFORCEMENT → slug the EXISTING rule's `###` title verbatim
(lowercase, spaces→hyphens, drop punctuation: `### Ask before running long commands` →
`correction-rule:ask-before-running-long-commands`); NEW RULE → slug YOUR proposed `###`
title the same way. Because a NEW title is still judgment, ALSO check the ledger + open file for
a SEMANTICALLY-equivalent `correction-rule:` entry (same topic, different slug) before writing —
a near-duplicate counts as a duplicate: skip it.
**ESCALATION uses a DIFFERENT prefix: `escalation:` + the same rule-title slug** (e.g.
`escalation:ask-before-running-long-commands`).
**This is not cosmetic — without it the escalation mechanism silently cancels itself.** A
REINFORCEMENT and an ESCALATION for the same rule are DIFFERENT proposals: the user rejecting
"add more text" is not the user rejecting "build a gate." A user may reject the text
*specifically in order to* choose the structural fix. Since the skip rule below
suppresses any fingerprint already in `decided[]`, reusing the `correction-rule:` slug would
make that rejection permanently silence the very escalation they asked for. Keep the two
namespaces separate so a rejected text-fix and a live escalation can coexist.

Lens C → `effort:error:<slug>` / `effort:reread:<slug>` exactly as the digest prints them, and
`effort-recur:` + the same rest when an approved fix did not hold (rules in `references/effort.md`);
block shape: `### [S<n>] Wasted effort: <title>` (template in `references/effort.md`).

**Skip** any suggestion whose fingerprint is already in the ledger's `decided[]` (any decision),
matches a `suppress` rule, OR is already an open block in the current review file — so a rejected
suggestion never returns and a re-run never double-writes. (The `escalation:` namespace above is
the deliberate exception: a rejected `correction-rule:` entry does NOT suppress its
`escalation:` counterpart, because they propose different things at different layers.)

Find the OPEN review file: glob `output/review-*.md` (ignore `output/resolved/`) — by the
single-open-file invariant there is **at most one**. If one exists (whatever its date), APPEND to
it; otherwise create `output/review-<today>.md` with the standard header (see improve-system's
`references/review-file.md`) **plus ONLY your own `## Skill & system suggestions` heading — do
NOT scaffold empty `## Needs sign-off` / `## More context needed` sections (those are
improve-system's to create when it has items).** Add your blocks under the `## Skill & system suggestions` heading
placed at the **END** of the file (after any improve-system `## Needs sign-off` / `## More context
needed` sections); create the heading if absent. Number sequentially: scan the file for existing
`[S<n>]` labels and continue from the highest + 1 (a fresh file starts at `[S1]`). **Never create a
second open file.** Each block:

```markdown
### [S1] <short title — the skill/fix to consider>
<!-- id: skill-suggestion:<normalized-task-name> -->
**Evidence:** <cite the repetition — e.g. "you converted a CSV to a markdown table by hand ~5×
across three sessions" — a PARAPHRASE, never a verbatim prompt that could contain a secret>
**Proposed action:** Build a `<name>` skill via forge-skill that <one-line outcome>. (Action item
— not an auto-applied file change.)

- [ ] approve
- [ ] reject
- [ ] approve & don't ask again
```

**Lens B blocks (correction-rule) use the same heading + numbering, this shape:**

```markdown
### [S2] Correction loop: <topic — e.g. "ask before running long commands">
<!-- id: correction-rule:<normalized-topic-slug> -->
**Evidence:** <the >=3 clustered occurrences, PARAPHRASED, each with session/project + rough
date — e.g. "asked to be consulted before a long-running command in notes <date>, web-app <date>,
and notes <date> ('ask me first', 'check before the long run', 'don't start the build yet')">
**Type:** NEW RULE for `<rules-file>.md`  |  or  REINFORCEMENT of existing rule "<### title>"
**Proposed rule text (the EXACT text to add — this is what approve applies):**
> <for NEW: the complete rule block — ### title + rule + Why + How-to-apply.
>  for REINFORCEMENT: the exact insert, e.g. adding "RE-VIOLATED <date> (<one-line miss>)"
>  to the rule's Why + one sharpened line in its How-to-apply.>
(Action item — approve means "apply this exact edit to `<rules-file>.md`"; NOTHING edits L1
automatically, ever — not this skill, not improve-system's RESOLVE, not any scheduled run.)

- [ ] approve
- [ ] reject
- [ ] approve & don't ask again
```

These are **action items**, not auto-applyable diffs — improve-system's RESOLVE surfaces an
approved one ("run forge-skill for X" / "apply this rule edit to `<rules-file>.md`") rather than
editing files. Do NOT build or apply anything here.

## Step 5 — Update the cursor + summary

Record in `session-cursor.json` (path, size, mtime) **ONLY the transcripts listed in the
`<digest>.done` sidecar** (the files mined IN FULL) — never a file the prompt-cap cut off mid-way
or that errored opening. Those stay out of the cursor and re-mine next run (the ledger+fingerprint
dedup means no duplicate proposals). For each, store `{path, size, mtime}` with `size` and `mtime`
as the integers from `os.stat` (Step 0's format). Set `last_run`. Then report:
```
Mine-sessions run complete.

Transcripts mined this run: N (of M new)   |   Unmined remaining: K (re-run to continue)
Prompts analyzed (from the redacted digest): N
Suggestions written to output/review-<date>.md: N   (skipped N already-decided / suppressed / skill-exists)
Wasted-effort look-back: scanned N transcripts (X GB, 30 days); N repeat errors + N heavy re-reads
  over the bar; N proposals written (top cost: <one plain line>)
Cursor updated.
```
Delete whichever of these exist: the scratchpad digest, its `.done` sidecar, the paths file, and
`effort_digest.json` (a look-back-only run makes only the last). All may hold redaction misses or
list transcript paths; don't leave them lying around.

## Edge cases
- **First-ever run:** empty cursor → every transcript is new → the prompt cap (`MAX`, Step 2) keeps it
  bounded; report the large remainder; subsequent runs continue.
- **A transcript grew since last mine:** re-mineable (size/mtime changed), but the ledger +
  fingerprint dedup mean already-proposed/decided patterns don't reappear.
- **Nothing repeated enough:** write zero suggestions — a clean, honest no-op. Do not manufacture.
- **A digest line still looks like it has a secret:** drop that line; never cite it.

## Completion gate — not done until validated (loop if not)
Confirm with one line of evidence each: (1) loaded fresh; (2) you did NOT read any raw `.jsonl`
(only the script-produced digest); (3) extraction redacted secrets + digest was in scratchpad;
(4) suggestions used the exact improve-system block format + fingerprints + ledger dedup; (5) the
prompt lenses ran — Lens A (tasks) AND Lens B (corrections, incl. the new-vs-reinforcement check against
the Step-0 rule-title list) — and no L1 file was edited; (6) the cursor was updated and the summary
printed; (7) Lens C ran via `effort_scan.py` (not by reading transcripts), wrote at most 5
`effort:` blocks with the digest's fingerprints and one named fix target each, and its digest was
deleted. Any missing/hand-wavy → not done; fix + re-run gate.
