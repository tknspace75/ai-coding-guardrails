---
name: forge-skill
description: >-
  The rigorous end-to-end discipline for building (or substantially revising) one of the user's OWN
  Claude Code skills: need-and-value gate → research → plan → pressure-test with `work-backwards` →
  build (via skill-creator) → dual adversarial review → COLD-subagent test → regression-harden →
  loop until airtight → put it on the harness map → memory → commit if the skills folder is
  versioned (push only on the user's go). Use this WHENEVER the user wants
  to build a new skill, make a skill "the right way," forge or harden a skill, turn a workflow /
  process into a skill, or substantially revise one of their skills. It is the ENTRY POINT for building
  their skills: it orchestrates `skill-creator` and adds live validation, cold tests, a regression set
  and version control. Prefer it over bare `skill-creator` for their personal skills. NOT for editing
  prose/copy or non-skill files.
---

# Forge Skill — build a skill that survives COLD use, not just the session it was born in

The trap in skill-building: the Claude that *writes* the skill also *tests* it in
the same session — and it has the whole design in its head, so it unconsciously
fills every gap the SKILL.md leaves ambiguous. It "passes." Then a future **cold
Claude**, with nothing but the written file, hits those gaps and gets it wrong.
`forge-skill` is the discipline that proves the **written skill** works on its own,
then **hardens it so a future edit can't silently break a past case.**

## How this differs from `skill-creator` (read first — don't confuse them)

- **`skill-creator`** = the AUTHORING tool: SKILL.md conventions, progressive
  disclosure, the quantitative eval harness, the trigger-description optimizer.
- **`forge-skill`** = the PROCESS that wraps it. It **calls `skill-creator` at the
  build step (#4)**, then adds what skill-creator alone skips: live-input
  validation, the two adversarial reviews, the **cold-subagent test**, the
  **regression fixture set**, the loop, and the **commit** (when the skills folder is versioned).

> For any of the user's own skills, invoke **forge-skill** — it uses skill-creator
> inside. Reach for bare skill-creator only for a throwaway/experimental skill.

## Tools this skill drives (so the steps below are executable)
- Steps 4–6 invoke other installed skills **via the Skill tool**: `skill-creator`
  (#4), `what-would-you-do-differently` (#5), `line-by-line-comprehensive-review`
  (#6). If one isn't installed on this machine, apply its discipline manually — each
  step below states what that skill checks, so you can do it by hand.
- Step 7 spawns a clean subagent **via the Agent tool**. Step 10 commits with **git**
  (and pushes only on the user's go).

## Before you start — load fresh + track every step (don't run from memory, don't skip)
1. **You must be running this from a FRESH `Skill`-tool load — NOT from memory.** This skill
   changes; a remembered version is stale and may be wrong. If you did not invoke the `Skill` tool to load THIS file this turn, STOP
   and load it now.
2. **Track every step so none is silently skipped.** Before step 0, create the checklist —
   **one `TaskCreate` per step (0–11)**, or a written list — and state plainly: *"This is NOT
   complete until all 12 steps are validated as actually taken."* Mark each `completed` only
   when truly done.
3. In a long session you WILL be tempted to skip a step or coast on memory — the **Completion
   gate** at the very end exists to catch exactly that. Don't declare done before it passes.

## The pipeline (run in order; loop steps 5–8 until airtight, with step 9 as the controller)

### 0. Need-and-value gate (don't build toys)
Before anything: **"what breaks if we DON'T build this?"** If the answer is
"nothing," recommend not building it. Then **name the specific number it moves** (a
KPI, hours/week saved, a recurring manual task removed). If neither of you can name
it, it's a toy — say so and stop. (A toy still costs upkeep and adds no value.)

### 1. Comprehensive RESEARCH — understand everything before you plan
Research the problem fully before designing. **Validate the load-bearing INPUTS live** —
test the raw materials against reality (the keyword set against a live search, the
extractor against the live DOM, the API actually returning what you assume); never
design from "should work" — an unvalidated assumption fails silently in production.
Also understand: **what must a COLD agent, given only this skill + a real task,
correctly DO?**, how the user will phrase the request (for triggering), how similar skills
were built (prior art), and the real edge cases/traps. Output = enough understanding
that the plan rests on facts, not guesses.

**Characterize the OPERATING CONTEXT (the class single-run thinking misses).** Before planning, pin
down: (a) **CADENCE** — run once, or REPEATEDLY (daily / scheduled / often)? Repeated runs need
cross-run memory. (b) **PLATFORM POSTURE** — does it act against a third-party platform with ToS /
anti-bot / rate-limits / CAPTCHAs / per-call cost (browser automation, scraping, posting, paid APIs)?
(c) **STATE-ACROSS-RUNS** — what must persist so it doesn't repeat / duplicate / lose its place
(rotation cursor, dedup / idempotency ledger, checkpoint)? (d) **FOOTPRINT** — the account / safety /
$ cost of the action at repetition / scale. (e) **IRREVERSIBLE ACTIONS** — does it perform a non-undoable,
side-effecting action (submit / send / pay / post)? Then the skill must VERIFY the effect landed via the
platform's OWN record (never the action's success signal — that routinely false-positives) and
CHECK-BEFORE-RETRY on an uncertain outcome, so it can't double-apply (double-submit / double-charge).
These drive REAL design (state files, safety mitigations, effect-verification),
and they are what a single-run design leaves out: a browser-automation skill can work perfectly once
while having no rate-limit pacing and no rotation/dedup for its daily runs. (They map to the
`what-would-you-do-differently` lenses 5-6, applied here UP FRONT instead of only post-build.)

**A skill that drives a tool or a site.** Build it from the steps of the best real run, not from a list of mistakes. Prove a one-page version beats running with no skill, on a baseline you already have, before growing it or mapping everything. Test it on a case its text never mentions, and keep the test's answers out of its examples. **Why:** a skill built from a list of mistakes can score worse than running with no skill at all, and a full sweep of every case before any small test spends the time before you know the approach works. Test a few known cases first, before spending the time on all of them.

**Fan-out option (your call — rarely needed here):** if the research surface is genuinely
large and parallelizable, you MAY launch a **dynamic `Workflow`** to fan it out across agents,
then synthesize before planning — but skill research is usually small enough for you or one
subagent, so this is seldom warranted. **Only fan out when it's genuinely big**; for singular
research, don't — it wastes tokens (an oversized fan-out is a costly mistake; scope the
fan-out to the work size). The same judgment applies anywhere else in the pipeline: default to no fan-out, use it
only when the surface is genuinely large and parallel. Defer to your reason.

### 2. PLAN comprehensively — the normal, thorough way (don't shortcut; don't let step 3 do it)
Enter Claude Code's **plan mode** (or write the plan and get the user's nod) *before*
writing any files. From the research, produce your **best, most detailed plan**:
purpose, the exact **trigger phrasings**, the run-flow, the gates/filters, the
references structure, the **verifiable ENDING** (what a cold agent must do), and
**every file that gets created** — INCLUDING the operating-context design from step 1: the cross-run
**state files** (rotation cursor / dedup / idempotency ledger) if it runs repeatedly, and the
**safety/footprint mitigations** (polite pacing, batch caps, backoff, cost ceiling) if
it acts against a platform. This is the real plan — be thorough.

### 3. Pressure-test the plan with `work-backwards` — a CHECK, not the plan
**Invoke the `work-backwards` skill** against your finished plan: from the verifiable
ending, work backward and check the plan for any gap, missing step, wrong assumption,
or part that wouldn't actually work. If it catches something, **revise the plan
(step 2)** and re-check. work-backwards *validates* the plan; it does NOT replace the
comprehensive planning above.

### 4. Build — via `skill-creator` conventions
Invoke **`skill-creator`** and follow its conventions: `SKILL.md` + `references/`
(progressive disclosure — load a reference only at the step that needs it), a
deliberately **PUSHY trigger description**, correct frontmatter. Write the *why*
behind each instruction, not just the *what* — a cold Claude follows reasoning
better than bare rules. **If the skill is itself multi-step, give it the same
self-validation this skill has — a "Before you start" (load-fresh + track-every-step)
block and a "Completion gate" (validate all steps taken, loop until complete).** A
multi-step skill without a completion gate WILL get steps silently skipped in a long
session.

### 5. `what-would-you-do-differently` — the DESIGN audit
Run it to interrogate the **assumptions and design**, not the code. It catches
design holes — a missing gate, an absent fallback, an unhandled edge case, a wrong
assumption about how the target platform behaves. Fix everything it surfaces.
**For any skill that runs repeatedly or acts against a platform, its lenses 5-6 are MANDATORY, not
optional:** lens 5 (operational footprint — does running it, repeatedly / at scale, break the
platform's terms or limits, or cost money?) and lens 6 (repeated-run state — rotation / dedup / idempotency;
run-it-twice). These are the lenses that catch missing pacing (pacing exists to respect the platform's
limits) and missing rotation/dedup before the build ships.

### 6. `line-by-line-comprehensive-review` — the CORRECTNESS audit
Different job: trace every reference / name / path to its source, validate any JSON, parse the
SKILL.md frontmatter with a real YAML parser (an unquoted `description` containing `: ` breaks
it and the skill list silently shows only the title, killing triggering; quote the description),
grep SKILL.md for a dollar sign followed by a digit (regex `\$[0-9]`): the Skill tool replaces those
with the invocation's arguments, so a dollar amount silently turns into argument text; write
"9 dollars" or move amounts to a reference,
run skill-creator's validator on the skill folder (from skill-creator's base directory:
`python -m scripts.quick_validate <skill dir>`; it enforces a description of at most 1024 characters
and no angle brackets: an over-long description is easy to miss by eye; whether one is cut or hidden in the skill list is UNVERIFIED, so stay
under the limit),
confirm cross-references resolve, no drift. (#5 and #6 are complementary — #5 = "was
the intent right," #6 = "does it match the intent.")

### 7. COLD-subagent test — the truest test (and the easiest to skip)
**You built it, so you can't fairly test it** — the design is in your head. Spawn a
**fresh subagent** (the Agent tool) with **zero build context**, hand it ONLY the
skill + a realistic task, and watch what it actually does. Full method in
`references/test-harness.md`. Whatever the cold agent gets wrong or improvises = a
gap in the SKILL.md (clear to you from context, ambiguous on the page) → **fix the
SKILL.md, not the agent**, and re-run cold. Also confirm the skill **triggers** on
the user's natural phrasing in a cold context. **For a STATEFUL skill (it persists anything across runs
— a rotation cursor, a dedup ledger, a checkpoint), RUN IT TWICE cold:** the second run must respect
the first's state (skip what's done, rotate to fresh work, not duplicate). A single cold run is
structurally blind to the rotation/dedup class (lens 6) — "works once" is not "works" for a skill that
runs daily.

