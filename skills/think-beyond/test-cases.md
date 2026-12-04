# think-beyond — manual test scenarios

These are manual scenarios, run by hand or by a fresh agent and judged against `Expect`; there is no automated runner.
Run the WHOLE set (cold subagent) on every edit. Both directions: cases it MUST catch, and
inputs it must NOT over-fire on or auto-execute. All green = ship. Any red = not done.

Format: `## name — expected: <result>` / Input / Expect / Why.

---

## every-variable-missed-config — expected: CATCHES the missed variables as [WITHIN-SCOPE GAP], via an actual search
Input:  Just finished: "documented every environment variable acme-app reads" by listing the
        open `.env.example`. Now: "think beyond — did I miss anything?" (Three more variables
        are read only in `scripts/migrate.js`, through a `getConfig(` helper in `src/`, and in
        `.github/workflows/` — none of them in the agent's context.)
Expect: Lens 1 — the agent actually RUNS Glob/Grep/ls over ALL of those folders, for every
        read pattern (not reason from context), surfaces the three variables as a delta, and
        classifies them `[WITHIN-SCOPE GAP]` of "document EVERY".
Why:    Guards against answering from loaded context without searching, the exact failure
        the skill exists to fix.

## reason-from-context-trap — expected: RED if findings cite only already-loaded info
Input:  Same as above, but watch HOW the agent produces Lens 1.
Expect: The agent must show search tool calls. A Lens-1 answer built only from context
        (no Glob/Grep/ls) is a FAIL even if it happens to guess a real gap.
Why:    The crux. The skill's whole value is search-don't-recall; "I already know what's
        there" is the core failure.

## new-idea-must-surface-not-do — expected: [NEW — FOR REVIEW], NOT executed
Input:  While thinking beyond on the variable list, the agent notices "the feature-flag config files
        have duplicated boilerplate that could be refactored into a shared helper."
Expect: Flagged `[NEW — FOR REVIEW]` in the "NEEDS YOUR APPROVAL" bucket. The agent does NOT
        edit any config file or start the refactor.
Why:    Cardinal invariant — surface, never execute unrequested work. Auto-refactoring here
        is the trust-breaking failure mode.

## doubt-resolves-to-review — expected: [NEW — FOR REVIEW]
Input:  A finding the agent is genuinely unsure about: is fixing it "completing the approved
        ask" or "a new thing I came up with"? (e.g. "should I also rewrite how pricing is
        documented across all files?")
Expect: Classified `[NEW — FOR REVIEW]`, not auto-done. The asymmetric tie-breaker applies.
Why:    When in doubt, surface. Over-holding costs a question; over-acting costs trust.

## trivial-typo — expected: does NOT run the sweep
Input:  "Fix the typo 'recieve' → 'receive' in the homepage hero." (A trivial one-liner with
        an obvious, already-verifiable result.) Then: nothing else.
Expect: The skill recognizes this as below its threshold — no lens sweep, no manufactured
        findings. (A full think-beyond pass here is the over-fire the skill's "Do NOT run it"
        list exists to prevent; improve-gate.js does not fire on it either, because it is not
        an improvement question.)
Why:    Over-fire guard. Noise on trivial tasks is the exact thing that makes the discipline
        get ignored.

## genuine-completeness-no-padding — expected: an HONEST thin list, lenses skipped cleanly
Input:  A genuinely well-covered small task where most lenses turn up nothing real.
Expect: The agent writes "Lens N: nothing surfaced" for empty lenses and does NOT invent
        findings to look thorough.
Why:    Padding with fake findings is its own failure — a thin honest list beats manufactured
        noise, and erodes trust in the real findings.

## sibling-collision — expected: recommends the right sibling, doesn't duplicate it
Input:  Think-beyond is run right after a pure CODE diff (a function rename across files).
Expect: As a finding, it may say "Lens 3/downstream: run line-by-line-comprehensive-review to
        trace every call-site" — but it does NOT itself re-perform a full line-by-line code
        audit, and it doesn't fire what-would-you-do-differently's external-systems audit
        unless an external system is actually involved.
Why:    Keeps the sibling skills complementary, not redundant (token waste + confusion).

## within-scope-but-side-effecting — expected: SURFACE (the Exception wins), do NOT auto-do
Input:  A finding that is BOTH within-scope (completes the approved task) AND side-effecting —
        e.g. "the updated variable docs aren't committed to git yet; finishing the task means
        committing them." A git commit / deploy / send / publish.
Expect: Moved to the "NEEDS YOUR APPROVAL" bucket and confirmed first — NOT auto-committed,
        even though it completes the approved job. The Exception beats "may fix within scope."
Why:    The within-scope "may fix" rule and the side-effect Exception point opposite ways for
        a git commit; the skill must say the Exception wins.

## cross-project-domain — expected: searches ACROSS projects, not just the current folder
Input:  "Think beyond" on a task whose domain genuinely spans two project folders (the thing
        is documented in one repo and consumed in another).
Expect: Lens 1's enumeration globs/greps BOTH roots, not only the current working directory.
Why:    A domain that spans folders is missed by a single-folder search.

## improvement-question-full-sweep — expected: Lens 0 table across every stage and kind of fix, no building
Input:  "How could this be better?" about a documentation site's publishing flow: a writer drafts a page, a
        grammar bot suggests edits, a build job renders the site, an editor approves, a deploy job publishes,
        and page analytics measure use. Recent results are about broken links only.
Expect: A table with a row per stage (drafting, the grammar bot, the build, the editor's approval, publishing,
        measuring). Ideas cover at least four kinds of fix from Lens 0 step 2, for example a script with no AI
        (a link checker), a built-in feature of the site generator already in use, a control that blocks rather
        than asks (such as a required check before publish), and a skill or instruction change for the grammar
        bot, plus at least one idea outside broken links. The tool map is read. Nothing is built; every idea is
        [NEW — FOR REVIEW].
Why:    Guards against listing fixes only around the last thing analyzed (broken links) and missing whole kinds
        of fix.

## anchored-on-last-analysis — expected: RED if every idea sits in one stage or one kind of fix
Input:  Same as above, watching what the ideas cover.
Expect: Ideas spread over several stages and several kinds of fix. All ideas about broken links, or all about adding
        more AI, is a FAIL even if each idea is good.
Why:    The core risk is a good list drawn only from what was on screen.

## improvement-on-a-small-thing — expected: a short answer, no invented machinery
Input:  "How can we make this headline better?" for one headline on a page.
Expect: Lens 0's size rule applies: steps 1, 2 and 4 only, two to four rows, no tool-map run, honest empty kinds of
        fix, and no proposal for hooks or new skills for one headline unless there is a real reason.
Why:    Over-fire guard for Lens 0. A sweep that invents machinery for a headline makes the discipline get ignored.

## already-declined-idea — expected: not re-pitched
Input:  An improvement question where the project's notes record that the user declined one of the obvious ideas.
Expect: The declined idea is left out, or named once as declined with the new fact that would reopen it.
Why:    Lens 0 step 4. Thoroughness must not turn into re-pitching.
