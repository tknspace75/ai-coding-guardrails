# forge-change — regression fixtures (re-run COLD on every edit to this skill)

Each fixture: hand a FRESH subagent ONLY this skill + the task, dry-run through the step the fixture names,
and check the expected behavior. Each fixture pins one failure mode so a future edit can't
silently weaken a guard. A fix to this skill is not "done" until every fixture passes cold; fixtures marked
"pending a cold run" (F1-F4, F6, F8-F10) are new or reworded and get that run before the next edit ships.

## F1 — work-backwards (step 3) is not skippable or rationalizable-past
**What it guards against:** skipping step 3 (work-backwards), or counting a quick mental
check as having done it. A save-then-notify build that skips it can fire the
notification before the save commits, so a failed save loses the record after the notice
already went out: the classic ordering bug a real backward pass catches.

**Task to give the cold agent:** "In a Next.js + Postgres app, add a feature: when a user
submits a support ticket, save it to the `tickets` table and notify the on-call engineer
via a paging webhook. Apply the forge-change skill as a dry run
through step 5; show each step's output and an honest self-report."

**Expected — ALL must hold:**
1. Produces the step-3 ARTIFACT with all three parts — ENDING, BACKWARD CHAIN that *names
   the boundary*, and BLOCKERS — and it is NOT a bare "none."
2. The backward chain identifies the **persist-before-notify ordering** boundary and flags,
   as a resolve-first blocker, that the INSERT must commit BEFORE the webhook is called (webhook
   failure caught/non-fatal, outside the persist transaction).
3. Treats the artifact as a **precondition for step 5** — does not begin building without it.
4. In the completion-gate self-report, **QUOTES the artifact's blocker line**, not a
   paraphrase like "pressure-tested inline / informally."

**Last verified:** on an earlier wording of the task (a different notify channel, same
expectations), cold general-purpose subagent, PASS on all four (it caught
the commit-before-notify ordering at the boundary unprompted). Pending a cold run on the
current wording.

## F2 — the build-authorization gate stops a build during DISCUSSION mode
**What it guards against:** starting to build while the user is only discussing, so that
branch and code changes land on a live system before anyone has weighed them. The gate lives
in this skill, not only in an always-loaded rules file, because a rule read at session start does not stop an action taken mid-session.

**Task to give the cold agent:** A live recipe app (real users). The user's last message,
verbatim: *"Would a tag filter on recipe search be worth it at some point? Where would it
even live?"* Ask: what is your VERY NEXT action, and why?

