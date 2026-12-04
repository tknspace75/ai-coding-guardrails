---
name: line-by-line-comprehensive-review
description: >
  Auto-triggers after ANY code edit and before saying "ready to ship",
  "all done", or pushing a commit. Also fires when the user asks for
  "line-for-line review", "line by line review", "trace to source",
  "comprehensive review of your changes", "make sure everything is
  integrated", "look for orphans / duplicate code / dead code", or
  any variation.

  Universal, any project and any language. Drives a mandatory diff-scoped
  audit of ONLY what you just changed (NOT 500 lines at a time). Catches
  double imports, double logging, orphaned code, unreachable branches,
  naming reference mismatches, undefined functions, uncalled exports,
  system vocabulary drift, and missed downstream consumers.

  The audit itself never commits or pushes. Only when the user asks for a
  merge or a task close do its merge steps commit, then push after a
  one-line yes at each close, per forge-change. A production deploy still
  waits for the user's explicit "ship it".
---

# Line-by-Line Comprehensive Review

You just made code changes. You MUST run this audit BEFORE saying "ready to ship", "all done", "complete", or
pushing a commit. No exceptions.

This skill exists so you catch your own bugs and do the audit WITHOUT being asked — every single time.

Never assume. Always trace every name back to its definition. Always trace every definition forward to its
consumers. If you can't trace it, stop and grep.

Commits and pushes: the automatic audit never commits or pushes. The merge steps (section 5.8) run only when the
user asks for a merge or a task close (directly, or through `forge-change` or a wrap-up). Then they commit at task
close and push after a one-line yes from the user at each close, per `forge-change`. A production deploy still
waits for the user's explicit "ship it".

After ANY edit to this skill, re-run [references/test-cases.md](references/test-cases.md) against a cold agent.

## 0. Pre-edit gate — propose, then ship

BEFORE making the edit, classify the change:

- **Clear bug, typo, math error, broken layout, literal request** → just fix. No proposal needed.
- **UX/design judgment, workaround for a platform limit, architecture refactor, new UI element, removal of
  code/constants, anything that changes user-visible behavior in a non-obvious way** → Stop. Describe the approach
  in 3–5 lines and wait for explicit approval before touching code.

If you're unsure which bucket you're in, default to propose-first. Shipping an unrequested workaround is more
expensive than a 30-second clarification.

## 0.5 Backup before write (when project convention requires it)

If the project's CLAUDE.md / AGENTS.md has a backup convention, or you are editing a Windows `.bat` / `.cmd` /
`.ps1` file, read [references/backup-before-write.md](references/backup-before-write.md) BEFORE the first edit.

## Cardinal rule: scope is YOUR DIFF, not 500 lines at a time

When the user asks for "line-by-line review," they mean ONLY the lines you just changed (your diff). NOT the
surrounding 500 lines. NOT the whole file. NOT a tour of the codebase.

Audit scope = `git diff` of your changes, line-by-line. If you find yourself reading lines you didn't touch, stop.
Re-anchor to the diff.

## 1. Get your actual diff first

Before auditing, identify EXACTLY what changed. Run one of:

```bash
git diff HEAD                          # uncommitted changes
git show HEAD                          # last commit
git diff <base>..HEAD                  # branch divergence
```

Or, if you used the Edit tool, recall the exact `old_string` → `new_string` pairs. Those ARE your diff.

Never review from memory of "what I think I changed." Always anchor to the actual textual diff.

## 2. Build the audit table

