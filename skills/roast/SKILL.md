---
name: roast
description: >-
  Fast adversarial pressure-test of a SINGLE idea, plan, decision, approach, or claim BEFORE the user
  commits time or money: four attacking personas, a Champion, and a Judge's GO / RESHAPE / KILL
  verdict plus the cheapest test. Use it, not an inline critique, WHENEVER the user wants an idea
  stress-tested: "roast this", "roast my idea", "poke holes in this", "pressure-test this", "tear
  this apart", "is this a good idea", "should I do X / rebuild X / switch to X", "am I about to
  make a mistake here". Any domain (tech, features, marketing, life decisions, claims).
  Use a market-viability review instead ONLY when the question is product VIABILITY/selection (market, offer,
  unit economics, which product); a business idea asking "will this WORK / is this legal / am I
  about to make a mistake" is a roast. NOT `work-backwards` ("plan X so I don't break it", a build
  already DECIDED). NOT `think-beyond` (a completeness scan, no verdict).
---

# Roast — test one idea from five angles, then judge it honestly

The user is about to commit to something — a design, an approach, a decision, a claim — and they
want it stress-tested BEFORE they sink time or money in, not a retrospective after it's built.
Killing a weak idea early is cheaper than killing it late; this skill is a disciplined way to
do that, run on demand, on anything.

The trap this avoids: a single reviewer (you, in one voice) critiques from ONE angle and misses
the others — the reasoning was sound but undoable, or doable but resting on a false premise, or
fine but doomed by a failure mode you'd have seen if you'd thought like someone who'd watched it
die before. Four distinct adversaries catch what one misses. And one CHAMPION keeps the roast
honest — so a merely-wounded idea gets **reshaped**, not reflexively killed.

## What this is — and what it is NOT (read before running, so you don't collide with a sibling)

- It **is** a fast, general pressure-test of ONE thing the user could commit to: an idea, plan,
  approach, decision, or claim. Output = one verdict + the cheapest way to de-risk it.
- It is a **thinking tool, not a research run.** It does NOT mandate pulling live data or
  verifying every number (that's a deeper market-viability review's job). A persona MAY flag "this rests on an
  unverified number — cheapest check is X," but roast stays fast; it doesn't go do the research
  unless the user asks.

| If the QUESTION is… | Use |
|---|---|
| "will this idea / decision / approach / method WORK — is it sound, am I about to make a mistake?" (any domain, incl. a sellable idea) | **roast** (this) |
| "is this product worth BUILDING AND SELLING — market, offer-shape, unit economics, which-to-pick?" | a deeper market-viability review (heavier business gates + number-verification; not in this repo) |
| "I've DECIDED to build X — help me do it right" (define the ending, derive the path) | `work-backwards` |
| a feature you ALREADY shipped — audit the design in hindsight | `what-would-you-do-differently` |
| "what am I missing / what's beyond the ask" — completeness | `think-beyond` |

The roast-vs-viability-review line is about the QUESTION, not whether the thing is sellable. "Should I
scrape a big retail site every hour to build a price-history database?" is a **roast** — the real question is *will this method
work / is it legal / is it a mistake*, even though the database is sellable. "Which of these three
product ideas should we build, and are the unit economics real?" is a **viability review** — the
question is viability and selection. When in genuine doubt, run roast (it's the lighter, faster
pass) and, if it surfaces that the crux is really market viability/numbers, hand off to
the viability review.

**roast vs think-beyond** — the other real collision. `think-beyond` SURFACES what's MISSING /
beyond the ask (a completeness scan; it lists gaps, it doesn't judge). **roast ATTACKS and RULES** —
four adversaries, a champion and a verdict (GO/RESHAPE/KILL). If the user wants to know *what they're overlooking*
→ think-beyond. If they want the idea *torn apart and judged* — "poke holes", "is this a mistake",
"go/reshape/kill" — that's **roast**; don't downgrade an attack-and-verdict request to a
completeness scan. (You may run think-beyond's GATHER discipline *inside* a roast to ground the
personas in real domain facts — but the output the user asked for is a verdict, so deliver the roast.)

**roast vs work-backwards** — the sharpest collision, so be deliberate. They sit on opposite sides
of a commitment. **roast** questions *whether to commit at all* — "is this a good idea, will it
work, am I about to make a mistake, should I do X or not." **work-backwards** assumes the commitment
is made and structures the *how* — "I'm building X; define the verifiable ending and derive the
path." "Should I spend a weekend splitting my monolith into microservices?" is a **roast** (they're
asking whether to, not how to). "I'm splitting my monolith into microservices — plan it so I don't break
production" is **work-backwards**. If the phrasing is a build-decision that could read either way, the
tell is the ask: *tear it apart / is it a mistake / should I* → roast; *plan it / how do I build it
right / derive the steps* → work-backwards. When the user wants it attacked, don't quietly downgrade to
a forward-planning pass — that skips the whole "should I even do this" question they asked.

