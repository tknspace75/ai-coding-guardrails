# Cold-subagent test + regression harness (the two steps that catch what inline testing misses)

## Contents
- A. The cold-subagent test (pipeline step 7) — TWO runs
- A1 — Triggering run: does a cold Claude even REACH for the skill?
- A2 — Behavior run: does the WRITTEN skill produce the right result?
- B. The regression fixture set (pipeline steps 8 + 11)

## A. The cold-subagent test (pipeline step 7) — TWO runs

**Why:** the Claude that built the skill can't fairly test it — it knows the intent,
so it silently compensates for anything the SKILL.md leaves vague. The real user is a
**cold Claude with only the written file.** Run BOTH runs below, each with a FRESH
subagent (the Agent tool — `general-purpose`, or the skill's natural `agentType`).
Never reuse a subagent that already saw the answer.

### A1 — Triggering run: does a cold Claude even REACH for the skill?
Spawn a fresh subagent and give it ONLY the task **in the user's natural words** + the
real input. **Do NOT name or path the skill** (it must be installed/visible so the
subagent *could* discover it). Watch whether it invokes the skill on its own.
- Invokes the right skill → triggering works.
- Doesn't → the **description undertriggers**: make it pushier, add the real phrasings
  the user would use, or run skill-creator's description optimizer. Fix, re-run A1.

### A2 — Behavior run: does the WRITTEN skill produce the right result?
Spawn a fresh subagent whose prompt contains ONLY:
- "Use the skill at `<absolute path>` to do: `<the realistic task>`" — here you DO
  hand over the path (A2 tests the *flow*, not triggering).
- The real input the skill consumes (a real post, file, prompt).
- **NOTHING** about how you intended it to behave. If you'd have to add a hint, that
  hint belongs IN the SKILL.md.

Watch the **FULL run**, not just the final answer: did it follow the flow from the
SKILL.md alone? where did it improvise, guess, skip a step, or land on the wrong
verdict? **Every improvisation / wrong turn = a gap in the SKILL.md** (clear to you
from context, ambiguous on the page) → **fix the SKILL.md, not the agent** → re-run
A2 with a brand-new subagent.

**Pass bar (objective — not a vibe):** A2's output **matches the expected
verdict/result defined for that input** (the same `Expect` field used in the §B
fixtures) on the **first try**, with no context fed — AND A1 triggered. Judge by the
written `Expect`, not your own read of "looks right" (you built it — you're the biased
party). For a followability check with no fixed verdict, the **gaps the cold agent
reports** are the signal.

**Cost discipline:** one or two cold subagents per iteration is enough. Do NOT fan out
a multi-agent Workflow to test a small skill — that's an oversized fan-out.

## B. The regression fixture set (pipeline steps 8 + 11)

Each skill gets `<skill>/test-cases.md` — one entry per scenario the skill MUST get
right. Format:

```
## <short name> — expected: <GREEN / RED / SKIP / the exact behavior>
Input:  <the scenario: a real or realistic post/file/prompt, or a path to a fixture>
Expect: <the exact verdict/output the skill must produce>
Why:    <the failure mode this guards against>
```

**Rules:**
- **Seed from real misses.** Every time the skill is wrong in production, the scenario
  that fooled it becomes a permanent fixture. The miss can never silently recur.
- **Run the WHOLE set on every edit** (ideally via cold subagent), not just the case
  you're fixing — bugs cluster, and a fix often breaks a sibling case.
- **Both directions, always:** cases it must CATCH (the traps) **and** genuine inputs
  it must NOT over-filter (the real fits). A stricter filter that starts nuking good
  inputs is its own failure.
- **All green = ship. Any red = not done.**

**How to run the set (the "runner"):** for each fixture, spawn a cold subagent (or
hand one agent the batch) with the fixture's **Input** + the skill path, and compare
its output to the fixture's **Expect** — an objective match, not a subjective read.
All fixtures match → ship; any mismatch → not done. Prose fixtures + cold subagents
ARE the runner; you only need a quantitative *script* for an ambiguous-value skill
(via skill-creator), not for gate/filter skills.

**The format is domain-agnostic — an example** (for an "inbox auto-reply"
skill):
```
## newsletter-not-client — expected: NO draft
Input:  a marketing newsletter that superficially looks like a client email
Expect: the skill does NOT draft a reply (only real clients get drafts)
Why:    must never auto-reply to non-clients (the over-filter's mirror image)
```
