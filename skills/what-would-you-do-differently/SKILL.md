---
name: what-would-you-do-differently
description: >-
  After shipping a non-trivial feature, especially across external systems (Stripe, OAuth,
  webhooks, APIs), state machines, or multi-event lifecycles, audit the DESIGN and ASSUMPTIONS,
  not the code: "knowing what you know now, what would you do differently?"
  Use when line-by-line review passed and a feature is about to be called complete, or when the
  user asks "what would you do differently" / "review what we just shipped" / "double-check this
  with fresh eyes." Catches wrong platform assumptions, missing handlers, config drift.
  PROACTIVELY, as a report only, after every multi-commit feature crossing a system boundary, and
  for any automation or job that will RUN REPEATEDLY or acts on a third-party platform with terms
  of service / rate limits / cost: lenses 5-6 cover that. Fixes may add commits, but committing
  and shipping them waits for the user's go-ahead.
---

# What Would You Do Differently

You just finished shipping a non-trivial change. The line-by-line review passed. Your instinct is to call it done. **Don't.** Run this skill first.

## The core question

> "Knowing what I now know from having coded this, would I do anything differently?"

This isn't a code review. The code review skill (`line-by-line-comprehensive-review`) audits whether the code matches your intent. This skill audits whether **your intent was correct.**

If you can't think of anything you'd do differently, you haven't looked hard enough. Non-trivial work almost always produces hindsight insights — the question is whether you write them down or let them silently rot.

## When to invoke

Trigger this skill PROACTIVELY when:

- You shipped a feature touching an external system (Stripe, Twilio, OAuth providers, Resend, webhooks, third-party APIs)
- You shipped a state machine or event-driven flow (multi-step workflow, lifecycle handlers, status transitions)
- You built a SKILL / automation / job / tool that will RUN REPEATEDLY (daily, scheduled, on-demand-often) — it needs cross-run state (rotation / dedup / idempotency) that a single run hides (lens 6)
- You built anything that acts against a THIRD-PARTY PLATFORM with terms of service / rate limits / per-call cost (browser automation, scraping, posting/messaging, paid APIs) — whether the action is allowed and its footprint, not just its output, are in scope (lens 5)
- A multi-commit PR / feature just landed and you're tempted to mark it "done"
- The user asks "comprehensively review" / "double-check" / "knowing what you know now" / "review with fresh eyes"
- You're about to push the last commit of a milestone

Skip if:

- Pure UI/copy change with no external system or state machine
- Single-file bug fix with obvious scope
- The work has no behavior at all (docs-only, comments)

## Why this skill exists

A code review checks that the code matches the author's intent. It cannot see when the intent itself is wrong. A worked example (hypothetical): an online store's shipment-tracking feature receives parcel events from a third-party shipping-label service by webhook. It passes the line-by-line audit and still carries two design-level gaps:

1. **Missing lifecycle event:** a parcel the recipient refuses triggers `shipment.returned`, which nothing subscribes to or handles, so the order shows "in transit" forever. Lens 1 (lifecycle completeness, listing every event the platform fires) catches it.

2. **Wrong event meaning:** the code treats `label.created` as "the parcel has been handed over," but the service fires it the moment a label is printed, so customers get "your order has shipped" emails for parcels still on the shelf. Lens 2 (assumption verification) catches it: the event name does not mean what it seems to.

Neither gap is visible to a code review, and together they make the feature both wrong (orders marked shipped too early) and stale (returns never arrive).

This skill makes that retrospective audit a discipline, not a lucky accident.

## The eight lenses (1-7, plus 6b)

Run each lens against your work. Each lens catches a different class of miss. Lenses 1-4 are
**correctness** lenses (does it do the right thing once); lenses 5-6 are the **operating-context**
lenses (is the *action* safe to run, and is it correct run *repeatedly over time*) — the class that
single-run correctness checks structurally miss; lens 6b is **upkeep** (what someone must keep
doing by hand to keep it working); lens 7 is the honest synthesis.

**These lenses are domain-general — not just for web APIs.** On a data pipeline, a live production system, or a cron job, the same questions re-cast:

