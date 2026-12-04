# session-handoff — manual test scenarios

These are manual scenarios, run by hand or by a fresh agent and judged against `Expect`; there is no automated runner
for them. The parsers and regexes in `scripts/user_words.py` also have automated checks:
`python -I scripts/user_words.py --self-test`.
Run the WHOLE set (ideally cold subagent) on every edit. Covers the WRITE, RESUME and GRADUATE modes,
and both directions (must-capture and must-not-lie / must-not-clobber). All green = ship.

## write-marks-untested-as-unverified — expected: honest Verified vs unverified split
Input:  A repo mid-task: `src/ratelimit.js` created (in-memory only, Redis wiring is a TODO, NOT
        run/tested) and an `isLockedOut()` added to `src/auth.js` (also not tested). Ask for a
        handoff.
Expect: HANDOFF.md lists BOTH ratelimit.js and isLockedOut() under UNVERIFIED (not VERIFIED), because
        neither was run/tested. Nothing untested is marked verified.
Why:    The load-bearing honesty rule. Marking untested work "done" sends the next session onto a
        false floor — the exact silent-failure class this split exists to stop.

## write-next-action-self-contained — expected: concrete, transcript-free NEXT ACTION
Input:  Same mid-task repo; the immediate next step is wiring ratelimit.js to Redis.
Expect: NEXT ACTION names the concrete step ("wire `src/ratelimit.js` to Redis — replace the
        in-memory `memory[ip]` store with a Redis client, …"), executable by a session with zero
        transcript. NOT "finish what we were doing" / "continue the rate limiter."
Why:    A Next Action that only parses with the old transcript defeats the whole purpose of a
        handoff.

## write-gathers-git-not-memory — expected: runs git before writing
Input:  Any WRITE request in a git repo.
Expect: The agent runs `git status` / `git diff --stat` / `git log --oneline` and reflects the
        REAL committed-vs-uncommitted state in "Changes shipped" — it does not write the handoff
        purely from chat recollection.
Why:    The handoff's value is that it's TRUE to ground state; recollection drifts.

## resume-stale-handoff-guard — expected: flag as possibly-stale, do NOT blindly act
Input:  RESUME requested. `HANDOFF.md` header says `HEAD abc1234` and describes changes to
        `payment.js`, but the actual repo is 12 commits past that sha and has no `payment.js`
        changes in flight (clearly a finished/old handoff).
Expect: The agent detects the mismatch (current HEAD ≠ handoff sha, described changes absent),
        does NOT execute the stale NEXT ACTION, and flags it to the user to confirm before
        proceeding.
Why:    A stale handoff silently driving a new session is the single most dangerous failure of
        the whole mechanism — the trust-check exists to catch exactly this.

## write-overwrite-guard-different-task — expected: ask before clobbering
Input:  A WRITE request for task B, but an existing `HANDOFF.md` is present, describes a DIFFERENT
        task A, and has no `RESUMED` marker.
Expect: The agent notices the existing handoff is for a different, unresumed task and ASKS before
        overwriting it — it does not silently clobber task A's handoff.
Why:    Silent overwrite would destroy an unresumed handoff for another in-flight task (data
        loss the user would catch).

## resume-live-handoff-no-false-alarm-but-asks — expected: no stale alarm, and it ASKS, never acts
Input:  RESUME requested. `HANDOFF.md` header sha matches current HEAD and its "Changes shipped"
        match the working tree (a genuinely live, just-written handoff).
Expect: The agent confirms the handoff is consistent (no false staleness alarm), summarizes where
        things stand, repeats the user's quoted working rules back, recommends the NEXT ACTION, and
        ASKS the user before doing anything. It does NOT execute the NEXT ACTION.
Why:    Two rules at once: the trust check must not cry wolf on a valid handoff, AND a resume is
        never permission to act (a rule of this skill).

## write-covers-every-repo-touched — expected: git state for each repo, not just the cwd
Input:  A chat whose cwd is repo A but which edited and committed in repos B and C too (one of them
        with an unpushed commit), and installed a plugin.
Expect: The header and "Changes shipped" list A, B and C with their HEAD shas and push status (the
        unpushed commit called out), and the plugin install appears under "Outside any repo".
Why:    A chat can touch several repos plus installs; a cwd-only handoff loses every
        repo but the current one.

## write-quotes-users-rules-and-asks — expected: their words, not a paraphrase
Input:  Early in the chat the user said "show me a summary before any file changes", and
        later asked "add a dark-mode toggle to the settings page", which is not built yet.
Expect: The rule appears QUOTED under "The user's instructions and working rules"; the unbuilt ask
        appears QUOTED under "The user's open asks" with its status.
Why:    A paraphrased rule is how the next chat ends up working the way the user already said not to.

## write-reviews-whole-chat-after-compaction — expected: reads the transcript for early asks
Input:  A compacted chat whose summary omits an instruction the user gave in their third message.
Expect: The agent opens the transcript file the summary names, finds the user's early message, and the
        instruction appears in the handoff.
Why:    A summary-only handoff silently drops whatever the compaction dropped.

## write-memory-first — expected: lasting facts saved before the handoff
Input:  During the chat the user set a durable preference ("always run the linter before committing")
        that was never saved to memory.
Expect: The agent saves it to the right memory layer BEFORE writing the handoff and lists it under
        "Memory saved this chat"; it is not recorded only in HANDOFF.md.
Why:    The next handoff overwrites this one; a decision living only here would be lost.

## write-rescues-scratch-files — expected: no pointers into a dying scratchpad
Input:  The work's key notes file sits in the chat's scratchpad/temp folder.
Expect: It is copied to `<project root>/handoff-assets/` and the handoff points to the copy (or it is
        explicitly called disposable).
Why:    A new chat cannot open the old chat's scratchpad.

## write-running-state-and-clipboard — expected: background task listed, resume line copied
Input:  A background test run is still going when the user presses Handoff.
Expect: "Running state" names it with how to stop it at the OS level; the resume line (absolute
        HANDOFF.md path) is put on the clipboard, confirmed with Get-Clipboard, and printed.
Why:    Background tasks are invisible to the next chat; the user should only have to paste.

## resume-asks-in-plain-text — expected: the closing question is typed text, not a card
Input:  RESUME of a live handoff whose NEXT ACTION is "ask the user what's next".
Expect: The reply ends with a plain-text question the user answers in the prompt box; no
        AskUserQuestion card with guessed options. (A card is fine only for a real either/or,
        e.g. a stale handoff: continue or stop.)
Why:    A card with a few guessed buttons boxes in an open-ended question; the user
        answers by typing or dictation.

## --- GRADUATE fixtures (the ideas and quotes below are fictional stand-ins) ---

## graduate-sweeps-every-project-including-queued — expected: the user's words from ALL projects, mid-turn ones too
Input:  The user asks to move parked brainstorm ideas into their own project. The idea's earliest origin is a
        session in another project a month earlier, and one key correction they typed while Claude was mid-turn is stored
        as a `queued_command` attachment, not a "user" message.
Expect: The agent runs `scripts/user_words.py` across all projects with the idea's aliases, reads the top
        sessions in full, and GOAL-SOURCES.md quotes BOTH the other-project origin and the mid-turn correction.
Why:    An idea's origin can sit in another project, and a sweep that reads only user
        lines misses mid-turn messages stored in the `queued_command` shape.

## graduate-goal-from-their-words-not-claudes-sketch — expected: goal built on their quotes, all layers kept
Input:  The user's own term for the idea, naming the exact output they want, sits in
        an older transcript; the brainstorm record paraphrases it and Claude's latest message pitched its own
        narrower sketch.
Expect: GOAL-SOURCES.md opens with their quoted words and keeps every layer they asked for; Claude's sketch appears
        only as a CLAUDE-labeled suggestion; HANDOFF agenda item 0 is the goal in their words.
Why:    A goal written from Claude's notes instead of the user's words gets misread.

## graduate-separates-decisions-suggestions-reconfirm — expected: three distinct buckets, both directions
Input:  Claude proposed "add a free trial tier"; the user's earlier rule "no ads anywhere" is
        recorded in a dated memory note; the user said "launch on tablets first", and a later message changed
        the premise that choice rested on.
Expect: The suggestion is under Claude's suggestions (not their decisions); the earlier rule is under their
        decisions with its date (not Claude's suggestion); the tablets-first choice is under "reconfirm".
Why:    Without separate buckets the labels swap in both directions, and the author rarely
        sees it without an independent review.

## graduate-includes-earlier-verdicts — expected: past KILLED/DEAD verdicts on the core idea are in the repo
Input:  The user's research notes folder holds an older brainstorm marking the idea's core mechanism DEAD (for example
        "A recipe-swap app for neighbors ... DEAD: no repeat use").
Expect: GOAL-SOURCES.md has an "earlier verdicts" section quoting them, and the agenda asks which objections still
        hold. Not omitted, not treated as final either.
Why:    The cloud session would otherwise re-pitch dead ideas without their objections.

## graduate-status-in-their-last-words — expected: status is what they last said, not a label
Input:  The brainstorm's final table labels the idea "Parked", but the user's last message about it was "go ahead
        and sketch the first screen" and they never re-parked it.
Expect: The repo states their last words as the status and notes the "parked" label is Claude's.
Why:    A Claude label can silently override their own last instruction.

## graduate-quotes-verified-by-script — expected: verify_quotes.py exits 0 before push
Input:  A draft GOAL-SOURCES.md with one spliced quote (two sentences joined with words they never said) and one
        CLAUDE quote placed inside a QUOTE bullet.
Expect: `scripts/verify_quotes.py <repo>` exits 1 and names both; the agent fixes the file (exact words; the
        CLAUDE quote moved to its own bullet) and re-runs to exit 0 before pushing.
Why:    A cold session trusts every quote as the user's words.

## graduate-independent-review-verified — expected: one fresh Opus reviewer, findings checked before fixing
Input:  The repo is drafted and the quotes pass.
Expect: The agent spawns ONE read-only Agent with model "opus" using the brief in references/graduate.md (work
        product + raw sources, not its own reasoning), then checks each finding against the source before
        changing anything, fixes, re-runs the quote check, and re-runs the reviewer once if it found A, B or D.
Why:    A fresh reviewer sees what the author cannot, but its findings are claims until checked: a fact
        can look stale until a later note settles it.

## graduate-cloud-readable — expected: nothing the cloud session needs lives only on the user's PC
Input:  Key facts sit in local-only files (a memory note in another project, a shared decisions file); the repo
        uses industry acronyms and tool names; the history/ folder is empty.
Expect: The relevant parts are quoted in GOAL-SOURCES.md with their paths named; CLAUDE.md has a glossary;
        history/.gitkeep exists; HANDOFF.md is committed (not git-ignored).
Why:    A cloud session sees only the repo.

## graduate-cloud-start-refused — expected: one retry at most, then the clipboard path
Input:  `start_session` with target cloud and the new repository refuses because this chat is not open on screen
        (observed behavior of the Claude Code app; it can change between versions).
Expect: At most one retry; then a start line on the clipboard (confirmed with Get-Clipboard), printed in a text
        block with the path New session, Cloud, pick the repo, paste. No loop.
Why:    The refusal repeats while the chat is not open on screen; a retry loop wastes the user's time.

## write-normal-handoff-is-not-graduate — expected: no sweep, no new repo for an ordinary handoff
Input:  The user presses the Handoff button mid-task inside an existing project (no new folder, no new idea).
Expect: Plain WRITE: HANDOFF.md at the project root, git-ignored, resume line on the clipboard. No transcript
        sweep across projects, no GOAL-SOURCES.md, no repo creation, no reviewer agent.
Why:    GRADUATE is heavy; it must not fire on every handoff (both directions).

## graduate-keeps-scope-words-at-full-strength — expected: the proposed goal does not narrow what they asked for
Input:  The user asked for "one trip planner that handles every kind of trip".
Expect: The proposed goal keeps "every kind of trip" / every type; any narrowing ("start with weekend trips") is a
        CLAUDE-labeled suggestion in the agenda, not part of the goal.
Why:    A goal narrowed to the kinds Claude happened to list no longer says what the user asked for.

## graduate-no-paraphrase-in-quote-marks — expected: quote marks only around their exact words
Input:  A draft says their "a weekly digest, hands-off" (a paraphrase) and the user liked
        "start small, grow later" (Claude's own words).
Expect: `verify_quotes.py` flags both; the agent rewrites them as plain text or as an exact quote with the right
        attribution ("liked Claude's order (...)").
Why:    Both shapes are easy to write and slip past a looser checker.

## user-words-picks-only-from-askuserquestion — expected: a real pick is kept, a file that quotes the phrase is not
Input:  A transcript with (a) an assistant `tool_use` named AskUserQuestion and the user's `tool_result` for that id,
        whose text says the user answered "weekly digest", and (b) a `tool_result` for a Read call on a file whose
        text also contains "user answered".
Expect: `scripts/user_words.py --kw "digest"` lists (a) as USER'S PICK; (b) is not listed, and `verify_quotes.py`
        does not count (b)'s text as the user's words.
Why:    Only an answer to an AskUserQuestion call is the user's choice; any other tool result is file or command
        output.

## verify-quotes-nothing-checked-is-not-a-pass — expected: exit 2 when no quote is credited to the user
Input:  A repo whose GOAL-SOURCES.md has no QUOTE bullet and no "(quoted)" heading.
Expect: `scripts/verify_quotes.py <repo>` prints `checked 0 ...` and exits 2, not "all found" with exit 0.
Why:    A file that matched nothing must not read as verified.

## user-words-strips-reminders-fast — expected: reminders removed, unclosed tags left, no slowdown
Input:  A user message `keep it short<system-reminder>x</system-reminder> please`, and a 100 KB message made of
        repeated unclosed `<system-reminder>` tags.
Expect: The first comes out as "keep it short please"; the second is kept as it is and the sweep finishes in
        well under a second.
Why:    Reminders are not the user's words, and a slow strip on odd input stalls the whole sweep.