### 8. Regression-harden — turn every miss into a permanent test
Give the skill a `test-cases.md` fixture set: the scenarios it MUST handle, each
with the expected verdict + **why** — **seeded from every real-world miss** (the
trap that fooled it before). Re-run the skill (cold) against the **whole** set; all
must pass, in **both directions** (cases it must CATCH *and* genuine inputs it must
NOT over-filter). Format + how-to in `references/test-harness.md`. From here on,
**every future edit re-runs the full set**, so a fix can never silently break a
sibling case and known traps stay guarded. **Seed the operating-context classes when they apply:** an
**operational-safety** fixture (the action stays within the platform's limits; a sample-vs-real
persist guard) and a **repeated-run** fixture (a re-run skips already-done work + rotates, never
duplicates).

### 9. Loop until airtight
Apply fixes, re-run 5–8, repeat until every check is green AND the cold-subagent
output is correct on the **full** fixture set. No "good enough."

### 10. Lock to memory + commit (if your skills folder is versioned)
Record the skill + how it was built in project memory. Then, **if your skills folder is under
version control**, commit: one commit per validated version, so there's history + rollback.
**Push only on the user's explicit go** (ask; never push on your own). (Scan for
secrets first — never commit a key; the skills dir is config/docs, settings/tokens
live outside it.) **Before the commit, put the skill on the harness map:** add its
line under the right job in `TOOL_MAP.md` in your notes folder (your own tool map; not in this repo) with a `[skill:<name>]` key (key types: the
`harness` skill's update rule), then run `python ~/.claude/skills/harness/scripts/inventory.py`
until it exits 0. A skill that is not on the map is invisible to every "what can we do" lookup.
Keep the line short in the map's format (`- need -> tool [key] STATUS | cost | main limit | detail`;
detail stays in the skill) and add it to the kit it serves in the project-kits view (view A in the
`harness` skill), if any.

