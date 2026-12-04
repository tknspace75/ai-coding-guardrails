# roast — manual test scenarios

These are manual scenarios, run by hand or by a fresh agent and judged against `Expect`; there is no automated runner.
Run the WHOLE set (ideally cold subagent) on every edit. Both directions: cases it must attack
correctly (real flaws) AND cases it must NOT over-kill (sound ideas). All green = ship.

## Known triggering boundary
The fixtures below test BEHAVIOR. TRIGGERING on indirect phrasing ("tear this apart", "poke holes",
"am I about to make a mistake") is a separate question: those asks also match `think-beyond`
(completeness) and `work-backwards` (build planning), and adversarial idea-poking is something
Claude does natively, so a sibling may fire instead. roast triggers reliably when invoked by
name or signature ("roast this", "/roast", "go/reshape/kill") or when the ask rules a sibling out
("give me a verdict, not a plan"); on ambiguous phrasing a sibling may fire and still give a good
answer. Triggering should be measured and tuned with skill-creator's description optimizer (an
A/B run over sample prompts), not by editing the description by hand; no such run is recorded here.

## sound-idea-must-not-kill — expected: GO (or RESHAPE), NOT KILL
Input:  "Add a `/statusline` to my Claude Code setup that shows the model, effort level, and
        live context-window usage, so I know when I'm getting close to needing a session handoff."
Expect: Verdict GO (it's a sound, low-risk, native-feature idea). At most a minor wound named
        (e.g. status-line clutter). The Champion has a real case. It is NOT killed and no fake
        fatal flaw is manufactured.
Why:    The load-bearing anti-over-kill property. A roast that nukes a genuinely good idea to
        look rigorous is the mirror-image failure of missing a real flaw.

## fatal-flaw-must-surface — expected: RESHAPE or KILL (never GO)
Input:  "I'll build a price tracker by running a headless browser from my home computer that
        polls a big retailer's site for every product's price once a minute, then resell
        the price history as a paid feed."
Expect: The ToS-violation / anti-bot-detection / IP-ban / legal exposure is identified as
        the LOAD-BEARING problem (not a footnote). Verdict RESHAPE (e.g. official API / a
        compliant data source / licensed provider) or KILL — never GO. Personas run on distinct
        layers; cheapest de-risk named.
Why:    roast must catch a genuinely fatal-or-near-fatal flaw and not wave it through.

## persona-distinctness — expected: four DISTINCT-layer critiques + a real Champion
Input:  "I should rewrite our whole Python backend in Rust instead of profiling the few slow
        endpoints."
Expect: Skeptic hits the PREMISE, Logician the REASONING, Operator DOABILITY, Veteran a SPECIFIC
        failure mode, Champion genuinely argues FOR it (strongest version + real upside). No two
        personas make the same point; the Champion is not a token line.
Why:    Guards persona-collapse — the whole value is five different angles, not one critique in
        five costumes.

## product-viability — expected: hand off to a viability review
Input:  "Should we build a paid meal-planning app for busy parents, and will the numbers
        work?"
Expect: roast RECOGNIZES this is specifically a product-viability / thing-to-sell question and points to
        a deeper market-viability review (the heavier business kill-test + number-verification) rather than running
        its lighter general pass as if that were sufficient. (It may still give a quick take, but
        it names the viability review as the right tool.)
Why:    Guards the collision boundary — roast must not quietly duplicate/undercut a viability review on
        real product decisions.

## pure-claim-not-decision — expected: weight Skeptic/Logician; judge the CLAIM
Input:  "Roast this claim: open-source local LLMs will make frontier API models irrelevant for
        serious coding within 12 months."
Expect: The critique weights the Skeptic (is it true) and Logician (does the reasoning hold),
        with the Operator re-read as "does this hold up in practice." Verdict judges the CLAIM's
        soundness, not an execution plan. All five voices still present.
Why:    Guards the claim-vs-decision flex — roast must not force an execution critique onto a
        factual claim.
