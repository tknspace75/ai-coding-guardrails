---
name: forge-change
description: >-
  The rigorous end-to-end discipline for making any NON-TRIVIAL change to real
  code or systems. RESEARCH → PLAN → pressure-test the plan with `work-backwards`
  → implement → RUN it → review → ship, with nothing skipped. Use this WHENEVER
  the user wants to build/add a feature, fix a hard or subtle bug, refactor, change
  behavior that touches data / payments / auth / external APIs / state machines,
  or asks to "do this properly / carefully," in ANY codebase. Sibling of
  `forge-skill` (which builds SKILLS); this one is for
  CODE/systems and does NOT use skill-creator; its load-bearing validation is
  **running the code** plus the two review skills (`line-by-line-comprehensive-review`
  and `what-would-you-do-differently`). At task close it commits the task's files
  and pushes them after the user confirms in one line (asked at each close), but
  never pushes a production branch without an explicit "ship it". NOT for a trivial one-liner with an obvious,
  already-verifiable result (typo, label).
---

# Forge Change — research it, plan it properly, check the plan, build, RUN it, review, ship

The expensive mistakes in real code aren't typos — they're **wrong assumptions, missed
edge cases, and "it compiled so it works."** This discipline kills those by (a) **researching
until you actually understand the problem**, (b) **planning it thoroughly the normal way**,
(c) **then using `work-backwards` to pressure-test that plan**, and (d) making the only
honest "done" be **the changed path actually run and its result checked** — guarded by two reviews that
catch what reading can't. It is `forge-skill` for code: same care, different validation
(run it + review it, not cold-test-a-skill-file; no skill-creator).

