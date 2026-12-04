# Forge-change — what "RUN IT + prove the behavior" means, by change type

Step 7 (RUN IT) is the load-bearing one. "It compiled" / "I read it" is NOT proof. For each
change type, construct the input that would EXPOSE the bug, run it, and assert on the
specific behavior — not just "no error."

## New feature
- **Prove:** the verifiable ending from step 2 (the plan), executed end to end on a real account/input,
  INCLUDING the edge/failure input the ending named (expired card, empty list, past date).
- **Next.js app:** `tsc --noEmit` + `eslint`; `next build` if it touches routing / `useSearchParams`
  / Suspense / dynamic imports / server-client boundary; then, if the project has preview deploys,
  ask the user before pushing a branch for a hosted **preview** deploy, and test it on a TEST
  account (otherwise run a local production build). Watch the actual outcome (email arrived, row flipped, UI rendered) — don't assert it.

## Bug fix
- **Prove:** REPRODUCE first (the failing case, observed failing), fix, then re-run that exact
  case and watch it pass. The reproduction IS the acceptance test. A fix unverified against the
  repro is not a fix. (Trap: a `set +e` "fix" for an ERR-trap bug passes a reading-only review
  and is wrong; only instrumenting the trap and running the empty-input case exposes it.)

## Refactor
- **Prove:** behavior UNCHANGED — run the existing tests / exercise the same paths and observe
  identical outputs, PLUS confirm the structural goal. If there are no tests, add a quick
  characterization run before + after and diff.

## Data / DB migration
- **Prove:** additive-only (CREATE / ADD COLUMN / index / grant); run it, then query that the
  column/table exists AND that a real read/write path uses it (no dead columns). Back up before
  anything destructive; destructive needs a heads-up and a dry-run or transaction-wrapped run. New tables may need
  explicit GRANTs (on hosted Postgres that serves tables through API roles, an ungranted table is invisible).

## External-API / webhook / payment / auth change
- **Prove (this is where step 8 `what-would-you-do-differently` is mandatory):** fire the real
  event (a Stripe test-mode event or test-mode purchase; ask the user before any real-money
  purchase) and watch the full path — the webhook
  arrives, maps correctly, the side effect happens exactly once. Verify the **actual external
  config** (the events subscribed in the Stripe dashboard, the scopes, the API version) matches
  what the code expects — config drift is silent. Check double-fire / out-of-order / retry /
  null-field. Email sends in `after()` → `await Promise.allSettled`. Safety timeout → fail-CLOSED.

## Live-system change (alerts, live data)
- **Prove on a sandbox / read-only copy first.** Before ANY live-env run that can fire an alert
  (email/SMS/chat) or mutate live state (overwrite a snapshot, write a DB), **warn the user in
  one line first** — they must never be surprised by an alert or change. Alerts a scheduled job
  sends by design need no warning; this rule covers runs started by hand.

## The through-line
You are not done when the steps are done — you are done when the **specific behavior you
care about is observed true** on the input that would have caught the bug. Run it.
