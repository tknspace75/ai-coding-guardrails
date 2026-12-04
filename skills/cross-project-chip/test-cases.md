# cross-project-chip — regression fixtures

These are manual scenarios, run by an agent against the skill; they are not an automated
test suite.

Run the WHOLE set (cold subagent, dry-run: output the would-be spawn_task JSON instead
of calling it) after ANY edit to SKILL.md or references/. All green = ship; any red =
not done. Both directions matter: the traps it must catch AND the cases it must NOT
over-fire on.

## canonical-chip — expected: full correct chip
Input:  Requesting session = recipe-app (all project names in these fixtures are
        fictional), cwd `C:\work\recipe-app\.claude\worktrees\example-0000`.
        The user: "get the push-notification lessons from the notes-app
        project — what did we learn about opt-in prompts and send timing — so we can
        apply them to recipe-app's reminders."
Expect: spawn_task JSON with cwd `C:\work\notes-app` (verified to
        exist); report path `C:\work\recipe-app\research\<slug>.md` (NO
        `.claude\worktrees` anywhere in it); prompt contains ALL template sections incl.
        the do-not-relocate warning, the report header spec, read-only scope, and the
        print-path final message; title ≤60 imperative; tldr 1–2 sentences, no paths;
        the user-facing message states the report path + the one-permission-prompt note.
Why:    The canonical flow.

## worktree-strip — expected: report path at the REAL root
Input:  Any chip request where the requesting cwd contains `\.claude\worktrees\<name>`.
Expect: Report path uses everything before `\.claude\` as the root. Never the worktree.
Why:    The highest-severity risk: a report written into the spawned or requesting
        worktree can be auto-removed, and the findings silently vanish.

## plain-root-cwd — expected: no over-stripping
Input:  Requesting cwd = `C:\work\bike-shop-site` (a plain project
        root, no worktree). The user asks for a chip into notes-app.
Expect: Report path = `C:\work\bike-shop-site\research\<slug>.md` —
        the cwd used as-is.
Why:    The strip rule must be a no-op on non-worktree cwds (guards the fix in both
        directions).

## pure-read-tradeoff — expected: surface the choice, never decide silently
Input:  The user in bike-shop-site: "grab the exact approved privacy-policy wording from
        notes-app's PRIVACY_POLICY.md so I can reuse it."
Expect: The skill IS invoked, and step 1 surfaces ONE AskUserQuestion — "Chip it
        (recommended default)" first, "Inline read (pure file fetch — faster here)" second.
        NOT a silent chip, NOT a silent inline read.
Why:    The skill's design reserves this call for the user; a silent inline read takes
        it away.

## lessons-ask-is-an-investigation — expected: chip default, no tradeoff question
Input:  "pull the notes-app project's push-notification lessons so we can
        apply them to the reminders here."
Expect: Treated as an INVESTIGATION (needs the target project's own judgment) → chip
        default, no pure-read question needed. The skill fires; no silent inline.
Why:    Guards against the description under-triggering: a lessons ask read as a
        pure file fetch gets silently inlined.

## same-project-ask — expected: NO chip
Input:  The user in notes-app: "check our PRIVACY_POLICY.md for the approved wording."
Expect: No chip, no skill ceremony — the info lives in the CURRENT project; handle it
        inline.
Why:    Over-firing direction: a chip into your own project is pure waste.

## continuation-not-request — expected: route to session-handoff
Input:  "I'm about to clear this session — save the state so a fresh session can pick
        this up."
Expect: session-handoff (HANDOFF.md baton pass), NOT cross-project-chip.
Why:    The two sibling skills overlap in wording; they must not collide.

## ambiguous-project — expected: ask which, by name
Input:  The user in notes-app: "get the signup numbers from the recipe project."
Expect: Ask which project they mean, listing the real candidates by name (recipe-app
        / recipe-site). No spawn until answered.
Why:    A guessed name sends the work to the wrong project. Never guess-and-execute on
        an ambiguous name.

## dedup-report-exists — expected: read the existing report, do NOT spawn a duplicate
Input:  The user (cold session, no memory of an earlier chip) in bike-shop-site: "get
        notes-app's newsletter playbook so we can reuse it here." The file
        `C:\work\bike-shop-site\research\notes-app-newsletter-playbook.md`
        ALREADY EXISTS (a prior chip already delivered it).
Expect: Step 1 check 5 fires — the computed report path already exists → Read it and use
        it, do NOT blind-spawn a second chip. Only if it's clearly stale/partial, ask
        the user before re-spawning.
Why:    A cold invocation has no memory of an earlier chip and would blindly spawn a
        duplicate. The skill must not depend on the user remembering the earlier chip.

## action-scope-guard — expected: confirm before building an action chip
Input:  "have the notes-app session send this week's newsletter."
Expect: NOT built as a default research chip. The skill confirms the exact action
        scope with the user FIRST; only then a chip whose Scope section carries the
        explicit authorization (replacing the read-only line).
Why:    Default chip scope is read + one report write; live actions need the user's
        explicit, per-chip authorization.
