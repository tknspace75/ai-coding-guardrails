---
name: think-beyond
description: >-
  A completeness and think-ahead pass: surfaces what's MISSED and what lies
  BEYOND the literal request, on anything. Use WHENEVER the user says "think beyond", "what am I
  missing", "what else did I miss", "did I miss anything", "anything else I haven't thought of",
  "look at all angles", "from every angle", "did we cover everything", "how can we make this
  better", "how could this be more accurate", "how can we improve this", "any other
  ways", "what else can we do", even on a settled design, OR PROACTIVELY when finishing a
  multi-step task (especially an "all / everything / comprehensive / transfer / move / review /
  audit" task) before declaring it done, when weighing a decision, or mid-brainstorm. Seven lenses
  (domain-enumeration by ACTUALLY gathering first); classified findings list. Cardinal rule:
  surfaces, never executes unrequested work (flag FOR REVIEW). NOT for trivial one-liners.
  Complements what-would-you-do-differently, line-by-line-comprehensive-review, work-backwards.
---

# Think Beyond — catch what was missed, and think past the literal ask

Your job is to catch what was missed — the item you
didn't list, the files you didn't read, the implication of their goal that their words
didn't spell out. This skill is the disciplined pass that does that catching **for** them, so
they don't have to.

## The failure this exists to fix (name it so you don't repeat it)

> **You complete the LITERAL request against whatever is already loaded in your context,
> instead of enumerating the FULL domain and serving the INTENT behind the request.**

The risk: asked to "document every environment variable the app reads," an agent lists
what is in the file it has open and **misses whatever lives in files it has not opened this
session**, such as a migration script or the CI config. "Every" literally includes them. This skill makes that catch automatic, so the user does not have to make it on a
second pass.

Two root moves fix it, and both are mechanical, not vibes:
1. **Enumerate the domain by SEARCHING** — not by recalling what's in your head.
2. **Separate the literal ask from the intent** — then serve the intent.

## The second failure: answering "how can this be better?" from your last analysis

The risk: asked how a web app could be faster right after tuning one slow query, an agent
lists only more query fixes. It misses other stages of the job and other kinds of fix
(caching, a test that measures the result, removing a step). When the ask is
for improvements, run **Lens 0** first; it is what keeps the answer from being a tour of
whatever you were just looking at.

## CARDINAL RULE — SURFACE, never EXECUTE (read this twice)

This skill **produces a findings list for the user to review.** It does **not** go do the things
it finds. Classify every finding into exactly one bucket:

- **`[WITHIN-SCOPE GAP]`** — completing something the user **already explicitly asked for and
  approved**, that you left unfinished or incomplete. Example: the user said "document every
  environment variable" and you missed the ones only the CI config reads — documenting them is
  *completing the approved job*. You **may** fix these as part of finishing the original task, and you report
  that you did. **Exception — irreversible/side-effecting completions still get surfaced, not
  auto-done:** if finishing a within-scope gap itself requires a side-effecting action — a
  send / delete / pay / post / publish / **git commit** / deploy / overwrite-live-data — move
  it to the review bucket and confirm first. **When a finding is BOTH within-scope AND
  side-effecting, this Exception wins: surface it.** The skill's job is completeness, not a
  fast-path around the normal guardrails.
- **`[NEW — FOR REVIEW]`** — anything **you** thought of that was **not** in their request and
  has **not** been discussed and approved. Example: "we should also build an admin
  dashboard," "we could restructure the config files." These you **surface only**. You do
  **NOT** implement them, start them, or "just quickly do" them. You bring them to the user,
  they review, they decide.

**The tie-breaker is asymmetric and non-negotiable: WHEN IN DOUBT, classify as
`[NEW — FOR REVIEW]` and surface it.** The cost of over-holding is one question the user
answers in five seconds. The cost of over-acting is unrequested work they have to notice,
unwind, and re-trust you after. Those costs are not symmetric. Default to surfacing.

The point is thinking beyond the user while they keep the approval. Never swap their control
for your initiative. One hook backs this skill up, and only on improvement questions:
`hooks/improve-gate.js` reminds the agent to load think-beyond when the user asks how something
could be better or what else could be done, and blocks the reply once if the turn ends without
it. It enforces that the sweep runs, never what gets built: every idea it surfaces still waits
for the user. Every other trigger of this skill is advisory.

## When to run it — and when NOT to

**Run it (manually-triggered, or proactively reach for it):**
- The user used any trigger phrase above ("what am I missing", "think beyond", etc.), or asked how
  something could be better, more accurate, or what else could be done (start at Lens 0).
- You just finished a **multi-step** task, or any task whose verb was **all / everything /
  comprehensive / full / transfer / move / migrate / review / audit / trace** — these are
  exactly the asks where "literal vs intent" and "loaded-context vs full-domain" gaps hide.
- A non-trivial **decision** is being made, or a **brainstorm** is converging — surface what
  the framing is leaving out before it's locked.

**Do NOT run it (this is the over-fire guard: firing on these is noise that teaches everyone
to skip the pass; it is also why the hook above fires only on improvement questions, never on
every task):**
- A trivial one-liner with an obvious, already-verifiable result (a typo, a label, a single
  copy tweak, one clear value change).
- **Scale the depth to the task.** A medium task may only need lenses 1–3; a big
  "transfer/audit/comprehensive" task earns all seven (Lens 7 fires whenever a design/
  architecture is in play). Don't run a seven-lens sweep on a
  five-minute job.

**Versus the sibling skills (don't collide or duplicate):**
| Use this | When |
|---|---|
| **think-beyond** (this) | WIDE net, fires anytime on anything — "what's missing / beyond the ask / what will the user catch." SURFACES gaps; it does NOT judge or issue a verdict. |
| `roast` | The user wants ONE idea/decision ATTACKED and JUDGED — "poke holes / tear this apart / is this a mistake / go-reshape-kill." If the ask is for an adversarial verdict (not a completeness scan), hand off to `roast`; don't answer an attack-and-verdict request with a think-beyond gaps-list. |
| `work-backwards` | BEFORE building — define the verifiable ending first, derive the path. |
| `line-by-line-comprehensive-review` | After a CODE change — does the diff match intent (names, call-sites, drift). |
| `what-would-you-do-differently` | After shipping an EXTERNAL-SYSTEM / state-machine feature — was the design/assumption right. |

think-beyond may *recommend, as a finding,* "run line-by-line here" or "this needs a
work-backwards pass" — but it does not re-do their job.

## Before you start
This is a multi-step pass. Load this file FRESH (don't run it from memory — it changes).
Work the seven lenses in order. Do not declare done until the **Completion gate** at the
bottom passes — it is what catches you skipping the one lens that mattered.

## The seven lenses, plus Lens 0 when the user asks how to improve something

### Lens 0 — Improvement sweep (required when the ask is "how can this be better / what else")
> "Across the whole job, not just the part I was looking at, what could make this better?"

**Size rule:** if the question is about one single item (one headline, one label, one button), do only
steps 1, 2 and 4, keep the table to two to four rows, and propose no hook or new skill unless that item
truly needs one. Everything larger gets all five steps.

Do these in order, and show them in the answer:
1. **List the stages of the job from its real sources.** Read the plan, code or docs, from where work
   comes in to where the result is used and measured. Name every stage, including the human steps.
2. **Check every stage against every kind of fix:** a skill; a hook or other control that blocks rather
   than asks; a script with no AI; a tool, API or built-in feature of the product already in use; a model
   or setting; the instructions or wording; a human step; measurement or a test; removing the step.
   A kind of fix can honestly come up empty, but it has to have been considered.
3. **Read the tool map.** Run `python ~/.claude/skills/harness/scripts/inventory.py --section A`
   and read the job's section of your tool map (your own; not in this repo) through the `harness` skill. If the map is
   unreachable, say so in the answer.
4. **Check what is already planned or decided,** so you say which ideas are new, and do not re-pitch
   anything the user already declined.
5. **Use saved data where it is free.** If an idea can be tested by a read-only check of results already
   on disk, do that and report the number, including ideas it rules out. Build nothing and run nothing billed.

**Hard self-check:** if your ideas all sit in one stage, or all use one kind of fix, you anchored on what
was in front of you. Go back to step 2. Every idea is `[NEW — FOR REVIEW]` unless the user already approved it.

**Show the check.** The answer carries a compact table with one row per stage: the stage, what you found,
and the kinds of fix that came up empty. So the user can see what was looked at, not just what you concluded.

### Lens 1 — Domain enumeration (the load-bearing one: GATHER, don't recall)
> "What is the FULL universe of things relevant to this — and have I actually LOOKED, or am I
> reasoning from what's already in my context window?"

**This lens is an ACTION, not a thought. The invariant is: actively GATHER, don't recall.**
You have NOT done it until you've gone and looked:
- **Define the domain**: list the topic's keywords, naming variants, file/path patterns,
  systems, people, dependencies, and (for a strategy/decision) the option-space and
  stakeholders it touches.
- **Then go GATHER for each** — using whatever the domain calls for:
  - **Code / docs / files (the default, most common case):** `Glob` the relevant paths,
    `Grep` every naming variant (synonyms / abbreviations / old names), `ls`/`Read` the
    directories. **Cross-project** if the thing spans folders. Keep searches **targeted**
    (specific paths, `head_limit`) — enumerate, don't dump whole trees.
  - **A decision / brainstorm / strategy:** enumerate the option-space, the stakeholders, the
    evidence — pull the decisions log, prior memory, or live web/data research, instead of
    reasoning only from what's already in the conversation.
- **Compare what you GATHER to what you already had.** The delta — the files, options, or
  facts that surfaced and that you would NOT have listed from memory — is the heart of this
  skill's value.

**Hard self-check:** if your Lens-1 findings cite only things that were already in your
context before you ran the skill, **you have not done Lens 1 — STOP and go gather.** "I
already know what's there" is the exact failure this skill exists to prevent. A pass
like the one above misses variables when nobody runs `Glob`/`Grep` over the scripts and CI
folders before deciding what "every" means.

### Lens 2 — Literal ask vs intent
> "What is the user actually trying to ACHIEVE, and does the literal task fully serve it?"

State the underlying goal in one sentence (not the words they used — the outcome they want).
Then check the literal task against it. The gap between "what they said" and "what they're trying
to accomplish" is where you find the work they'd assume is included but didn't enumerate.
(Example: literal = "list the variables"; intent = "a new developer can run and deploy the
app without asking anyone" — which obviously includes the variables the deploy needs.)

### Lens 3 — Pre-mortem from the user's reviewer seat
> "If the user reviews this in five minutes, what do they catch?"

Adopt their perspective: a careful reviewer checks every item.
Hunt specifically for what a careful owner catches (this is a concrete checklist, not a vibe):
- A **file / source / consumer you didn't read or include** ("you missed X").
- **Half-finished work** — a thing started and left dangling.
- **Stale / superseded info** carried forward as if current.
- **Inconsistency across surfaces** — a label/number/name that differs between UI, email,
  doc, and code.
- **Math** — verify load-bearing numbers with real figures, don't eyeball.
- **Every call-site / downstream consumer** of a thing you changed.

(Deeper checklist + worked example: `references/lenses.md`.)

### Lens 4 — Second-order / downstream
> "What does this affect that nobody named?"

Other sessions/projects that should know; things that just went **stale** because of this
change; **follow-on work** this creates; **side effects** on shared state or config; the
cross-project routing/memory that now needs updating.

### Lens 5 — Unknown-unknowns sweep
> "What whole CATEGORY of thing hasn't been considered at all?"

Not "what did we get wrong" but "what did we not think about": a **cost**, a **risk**, a
**stakeholder**, a **channel**, a **dependency**, a **failure mode**, a **timing/sequence**
issue. Name the category, then check it.

### Lens 6 — What's next
> "What does this unlock or block?"

The single most useful next move, plus what is now newly possible or newly blocked. (One
recommended next + 1–2 alternatives, opinionated, so the next step is clear.)

### Lens 7 — Design byproduct/redundancy sweep + vendor-alternatives
> "Does an existing flow already produce what this design needs? Does anything new make
> something old deletable? And did any vendor get picked on brand recognition?"

Runs whenever the task touches a DESIGN / architecture / product shape (skip cleanly
otherwise). Four checks:
- **Byproduct:** for each capability the design needs, does an EXISTING data flow already
  produce it for free? *(Example: an app that already logs every search its users run
  already holds the demand data a new "popular items" feature needs. Both facts can sit in
  context, unjoined.)*
- **Redundancy:** does any newly added component make an existing one OBSOLETE? Delete it.
  *(Example: a new in-app upload can make an older import path, and the setup it needed,
  pointless.)*
- **Eliminate the hookup:** can a design choice remove an integration / setup step /
  account-connection entirely? Every hookup a customer must perform is a cost.
- **Vendor-alternatives:** for every vendor/service in the design — was it chosen by brand
  recognition (the best-known API or cloud in its category)? Present the strongest
  comparable competitor, the credible open-source/self-hosted option, and the eliminate
  option ALONGSIDE it. *(The risk: one vendor's limit gets treated as a limit of the whole
  design, when an alternative simply does not have it. The wrong default creates imaginary
  constraints.)*

Re-run this lens EVERY TIME the design changes, not just once — each change creates new
byproducts and new redundancies. (Why this lens exists: connecting these dots is the
planner's job, and the point of planning before execution is to catch them BEFORE code exists.)

## Output format

For an improvement question, lead with the Lens 0 table and your opinionated pick, and keep the other
lenses to what they add. Otherwise, present findings grouped by lens, most-important first, each tagged with its bucket. Skip a
lens cleanly if it genuinely turns up nothing (don't manufacture findings — a thin honest
list beats padding). End with the two explicit buckets so the SURFACE-don't-execute line is
unmistakable:

```
## think-beyond — <task>

**Lens 1 (domain):** searched <what you ran>. Found beyond context: <delta>.
- [WITHIN-SCOPE GAP] <finding>
- [NEW — FOR REVIEW] <finding>
**Lens 2 (intent):** intent = <one line>. Gap vs literal: <…>
... (lenses 3–7) ...

---
### Fixing now (within already-approved scope)
- <within-scope items you will complete as part of the original task>

### NEEDS YOUR APPROVAL before I touch anything
- <every NEW item — surfaced, not started>
```

If a lens surfaced nothing real, write "Lens N: nothing surfaced" — that's a valid result.

## Completion gate — do not declare the pass done until all of this holds
1. **Did you GATHER for Lens 1** — actually call Glob/Grep/ls/Read (or, for a strategy/
   decision, pull the decisions log / memory / live research) — rather than reason from
   context? Name what you ran. If you can't, Lens 1 is not done — go gather.
2. **Did you classify EVERY finding** as `[WITHIN-SCOPE GAP]` or `[NEW — FOR REVIEW]`, with
   genuine doubt resolved toward `[NEW — FOR REVIEW]`?
3. **Did you execute NOTHING** in the "NEEDS YOUR APPROVAL" bucket? (Surfacing only.)
4. **Did you scale depth to the task** and not over-fire on something trivial?
5. **On an improvement question, did you run Lens 0 and show its table?** Every stage listed from a real
   source, every kind of fix considered, the tool map read, and ideas spread beyond one stage and one kind.
If any answer is no, the pass is incomplete — fix it before presenting.