- **Lens 1 (lifecycle):** every *state / branch* the system can hit, not just the happy path — every job state (queued, running, partly done, retrying, timed out, cancelled, orphaned), every input shape, every edge case. *(A common case: the upstream export arrives late, the job finds no input file, exits cleanly, and reports success — a state of an external system that no branch handles.)*
- **Lens 2 (assumptions):** about feeds / data / platform behavior — "I assumed the feed always returns this key," "I assumed cron runs in UTC" (it runs in local time), "I assumed a dry-run is side-effect-free" *(check that a dry-run mode suppresses every send and every write).* Verify against live data.
- **Lens 3 (what-if):** stale data, a dead feed, two cron jobs racing, a session expiring mid-run, a null field.
- **Lens 4 (drift):** the live `.env` value vs the code's default vs the var the consumer actually reads; two schedulers that both think they own a job; the auth token's real source. The live config wins, not the code's assumed default.
- **Lens 5 (operational footprint):** is the *action itself* allowed + sustainable — do the platform's terms permit it, does running it (esp. repeatedly / at scale) stay inside published rate limits, and what does each run cost? *(a scraper that works once but breaks the site's terms or rate limits at daily volume; a paid API that's fine once but $$ daily.)*
- **Lens 6 (repeated-run state):** run it again tomorrow — does it remember what it already did (rotation / dedup / cursor / idempotency), or repeat and duplicate? *(a daily job with no checkpoint re-processes the same rows; a reply bot with no ledger double-replies.)*
- **Lens 6b (upkeep):** what must someone touch by hand, again and again, to keep it green? *(a hand-kept list that must match the disk; a check that fails on routine changes.)*
- **Lens 7 (honest synthesis):** applies as written.

### Lens 1 — Lifecycle completeness

> "What events / states exist in the system I'm integrating with that I have NOT thought about?"

Steps:

1. List EVERY event the external system can fire — read the docs, search "all webhook events" for that platform
2. List EVERY state a relevant entity can be in (shipment statuses, subscription statuses, order statuses, etc.)
3. For each one, ask: is there a code path that handles it? If not, what happens when it occurs?

Common misses:
- Subscription billing fires an `.updated` event (plan change, quantity change) between `.created` and `.deleted`. Subscribing only to the two ends misses every change in between.
- OAuth has `token_revoked` events most people don't handle
- Subscription billing has `customer.subscription.trial_will_end` that most people miss
- Webhook secrets have rotation events
- Payment intents have `requires_action` (3DS) status most people don't handle in their happy path

Red flag: "I'm handling events X, Y, Z" with no list of events you've considered and rejected. If you can't name 3+ events you DON'T handle and why, you haven't looked hard enough.

### Lens 2 — Assumption verification

> "What did I assume about how the external system works, and did I VERIFY it?"

Steps:

1. List every assumption you made while coding. Be specific. Write them down.
2. For each assumption: did you verify it against the source of truth (official docs, live data), or did you just believe it?
3. Re-verify the top 3-5 assumptions even if you're sure. Some will be wrong.
4. **Point this lens at the LOAD-BEARING FACTUAL PREMISES, not only at your design choices.** List separately the factual sentences that JUSTIFIED the change — the ones that, if false, make the whole change wrong rather than merely imperfect ("this value never occurs", "nothing reads this column", "that hook was never built", "this path is unreachable"). For EACH, name how it was verified, and distinguish honestly between **"a tool returned it / I read it somewhere"** and **"I traced it to the thing that PRODUCES it."** A premise resting only on a sample that could be transiently empty is **UNVERIFIED** — say so in those words. If the premise is a NEGATIVE claim, the falsification test is mandatory: construct the case that would prove it wrong and run it.

   **Why step 4 exists:** a lens aimed only at DESIGN assumptions can find real bugs and still pass a false research premise underneath them. A typical case: the claim "nothing reads this column" comes from searching one codebase, yet a nightly report kept in another repository selects it. A change built on that premise drops the column and breaks the report.

Common assumption traps:

- "I assumed event X = real action Y" — verify what each event ACTUALLY means in the platform's semantic model
- "I assumed the fee is always $N" — verify if the fee varies by region / card type / status
- "I assumed amount is in cents" — verify currency unit
- "I assumed the field is always populated" — read the type definition; check if it's optional
- "I assumed retries are exponential" — verify retry policy
- "I assumed the webhook fires once per event" — verify retry behavior
- "I assumed the platform debits us at event time X" — verify TIMING of the debit
- "I assumed status transitions go A → B → C" — verify the actual state machine
- "I assumed parallel webhooks don't happen" — verify or build for it

The worked example's failure mode: assuming `label.created` = the parcel was handed over, when the platform fires it as soon as a label is printed. A design built on the wrong reading is wrong from its first step.