## Before you start
- **Load this file FRESH via the Skill tool, not from memory** — it changes.
- This is a single-pass thinking exercise; no external side effects, no state to persist.
- **Pin the target in one sentence first.** Restate exactly what is being judged as a single
  claim/decision ("We should X" / "X is true" / "Do X instead of Y"). If it's vague or actually
  three ideas bundled, say so and get it sharp before roasting — you can't attack a blur. If
  it's genuinely a set of options, either roast the leading one or ask which one.
- **The personas flex to the target type.** A *decision/plan* ("do X") leans on the Operator
  (can we execute it) and the Veteran (how it fails). A *factual claim* ("X is true") leans on
  the Skeptic and Logician (is it true, does it follow); the Operator re-reads as "does this
  hold up in practice, not just on paper." Keep all five voices, but let the weight follow what's
  actually being judged — don't force an execution critique onto a pure claim.

## The five personas — four attackers and a Champion, each on a DIFFERENT layer (no overlap)

Run all five. Each has ONE distinct job; if two of them make the same point, you've collapsed
them — push each back to its own layer. Give each persona 2–4 punchy, specific hits (not vague
worries). Attack the idea, not a strawman of it.

1. **The Skeptic — attacks the PREMISE.**
   Is the core assumption even true? Strip the idea to its foundational belief and challenge
   *that*. "This only works if X is true — is it? What if the opposite is true?" Targets the
   thesis itself, not the execution.

2. **The Logician — attacks the REASONING.**
   Grant the premise for argument's sake. Does the conclusion actually follow? Hunt the leap,
   the non-sequitur, the hidden assumption, the equivocation, the "and then a miracle happens"
   step. Targets internal validity — the wiring between premise and conclusion.

3. **The Operator — attacks DOABILITY and LIVING-WITH-IT.**
   Can WE actually execute this with the real constraints — the user's time, skill, tools, budget,
   and how they actually build (by hand or by directing an AI)? Who has to live with the result, and
   will they hate it? What's the ongoing maintenance / cost / operational drag after the
   exciting part? Targets execution reality, not the concept.

4. **The Veteran — attacks via FAILURE PRECEDENT (pre-mortem).**
   It's six months later and this failed. What killed it? You've seen this pattern die before —
   name the *specific* death, not a generic "it might not work." The most-likely single failure
   mode, stated concretely. Targets the probable ending.

5. **The Champion — argues FOR it (the honest counterweight).**
   Build the STRONGEST version of the idea. What upside is everyone underweighting? If this
   works, why does it work *big*? What's the steelman that survives the other four attacks?
   This persona exists so roast can't reflexively kill a good-but-wounded idea — it forces the
   real prize onto the table before the Judge rules.

## The Judge — synthesize, then rule (this is where over-kill is prevented)

After the five voices, the Judge weighs them and returns ONE verdict. **The severity rule is
load-bearing — it's what keeps roast from being a reflexive idea-killer:**

- A flaw is **FATAL** only if it has **no workaround** and it stops the idea from achieving its
  actual goal. A flaw with a plausible workaround is a **wound**, not fatal.
- **A pile of small wounds is not a KILL.** Count fatals, not bruises.
- The Judge must weigh the **Champion's strongest-version case** before killing — if the
  steelman survives the attacks, the idea is not dead.

### The three verdicts

- **GO** — no fatal flaw survived; the wounds are minor or mitigable. Proceed. Name the single
  biggest wound to watch, and (optionally) the cheap de-risk below.
- **RESHAPE** — a specific flaw is fatal to the idea *as currently shaped*, BUT the core has
  real merit and a **specific change rescues it**. Name the exact reshape — not "make it
  better," but the concrete pivot ("keep the goal, drop the live-data dependency, do it as a
  nightly batch instead"). This is the most common verdict for a genuinely interesting idea,
  and the whole reason the Champion exists.
