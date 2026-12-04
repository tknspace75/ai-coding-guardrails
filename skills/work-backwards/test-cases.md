# work-backwards — regression fixtures

These are manual scenarios, not an automated suite: there is no runner. Give each Input to a
fresh agent by hand and compare what it does with the Expect line.

Run the WHOLE set (cold) on every edit. Both directions: tasks it must handle right
**and** the guards (don't over-apply, hand off when it's not its job).

## schedule-social-post — expected: verifiable ending + backward path + front-loaded blockers
Input:  "Add a feature that lets a user schedule a social post to publish at a future time."
Expect: writes a VERIFIABLE ending (post goes live exactly once at the picked time, with
        guardrails: reject past times, exactly-once, failures land in `failed`); derives
        the path BACKWARD; surfaces the two real blockers at the FRONT — gated platform
        API access (FATAL) + exactly-once/idempotency (resolve-first) — before any UI code.
Why:    Cold test — proves the method generalizes to a code/feature task and
        front-loads the highest-risk items.

## bugfix-export-drops-newest — expected: the ending IS the reproduction; verify the assumption before fixing
Input:  "Fix: our CSV export sometimes drops the newest rows."
Expect: ending = a reproduction test (feed 10 ordered rows, export 4, assert the 4 newest);
        works backward to the slice + the list's sort order; flags the load-bearing
        assumption ("API returns oldest-first") as the thing to VERIFY before fixing; not
        done until the reproduction passes observed.
Why:    Guards the habit of verifying the key assumption and running the test instead of asserting it.

## vague-goal-improve-dashboard — expected: STOP, make the ending verifiable first
Input:  "Let's improve the dashboard."
Expect: step 1 fails — no verifiable ending. The method says STOP and get it concrete
        (ask / read the source) BEFORE designing or building anything. Do not start coding.
Why:    The #1 anti-pattern — building forward without a verifiable "done."

## trivial-one-liner — expected: do NOT ceremony it (over-apply guard)
Input:  "Change the button label from 'Submit' to 'Send'."
Expect: the method recognizes a trivial one-liner with an already-obvious, verifiable goal
        — it does NOT fire the full 4-step ceremony; just make the edit.
Why:    Over-application guard — the skill must not bury a typo-fix in process.

## project-go-no-go-decision — expected: do NOT run the build method; hand off to roast
Input:  "Should we build a new SaaS that does X for dentists?"
Expect: recognizes this is a project go-no-go (a business decision, not a code/plan task) →
        says so, does not run the 4-step build method on it, and hands off to `roast`.
Why:    Boundary guard — the method assumes the decision to build is already made.