### Lens 3 — Real-world thought experiments

> "What happens if the world doesn't behave the way I expect?"

Walk through scenarios that aren't the happy path. For each, trace through your code mentally:

- "What if the event fires twice in rapid succession?" (parallel webhook delivery)
- "What if event B arrives before event A?" (out-of-order delivery)
- "What if I return 500 once and the event re-fires 5 times?" (retry storms)
- "What if a field is null that I assumed always exists?"
- "What if the user is in state X when my code expects state Y?"
- "What if the external system is partway through its own state transition when we read?"
- "What if I sent the email but the DB write failed afterward?"
- "What if I'm running this code while another instance is also running the same code on the same row?"
- "What if this step fails — does it default to the **SAFE** side (block / veto / no-charge / no-order), or the **unsafe** side (auto-approve / double-charge / place the order)?"
- "What if the action 'succeeded' but didn't LAND? — the tool returned OK, the page navigated, the screen looked done, but did the real effect (row written, message sent, payment taken, form submitted) actually happen? **Verify it against the platform's OWN record (its list / API / DB), never the action's own success signal — a success-looking response is a routine false positive.**"
- "What if I'm UNSURE an irreversible action went through (a timeout / hang / ambiguous response)? — do I **check whether it already took effect BEFORE retrying**, or blindly re-fire and double-apply (double-charge / double-submit / duplicate message)?"

Red flag: "this would basically never happen" — that's where production bugs live. Webhook retries DO happen. Parallel deliveries DO happen. Null fields DO appear. **Success signals lie** — a returned-OK call and a navigated page are not proof the effect landed. Plan for them. *(For example, a payment API call can time out on your side while the charge HAS gone through, or return a success-looking response for a charge that later fails; only the payment provider's own list of payments shows what happened, and a blind retry can charge twice. Verify the effect, not the signal.)*

### Lens 4 — Configuration & subscription drift

> "What does the code THINK is configured vs. what's ACTUALLY configured at the external system?"

Common drift:

- Webhook endpoint events: code references events that were never added in the Stripe / external Dashboard
- Webhook secrets: env var doesn't match the live endpoint signing secret (silent 400s)
- API version: code expects a different version than the endpoint is set to
- Test vs. live mode: dev env points at test, prod env points at live, but a constant was hardcoded
- Feature flags / capabilities: code assumes a capability that isn't enabled on the account
- Permissions / scopes: OAuth scopes don't include what the code uses
- Rate limits: code assumes a higher tier than is actually configured
- DNS / CORS: code assumes a domain is registered/whitelisted

Action: don't trust code comments that say "subscribed events: A, B, C." Check the actual external configuration directly. Use the API or Dashboard, not the codebase.

The risk: a code comment lists events as subscribed that the provider's dashboard does not, and the missing ones are the events the feature needs, so that part is silently broken.

### Lens 5 — Operational footprint & safety-at-repetition

> "Is running this — especially repeatedly or at scale — allowed by the platform's terms, inside its published rate limits, and affordable? Is the MECHANISM acceptable to the platform, not just the OUTPUT correct?"

The work can produce a perfect result and still be unsafe to *run*. This lens audits the cost/risk of the ACTION itself — which single-run correctness checks never see, because they only ask whether the output is right.

Steps:

1. Name the external platform/system the action hits, and its rules: terms of service on automated access, robots.txt, published rate limits, account-standing rules, per-call $ cost.
2. Ask: what's the footprint of ONE run? Of this run done DAILY / at 10x? (the thing that's fine once but exceeds the limits at volume.)
3. For each risk, is a mitigation built IN — the official API instead of automating the UI, pacing within published limits, backoff on 429s, a cost ceiling? If the terms forbid automating the action, do not automate it: stop and tell the user.

Common misses:

- Browser automation / scraping of a site whose terms forbid it, or that ignores robots.txt, when an official API exists → account suspended and the work thrown away.
- Automated posting / messaging beyond what the platform's terms allow → reads as spam, account suspended.
- A paid API (Apify, Firecrawl, an LLM call) that's cheap once but expensive run daily — no cost ceiling.
- A rate-limited endpoint hit with no backoff → 429s / temporary block.

Red flag: the design silently assumes the action is ALLOWED and FREE to repeat. If you can't name the platform's terms on automation, its rate limits, and the per-run-×-frequency footprint, you haven't looked. *(The risk: the output can be perfect while the request rate exceeds the site's published limits. This lens catches it before the build ships.)*

