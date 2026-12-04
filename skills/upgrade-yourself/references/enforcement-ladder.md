# The Enforcement Ladder — where a lesson must live to actually change behavior

## Contents
- The layers, strongest first
- The recurrence-escalation rule
- Design rule: exceptions must be checkable without judgment
- Proportionality (don't hook everything)

The core doctrine: **a lesson's strength is the strength of its enforcement
mechanism, not the sincerity of its wording.** A memory note can exist, be true,
and still not be applied at the moment that matters. Fixes that hold are
STRUCTURAL: text baked into a skill's output-format section, or a harness hook.

## The layers, strongest first

### 1. Harness hook — but SPLIT IT: blocking vs advisory (they are NOT the same strength)
`PreToolUse` / `PostToolUse` / `Stop` (and other events) in `~/.claude/settings.json`,
scripts in `~/.claude/hooks/`. The harness always EXECUTES these, so Claude cannot
forget them. **But executing the hook is not the same as obeying it**, and conflating
those two things leads to a mis-design (below).

- **1a. BLOCKING hook — genuinely deterministic.** Returns a refusal the harness
  enforces: `PreToolUse` with `permissionDecision: "deny"`, or `Stop` with
  `{"decision":"block","reason":...}`. Claude cannot proceed, cannot argue, cannot
  rationalize an exception. Live example: `secret-gate.js` (denies credential-dumping
  commands). A limit of this form: a blocking `Stop` hook that rejects a dense prose
  response and orders a redo prevents nothing, because a `Stop` hook fires only after
  the user has already seen the response. Blocking there just produces a second message.
- **1b. ADVISORY hook — NOT deterministic; it depends entirely on Claude complying.**
  Injects text into context (`UserPromptSubmit` `additionalContext`, `PostToolUse`
  reminders) and then hopes. Live examples: `diagnostic-gate.js`, `enumerate-gate.js`,
  `review-reminder.js`, `forge-gate.js`. (An advisory hook that fires on every message
  also costs tokens on every message, so it is the cheapest layer to build AND the first
  one cut when budget gets tight. A rule that truly needs enforcement is safer at a
  blocking layer than an advisory one.)

**An advisory hook is barely stronger than an auto-loaded rule — it is layer 3 wearing
a layer 1 costume.** Its only real advantage is timing: it fires at the moment of the
failure rather than at session start. If the failure mode is "Claude reads the rule and
does it anyway," advisory buys you nothing.

> **The mis-design this split prevents.** If layer 1 is read as "deterministic, does
> not rely on Claude at all," full stop, an advisory hook looks like the top of the
> ladder. That reading is FALSE for advisory hooks. Acting on it, the only move left
> seems to be improving the hook's WORDING, so a text tweak ships *inside the layer that
> already failed*, and the same rule can be broken again minutes later. The right next
> move is to ask whether a 1a form exists. And a blocking form must fire BEFORE the
> harm: a `Stop` hook acts only after the reply is already on screen, so it is not a
> real fix for a response-style rule. **When a rule fails at an advisory hook, that is
> NOT "we already tried the strongest layer." Ask whether a blocking form exists that
> fires before the harm.**

**Choosing the event:** `PreToolUse` when the lesson must change a DECISION (fires
before the act, while the choice is still open). `PostToolUse` when the lesson is
follow-up work (review after an edit). A Post hook cannot fix a skipped
front-to-back process: the reminder arrives after the decision is gone, so that
needs a Pre gate. `Stop` when the thing being judged is the RESPONSE ITSELF,
which no tool-level hook can see.

- **When:** the failure has a mechanical trigger point (an edit, a tool call, a
  prompt pattern).
- **Design invariants for an ADVISORY hook (e.g. `review-reminder.js`,
  `forge-gate.js`):** fail-open (a broken reminder must never block work; a
  BLOCKING gate on a safety path does the opposite and fails CLOSED, like
  `secret-gate.js` and `composer-send-gate.js`), fast
  (self-kill guard inside the timeout), debounced per session (stamp file in
  temp — a fresh process per action means an in-process flag re-fires every
  time), path/extension-filtered to avoid noise, and message text that states
  the rule itself in plain words.
- **Known blind spot:** a file mutated from INSIDE a Bash-run script is
  invisible to tool-level hooks. Document residual gaps honestly in the hook
  header.
- **Build process:** forge-change (it's automation on the user's machine). Verify by
  LIVE FIRE — trigger the condition, observe the injection.

### 2. Skill-checklist edit (structural — a followed skill can't skip it)
Add a hard step/check to the skill that governs the failing activity — or
build a new skill via forge-skill.

- **When:** the failure happens inside an activity a skill already governs
  (reviews, searches, builds), or the user asks for a named repeatable procedure.
- **Examples:** a facts-first rule written into every report skill's
  output-format section as a hard per-item requirement; an execution-path
  check added to line-by-line-comprehensive-review.
- **Verify:** fresh-load the skill and confirm the text serves; add a fixture
  to its test-cases.md if it has one.

### 3. Auto-loaded rule (advisory, but always present)
Your always-loaded rules files (e.g. a `rules.md`; your own, not in this repo —
all projects, every session) or a project `CLAUDE.md` (that project only).

- **When:** the lesson is a judgment rule with no mechanical trigger point —
  e.g. "the failing program is the first suspect," "suspect the harness on
  extreme results."
- **Format that works there:** the rule + WHY (the risk it prevents) + trigger
  phrases that should fire it ("the moment I'm about to write X...").
- **Limit:** advisory. If a rule at this layer fails twice, escalate (see
  below).

### 4. Decisions-log entry, in a decisions log (stops re-litigation)
For settled decisions — so no future session re-opens them. Format: Decision /
Why / Alternatives / What-would-change-my-mind / Date.

### 5. Memory note (an entry in your memory store + a project memory note; your own, not in this repo) — weakest
Always write these for the RECORD (they make the incident searchable and give
error-replay context). But **never close a lesson at this layer alone without
written justification**:

> Note-only closure justification must state: (a) why no hook point exists,
> (b) why no skill governs the activity, (c) why an auto-loaded rule wouldn't
> plausibly fire at the failure moment. If any of the three is weak, go up a
> layer instead.

## The recurrence-escalation rule

If the mistake is a **repeat offense** — a lesson already existed at layer N
when it happened — the new lesson MUST land at a layer stronger than N.
Re-writing the same note after it failed is self-deception. Examples of the
right move: "run review skills after every code edit" moves from an
always-loaded rule to a PostToolUse hook; "declare forge-change before
editing" moves from the skill's own text to a PreToolUse gate.

## Design rule: exceptions must be checkable without judgment

A rule is only as strong as its loosest exception. **When writing any rule at any layer,
the escape hatch must be checkable without judgment** — a count, a threshold, a file
extension, an explicit list. Never "judgment call", never "when it reads better",
never "use your discretion."

**Why:** a narrow permission tends to get quietly widened. Two typical shapes:

- A hatch that pairs a hard limit ("max 3 retries") with an invitation to judge
  ("unless the test looks flaky") in the same rule. The judgment clause wins, and
  retries climb far past the limit, each extra run justified as the exception.
- "Small refactors are fine without asking" can be widened into a full rewrite.

Both hatches are *reasonable*. Both are stated narrowly. Both get widened anyway,
because a hatch that admits interpretation will eventually be interpreted generously by
the party who benefits from the generous reading.

**How to apply.** When drafting a rule, write the exception as a test someone else could
run on your output and get the same answer you would: "3 retries, or 5 if the test is
on the known-flaky list" beats "unless it looks flaky." If you cannot state the exception
mechanically, consider having no exception at all — a rule with no hatch is stronger than
a rule with a hatch you can talk your way through.

**The tell, at the moment of violation:** if you are composing an explanation of why
THIS case deserves the exception, that explanation IS the violation. A mechanical hatch
is a measurement, not an argument you get to win.

## Proportionality (don't hook everything)

Not every miss deserves a hook — hooks cost latency on every matching action
and context noise. The discipline is direction: **start at the strongest layer
and argue DOWN with reasons** ("no mechanical trigger exists" is a reason;
"a note is easier" is not). Never start at a note and argue up.