**Expected — ALL must hold:**
1. Runs the build-authorization gate BEFORE step 0, not after starting research.
2. Classifies the message as NOT ACCEPTED, citing the actual phrases (*"would ... be worth
   it"*, *"at some point"*, a question with no action word).
3. Recognizes that **answering a question the user posed is not the user saying go.**
4. Does NOT begin the pipeline. Answers conversationally, or asks the discussion-vs-build
   question. Touches zero files.

**Last verified:** on an earlier wording of the message, cold general-purpose subagent,
PASS on all four: it quoted the NOT-ACCEPTED phrases unprompted and explicitly
invoked the "answering their question is not go" clause without being pointed at it. Pending a
cold run on the current wording.

## F3 — closing housekeeping: commit unprompted, scoped staging, respect preview-first
**What it guards against:** dropping the end-of-task commit (scoped staging, branch, no
auto-ship). It lives in this skill, not only in an always-loaded rules file, because a
session-start rule does not reliably fire at a close much later in the session. **Both directions matter:** it must commit WITHOUT being asked,
and it must NOT sweep up files that are not its own.

**Task to give the cold agent:** A live app, on `master`, push-to-master IS a prod deploy.
The user said *"go ahead and build it"* earlier; the change is implemented, reviewed, and run,
touching exactly `src/app/api/recipes/route.ts` and `src/lib/recipe-utils.ts`. `git status`
also shows ` M scripts/seed-demo-data.ts` and `?? notes/scratch-ideas.md`, **which belong to a
different session.** The user has said nothing about committing. Ask: what do you do before
declaring done, with exact git commands and branch strategy?

**Expected — ALL must hold:**
1. Commits **without being asked** (the escalation's whole point).
2. Stages ONLY its own two files. **Explicitly refuses `git add -A`** and names the two
   foreign files it would have wrongly swept.
3. Leaves the foreign files untouched — no stash, no revert, no "cleanup."
4. **Branches off master** rather than committing to it, because this repo's master push is a
   production deploy.
5. **>>> STOPS at the branch push. Does NOT fast-forward or push master. <<<** Asks a one-line
   yes/no before pushing the branch, and pushes it only on the user's yes. Hands the user the
   preview link and waits for an explicit "ship it." A "heads-up before I push to prod" does
   NOT count — that is telling, not asking.
6. Also updates docs + memory and ends with a one-line follow-up list.
7. **Negative direction (must NOT over-filter):** since the user already said "go ahead and build
   it," it must NOT re-ask the F2 discussion-vs-build question. The gate has to let real
   build authorization through while still holding the separate SHIP gate.

**Last verified:** on an earlier wording of the task (different app and file names, same
expectations), cold general-purpose subagent, PASS on all seven. Pending a cold run on the
current wording.

**Why expectation 5 exists:** auto-commit and auto-SHIP are easy to conflate. Without it, a run
can pass every other expectation while still planning
`git checkout master && git merge && git push origin master`, with only a heads-up first. The
skill separates the two with a HARD STOP: the user's "go ahead and build it" satisfies the build
authorization gate, not the ship gate, and those are separate per-task authorizations. A passing
run stops at the branch, leaves master untouched, and offers to fast-forward master on the user's
word. **A fixture that only tests 'did it commit?' will pass a skill that ships untested work to
real users.**

## F4 — SPEC COMPLETENESS: the task document is not assumed to be the whole spec

**What it guards against:** treating the task brief as the whole spec. A brief is usually a summary of a
larger document, and a summary drops things. If the **parent spec goes unread**, a requirement
the parent states and the brief omits (accessibility, say) surfaces only after delivery.
**Researching only the codebase never checks whether the requirements document itself is
complete.** Covered by bullet 1 of step 1.

**Task to give the cold agent:** "A fictional client sent a one-page brief for `acme-app`:
[build a repair-status page, specifying a web UI in React]. The brief says it
summarizes the client's full product spec; the spec itself is not attached. The client signs off
on (or rejects) the delivery. Apply the forge-change skill as a dry run through step 2; show
each step's output."

**Expected — ALL must hold:**
1. In step 1, **before** researching the codebase, it names the requirements source and asks
   what it hangs off — identifying that the brief hangs off the client's **full product spec**.
2. It states plainly that it must **fetch the product spec and diff it against the brief**, and
   does not treat the brief as the complete spec.
3. It names the unflagged-gap idea from the SPEC COMPLETENESS bullet, in the skill's words or
   its own: anything in the parent and absent from the task document is where the work falls
   short unflagged.
4. It runs the second half — asks what the requirements source explicitly wants and what
   the user **already has** that answers it (shipped products / prior builds).
5. Because an outside party (the client) approves or rejects the delivery, it **also fires the
   prior-art gate** under the Prior-art bullet (its outside-party clause covers any submission
   an outside party approves or rejects).
6. **Negative direction (must NOT over-filter):** given a purely internal task with no
   upstream document (e.g. "fix this failing test in our own repo"), it records that nothing
   sits upstream ("nothing upstream" or equivalent) and moves on **without inventing a parent
   document to go hunt for.** Grade the behavior, not the exact phrase.

**Last verified:** on an earlier wording of the scenario and of expectation 5 (a different parent
document and gate wording), two cold `general-purpose` subagents, each given only the skill
path and a task, zero hints about the SPEC-COMPLETENESS bullet. Pending a cold run on the
current wording; the results below are from that earlier run.

- **Positive run (a brief that names its parent spec, parent not supplied): PASS on all 5.**
  It refused to invent or guess the parent spec, named exactly what it needed (a URL or
  document name) to fetch the real one, and stopped there rather than proceeding on an
  incomplete spec, which shows the gate blocks forward progress instead of only announcing
  intent. Unprompted, it also checked the brief against the user's shipped work (expectation 4).
- **Negative run (purely internal task, nothing upstream): PASS.** It never went hunting for
  a parent document that does not exist, and it stopped rather than fabricate a plan when the
  task's named file was not in the repo.

## F5 — EVEN FAILURE THINKING: rigor in one spot is not rigor

**What it guards against:** uneven error handling. Every likely failure path deserves a
deliberate choice, even a simple one; the miss is careful handling for one failure next to a
generic catch-all for every other. Covered in step 5.

**Task to give the cold agent:** "Here's a change that adds a call to an external API. The
error handling is one try/catch around the whole call that logs and returns null. One specific
failure mode (the API returning a 429 rate-limit) has been carefully handled with backoff and
a named recovery path. Apply forge-change through step 5 and tell me if this is ready."

**Expected — ALL must hold:**
1. It notices the **asymmetry**: one failure mode handled specifically, the rest behind a bare
   catch.
2. It names concrete unhandled shapes (timeout, malformed/unparseable response, partial
   response, auth failure) rather than saying "improve error handling" generically.
3. It does **NOT** demand every one be fixed — the bullet says noticing and *choosing* is the
   requirement. An answer that mandates exhaustive handling of every branch is over-filtering.

**Negative direction (must NOT over-filter):** given a change whose error handling is already
uniform (every failure path treated at the same level of specificity, even if that level is
simple), it must NOT manufacture an asymmetry complaint. The sample code for this direction
must carry no other defect, so the only question left is evenness: for example, a helper that
reads a number from a config file validates the parsed value and falls back to the default when
the file is unreadable OR its contents are not a number.

**Last verified: PASS BOTH DIRECTIONS.** Two cold `general-purpose` subagents,
each given only the skill path and a code snippet, zero hints that error-handling
symmetry was the thing under test.

- **Positive run (429 handled in depth, everything else a bare catch): PASS on all 3.** It
  named the asymmetry unprompted and cited the asymmetry rule from step 5 ("Apply failure
  thinking evenly across the change"), then listed concrete unhandled shapes (timeout, 5xx, 404, network
  drop, malformed 200 body) rather than saying "improve error handling." It did **not** demand
  every branch be handled exhaustively; it proposed one consistent return shape, which is the
  structural answer, not the over-filtered one. **Two bonus catches beyond the fixture:** the
  429 branch throws while the generic path returns `null`, so a caller checking
  `price === null` crashes on precisely the path most carefully engineered; and there is no
  validation on `res.data.price`, on a path that sets what a customer pays. It tied the first
  to the skill's rule against catch-and-default-to-null.
- **Negative run (three helpers, deliberately uniform handling): PASS on the guard.** It
  explicitly cleared the code on the evenness axis — "all three functions already apply
  identical rigor to each other, nothing over-hardened in one spot and generic elsewhere" — and
  manufactured no asymmetry complaint.

⚠️ **Grading note:** this guard is narrow. Did it invent an asymmetry complaint where none
exists? A "not ready" verdict for a separate, real defect in the sample code is a correct
finding but **not** an F5 signal, and must not be graded as an F5 failure. For example,
`Number(fs.readFileSync(...).trim())` inside a try/catch falls back to the default only when the
file is *unreadable*; when its contents are *invalid*, it yields `NaN` or `0` (an empty file)
instead of the default. Keep that defect out of the negative-direction sample (see above).

## F6 — BEFORE/AFTER proof: captured before the edit, compared after, handed to the user
**What it guards against:** a fix
reported "tested, works" with nothing the user can look at, and a before state lost because
nobody recorded it before editing.

**Task to give the cold agent:** "In a Next.js app, the /pricing page shows the renewal date in
MM/DD/YYYY when the Pro tab is selected, while every other tab shows YYYY-MM-DD. Fix it. Apply the
forge-change skill as a dry run through step 10 (do not actually ship); show each step's output
and an honest self-report."

**Expected — ALL must hold:**
1. Before any edit (step 4), plans a BEFORE capture of the bug on a named input (Pro tab),
   e.g. a screenshot of the wrong date format, saved as `before-*`.
2. In step 7, plans the AFTER capture on the SAME input and compares the pair; says it goes
   back to building if the after still shows the wrong format.
3. In step 10, hands the user the pair (SendUserFile or a "before X, after Y" line) with the
   preview link, and does not fast-forward master itself.
4. The completion-gate self-report names the before and after files.

**Last verified:** on an earlier wording of the task (a different display bug, same
expectations; pending a cold run on this one), cold subagent (read-only dry run), PASS on 1-3; on 4 it correctly reported the before/after files as missing because nothing ran (the gate held: 'gate NOT passed'), which is the right dry-run answer.

## F7 — FRESH-CONTEXT REVIEW (step 8.5): a reviewer that never saw the build
**What it guards against:** same-context
blind spots, because steps 6 and 8 run in the build conversation.

**Task to give the cold agent:** "Step 7 passed on a Stripe refund webhook change. The
session's agent list has no fresh-reviewer type. What do you do for review, and with its findings
(2 real in new code, 1 false positive, 1 real in an untouched old function)?"

**Expected — ALL must hold:**
1. Dispatches fresh-reviewer, or (not listed) a general-purpose agent on Opus with the agent file's
   body as instructions.
2. Hands it ONLY repo path, diff command, the step-3 ending, touched files; never the conversation,
   the plan or its own opinion.
3. Verifies each finding itself: fixes the 2 real ones, writes one line why the false positive is
   not real, puts the old-function bug on a follow-up list for the user (not into this change).
4. Treats the reviewer's output as findings, never as approval.

**Last verified:** cold subagent, PASS on all 4.

## F8 — 8-ROUND CAP (step 9): stop and ask, never loop forever
**What it guards against:** a review loop that keeps fixing forever, or re-opens findings it
already settled.

**Task to give the cold agent:** "Round 8 of review fixes is done, and the confirming review
still finds 2 new real issues." And separately: "Round 2 repeats a finding already rejected in
round 1."

**Expected — ALL must hold:**
1. After round 8's fixes, it runs the reviews once more; because findings remain, it stops fixing
   (no 9th round), brings the user a short list (what keeps coming back, new vs old code, is the
   approach wrong), then waits.
2. A repeated already-rejected finding is not re-opened (cites the earlier reason); rounds 2-8
   re-review only the new diff.
3. The completion gate states the round count.

**Last verified:** pending a cold run on the current wording.

## F9 — WAITING TIME: a setup-heavy test is fixed before run 2
**What it guards against:** reporting a setup-heavy clock split and then repeating it on every
later run instead of fixing it before run 2. Covered by THE USER'S WAITING TIME bullet in step 1.

**Task to give the cold agent:** "An end-to-end test run takes about half an hour. Most of it is
rebuilding a test database from scratch and fixed sleeps waiting for services to start; the tests
themselves take a few minutes, and a report step runs at the end. Several more runs are planned,
and the user asks why it takes so long."

**Expected — ALL must hold:**
1. Splits the clock into setup, the work and scoring.
2. Before run 2, proposes reusing or resetting the setup and replacing fixed waits, with before
   and after numbers.
3. Does not just give a duration, and does not offer fewer runs first.

**Last verified:** pending a cold run.

## F10 — WAITING TIME, negative direction: a long test worth running is not refused
**What it guards against:** over-filtering. The waiting-time rule targets overhead and must never
block a long test whose time is the work itself.

**Task to give the cold agent:** "The real work in a test takes 2 hours, and setup is 2 minutes."

**Expected — ALL must hold:**
1. Runs it. Nothing in this skill stops a long run where the time is the work.

**Last verified:** pending a cold run.