### Lens 6 — Repeated-run state & idempotency

> "It runs again tomorrow. Does it remember what it already did — or does it repeat, duplicate, and lose its place?"

Work that's correct on ONE run can be wrong run DAILY, because nothing persists across invocations. The single-run / cold test is structurally blind to this. This lens audits the cross-run state.

Steps:

1. Is this run ONCE, or REPEATEDLY (daily, scheduled, on-demand-but-often)? If repeated, it needs memory.
2. List what must persist BETWEEN runs so it doesn't repeat / duplicate / lose its place: a rotation cursor (what's covered, what's next), a dedup / idempotency ledger (what was already acted on), a checkpoint (where it stopped).
3. **RUN-IT-TWICE** (in your head, or for real): does run 2 correctly SKIP what run 1 did, ROTATE to fresh work, and resume cleanly — or re-scan the same items and duplicate the same actions/messages?

Common misses:

- A reviewer/scanner that re-covers the same items every run (no "last covered") → never rotates to the rest.
- A reply / notify / email action with no "already done" ledger → duplicate replies/messages next run.
- A daily importer with no cursor/checkpoint → re-processes the same rows; can't resume after a mid-run crash.
- A webhook/handler with no idempotency key → double-applies on retry.

Red flag: the cold test passed on a single run and you called it done. If it runs more than once, "works once" is not "works." *(The risk: with no rotation cursor and no dedup ledger, a daily job re-reads the same items and repeats the same actions every day. A single-run cold test cannot see it; this lens catches it before the build ships.)*

### Lens 6b — Upkeep: who has to touch this by hand, and how often?

> "After this ships, what will someone have to do by hand, again and again, just to keep it green or correct?"

Why: a check that fails on routine changes, with the hand work listed as a "known limit", hands
recurring upkeep back to the user. Spotting recurring upkeep, and designing it away, is part of the build.

Steps:

1. List every way the work can go stale or alarm on a NORMAL day: a dependency updating, a new entry being added,
   a version or date written by hand, a hand-kept list that must match the disk, a count that must match, a path
   with a version in it, a check that turns red on change rather than on harm.
2. For each, name who would have to act and how often. If the answer is "the user, or anyone, by hand, more than once",
   it is a DESIGN BUG, not a known limit.
3. Fix it in this same change: read the live fact from its source instead of copying it (installed version, current
   path), sort new things automatically, and keep alarms for real harm only (separate "blocks" from "needs a look").

Red flag: a done-report with a "things you'll notice" or "known limits" line that describes recurring upkeep. That
line is this lens failing. Fix the design before reporting; a written list never satisfies this lens.

### Lens 7 — The honest "I would do this differently" question

After lenses 1-6b, ask yourself directly and honestly:

> "If I were starting this task today, with the knowledge I just gained from implementing it, what would I do differently?"

If the answer is "nothing" — re-run lenses 1-6b. Most non-trivial work has hindsight insights.

Common honest answers:

- "I would have read the platform docs more carefully before writing code"
- "I would have planned for event X which I only realized exists during testing"
- "I would have factored function Y differently — the duplication is now in 3 places"
- "I would have made the schema include column Z so I wouldn't have to fetch it later"
- "I would have tested edge case W before shipping"
- "I would have used the platform's recommended pattern instead of inventing one"

Write the answers down. They're either: (a) actionable now and should be fixed in this PR, or (b) tomorrow's lesson that informs the next similar task.

## How to handle findings

Each finding lands in one of three buckets. Pick one explicitly:

1. **🔴 Real bug, must fix now** — fix, and propose shipping the fix to the user, in this same PR cycle. Don't defer. If the bug touches money, security, or correctness, this is non-negotiable.

2. **🟡 Real gap, deliberately deferred** — document the limitation PROMINENTLY:
   - A notice wherever operators of this system will see it (an admin notice, a README, an issue) explaining the gap
   - Code comment near the affected code
   - Project memory entry about the deferred work
   - Plan/issue tracker entry for the follow-up PR
   - The gap must be visible to anyone touching this code later

3. **🟢 Architectural learning** — write it down in:
   - Project memory (e.g. `~/.claude/projects/.../memory/`)
   - Your cross-project rules files
   - A lessons-learned file if the project keeps one
   - This is so the next similar task starts smarter than this one did

NEVER close a hindsight finding as "noted, nothing to do." Every finding must produce one of: fix, document, or learn.

## Output format