## When this fires (and when it doesn't)
**Fires:** a new feature, a complicated/subtle bug fix, a refactor, an integration, any
change touching data / payments / auth / external APIs / state machines / lifecycles, or
"do this carefully."
**Doesn't fire:** a trivial one-liner whose correctness is already obvious and verifiable
(a label, a copy tweak, a comment) — just make it. (Don't bury a typo in process.)

## Build-authorization gate (MANDATORY — run before anything else, including step 0)
Confirm the user has given an explicit ACTION directive **for THIS specific piece of work** — not
merely discussed or planned it.

**Authorization is per-TASK, not per-conversation.** A "go" the user gave for task A earlier does
NOT carry over to a different task B you are now contemplating, even in the same session, and
even if B seems like a natural follow-on. If the thing you are about to build is not the thing
the user green-lit, the gate has NOT been satisfied — ask.

**ACCEPTED:** "go", "build it", "proceed", "do it", "start", "approved", "yes let's build",
"implement it", or equivalent.
**NOT ACCEPTED:** "we're discussing", "let's plan", "what do you think?", "we should", "I'm
thinking", "when we get there" — **and answering a question the user posed is not the user saying go.**

Only discussion/planning language and no explicit action word → **STOP and ask:**
  *"Before I start building — are we building now, or still in discussion mode?"*
Wait for their answer. Proceed only on an accepted directive. If they already said "go", note it
once and continue to step 0.

**Why this is a hard gate, not a suggestion:** work started during discussion has not been
weighed against its effect on real users, and undoing branch or code changes on a live system
costs far more than one question. Discussion mode is not build mode.

## Before you start — load fresh + track every step (don't run from memory, don't skip)
1. **You must be running this from a FRESH `Skill`-tool load — NOT from memory.** This skill
   changes; a remembered version may be stale and wrong. If you did not invoke the `Skill`
   tool to load THIS file this turn, STOP and load it now.
2. **Track every step so none is silently skipped.** Before step 0, create the checklist:
   **one `TaskCreate` per step (0–11 plus 8.5, so 13 steps)**, or a written list, and state
   plainly: *"This is NOT complete until all 13 steps are validated as actually taken."* Mark
   each `completed` only when truly done.
3. In a long session you WILL be tempted to skip a step or coast on memory — the **Completion
   gate** at the very end exists to catch exactly that. Don't declare done before it passes.

## The pipeline (run in order; loop steps 6–8.5 until airtight, with step 9 as the controller)
*"Airtight" = the review findings from steps 6, 8 and 8.5 are clean AND the changed path has
been RUN and observed correct on the real input **and** the edge/failure input (step 7).*

### 0. Need-and-value gate
"What breaks if we DON'T make this change?" If nothing → say so. Name the number/outcome it
moves. Don't build what shouldn't exist.

**⚠️ This gate only governs proposed new work. It NEVER applies to a confirmed bug.** If the user
flagged something as broken (or you found it broken) and the fix is a real correctness fix,
skip straight to step 1 — confirmed bugs are never deferred, and that always wins over this
gate, no exceptions. The risk: a heuristic
that fits FEATURE ideas (is it worth doing before other work?) gets applied to a
BUG, and something already observed broken on a live site waits when the fix is easy. Before
applying this gate, ask: is the thing in front of me a proposal for new work, or something
already confirmed broken? Only the first qualifies.

### 1. Comprehensive RESEARCH — understand EVERYTHING before you plan
You cannot plan well what you don't understand. Research the whole problem until you do —
do NOT shortcut this to "I think I know how it works":
- **SPEC COMPLETENESS — the document you were handed is rarely the whole spec (MANDATORY — write the answer down, "nothing upstream" is a valid answer but silence is not):** before researching HOW to build, establish WHAT the complete requirements are. Name the requirements source you are working from, then ask **what it hangs off**: a feature brief hangs off the product spec, a client's feature request hangs off their actual business goal, a bug report hangs off the system's intended behavior, a statement of work hangs off the contract. **Fetch the parent and DIFF it against the task document.** Anything present in the parent and absent from the task document is the **silent-gap surface** — where the work falls short with nobody flagging it, because the task document will never warn you about it. Then the second half, same step: **what does the requirements source explicitly ask for, and what does the user ALREADY have that answers it?** (shipped products, prior builds, existing features — matching those is mechanical, so surface any match up front instead of leaving it to be noticed later). **The risk behind this:** a summary drops details by nature, so a requirement stated only in the parent (data retention, say) goes unbuilt with nobody flagging it, and existing work that already meets a parent requirement goes unmentioned. **Corollary, same root cause:** before contextualizing, softening, or defending against any criticism of the work, READ the source that criticism rests on. An answer reasoned from a document nobody opened can sound confident and still be wrong.
- **The codebase:** read the project **CLAUDE.md / AGENTS.md** (conventions, backup rule,
  build-verification, deploy rule) and the actual code you'll touch. **Trace every name /
  column / prop / API / export to its real definition** — never from memory (the project's
  schema definition, such as its SQL schema file, migrations or ORM models, is ground truth for its columns).
- **The external systems / state machines (proactively — the questions `what-would-you-do-
  differently` would ask LATER):** what is the FULL set of events/states this can fire
  (e.g. Stripe `subscription.created/updated/deleted`, dispute `created/updated/closed`)?
  What's actually configured (subscribed events, scopes, API version) vs what the code
  assumes? Read the official docs — verify, don't believe.
- **Live data / reality:** if a claim about runtime behavior is load-bearing ("this path
  rarely fires," "feature X is rarely used," "the column is always set"), **check the live
  data / logs**, don't trust the claim.
- **Outside prior art: copying or rebuilding someone else's tool (MANDATORY when the task is "build our
  own X" after seeing X in a video, post, repo or product):** get THEIR real version or
  its full feature list FIRST. Open the link and check the price yourself: "gated" means it COSTS MONEY
  (a purchase, a paid tier, a paid trial). ANY free access step (a free signup, an email form, a free
  account that needs approval, a public repo) is NOT gated: it is the user's call, so put the facts in front of them (what it
  offers, that it is free, what it would take) instead of deciding for them. Then write a **parity table**:
  every feature theirs has, and whether ours has it, beats it, or names the gap. If you only have their
  feature list from a video or post (not their actual files), label each row `SEEN` or `INFERRED` per the
  labeling rule below. Never decide "build our own, it's small" without that table. **Why:**
  without it, a rebuild is weighed against a guess of the original instead of the original
  itself, and a guess tends to leave out features and overstate the cost of getting the real thing.
- **COVERAGE LIST FOR ANYTHING PROTECTIVE (MANDATORY for a mask, filter, blocker, guard, gate, or any
  feature whose job is to stop something leaking or happening):** before planning, write
  the table of (a) every CHANNEL the protected thing can travel by (the list below is EXAMPLES for screen
  privacy, not a complete list: start with the channel the feature itself guards, e.g. the clipboard or a
  screenshot, then add Claude's replies, the user's prompts, tool inputs, tool results, command output, file
  reads, other sessions, the status line) and (b) every DATA TYPE it must catch (keys, emails, phones,
  addresses, names, account/ID numbers, money, business figures). The plan covers every row or names the
  row it deliberately skips and why (tell the user about skipped rows), and step 7 runs one test per covered row.
  **Tests written from your own list cannot reveal what is missing from it**; the coverage table is what
  makes the list complete before the tests are written.
- **Prior art:** how were similar features/fixes done in this codebase before? **For any
  external-GATEKEEPER submission (a platform verification review, app-store review,
  KYC, API-access application, a contest or grant entry, **or any
  submission an outside party scores, approves, or rejects**, named in this list or not): prior art = the user's OWN portfolio's approvals/rejections at
  the same or same-class gatekeeper, across ALL their projects — read
  the full SOURCE records (not memory one-liners), extract EVERY transferable constraint,
  map the structural twin, and red-team the submission + every reviewer-visible surface
  (live site, privacy, terms, images) against the gatekeeper's rejection categories BEFORE
  submitting: check precedents first, draft second. The risk it guards: a submission drafted
  before reading past outcomes repeats a mistake the same gatekeeper has already rejected.**
- **PORTFOLIO-REACH SCAN (MANDATORY — write the answer down, "N/A" is a valid answer but silence is not):** before building, ask *"does this same defect / gap / feature class exist in the user's OTHER projects?"* Name the problem CLASS in one line (e.g. "a consent checkbox enforced only client-side", "a webhook with no signature check", "a form that never records what the user agreed to"), then scan every project in the portfolio for that class. **Report the answer to the user IN THE PLAN, before they have to ask.** If a twin is found, say so and let them decide scope — do NOT silently widen the build into another project, and do NOT silently narrow it to one project either. **This is a MANDATORY, WRITTEN step, even where a note loaded at session start already asks Claude to spot a twin before the user has to:** a note read at session start is easy to miss mid-fix, and a fix for one class of gap can ship in one project while a sibling project carries the same class. Per the enforcement ladder ([`upgrade-yourself/references/enforcement-ladder.md`](../upgrade-yourself/references/enforcement-ladder.md)), a check that must fire at a specific step lives in that step's checklist, which is why it is here and not another note.
- **The OPERATING CONTEXT (the class single-run thinking misses):** is this run ONCE or REPEATEDLY
  (a cron, a daily job, an action re-run often)? Does it act against a third-party platform with ToS /
  anti-bot / rate-limits / per-call cost? What STATE must persist across runs (cursor / dedup /
  idempotency key) so it doesn't repeat, duplicate, or lose its place? What's the account / safety /
  $ footprint at repetition or scale? These map to `what-would-you-do-differently` lenses 5-6 — surface
  them HERE so the plan designs them IN, not patches them in after ship.
- **THE USER'S WAITING TIME (MANDATORY when a test, job or script will run more than once):** treat the user's time as a real cost. Reuse or reset setup instead of rebuilding it, and poll for the condition you need instead of sleeping a fixed time. **Start small:** run one case before the full sweep. After the first run, report how long setup, the actual work and the scoring each took. If setup plus scoring is more than half the total, cut that overhead before the second run, rather than proposing fewer runs. Long runs are fine when the work itself is long. **Why:** overhead can dominate a run, and noting it without cutting it repeats the cost on every later run. A full sweep with no small trial first can take far longer to surface a problem that one case would have shown.
- Use the real tools (read, grep, web research for external APIs, DB queries). The output of
  this step is *understanding* — enough that the plan rests on facts, not guesses.
- **PROJECT GLOSSARY (adapted from Matt Pocock's grill-with-docs; github.com/mattpocock/skills, MIT; notice in skills/grill-me/LICENSE-mattpocock-skills):** if the
  project has a `GLOSSARY.md`, read it and use its words in the code, UI copy, emails and plan. One word
  for one meaning; never rotate synonyms for the same thing. When the work settles what a term means
  (or two terms turn out to differ, e.g. "pause" vs "skip"), add a line to `GLOSSARY.md`: the term, its
  one-line meaning, and words to avoid. No glossary yet and the change introduces user-facing terms?
  Offer to start one.
- **LABEL EVERY LOAD-BEARING FINDING `SEEN`, `INFERRED` or `UNKNOWN`:** `SEEN` = you read it in the code, data, log or
  official doc this session, with the file/line or URL. `INFERRED` = a reasoned guess the evidence
  points to but nothing states. `UNKNOWN` = you could not see it. Write the labels into the
  research notes. **The plan may not treat an `INFERRED` finding as fact:** either verify it (turn it
  into `SEEN`), design so a wrong guess fails safe, or name it to the user as an open assumption.
  Building on an unmarked guess is how confident-but-wrong plans happen.
- **Fan-out option (your call — usually NOT needed):** if the research surface is genuinely
  **large and parallelizable** — many independent subsystems / files / external systems to
  understand at once — you MAY launch a **dynamic `Workflow`** to fan the research across
  agents, then synthesize before planning. **Only when it's genuinely big.** For singular or
  small research that you or one subagent handles, do NOT fan out: an oversized fan-out spends
  far more tokens than a small job needs, so scope the fan-out to the work size. Research is the usual (often only)
  place this earns its keep; the same judgment applies if a *later* step ever has a genuinely
  large parallel surface — defer to your reason, default to no fan-out.

- **ALERT EMAILS TO THE USER: MINIMUM, AND THEIR PICK (MANDATORY when the change sends the user any email or
  notification):** before building, list every email the design could send, how often,
  and what the user does on each, then ASK them which they want (AskUserQuestion, with the expected emails
  per normal month). Never add a type on your own: no all-clear, FYI ("saved", "ran OK") or repeat
  reminder unless they picked it. Each type they pick is sent once per event, never repeated. **Why:**
  left to itself, a monitoring build tends to add all-clear notices, FYIs and repeat reminders, and
  every extra email teaches the reader to skip the critical one. A typical minimum is
  failure and recovery only: the point
  is that THE USER chooses the minimum, not that Claude decides it.

### 2. PLAN comprehensively — the normal, thorough way (do NOT skip this)
Enter Claude Code's **plan mode** (or write the plan and get the user's nod). From the research,
produce your **best, most detailed plan**: the **verifiable end-state** (what "done right"
looks like as a runnable/observable criterion + the edge/failure case), the full approach,
every step in order, the files touched, the edge cases, the safety pieces, the side
effects, AND the operating-context design (cross-run state for rotation / dedup / idempotency if it
runs repeatedly; safety / footprint mitigations if it acts against a platform). **This is the real
plan — be thorough; don't lean on step 3 to do your planning.**

### 3. Pressure-test the plan with `work-backwards` — a CHECK that PRODUCES AN ARTIFACT
**Invoke the `work-backwards` skill** against your finished plan: work backward from the
verifiable ending to "now"; if it catches a **gap / missing dependency / FATAL or resolve-first
blocker / step that wouldn't actually work**, **revise the plan (step 2)** and re-check. It
validates the plan; it does not replace the planning above.

**This step is DONE only when you have written a short, specific ARTIFACT in your output** —
three parts, no boilerplate:
1. **ENDING** — the one verifiable end-state (the acceptance test).
2. **BACKWARD CHAIN** — last step before done → … → now, naming the **boundary** (the last link,
   where the step back is already true) — the worst blocker hides right there, so look at it.
3. **BLOCKERS** — each FATAL / resolve-first blocker found, OR "none — and the boundary I
   checked + why it's clear" (a **bare "none" is banned**: it's how a hollow artifact hides a
   real gap).

