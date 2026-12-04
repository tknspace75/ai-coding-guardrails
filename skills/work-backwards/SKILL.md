---
name: work-backwards
description: >-
  A universal method for approaching ANY substantial task — BEFORE writing
  or changing code, making a plan, building a feature, fixing a bug, or taking an
  action with side effects, DON'T start forward from "how do I do it." Start from
  the ENDING: define what "done right" looks like as a concrete, VERIFIABLE
  end-state, then derive the path by working backwards from that ending to where
  we are now, surfacing the blockers each backward step exposes — and only then
  execute forward. Use this WHENEVER the user says "work backwards," "start from the
  end," "what's the end result / what do we actually need," "before we build/code/
  change/plan X," or whenever you're about to start implementing something
  non-trivial — even if they don't name the method. It is a build method: NOT for
  deciding whether to pursue a project at all (use roast).
  NOT needed for a trivial one-line edit with an obvious, already-verifiable goal.
---

# Work Backwards — define the verifiable ENDING first, then derive the path back to now

Working **forward** ("let me start coding / let me draft a plan") is how you build the
wrong thing: you don't yet know what "done" *verifiably* means, so scope drifts,
the real goal gets missed, and blockers ambush you mid-build. Working **backward**
forces you to name a concrete, testable end-state FIRST — which becomes your
acceptance test — and deriving the path in reverse surfaces the dependencies and
unknowns you'd otherwise discover too late. In short: define the result, then plan
backwards from it.

## When this fires (and when it doesn't)
**Fires:** before any non-trivial build/change/plan/action — a code change, a feature,
a bug fix, a refactor, a multi-step task, a script, an action with side effects.
**Doesn't fire:** a trivial one-liner whose "done" is already obvious and verifiable
(a typo, a label change), or a project *go-no-go* decision (a business call, not a
build method).

## The method (4 steps — define the end, derive backward, pressure-test, then go forward)

### 1. Define the ENDING — concrete and VERIFIABLE
State what "done right" looks like as an **observable, testable condition**, not a
vague intention. The test: *"We'll know this is done when ______"* — and the blank must
be something you could actually check.
- ❌ "Improve the checkout flow." → ✅ "A user with an expired card sees a clear retry
  prompt and can complete payment — provable by running that exact case."
- If you can't state a verifiable ending, you don't understand the task yet. **Stop and
  get it clear** (ask, or read the source) before designing anything.

### 2. Work BACKWARDS from the ending to now
Start at the ending and ask: **what is the LAST step before it's done? The step before
that?** … back toward where you are. **Stop the chain when the next step back is
something already true / in place today** (an account that already exists, a library
already installed, data you already have) — that boundary is "now." Don't stop one
link early — **the biggest blocker often hides right at that boundary** (in a feature
that publishes to a platform, "an authorized account exists" is the last link, and the
gated API access lives there) — and don't keep chaining into the already-solved.
Deriving the path in reverse forces you to confront what each step *actually requires*
and exposes dependencies you'd skip going forward. You end with the true, ordered path
— often a shorter one, because you only keep steps the ending actually needs.

### 3. Pressure-test the path — surface the blockers each backward step exposes
For each backward step, ask: does it depend on something we **don't control, don't
know, or can't access**? **A "blocker" is a step carrying a CONTROL / KNOWLEDGE /
ACCESS risk** — a gated/external API, an unverified load-bearing assumption, a risky
side effect, a guardrail the ending demands, a missing piece of information. **A step
that is merely not-built-yet but straightforward is NOT a blocker** — don't flag all
your steps, or you'll drown the two that actually matter. **Name every real blocker
now**, at the step where it lives — this is the whole payoff of working backward: it's
visible *before* you start, not discovered halfway in.

Sort each blocker:
- **FATAL** — the ending is *impossible* until it's resolved and there's **no workaround**
  (e.g. gated platform API access we may never get). **Say so and stop before writing a
  line** — don't build atop a fatal blocker.
- **Resolve-first** — handle-able within the build but it **must be designed in, not
  bolted on** (e.g. token refresh, exactly-once/idempotency, timezone normalization).
  Note it and carry it explicitly into step 4.

### 4. Only NOW execute forward — with the ending as the acceptance test
Implement the path you derived, in order. The **ending from step 1 is the acceptance
test** — you're not done when you've done the steps; you're done when the verifiable
end-state is observably true. Run/verify against it (don't just assert it).

## "The ending is…" — by task type (so this isn't a platitude)
- **Code change / new feature:** the **verifiable behavior / success criteria** — ideally
  a runnable check or observable outcome. "How will we know this works?"
- **Bug fix:** the **failing case, now passing and observed** (reproduce → fix → re-run
  the exact case).
- **Refactor:** **identical behavior proven unchanged** (tests/observation green) PLUS
  the structural goal met.
- **A plan / multi-step task:** the **concrete deliverable + its acceptance criteria** —
  what a reviewer would check to call it done.
- **A script / automation:** the **output it must produce on real input**, including the
  edge/failure input it must handle.
- **An action with side effects:** the **desired end-state + the guardrails** (what must
  NOT happen) — define both before acting.

## Anti-patterns this prevents
- **Coding/planning forward** without a verifiable "done" → scope creep, wrong thing
  built, "I'll know it when I see it."
- **Discovering a blocker mid-build** that working backward would have surfaced at step 3.
- **Confusing activity with achievement** — "I did the steps" ≠ "the ending is true."
  The ending is the acceptance test, not the checklist.
- **Skipping verification** — asserting it's done without running it against the ending
  (reading proves structure, not behavior).

## Relationship to other skills
- For a project go-no-go — **"should we pursue this project at all?" / "should I do this AT
  ALL / is this a mistake / poke holes in this / go-reshape-kill"** — that is a business
  decision, not a build task: it's **`roast`** (adversarial 5-persona verdict), NOT this. work-backwards assumes the
  decision to build is MADE and derives the *how*; roast questions *whether to commit*. If the user is
  asking to be talked out of it or wants a verdict, hand off to roast — don't quietly convert a
  should-I-even-do-this into a forward-planning pass.
- When **building a skill**, `forge-skill` calls this method at its planning step.

## References (load for worked examples)
- `references/by-task-type.md` — full backward-derivation examples for a code change, a
  bug fix, and a multi-step plan.