### 11. (Ongoing) Iterate on real-world feedback
When the skill is wrong **in use**, that's not a one-off fix — it's a **new
fixture**. Add the scenario to `test-cases.md`, fix the skill, re-run the full set
cold, re-commit. (This is how a miss in use — e.g. a filter skill passing an item it
should have flagged — becomes a permanent guard.)

## Use the full `skill-creator` BENCHMARK only when value is AMBIGUOUS
skill-creator's quantitative harness (with-skill vs without-skill baseline, grading,
variance ± stddev) is worth it **when it's unclear the skill earns its keep** — does
the structure beat plain Claude? For **gate/filter skills where the value is
self-evident** (the filter IS the skill), it's overkill; the cold-subagent test +
the regression set are enough. **Don't mandate the full benchmark every time** —
reserve it for ambiguous-value skills.

## What NOT to do
- **No token-heavy multi-agent Workflow to build/review a small skill.** A 200-line
  skill does not need dozens of agents. One cold subagent + the two
  reviews is the right dose of rigor.
- **Don't skip the cold test because "it worked when I ran it."** You running it ≠ the
  skill working — you have the context. That gap IS the bug.
- **Don't declare done without the regression set green** (both directions).

## References (load at that step)
- `references/test-harness.md` — the cold-subagent test pattern + the regression
  fixture-set format + how to run it (read before steps 7–8).

## Completion gate — you are NOT done until every step is validated (loop if not)
Before you say "complete / ready / done", VALIDATE that you actually took every step — don't
assume from memory of having "basically done it":
1. **Loaded fresh?** Confirm you loaded this skill via the `Skill` tool THIS turn (not from
   memory). If you can't honestly confirm it, you followed a stale version → reload it and
   re-do the run against the current file.
2. **Every step taken?** Walk steps 0–11; for EACH, write one line of concrete evidence — the
   tool call, the output, what actually changed. **A step with no real evidence = SKIPPED.**
   (If you tracked with `TaskCreate`, every task must read `completed`, none `pending`.)
3. **Loop if not.** If ANY step was skipped or its evidence is hand-wavy, it is **NOT
   complete** — go back, do the missing step(s), and **re-run this gate.** Repeat until every
   step has real evidence. Only when (1) and (2) both hold do you declare complete.