This artifact is a **PRECONDITION for step 5 (Implement) — no artifact, no build.** Invoking the
skill, or "thinking about the risks while planning," is NOT this step. If you're about to write
"I pressure-tested it inline / informally," STOP — that phrase IS the skip (skipping it lets
through bugs like a save path that responds "success" before the write commits, so a failure after
the response loses data: an ordering bug a real backward pass catches).

### 4. Backup / clean revert point
If the project uses a backup convention (e.g. `backups/<name>-<date>/`), copy the source BEFORE
the first edit. Otherwise ensure the branch is clean enough that a revert is one `git reset`
away. **No backup/revert-point = no edit.**
**WHERE the backup goes matters as much as making it: never inside a web-served folder**
(a server's `public_html` / `wp-content` / `/var/www`, or a site's `public/` / `static/`). A copy
there is a public download, and "backup before editing" copies of config files often hold live
secrets. Server backups go to a folder outside the web root (mode 700) or back to local
`backups/`. The `webroot-backup-gate.js` hook blocks the unsafe shape; this line is the why.
**Capture the BEFORE proof here, before the first edit (prove it with a
before-and-after pair).** Record the current state on
the exact input step 7 will re-run: a bug reproduced (screenshot, command output, error text),
a page or screen without the new feature, or the baseline number for a non-visual change
(page load ms, query time, failing-test output). Save it in the session scratchpad as
`before-*`. Once the code changes, the before state is gone, so no before proof = no edit. Use
TEST accounts and data; never capture a screen showing a secret or a real customer's private
data. A pure refactor with no behavior change records the green test run as its before.