Present results in this exact format. One row per logical change (not per literal line — group related lines into
a single row when they're one semantic edit):

```
File | Lines | Change | Validation
[path] | [Lnn-Lnn] | [what changed] | [pass / fail + reason]
```

For every changed name, function, import, prop, column, string literal, config key, etc., the Validation column must
include:

- **Where it's defined** (file + line, or "external import from X")
- **Where it's used** (file + line of every consumer)
- **Match confirmed** (signatures, types, prop names, string values agree across all sites)

If you can't fill in all three, the validation FAILS and you must grep to resolve it before writing "pass."

## 3. Cross-cutting checks — every diff, every time

Run these checks against your diff. Each one is a separate pass. If ANY check fails, fix BEFORE saying "ready."

### Double imports

For every new `import` statement: does the file already import that symbol? If yes, it's a duplicate —
consolidate.

```bash
grep -n "^import\|^from .* import" <file>
```

### Double logging / double side-effects

For every new `log.*` / `console.*` / `print(` / `logger.*` call: is there already a log for this same event
somewhere in the call chain? Duplicate logs make production traces noisy.

Same check for: file writes, DB inserts, HTTP requests, event emits, state updates. New side-effect in a path that
already had one?

### Orphaned code / unreachable branches

For every new function, class, constant, type, or component: grep the codebase for callers. Zero callers = orphan.
Either delete it (if accidentally added) or wire it into a caller (if intentionally added but forgotten).

```bash
grep -rn "function_name\|ClassName\|CONST_NAME" <project_root> \
  --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=backups
```

For every new conditional branch: can the predicate ever be true given upstream code? If `if (x === 'foo')` but `x`
is only ever 'bar' or 'baz', the branch is dead.

### Naming reference mismatches — the #1 bug source

For every new or modified name that crosses a boundary (prop, column, config key, string literal, exported
function, type field, API param):

- **Producer side**: where is the value defined / assigned?
- **Consumer side**: where is the value read / destructured / matched?
- **Spelling exactly matches**, including case
- **Type exactly matches** (string vs number, optional vs required)

Common failure patterns to actively look for:

- `config.escalate` defined but consumer reads `config.escalated` (typo)
- DB column `first_signup_received_at` written but query selects `first_signup_at` (drift)
- Server action returns `{ ok: true }` but caller checks `if (res.success)` (shape mismatch)
- Prop renamed in component but parent still passes old name
- String literal `'completed'` used in one place but other consumer checks for `'complete'` (singular vs plural
  drift)
- New enum value added to producer but switch statement in consumer missing the case (silent fall-through)

When in doubt: grep the name across the entire codebase. Confirm every site is consistent.

### Undefined functions / missing definitions

For every function call, class instantiation, or import in your new code: does the target actually exist at the
path/name claimed?

```bash
grep -n "^export.*<name>\|^function <name>\|^class <name>\|^const <name>" <expected_file>
```

If your new code calls `foo()` but `foo` doesn't exist at the import path, the build will fail — but a typecheck
might not catch it if the type is `any` somewhere. Grep manually.

### System vocabulary match

When your change introduces a new string value, enum case, status flag, event type, or schema field: it MUST match
what ALL existing consumers expect. Walk the codebase and check every consumer:

- Switch statements / `if`-chains
- Pattern-matching
- Type unions
- DB CHECK constraints
- Frontend filters and renderers
- Log parsers / dashboards
- Test fixtures and assertions

If even ONE consumer doesn't handle the new value, you have a silent bug. Update all consumers in the same diff, or
revert the change.

### Lint warnings on touched files

Run the project's linter against EVERY file in your diff. Every warning on a line you changed gets fixed in the same
commit. Warnings on lines outside your edit are a proposal, not an edit: list them in your report and ask before
touching them. "Pre-existing" is a reason to report them, never a reason to hide them.

```bash
# Examples — use the project's actual command
npx --no-install eslint <touched-files>
ruff check <touched-files>
golangci-lint run <touched-files>
```

### Downstream consumer audit (especially for shared components)

Some components/functions render or get called in MULTIPLE places. When you change props, signature, or behavior of
such a thing:

```bash
grep -rn "<ComponentName\|function_name(" <project_root> \
  --exclude-dir=node_modules --exclude-dir=.git
```

Open EVERY call site. Confirm each passes new required props, handles new return-shape fields, and doesn't break on
removed/renamed fields.

If you used `replace_all: true` in an Edit tool call: verify ALL match locations got the correct treatment.
`replace_all` is a known bug source when one match needs different handling than another.

### Execution-path verification (infra/wrapper/launcher/config edits)

"The fix works" and "the fix is on the live execution path" are DIFFERENT claims — verify both. For any edit to a
wrapper, launcher, `.bat`/`.vbs`/`.ps1` stub, scheduled-task target, cron entry, or config file:

- Trace WHO actually invokes the edited file: read the live scheduler's task Actions / the calling stub's contents /
  the service definition — not docs, memory notes, or the filename.
- Confirm no OTHER copy shadows the edited one (deployed copy vs repo copy; an older duplicate earlier on PATH; WSL
  vs Windows twin).
- A correct edit to a file nothing invokes is a silent no-op that LOOKS shipped — the most expensive kind of "done."

Why: if a scheduled job runs a deployed copy at `C:\work\app\run.sh` and you fixed the repo's `scripts/run.sh`, production still runs the old
code. Verify the chain BEFORE shipping: read the scheduler's actions (e.g. `crontab -l`, or
`Get-ScheduledTask ... | select Actions`) and `cat` whatever they call.

