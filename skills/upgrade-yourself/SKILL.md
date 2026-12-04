---
name: upgrade-yourself
description: >-
  Turn a Claude failure into PERMANENT, ENFORCED lessons: the incident-driven self-upgrade
  procedure. Use this WHENEVER the user says "learn from your mistakes", "learn from this mistake",
  "update yourself", "upgrade yourself", "how can you make sure this never happens again", "make
  sure this does not happen again", "how bad was this", "run the upgrade
  skill", or any variation, AND proactively after any incident where Claude gave wrong conclusions, raised
  false alarms, wasted the user's time/money/tokens, or repeated an already-taught lesson.
  Reconstructs the incident from evidence, finds each error's ROOT CAUSE, measures the damage in
  the user's terms, then implements each lesson at the STRONGEST feasible layer (hook, skill edit,
  auto-loaded rule, memory note) and LIVE-FIRE VERIFIES it. Commits the changed repos (no push).
  NOT mine-sessions (bulk history patterns) and NOT what-would-you-do-differently (a shipped
  feature's design): this handles THE incident at hand and implements enforcement.
---

# Upgrade Yourself — make a mistake impossible to repeat, not just regretted

After a mistake, the usual request is some version of "learn from this and update
yourself." The easy answer is a memory note, and
**a memory note alone often fails to change a recurring behavior**: the note exists, is
true, and is not applied at the moment that matters (see
`references/enforcement-ladder.md`). This skill exists so that "I learned from
it" means something mechanical: every root cause ends the run with an
**implemented, verified enforcement**, or an explicit, justified reason why the
strongest layer wasn't feasible.

The one-sentence job: **incident in → enforced lessons out, with evidence.**

## Before you start (do not skip)

1. **Load this skill FRESH via the Skill tool this turn** — it changes; a
   remembered version is stale.
2. **Create the phase tracker**: one `TaskCreate` per phase (P0–P7 + gate), or a
   written checklist. State plainly: *"This is NOT complete until every phase
   has evidence."* In a long session you WILL be tempted to skip a phase — the
   completion gate exists to catch that.
3. **Model note:** this is judgment-heavy work (root-causing your own
   reasoning). If the session is on a low tier, recommend a bump in one line and
   wait — don't silently run the census on a lower-tier model.

**Memory layers named below:** L1 = auto-loaded rules files; L2 = a searchable memory store
(your own; not in this repo); L3 = project memory notes plus their `MEMORY.md` index.

## P0 — SCOPE + EVIDENCE (facts, not your memory of events)

Define the incident: what the user flagged, or what you detected. Then gather the
evidence **from primary sources, not from your recollection** — your
recollection is the thing being audited. Evidence sources, in order of
reliability:

- The **current session transcript** (what was actually claimed, in what order,
  with what confidence language)
- **Tool outputs** in the session (what the tests/commands actually returned)
- **Git history** (commits, timestamps — what actually shipped and when)
- **Logs / DBs** the incident touched
- **Memory files** written during the incident (these may themselves be
  contaminated — note which conclusions were written mid-incident before the
  truth was known)

If the incident spans a prior session, read that session's durable artifacts
(commits, memory files, reports) rather than guessing.

## P1 — TIMELINE (claimed vs. true)

Reconstruct the incident chronologically. For each step record: **what was
claimed** (quote the confidence language — "found it", "probably", "definitely"),
**what was actually true** (known now), and **what evidence existed at the time**.
The gap between claimed-confidence and available-evidence is itself a finding.

## P2 — ERROR CENSUS (root causes, not symptoms)

Enumerate every distinct error. For each one, classify it:

- **wrong-conclusion** — a diagnosis/claim that was false
- **false-alarm** — escalated a non-problem to the user (often a broken test harness)
- **process-skip** — a mandated step (skill, review, gate) not run
- **overconfidence** — definitive language ("found it") on thin evidence
- **cost-blind recommendation** — advised the user to spend time/money at a
  confidence level that didn't justify it
- **memory-poisoning** — wrong conclusions written into durable memory
- **repeat-offense** — a lesson that already existed (at some layer) and failed.
  **You must actually SEARCH before classifying** — a cold session doesn't know
  what lessons exist. Check, in order: your auto-loaded rules files (your own; not in this repo),
  the SKILL.md of whatever skill governs the failing activity, `~/.claude/hooks/`
  (existing hook coverage), and L2 via your memory store's search tool on the
  error pattern (if no L2 store is available, say so and skip that layer).
  A hit at any layer = repeat-offense = the escalation rule applies
  (P4).

Then trace each to its **root cause in the reasoning**, not the surface slip.
"I compared against the wrong reference" is a symptom; "I never asked what the
tool is *supposed* to output" is the root cause. Ask "why did I do that?" until the
answer is a habit, not an event. If the incident class is **wrong diagnosis**,
load `references/diagnostic-discipline.md` now. It holds seven diagnostic
rules for this class, and your root causes should be checked against that list.

## P3 — MAGNITUDE (measure the damage honestly, in the user's terms)

Produce this table with real numbers, unsoftened. Near-misses count: the cost
that almost happened is part of the magnitude.

| Cost dimension | Measurement |
|---|---|
| The user's time, spent | minutes/hours of THEIR attention consumed |
| The user's money, spent + near-miss | dollars spent; dollars they were steered toward spending |
| System risk, incurred + near-miss | downtime/exposure created (esp. a live production system); worst case if they'd acted on the wrong advice |
| Tokens | actual vs. what the correct path would have cost |
| Memory poisoning | wrong beliefs written durably; blast radius if uncorrected |
| Trust | what the user now has to double-check that they shouldn't have to |

Do not pad this table with self-criticism theater, and do not shrink it with
hedges. Both distort the record the lessons are built on.

## P4 — LESSON DESIGN (the enforcement ladder — the heart of the skill)

For each root cause, design a lesson and place it at the **strongest FEASIBLE
layer**. The ladder, strongest first (full doctrine + examples in
`references/enforcement-ladder.md` — read it at this phase):

1. **Harness hook** (PreToolUse/PostToolUse in `~/.claude/settings.json`) —
   fires at the exact moment of the failure mode, with zero reliance on Claude
   remembering. Only a BLOCKING hook is deterministic; an advisory hook still
   depends on Claude complying (the 1a/1b split in the reference). Use when the
   failure has a mechanical trigger point.
2. **Skill-checklist edit** — a hard step/check added to the skill that governs
   the activity (or a new skill, via forge-skill). Structural: a future session
   following the skill cannot skip it silently.
3. **Auto-loaded rule** — your always-loaded rules files (e.g. a `rules.md`; your own, not in
   this repo) or a project `CLAUDE.md`. Advisory but always in context.
4. **Decisions-log entry** (in a decisions log) — for settled decisions that must not be re-litigated.
5. **Memory note** (an L2 memory-store entry / L3 project memory) — the weakest
   layer. **A note-only closure requires a written justification** for why no
   stronger layer is feasible, because a note alone often fails to change
   recurring behavior.

**Recurrence escalation rule:** if the mistake was a repeat-offense (a lesson
already existed at layer N and the mistake happened anyway), the new lesson
MUST land at a layer stronger than N. Re-writing the same note repeats the
layer that already failed.

**Proportionality:** not every miss deserves a hook. But the DEFAULT question
is "what is the strongest feasible layer?" — and you argue DOWN from there,
never up from a note.

Output of this phase: a lesson-plan table — error → root cause → proposed
lesson → layer → how it will be verified. **Present this table to the user and
get their approval before implementing.** The same request names the repos P5
and P7 will commit (no push), so the approval covers those commits too. (It's one
decision: approve/adjust. Do not implement standing infrastructure they haven't seen.)

## P5 — IMPLEMENT (with approval; right process per layer)

- **Hooks / code** → run **forge-change** (they're automation on the user's machine,
  and a hook built bare needs a retroactive review later).
- **Skill edits / new skills** → run **forge-skill**. (If the skill being
  edited is `upgrade-yourself` itself, one nested level max — implement the
  edit, don't recurse further.)
- **Rules / decisions / memory** → direct edits, then commit the repos that
  track them.
- **Clean the contamination:** if wrong conclusions were written to memory
  mid-incident (P0 will have flagged them), correct every layer they touched —
  supersede visibly, don't erase (the flip-flops are part of the honest
  record). An uncorrected wrong note sends the NEXT session ghost-chasing.
  **Then READ BACK every file you corrected. A correction counts as done
  only once the file on disk shows no surviving copy of the old claim.** A textbook
  failure: the wrong claim is corrected in one file while a copy of it
  survives elsewhere (a one-line summary in an index, a duplicate note in
  another layer), unmarked, so every later session reads both and may follow
  the old one. Enumerate the layers first (L1 auto-loaded files, L2, L3 + its
  MEMORY.md index line, project CLAUDE.md, the decisions log). Assume a copy
  survives somewhere until the read-back of every layer shows it does not.
- **Your own auto-loaded context is a STALE SNAPSHOT, not live state.** The
  L1 files and MEMORY.md index in your system prompt were loaded at session
  START — before any correction you made this session. Re-reading them from
  context will show you the OLD text and can trigger a false alarm about
  contamination you already fixed. Always `Read`/`grep` the file on disk
  before claiming a memory layer is contaminated OR clean.

## P6 — VERIFY (live-fire, not "installed")

For each implemented lesson, produce **observed evidence it works**:

- A hook: trigger its condition and show it actually fired (an edit-triggered
  reminder hook, for example, can be proven by the very edit that installs it).
- A skill edit: confirm the edited text is what a fresh load serves.
- A rule/note: confirm committed + present in the file that auto-loads —
  by READING THE FILE ON DISK, never from your context (see P5: your
  context's copy is a session-start snapshot and will show the pre-fix
  text). Check structural integrity too, not just presence: the new text
  landed, AND no superseded text survives elsewhere in the file, AND no
  sibling section was clobbered. "The string is in the file" is weaker
  evidence than it looks: an old paragraph left further down PASSES a
  naive grep for the new text.
- **L2 specifically: re-run the actual retrieval query a future session
  would use.** Presence in the store is not reachability: a stale memory can
  still rank first on a plain query, ABOVE the correction that supersedes
  it, until it is deleted and the query re-run. A correction that ranks
  below the error it corrects has not landed.

"Wired" is a claim; **"fired" is evidence.** No lesson closes without it.

## P7 — RECORD

- L2: one entry per error class through your memory store's add tool
  (error pattern / context / incorrect action / correct action). **If the
  memory store is missing or down**
  (a local server can disconnect mid-session), don't block: write the same
  content into the L3 note and add an
  explicit "L2 pending — store on next healthy session" line so it isn't lost.
- L3: project memory note + MEMORY.md index line.
- Decisions log: only if a standing decision emerged.
- Commit every repo touched (skills repo, shared rules files, project), as named in
  the P4 approval; no push. Secret-scan before any commit.

## Completion gate — no evidence, no done

Produce the final table: **error → root cause → lesson → layer →
implementation → verification evidence**. Walk every row:

1. Any row whose lesson is note-only: does it carry the written justification?
2. Any repeat-offense row: did the lesson land ABOVE the failed layer?
3. Any row without live-fire verification evidence = **not done — loop back to
   P5/P6.**
4. Contaminated memory from P0: corrected at every layer it touched?

Only when every row passes, report to the user: the magnitude table, the lesson
table, and what is now mechanically different. End with "what's next".

## What this skill is NOT

- Not **mine-sessions** — that mines bulk history for patterns to propose;
  this takes ONE incident and enforces.
- Not **what-would-you-do-differently** — that audits a shipped feature's
  design; this audits Claude's own reasoning/process failures.
- Not **think-beyond** — that surfaces gaps before completion; this runs after
  a failure.
- Not self-flagellation. The output is enforcement, not apology. One honest
  magnitude table beats ten paragraphs of contrition.

## References

- `references/enforcement-ladder.md` — the layer doctrine, examples, and the
  note-only-closure justification format. Read at P4.
- `references/diagnostic-discipline.md` — the seven diagnostic rules (no blind
  retries, differential first, common-factor test, extreme-result skepticism,
  one-variable tests, cost-scaled confidence, anchoring check). Read at P2 when the incident class
  is wrong-diagnosis.
- `references/test-cases.md` — manual test scenarios. Re-run after ANY edit to
  this skill.