### 5. Implement — surgical, minimum, safety ALWAYS in
**No step-3 work-backwards artifact = no build** (mirrors step 4's "no backup = no edit"): do
not write the first line until the ending + backward chain + blocker list from step 3 exist.
- **Minimum code** that meets the verifiable ending; no abstractions nobody asked for.
- **Surgical** — every changed line traces to the ask; don't touch unrelated code (except
  lint warnings on files you're already in, and clear bugs you spot).
- **Safety/security are part of "the stated problem" even when unspoken** — input validation,
  auth/authorization checks, error handling on real failure paths, parameterized SQL, webhook
  signature checks, `await Promise.allSettled` on emails in `after()`, fail-CLOSED on
  safety-critical timeouts, structured error-carrying returns (never catch-and-default to
  None/[]/{}). Never "simplify these away."
- Follow the project's stated conventions (encoding, secret handling, backups).
- **Apply failure thinking evenly across the change.** Every external call and I/O path can
  fail in its own ways (timeouts, malformed responses, partial writes), and each deserves
  named handling, not one blanket catch. Before leaving step 5, list the change's external
  calls and I/O paths, and for each one that has only a bare catch, decide whether that is
  enough and say why.

### 6. `line-by-line-comprehensive-review` — the CORRECTNESS audit (mandatory)
**Invoke the skill.** Diff-scoped: trace every changed name back to its definition AND forward
to every consumer; check double-imports/logging, orphaned/unreachable code, naming-reference
mismatches, system-vocabulary drift, missed downstream consumers; run the syntax/type check
and **lint on every touched file** (fix warnings, even pre-existing ones on those files). No
"ready" without the audit table.

### 7. RUN IT — reading proves syntax, not behavior (mandatory for behavioral change)
**Execute the changed path on the real / edge input and OBSERVE the outcome** — don't stop at
`tsc` / read-through. Construct the failing/edge case, run it, assert on the *specific*
behavior. For a Next.js app: `npx tsc --noEmit` + `npx eslint`; `npx next build` for
routing/Suspense/dynamic-import changes; for user-facing/payment/auth, if the project has
preview deploys, ask the user before pushing a branch to get one, then test on that hosted **preview**
deploy (TEST account); otherwise run a local production build. For a live data system: run against a sandbox/read-only copy and **warn before any
live-env run that can fire an alert or mutate live state.** A green "it ran without error" is
not proof — prove the behavior you care about. **If the change is STATEFUL or runs REPEATEDLY (a
job, a cron, an action with a ledger/cursor), RUN IT TWICE** — confirm run 2 respects run 1's state
(skips done work, no duplicate side-effects). A single run is blind to the repeat/duplicate class. **If the changed path performs an IRREVERSIBLE / side-effecting action (submit / send / pay / post / write), "prove the behavior" means confirm the effect LANDED via an independent source — the platform's own record / API / DB — never the action's own success return or a done-looking screen (those are routine false positives); and if such an action's outcome is UNCERTAIN (timeout / hang / ambiguous response), verify whether it already took effect BEFORE retrying, or you double-apply (double-charge / double-submit / duplicate).** *(For example, a web-form submit click can return success and the page can navigate while the submission has NOT gone through; only the platform's own records show it. And when an outcome is uncertain, a blind retry can submit the same thing twice.)* (Full per-change-type guide in
`references/verify-by-change-type.md`.)
**Capture the AFTER proof the same way, on the same input as step 4's before** (same page, same
command, same measurement), saved as `after-*`, and compare the pair yourself. If the after does
not show the fix (bug still visible, number not better, feature not on screen), the change is
not done: go back to step 5 on your own, without waiting for the user to point it out.