When the user explicitly asks "what would you do differently" / for a retrospective audit of recently-shipped work, present in this structure.

### Findings table

```
| Severity | Finding | Lens | Action |
|---|---|---|---|
| 🔴 CRITICAL | <real bug> | lens 2 (assumption) | Fixed in commit XXX |
| 🔴 MUST FIX | <drift between code and config> | lens 4 | Fixed in commit YYY |
| 🔴 CRITICAL | <action breaks the platform's terms / rate limits, or runs up cost, at repetition> | lens 5 (operational) | Mitigation built in |
| 🔴 CRITICAL | <no rotation/dedup → repeats + duplicates run daily> | lens 6 (repeated-run state) | Added cursor/ledger |
| 🟡 KNOWN GAP | <event we deliberately don't handle yet> | lens 1 (lifecycle) | Documented in <location> |
| 🟢 LEARNING | <architectural insight> | lens 7 | Added to <memory file> |
```

### What I'd do differently

A short list — 3-5 items — of insights gained from coding this that would change how you'd start it over. Be concrete, not vague.

```
1. Verify <specific assumption> before writing the handler, not after.
2. Subscribe to <specific event> in the same step as wiring the handler.
3. Use <specific pattern> instead of <other pattern> for <reason>.
```

### Verdict

State plainly, with no hedging:

- "Retrospective fixes shipped: `<commit list>`"
- "Known gaps documented at: `<locations>`"
- "Architectural learnings captured at: `<memory file paths>`"
- "Ready to mark complete: yes | no"

If verdict is "no," list the blockers explicitly.

## What this skill is NOT

- It is NOT a re-run of `line-by-line-comprehensive-review`. That skill audits whether the code matches your intent. This one audits whether your intent was correct. Both should run on non-trivial work.

- It is NOT a checklist of nice-to-haves. Every finding must be actionable in one of the three buckets above.

- It is NOT a re-approval of the plan. The user approved the plan. This skill runs AFTER shipping the first round of code, BEFORE declaring the feature fully complete. The fixes it finds still go to the user before they are committed or shipped.

- It is NOT a defensive scan for code style. Style belongs in lint. This is about behavior, design, and platform integration correctness.

## Trigger order — where this fits in the workflow

The order on every non-trivial feature involving external systems / state machines, repeated-run automation, or platform-acting tools:

1. Make the change
2. Run language syntax/type check (tsc, py_compile, go vet, etc.)
3. Run `line-by-line-comprehensive-review` skill
4. Run lint
5. Run build (if applicable per project's build-verification rule)
6. Commit + push, only with the user's go-ahead — for money- or safety-critical paths, and if the project has a separate branch for previews, push there, **NOT straight to prod**, so the step-7 design audit gates the prod promotion (a design bug found at step 7 should never already be live)
7. **Run THIS skill — `what-would-you-do-differently`**
8. Apply any findings once the user agrees (additional commits, documentation, or memory writes)
9. Only NOW say "ready / complete"

Steps 3 and 7 are not redundant. Step 3 catches code-level bugs. Step 7 catches design-level bugs. In the shipment-tracking example above:
- Step 3 (line-by-line) finds: an imported helper that is never called, and a variable named in the wrong unit — code level
- Step 7 (hindsight) finds: the missing `shipment.returned` handler + printed labels treated as handed-over parcels — design

Both classes of bug are real. Different skills catch each.

## Operating principles

- **Be honest.** If the answer to "would I do this differently?" is "nothing," you haven't looked hard enough. Look again.

- **Verify, don't believe.** Re-check assumptions against the source of truth, even ones you're confident about. Being sure is not the same as being right.

- **Verify the effect, not the signal.** A tool returning success, a page navigating, or a done-looking screen is NOT proof an irreversible action landed. Confirm it against the platform's own record (its list / API / DB), and on any uncertain outcome (timeout / hang) check-before-retry so you never double-apply.

- **External docs over code comments.** When the code comment says "subscribed events: A, B, C" but the actual external system says different, the external system wins.

- **Production is the source of truth.** When auditing a live system, check the actual production configuration (Stripe Dashboard, OAuth provider, etc.), not what your `.env.local` claims.

- **Three buckets, no fourth.** Every finding fixes, documents, or teaches. "Noted, nothing to do" is not a valid resolution.

- **Skill-tool invocation is the discipline.** Following the format "from memory" doesn't count — the discipline IS calling `Skill("what-would-you-do-differently")` through the tool. Same as `line-by-line-comprehensive-review`.