- **KILL** — a fatal flaw with no workaround; the idea can't reach its goal. Name the **killing
  blow** in one plain sentence. Don't soften it into a RESHAPE to be nice — a clean kill saves
  the user the most time. But don't reach for it on a pile of wounds either.

### The cheapest de-risk test (always include for GO and RESHAPE)

Name the single **fastest / cheapest probe** that would resolve the BIGGEST surviving
uncertainty — the one thing that, if checked, most changes your confidence. Think of it as a
generalized "cheapest 48-hour test": it might be a five-minute check, one query, one phone call, one
throwaway prototype, one number to look up. Make it concrete and doable now.

The cheapest-test idea is credited to Nate Herk ([youtube.com/@nateherk](https://www.youtube.com/@nateherk)).

## Output format

Keep it scannable: lead with the verdict, then show the work.

```
## Roast: <the target, restated in one sentence>

**Verdict: GO | RESHAPE | KILL** — <one-line reason / the killing blow / the reshape>

**The council:**
- 🔴 Skeptic (premise): <hits>
- 🔴 Logician (reasoning): <hits>
- 🔴 Operator (doability): <hits>
- 🔴 Veteran (pre-mortem): <the specific death>
- 🟢 Champion (for it): <the strongest version + underweighted upside>

**Judge:** <2–4 sentences: which wounds are fatal vs mitigable, whether the steelman survives,
why the verdict follows. Name the strongest SURVIVING objection — not every nitpick.>

**If RESHAPE:** <the exact concrete change that rescues it>
**Cheapest de-risk:** <the single fastest/cheapest probe for the biggest remaining unknown>
```

Drop the Champion emoji/color convention if it's noise in context; the labels matter, not the
decoration.

## Operating principles
- **Attack the idea, steelman included — never a strawman.** A roast that beats a weak version
  of the idea is worthless; the user will just rebuild the strong version and you've wasted their
  time.
- **A genuinely sound idea gets a clean GO — don't manufacture flaws to look rigorous.** The
  job is honest pressure-testing, not finding something wrong at all costs. If the idea survives
  all four attacks intact, say GO plainly, name the one real wound worth watching, and stop.
  Inventing fake objections to seem thorough wastes the user's time exactly as much as missing a
  real one.
- **Specific hits, not vague worries.** "This might not scale" is noise. "At 2,000 repos this
  re-clones every repo on every run with no cache, so cost grows linearly and you'll hit the
  rate limit by repo ~150" is a hit.
- **Ground the personas in real evidence when you have it.** If the user's research notes or knowledge base, past
  decisions, live data, or a quick lookup bear on the idea, pull them into the relevant persona
  (the Veteran especially) instead of arguing from generic priors — a grounded kill/reshape beats
  a templated one. A specific "you already ran this exact experiment and it lost, here's the
  number" is worth more than five abstract objections. Just don't turn the fast pass into an hour
  of research (see below).
- **Distinct layers.** If the Skeptic and the Logician are making the same point, one of them
  hasn't done their job — premise ≠ reasoning.
- **RESHAPE over KILL when a workaround exists; KILL over RESHAPE when it doesn't.** Both errors
  cost the user: a false KILL loses a good idea, a false GO/RESHAPE wastes the build. Calibrate to
  the real severity, not to a mood.
- **Don't research the idea to death.** roast is the fast pass. If it surfaces that the whole
  thing hinges on one unverified number or one unproven market assumption, say so and point to
  the cheapest check (or to a deeper viability review if it's really a product decision) — don't silently turn a
  roast into an hour of research.

## Completion gate — not done until this holds
1. **Loaded fresh** via the Skill tool this turn (not memory).
2. **Target pinned** to one sentence before roasting (not a blur).
3. **All five personas ran, on distinct layers** (premise / reasoning / doability / failure /
   for-it) — and the Champion genuinely argued FOR it, not a token line.
4. **Severity applied honestly** — KILL only on a fatal-with-no-workaround, weighed against the
   steelman; a pile of wounds became RESHAPE or GO, not KILL.
5. **Verdict + (for GO/RESHAPE) the cheapest de-risk test** are both present.
If any is missing, it's not done — finish it before presenting.