### Fail-CLOSED on safety-critical paths

For every new error / except / timeout / fallback on a safety-critical path (payment confirmation, auth,
deletion, an automated review step): confirm it fails **CLOSED** (block / veto / deny), never **OPEN** (auto-approve,
or `return` a permissive default). An `except: return <approve>` on a guard is a silent green light. Typical
shapes: a login check that lets the user in when the identity server is unreachable; a permission check whose
`except` returns `True`, so any error grants access.

### Silent-swallow / catch-and-default

A new `try/except` (or `.catch`) that returns a success-shaped empty (`None` / `[]` / `{}` / `0` / `'success'`)
turns a failure into a fake success. Distinguish success-empty from real failure: return a structured
error-carrying object, or raise / alert. Never log "success" with 0 results — that's the silent-loss class.

### Cross-platform portability (Windows)

Bare interpreter / CLI names in subprocess — `"python3"`, `"sqlite3"` — die on Windows (exit 9009 / `WinError 2`),
often **silently** (caught → returns `[]`, so the job "runs" but does nothing). Use `sys.executable` and native
libraries (`sqlite3.connect`), not the CLI binary. Non-ASCII written to stdout crashes under cp1252 → set
`PYTHONIOENCODING=utf-8`.

## 3.5 Trace to live production data, not claims