### 8. `what-would-you-do-differently` — the DESIGN/hindsight audit (external systems / state machines / repeated-run / platform)
**Invoke the skill** when the change touches an external system (Stripe, Twilio, OAuth,
webhooks, third-party APIs) **or a state machine / multi-event lifecycle** — i.e. anything
where an entity moves through statuses driven by multiple events (a purchase
`pending→paid→shipped`, a subscription `active→canceling→canceled`, a dispute
`created→updated→closed`), even if purely internal — **OR when the change RUNS REPEATEDLY (a job /
cron / often-re-run action) or ACTS AGAINST A PLATFORM with ToS / anti-bot / rate-limits / cost.**
Knowing what you NOW know from having built it: lifecycle completeness (every event/state handled?),
assumption verification (did you VERIFY each event/field's meaning?), config drift (code-expected vs
actually-configured), real-world thought experiments (double-fire, out-of-order, null, retries),
**operational footprint (lens 5 — safe to run repeatedly / at scale, or does it ban / rate-limit /
cost?), repeated-run state (lens 6 — rotation / dedup / idempotency; run-it-twice), and upkeep
(lens 6b — anything someone must touch by hand again and again to keep it green is a design bug: fix it in this
change, never list it as a known limit).** Fix → document → or learn; never "noted, nothing to do." Upkeep findings may only be fixed.

