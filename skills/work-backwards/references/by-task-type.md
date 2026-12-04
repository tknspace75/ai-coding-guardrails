# Work-backwards — worked examples (the backward derivation, concretely)

Each shows: the ending (verifiable) → the backward path → the blockers it surfaced →
then forward execution. Notice the path is *derived from the end*, not guessed forward.

## Example A — a code change (add "resend verification email")
**1. Ending (verifiable):** "A logged-in user clicks Resend on an unverified account signup
and within ~30s gets a fresh verification email; clicking it verifies the account.
Provable by running that exact flow on a test account."
**2. Work backwards:**
- (last) account shows verified after the link is clicked ← the verify endpoint
  accepts the (possibly regenerated) token ←
- the email arrives with a valid link ← the send actually fires and is awaited ←
- a Resend button calls an action that regenerates/sends ← the button only shows when
  the account is unverified ← (now) we have the account + user in context.
**3. Blockers surfaced (the payoff):**
- Token: does Resend reuse the old token or regenerate? (must decide — reusing a
  near-expiry token fails silently). **Unknown → resolve first.**
- The send must be **awaited** (a fire-and-forget send in a serverless handler can be dropped).
- Rate-limit: what stops a user spamming Resend? (a guardrail the ending implies).
**4. Forward:** implement button → action(awaited send, regenerated token, rate-limit)
→ confirm endpoint → **run the exact flow and observe the email + confirmation** (don't
just assert it).

## Example B — a bug fix ("export sometimes drops the newest rows")
**1. Ending (verifiable):** "The export of a time-ordered list contains the NEWEST N
rows, proven by a test that feeds 10 ordered rows, exports 4, and asserts they're the
4 newest." (The ending IS the reproduction.)
**2. Work backwards:** correct rows in file ← the slice keeps the right end of the list
← the list is sorted the way the slice assumes ← the API returns them newest- or
oldest-first (don't guess — vendor-dependent).
**3. Blocker surfaced:** the load-bearing assumption is "the API returns oldest-first";
`list[:N]` keeps oldest. **Verify the actual order before fixing** — that's the bug.
**4. Forward:** add explicit `sort(key=time, reverse=True)` before slicing → **re-run
the reproduction**, assert the 4 newest. Fix isn't done until that case passes observed.

## Example C — a multi-step plan ("ship the new pricing tier")
**1. Ending (verifiable):** "A user can pick the new tier, pay, and get the tier's
features — confirmed by a real $1 test purchase that grants access; and existing users
are unaffected." (Concrete acceptance, not "add pricing.")
**2. Work backwards:** access granted post-payment ← webhook maps the new price→tier ←
the new Stripe price exists ← the UI offers it ← the tier's feature-gates exist in code
← (and, separately) existing users keep their current access (the guardrail).
**3. Blockers surfaced:** webhook must subscribe to the new price's events (config drift
risk); feature-gates must default existing/NULL users to their current tier (don't
backfill); the test purchase needs a real card path.
**4. Forward:** build gates (with the NULL-safe default) → create the price → wire the
webhook (verify the subscription, not just the code) → UI → **run the $1 purchase end to
end** and confirm access + that an existing account is unchanged.

## The through-line
In all three, the **ending is a thing you can run and observe**, the path is *derived
from it backward*, and the **blockers showed up at step 3 — before any code** — which is
the entire reason to work backward instead of forward.