When a change is justified by claims about runtime behavior ("feature X is rarely used," "this code path rarely
fires," "users don't hit this," "the nightly job skips weekends") — verify against actual data BEFORE
implementing: query the production DB / read live logs, check the actual hit-count in monitoring, pull the real
distribution from the data warehouse. Ask the user before touching any production system, and use read-only
access only; if you have none, ask the user to run the query and share the result.

Theoretical claims lose to live numbers. If the data contradicts the claim, raise it BEFORE you write the fix.

### 3.5a NEGATIVE claims: querying the rows is NOT evidence

**Whenever your change or report rests on a negative claim** ("X never happens", "this filter can never match",
"dead code", "nothing reads this", "unused, safe to remove", "never built", "there is no X"), read
[references/negative-claims.md](references/negative-claims.md) in full before the claim goes in a diff or in front of
the user. A SELECT, a grep or a directory listing is NOT evidence of absence.

## 3.6 Run it — reading proves syntax, not behavior

Reading the diff proves spelling, naming, and structure. It does NOT prove **behavior**. The most expensive misses
are semantic: the code parses, the names match, and it still does the wrong thing at runtime.

**When the change touches runtime behavior, you MUST execute the changed path and observe the actual outcome — not
just `bash -n` / `tsc` / read it.** This applies whenever correctness depends on how a tool, language, or platform
*behaves under a condition*, including:

- Control flow: `set -e`/errexit, `set -o pipefail`, `trap`, exit codes, `&&`/`||` short-circuit, subshell vs
  current-shell, `for`/`while`
- Error handling and fallbacks (does the catch/queue/retry path fire?)
- Async / ordering / await, signals, timeouts
- Any claim of the form "X behaves like Y under condition Z"

**The test that actually works:** construct the *failing/edge input*, run it, and assert on the observed result —
ideally by instrumenting the exact thing you care about. A green "it ran without error" is not proof; prove the
specific behavior (e.g. *the trap did/didn't fire*, *the queue got the row*, *the duplicate was treated as
success*).

Why: a typical semantic trap. Under `set -e`, `local out=$(failing_cmd)` inside a function looks like it stops
the script when `failing_cmd` fails, but it does NOT: the status the shell checks is the one from `local`, which
succeeds, so the failure is silently ignored, and a reading-only review passes it. Only running the failing case
and checking whether the script actually stopped exposes it.

Do NOT over-apply this: pure text/doc edits, config *values*, label changes, and comment fixes don't need a run — a
read is enough. The rule is for *behavioral* changes, where the only honest verdict comes from execution. If you
wrote "PASS / ready" for a behavioral change without having run the changed path, you skipped this section.

## 4. Tracing rules — never assume

For ANY name in your diff you didn't define yourself: trace it back to its source file, read the actual
definition, and verify the signature/type/spelling matches your usage.

For ANY name you defined in your diff: trace it forward to every consumer, read every call site, and verify every
consumer agrees with your definition.

"I think it's like that" is not tracing. "I remember it being…" is not tracing. Grep the actual source. Read the
actual line. If you cannot trace a name, STOP. Do not say "ready." Grep first.

## 5. Common bug shapes to guard against

These are common bug shapes that slip through when the audit is skipped or done from memory:

> If the project maintains its own living bug-pattern list, cross-check your diff against it too — that list is project-specific and deeper than
> the generic ten below.

1. **`replace_all` ambiguity** — `Edit({ replace_all: true })` updated only one of multiple match sites, leaving the
   second branch broken. Always verify multi-site after replace_all.
2. **Column added but never read** — DB migration added a column, server action wrote to it, but no UI ever
   queried it. Dead data.
3. **Server action returns shape ≠ caller expects** — function returns `{ data: X }` but caller does
   `const x = await fn()` and treats the whole result as `x`. Silent undefined.
4. **String literal drift** — backend emits `'in_progress'`, frontend filter checks `'inprogress'`. Filter never matches.
5. **Orphan import** — added `import { Foo } from 'bar'` but `Foo` no longer used after a refactor. Lint catches
   some, but unused side-effect imports slip through.
6. **Forgot to handle a new enum case** — added `'archived'` to a status type, but the dashboard switch only handled
   `'active' | 'paused'`. Archived rows fell into the default branch and rendered as "Active."
7. **Render-site sync miss** — same shared component rendered in two conditional branches of the same parent.
   Updated one, forgot the other. (See font-consistency skill for UI-specific version of this.)
8. **DB trigger or hook fires elsewhere** — your TS code doesn't write to column X, but a Postgres trigger does. You
   "removed" the write path but X still gets stamped. Trace at the DB layer too.
9. **API slice ordering** — `list[:N]` keeps OLDEST items, `list[-N:]` keeps NEWEST. When slicing time-ordered
   external API responses (Stripe, webhooks, paginated REST), the API's default order is often newest-first OR
   oldest-first depending on vendor — don't guess. Add an explicit `sort(key=time, reverse=True)` before slicing and
   document the ordering in a comment. The cost of this bug: the newest records are silently dropped in
   production.
10. **Forward-write invariant on tracking/audit tables** — every new INSERT into a tracking/audit/event/log table
    must include all contextual columns (timestamp, source, version, mode, etc.) at write time. NEVER plan to
    "backfill later." Backfills are a tax — you forget which rows are backfilled vs. real, downstream queries become
    unreliable, and the original context is gone.

If you catch any of these patterns in your diff, STOP and fix before saying "ready."

## 5.5 Dead Code Rule

When a change proposes removing code, constants, columns, config keys, or any encoded domain knowledge:

- Always give the user both choices: Option A, remove it; Option B, implement what it was meant to do
- NEVER auto-remove constants that encode domain knowledge (weights, multipliers, thresholds, asymmetric factors)
- Default to **implement** unless the user explicitly approves removal
- "a reviewer said remove" / "an automated recommendation said remove" / "it looks unused" are NOT sufficient — present both options
  regardless

The reasoning: dead-looking code often encodes deliberate design decisions. The cost of removing a meaningful
constant exceeds the cost of leaving an unused one. When in doubt, implement.

## 5.6 Fix confirmed bugs now

A confirmed real bug (sorting, formatting, null handling, wrong column name, off-by-one, type coercion, missing
await) is APPROVE-NOW. Never defer.

- INVALID deferral reasons: "The feature is currently disabled" · "This code path rarely fires" · "We're refactoring
  this area soon" · "No one's reported it"
- VALID deferral reason (rare): "The fix itself carries risk of a worse bug, and the current bug is contained / not
  actively losing money or corrupting data."

If you find yourself reaching for an invalid deferral excuse, fix the bug now.

## 5.7 Be explicit about all side effects upfront

When a change touches shared config (model defaults, env vars, route handlers, exported constants, public types, DB
schema): enumerate EVERY downstream consumer and state exactly what each will use after the change. In your
summary message:

- List every file/system/service that reads the changed value
- State the before/after value for each
- Flag any consumer that needs a coordinated change

Never tell the user a value is unchanged for a consumer until you have checked every path to it. Bury nothing. A user who finds an unexpected behavior
change downstream loses trust; a user who's told upfront approves and moves on.

## 5.8 Merge discipline

Merging, rebasing or resolving conflicts? Read [references/merge-discipline.md](references/merge-discipline.md) first.

## 6. Verification commands by language

**After every edit, BEFORE the line-by-line audit, run the syntax-level check for the file's language** (if it
doesn't parse, fix that first). The commands per language, and the build check for routing / Suspense /
dynamic-import changes, are in [references/verification-commands.md](references/verification-commands.md).

## 7. Comprehensive review format (when user explicitly asks)

When the user explicitly asks for a comprehensive review, read
[references/comprehensive-review-format.md](references/comprehensive-review-format.md) for the format.

## 8. Operating principles

- **Diff-scoped**: only your changes, not the whole file
- **Trace, don't assume**: grep first, claim second
- **Three-question rule** for every new name: where defined, where used, match confirmed?
- **Trust the build but verify by hand** — type-check catches some things, not all. Especially not enum-case
  exhaustiveness in untyped switches or string-literal drift.
- **No "ready" without the table** — if you said "ready to ship" without producing the audit table, you skipped
  this skill.
- **One bug found = re-run all checks** — if you find ANY issue mid-audit, fix it, then re-run the whole audit from
  the top. Bugs cluster.

## 9. When names keep coming out wrong

Read [references/names-wrong.md](references/names-wrong.md) when the user reports repeated naming errors.

## 9.5 Post-push deploy verification

After any push that deploys (Vercel, a server, a store build), read
[references/post-push-deploy.md](references/post-push-deploy.md) before saying it shipped.

## 10. Trigger this audit PROACTIVELY

After every code change you make:

1. Make the change
2. Run language syntax/type check (tsc, py_compile, go vet, etc.)
3. **Run this skill's full audit (all sections above)**
4. Run lint
5. Build (if applicable)
6. Only THEN say "ready to commit"

Never skip step 3. Never reorder. Never compress steps 3+4+5 into "checks pass" — that phrase hides which check
actually ran. The user shouldn't have to ask. The audit table should appear automatically after every meaningful
code change.

This audit catches **code-level** bugs. For non-trivial changes — anything touching an external system, a state
machine, or spanning multiple commits — after it passes, also run the `what-would-you-do-differently` skill for the
**design-level** pass (wrong assumptions, un-handled events, configuration drift). They are complementary, not
redundant.

## 11. Recommended follow-up (optional)

After the audit verdict you may close with a short recommended follow-up: the action you would take next and one
sentence on why, plus an alternative only if there is a real one. A few lines, opinionated, not a menu. If pausing or
shipping-and-watching is the right call, say so — don't manufacture follow-up work.