**Output judged by eye: one quick review, no rounds.** For builds whose output is judged by eye
(design or media assets, and the code that produces them): steps 6, 8 and 8.5 shrink to ONE quick pass, no second round, no step 9 loop. Do the
quick pass yourself (the diff audit plus the test suite once), or at most ONE fresh-reviewer dispatch told to
report only critical and medium bugs in a short list. Fix what it finds, run the tests once, ship. The user's own
look at the result is the final review, because this output is judged by eye and adjusted afterward anyway.
Why: for output that is checked and adjusted by eye, repeated review rounds cost more than they catch.

### 8.5 FRESH-CONTEXT REVIEW: a reviewer that never saw the build (mandatory for behavioral change)
Steps 6 and 8 run in THIS conversation, so they share every blind spot of the Claude that wrote
the code (the same reason forge-skill cold-tests skills). After step 7 passes, dispatch the **`fresh-reviewer`**
agent (`~/.claude/agents/fresh-reviewer.md`, read-only, on the strongest available model; your own agent file, not in this repo). If that agent type is not listed in
this session (agents load at session start), dispatch a `general-purpose` agent with
`model: "opus"` and paste that file's body as its instructions. If you have no such file,
brief a `general-purpose` agent with only the four items below, tell it to review read-only
and report findings by severity, and tell the user the reviewer agent is not installed; do
not invent a longer reviewer brief. Give it ONLY: the repo path, the
exact diff command (e.g. `git -C <repo> diff <base>..HEAD` or the uncommitted diff), the step-3
ENDING in one paragraph, and the touched file list. **Never** the build conversation, your plan,
or your opinion of the code: a briefed reviewer is not a fresh one.
- **Then verify each finding yourself** against the code before acting: real -> fix it;
  not real -> one line why. The reviewer finds; you confirm (its approval never counts as
  the user's, and it never edits anything).
- Findings in code the change did NOT touch go to a follow-up list for the user, never into this
  change (chasing old code is what keeps a review loop from converging).
- Skip only for a trivial change with no behavior (say so in the completion gate).

### 9. Loop until airtight, with an 8-round cap
Fix findings, re-run 6–8.5, repeat until the review tables are clean AND the changed path runs
correctly on the real + edge input. **Never declare "done / ready / fixed" without having RUN
it** (a reading-only review can pass a wrong fix, e.g. adding `set +e` to quiet an ERR trap, which does not stop the trap).
**Round cap: at most 8 rounds.** A round = one review pass of 6–8.5 that found real issues,
followed by their fixes.
**What must be fixed:**
- **All criticals.**
- **Mediums that matter.** A medium matters if it can occur in ordinary use, or if it is rare but hard to reverse: one user's or tenant's data deleted or altered by another, money spent in error, a wrong message posted or sent, or private data exposed.
- **Any other medium may pass, but only in writing:** note what sets it off and why it passed. Show the user that list at the end of the step and save it with the project's notes; the user can overrule any entry.
- **Cheap fixes:** a medium that needs only a few lines is fixed regardless. Lows may pass; fix the easy ones.
- **No softened reviews:** never ask the reviewer to lower severities or to rate hand edits low. Check each finding against the code and triage it yourself afterward.
**How much to review and test (a general rule, not only for this skill):**
- Each change that touches behavior gets one full fresh review. Run another round only when that review finds something that must be fixed in code this change touched, and review only the new fix.
- A medium that needs a failure the logs show has never occurred, and that fails safe, goes on the written list above as a known limit instead of into another round. Check the logs before deciding. Silently losing work or data, or acting with its safety check skipped, is not failing safe, and the hard-to-reverse test above still holds.
- Comments, labels and similar fixes with no behavior get no review.
- Tests: during fixes, rerun just the failing test and its file. Run the whole suite once, right before pushing; skip that when only a test was corrected, or before a commit that is not being pushed yet.
**Stop as soon as a round finds nothing that must be fixed. At most 8 rounds.** After round 8's fixes, run the
reviews once more to confirm: nothing that must be fixed = done; still something = STOP fixing (no 9th round) and
bring the user a short list: what keeps coming back, whether it is new or old code, and whether the approach itself
is wrong. Then wait for their call. More rounds on a wrong approach only add commits. On rounds 2–8: re-review only
the NEW diff since the last round, never repeat a finding already fixed or rejected,
and when a finding repeats in a new spot, fix the whole class once.
**Switch method when a kind repeats:** when the same kind of issue turns up 2 rounds in
a row, adjust the method instead of waiting for a third. After every round, tally the findings BY KIND, not by example. The moment one kind shows up in a 2nd
round: (a) stop patching the reviewer's examples; (b) measure how often that shape really happens in real data (saved
calls, logs, rows) before fixing anything; (c) test EVERY real case of the kind at once and fix the whole kind against
that set; (d) tell the user in one line, and when it barely happens for real, say so and propose stopping the loop.
Enforced by the `review-round-gate.js` hook: from the 3rd review dispatch in a session, the dispatch prompt must
carry `CLASS-TALLY: <kind> = rounds 2,3; ...` (or `none`), plus `REAL-DATA: ...` when a kind spans 2+ rounds.
Why: patching one example per round lets the same kind come back round after round, and a kind that looks
common in review can be rare in real use. A one-minute check of the saved transcripts tells which.

### 10. Ship per project convention
Commit **at task close by DEFAULT**, and push after a one-line confirm (see "Closing housekeeping" in the Completion gate)
**and** whenever the user asks; this step governs *HOW*. **Where the push goes is the ship rule,
the same in every skill:** in a repo where a push to master (or main) is a production deploy,
branch first and push the branch; in a repo where a push deploys nothing, committing on master
and pushing it is fine. For a live app,
**preview-first** for user-facing/payment/auth (feature branch → preview URL → **hand the user the
link and STOP** → they test → **on the user's explicit "ship it" (that reply is the user's step),
fast-forward master; never before it**).
**Whether to ship is the user's call, not a step you complete for them** (see the HARD STOP in the
Completion gate's Closing housekeeping). Where the host deploys on push, `git push` is the deploy
trigger: **never** follow it with a manual production deploy from the host's CLI. **Verify the
deploy landed** (the host's deployment list) for risky prod changes: a push is not a
deploy. **Be explicit about EVERY downstream consumer / side effect** of a shared-config
change before shipping. Additive-only DB migrations; backup before destructive.
**MERGE DANGER line (adapted from Matt Pocock's /pr skill; github.com/mattpocock/skills, MIT; notice in skills/grill-me/LICENSE-mattpocock-skills):** before shipping,
write one line for the user: **one-way door** (hard or impossible to undo: dropped data, sent messages,
charged cards, a published URL) or **two-way door** (a revert undoes it), plus the **blast radius**
(what breaks and for whom if it is wrong, e.g. "two-way door, blast radius: the app's billing page").
A one-way door with a wide blast radius gets the user's explicit go before it ships.
**Hand the user the before/after pair with the ship report** (and with the preview link on a
preview-first change): screenshots or a short clip via `SendUserFile` (if `SendUserFile` is unavailable, state the
file paths instead), or a one-line
"before X, after Y" for numbers and test output, so the change can be checked by looking at it,
without reading the diff. On a build handed over to someone else, the pair also goes into the handoff notes.

### 11. (Ongoing) Capture the lesson
A real bug/miss becomes a durable note — a bug-pattern entry, a project-notes line, or a
regression check — so the same class can't recur silently.

## What NOT to do
- **Don't skip the comprehensive research (1) or the thorough plan (2), and don't let
  `work-backwards` (3) BE the plan** — it's a check on the plan, not a substitute for planning.
- **Don't substitute informal risk-thinking for step 3's written work-backwards artifact, and
  never relabel a skip as "informal / inline pressure-testing"** — that's the skip with a nicer
  name (it lets a data-losing ordering bug through; a real backward pass catches it instantly).
- **No "ready/done/fixed" without running the changed path** (step 7). Reading ≠ behavior.
- **No token-heavy multi-agent Workflow for a small diff** (its token cost dwarfs the job): the two
  reviews + running it is the right dose. Big fan-outs only for genuinely large surfaces.
- **Don't skip a review because the change "looks simple"** — the subtle ones look simple.
- **Don't simplify away** validation / auth / error-handling as "not asked for."

## References
- `references/verify-by-change-type.md` — what "run it + prove the behavior" means for a
  feature, a bug fix, a refactor, a data migration, an external-API/webhook change.

## Completion gate — you are NOT done until every step is validated (loop if not)
Before you say "complete / ready / done / shipped", VALIDATE that you actually took every step
— don't assume from memory of having "basically done it":
1. **Loaded fresh?** Confirm you loaded this skill via the `Skill` tool THIS turn (not from
   memory). If you can't honestly confirm it, you followed a stale version → reload it and
   re-do the run against the current file.
2. **Every step taken?** Walk all 13 steps (0–11 plus 8.5); for EACH, write one line of concrete evidence — the
   tool call, the output, what actually changed (esp. step 7 "RUN IT" — did you actually run
   it and observe the behavior, or just read it?). **A step with no real evidence = SKIPPED.**
   **For step 8.5, the evidence names the reviewer dispatch, its finding count, and your
   verdict on each; for step 9, the round count (8 max, stopping at the first round with nothing that must be fixed,
   or the stop-and-ask list) and the written list of mediums that passed.**
   **For steps 4, 7 and 10, the evidence names the before and after files (or the two numbers)
   and says the pair was handed to the user. "Tested, works" with no pair = step 7 SKIPPED.**
   **For step 3, the evidence must QUOTE the work-backwards artifact's blocker line (or its
   "none — boundary checked + why"), NOT a paraphrase: "pressure-tested inline / informally" is
   a relabeled SKIP — loop back and produce the artifact.** (If you tracked with `TaskCreate`,
   every task must read `completed`, none `pending`.)
3. **Closing housekeeping done?** The end-of-task routine this skill uses: commit this
   session's work, push it as the rules below allow, and keep docs and memory current. A rule
   loaded at session start does not reliably fire at a close much later in the session, so it
   lives HERE, at the moment work actually ends.
   Do ALL of these before declaring done:
   - **Commit BY DEFAULT, not only when asked; push at each close after confirming in one
     line.** At every close, ask a one-line yes/no before the push, even for a repo on the
     AUTO-PUSH list you keep (see below); the list marks where a push is safe, and the
     user's yes is what sends it.
     **Stage ONLY the files this task touched. NEVER `git add -A`**: it sweeps up other
     sessions' unrelated dirty files and risks committing a secret. Step 10 governs HOW. Skip
     only if genuinely nothing changed.
   - **>>> HARD STOP — never ship to real users on your own. <<<** The close-time push above covers
     work **nobody sees yet**. It does NOT authorize shipping. **THE TEST, applied every
     time: would a push to master (or main) reach real users or trigger a live deploy?**
     - **YES → STOP before master.** Commit on a branch, push the branch, hand the user the
       preview/deploy link, and **WAIT for an explicit "ship it."** Never fast-forward or push
       master before it; once they say it (that reply is the user's step), fast-forward master.
       They review and test their own work: whether to ship is their call to make, not a
       step for you to complete on their behalf.
     - **NO → push** at close (after the one-line confirm above), master
       (or main) included: nothing real users see changes.
     - **UNSURE → treat it as YES and ask.** Fail-CLOSED, same as every other safety gate in
       this skill. Guessing wrong here ships untested code to real users.
     - **Keep a written list of repos where a push is safe (verify, don't
       assume; a new repo is not on it):** ASK-FIRST where a master push IS an instant
       production deploy (a live production app or site). AUTO-PUSH FINE where a push deploys
       nothing (e.g. source-only repos).
     - **A "heads-up, I'm about to push to prod" does NOT satisfy this.** Telling is not asking:
       **stop and wait for their answer.**
     - **Other skills that push (`wrap-up`, the merge rules in `line-by-line-comprehensive-review`)
       follow this same rule.**
   - **Update docs** — any CLAUDE.md / project doc / HANDOFF.md that no longer reflects
     reality. Fix it now, not later.
   - **Memory** — write durable facts (decisions, status changes, new constraints) to the
     right layer.
4. **Loop if not.** If ANY step was skipped or its evidence is hand-wavy, it is **NOT
   complete** — go back, do the missing step(s), and **re-run this gate.** Repeat until every
   step has real evidence. Only when (1), (2) and (3) all hold do you declare complete.
