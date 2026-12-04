---
name: improve-system
description: >-
  Run the self-improvement loop on the user's research library ("the library"):
  scan it for improvements, auto-apply only the safe mechanical fixes, and surface
  the higher-stakes ones to a dated review file with approve/reject checkboxes — and
  apply whatever the user has already checked. Use whenever the user says: "improve my system",
  "run the improvement loop", "improve-system", "review/maintain/audit the library",
  "self-improve the library", "apply my review", "process my review file", "what can be
  improved in the library", "tidy the research library", or schedules a periodic library
  maintenance run.
---

# Improve System — the bucketed, human-reviewed self-improvement loop for the research library

## Why this exists

The research library ("the library", at `<library-root>`, a folder you set) silently degrades as
it grows: cross-links drift asymmetric, a page's `status` goes stale (an *archived* page
still reads `active`), the index drifts from frontmatter, danglers and near-duplicate pages
accumulate. `/process-research` only reconciles on INGEST and only does mechanical checks.
This skill is the missing **LOOP**: a periodic pass that **auto-fixes the safe mechanical
drift**, and routes every **content/judgment** change to a **dated review file** with
`approve / reject / approve-and-don't-ask-again` checkboxes, because every content change
gets a human decision. It is **idempotent**: it never
re-proposes something already decided, and a second run with nothing new is a no-op.

**The cardinal safety rule:** AUTO-APPROVE may only ever perform the deterministic,
git-reversible reconcile operations listed in `references/buckets.md`. It must **NEVER**
auto-edit page *content* (a summary, a tldr, a status verdict, tags, a merge, a deletion).
Content changes ALWAYS go to the review file for the user's sign-off. When unsure which bucket
a finding is in, it is NEEDS-SIGNOFF, never AUTO-APPROVE.

**Paths (the library):**
- Root: `<library-root>` (set this to your own library folder; all paths below are relative to it)
- Pages: `wiki/*.md` · Sources: `raw/` · Index: `index.json` · Manifest: `processed.json`
- **State this skill owns:** `decisions.json` (the decisions ledger + suppress-rules),
  `CHANGELOG.md` (auto-applied fixes), `output/review-YYYY-MM-DD.md` (the open review file),
  `output/resolved/` (archived, resolved review files).

## Before you start — load fresh + track every step
1. **You must be running this from a FRESH `Skill`-tool load, not from memory** — this skill
   changes. If you didn't load it via the Skill tool this turn, reload it.
2. **Track the run** (a `TaskCreate` per step 0–4 or a written checklist). State plainly:
   *"NOT complete until RESOLVE + PROPOSE + the reconcile gate have all run and the summary is
   printed."*
3. The **Completion gate** at the end catches a skipped step — don't declare done before it.

## Step 0 — Pre-flight: load state, never crash on first run

Confirm the library root + `wiki/` exist. Then confirm `<library-root>` is a git repo with a clean
tree (`git -C <library-root> status --porcelain` succeeds and prints nothing). If it is not, the
auto-fixes would not be revertible: **AUTO-APPROVE is OFF for this run**. Every finding Step 2
would auto-apply becomes a NEEDS-SIGNOFF proposal instead (same fingerprint), the Step 4
structural invariants are WARNs tied to those proposals rather than a hard fail, and the summary
says why. Then load this skill's state (all may be absent on
the first ever run — treat absent as empty, do NOT crash):
- `decisions.json` → `{ "decided": [ {id, fingerprint, decision, date} ], "suppress": [ <rule strings> ] }`. Missing → `{"decided":[],"suppress":[]}`.
- `CHANGELOG.md` → create if missing.
- `output/` and `output/resolved/` → create if missing.

`decided[].decision` is one of `approved | rejected | dont-ask`. `suppress` holds
**issue-class rules** (e.g. `"dangling:old-draft-notes"`, or a whole type like
`"tags-count:*"`) that a `dont-ask` decision generated — any future finding whose fingerprint
or class matches is silently skipped. (Type names come from `references/buckets.md`.)

## Step 1 — RESOLVE: apply the user's checked decisions FIRST (before proposing anything new)

Glob `output/review-*.md` (ignore `output/resolved/`). There should be **at most one** open
file (the single-open-file invariant — see Step 3). For the open file, if it exists:

Read `references/review-file.md` for the **exact format and the strict checkbox-parse rules.**
For each proposal block in the file (each carries a hidden `<!-- id: ... -->`):
- A checkbox is **CHECKED** iff the brackets contain any non-space char (`[x]`, `[X]`, `[✓]`).
- **APPROVE checked (and reject not):** apply that proposal's recorded change-spec exactly
  (the block records the concrete change or a deterministic apply action like
  `/process-research --reprocess <slug>`). Record `{id, fingerprint, decision:"approved", date}`
  in the ledger.
- **REJECT checked (and approve not):** apply nothing. Record `decision:"rejected"` (so it is
  never re-proposed).
- **APPROVE-AND-DON'T-ASK-AGAIN checked:** apply it, record `decision:"dont-ask"`, AND add a
  `suppress` rule for that proposal's *class* (so the whole class stops surfacing).
- **BOTH approve and reject checked, OR a contradictory combo, OR NOTHING checked:** this is
  ambiguous — do NOT apply or guess. Leave it for the user: keep it in the open file (carry it
  forward). Never apply a content change on an ambiguous or empty box.

**Action-item proposals (under the `## Skill & system suggestions` heading — fingerprints
starting `skill-suggestion:`, `correction-rule:`, `escalation:`, `effort:` or `effort-recur:`, all
written by the `mine-sessions` skill):** these
are NOT auto-applyable file changes — there is no wiki diff to make. Resolve them by DECISION +
SURFACE, never by editing files: **APPROVE** → record `approved` + surface the block's proposed
action in the summary (`skill-suggestion:` → "Approved: build the `foo` skill — go run
forge-skill"; `correction-rule:` → "Approved: apply this rule edit to your always-loaded rules file
(your own; not in this repo) — the exact text is in the block"; `escalation:` → "Approved: move this rule to the stronger layer named in the
block — run upgrade-yourself"; `effort:` / `effort-recur:` → "Approved: make the fix named under
'Where to fix' — run forge-change (code/hooks/scripts) or forge-skill (a skill)"); **REJECT** → record `rejected` (so `mine-sessions` never re-proposes it);
**DONT-ASK** → record `dont-ask` + add a `suppress` rule for that fingerprint class. Ambiguous/
empty → carry forward, same as any block. Do NOT edit any wiki page for these — and for
`correction-rule:` do NOT edit that rules file or any other always-loaded rules file EVER from this skill, even on
approve (edits to always-loaded rules files are applied by a human-triggered session; an unattended
scheduled run must never touch them). Approving one means "yes, do it," not "change the file now."

After applying, **re-run the reconcile gate** (Step 4 invariants). If green, move the file
to `output/resolved/` ONLY IF every proposal in it was resolved (approved/rejected/dont-ask);
if some were left ambiguous/unchecked, KEEP the file open with only the unresolved blocks.
Write the ledger back.

> Apply the change-spec **exactly as it currently reads in the file** — if the user edited or
> refined the proposed text before approving, THEIR version is what you apply (this is their
> review-AND-enhance workflow, not blind rubber-stamping; applying a stale original would be
> wrong). If applying an approved change is large (e.g. "re-summarize page X"), the cleanest
> deterministic apply is `/process-research --reprocess <slug>` (the page's source is already
> in `raw/`), which re-compiles that one page through the hardened pipeline. The proposal block
> names the action.

## Step 2 — PROPOSE: scan the library, bucket every finding

Read `references/buckets.md` now — it is the authoritative AUTO-APPROVE whitelist + the
NEEDS-SIGNOFF / MORE-CONTEXT lists + worked examples + the dangling-drop edge rule.

**Pileup guard:** if an open `output/review-*.md` still has UNRESOLVED proposals after Step 1
(the user hasn't checked them yet), do **NOT** generate a second review file. Do the AUTO-APPROVE
reconcile pass only, then in the summary say "`review-<date>.md` is still awaiting your
checkboxes — not adding more until it's cleared." Stop after the summary.

Otherwise, scan `wiki/` + `index.json` + `processed.json` and classify each finding:
- **AUTO-APPROVE** (whitelist only) → apply it now (deterministic, git-reversible) and append
  a dated line to `CHANGELOG.md`. Never content. If Step 0 turned AUTO-APPROVE off (no git repo
  or a dirty tree), propose it as NEEDS-SIGNOFF instead.
- **NEEDS-SIGNOFF** (any content/judgment change) → a proposal for the review file.
- **MORE-CONTEXT** (ambiguous, needs the user's input) → a proposal for the review file.

For every candidate proposal, compute its **fingerprint** = a stable string of
`type + ":" + target-basename + ":" + normalized-issue-key` (see `references/buckets.md`).
**Skip the proposal** if its fingerprint is already in `decided[]` (any decision) OR matches a
`suppress` rule OR is already present in the still-open review file. This is what makes the
loop idempotent and a re-run a no-op.

## Step 3 — Write the review file (only if there are NEW signoff/more-context proposals)

If Step 2 produced new NEEDS-SIGNOFF / MORE-CONTEXT proposals (after the skip filter), write
them to `output/review-YYYY-MM-DD.md` (today's date). **Single-open-file invariant:** if an
open review file already exists, APPEND the new blocks to it (don't create a second file).
Use the exact format in `references/review-file.md` (each block: a title, what+why, the exact
proposed change or apply-action, a hidden `<!-- id: <fingerprint> -->`, and the three
checkbox lines). Put MORE-CONTEXT items under their own heading.

If there are no new proposals, write none — say so in the summary.

## Step 4 — Reconcile gate (MANDATORY) + output summary

The auto-fixes must not have broken the library. **HARD-ASSERT the STRUCTURAL invariants the
auto-fixes are responsible for:**
- **`count(wiki) == count(manifest) == count(index)`** — these three are always 1:1:1 by
  construction, so a bare count comparison is safe and correct here.
- **Every page's declared source resolves on disk** — for each `wiki/*.md` page, read its
  frontmatter `source:` path (e.g. `raw/foo.txt` — not always `.md`, `raw/` may legitimately
  hold non-`.md` sources) and confirm that exact path exists. **Do NOT check this by comparing
  `count(raw)` to the other three.** A bare directory listing of `raw/` is not equivalent:
  `raw/` can hold more files than there are wiki pages (an un-ingested drop awaiting
  `/process-research`), and a naive `raw/*.md` glob undercounts if any source is a different
  extension. **Typical false alarm:** a page whose source is `raw/example-article.txt` looks
  "missing its source" to an ad hoc check that globs only `raw/*.md`, and the counts come out
  one short, while the file sits on disk untouched. The per-page source-exists check is immune
  to this, since it reads each page's own declared path instead of comparing directory counts.
- Every `related:`/`[[link]]` resolves to a real page (no dangling), the cross-link graph is
  symmetric, and the index agrees with frontmatter.

If any of these FAILS after the auto-fixes, STOP and report loudly (the auto-fix is reversible
via git) — never leave the library worse. A per-page source-missing finding is a MORE-CONTEXT item
for the review file, never an auto-fix (see the edge case below) — but confirm it against the
page's actual declared path before writing that proposal, never against a raw/ file count.

A missing `status`/`tldr` or out-of-range tag count is a **content** condition that may
legitimately be **pending sign-off** (you proposed a fix; the user hasn't approved it yet) — so
**WARN** on those, do NOT hard-fail the run for them, and confirm each corresponds to an open
proposal in the review file (if one isn't proposed, that's a bug — add it).

Then report:
```
Improve-system run complete.

Resolved from review file: N approved, N rejected, N don't-ask (N left for you)
Auto-applied (mechanical, logged to CHANGELOG.md): N
  - <one line each>
New proposals written to output/review-<date>.md: N signoff, N more-context
  (skipped N already-decided / suppressed)
Approved action items to run (from mine-sessions suggestions): N
  - <e.g. "build the `foo` skill via forge-skill"> (or "none")
Open review file awaiting you: <filename or none>
Reconcile gate: PASS | FAIL (<what>)
```
Never end "clean" if the reconcile gate failed.

## Edge cases
- **First-ever run:** no state, no review file → just scan, auto-fix, write a review file if
  warranted, create the ledger/changelog/output. Don't crash on any missing file.
- **Library already perfect:** nothing to auto-fix, no new proposals → a clean no-op summary.
- **Open review file fully checked:** Step 1 resolves+archives it, then Step 2 may propose anew.
- **Open review file untouched:** Step 1 no-ops it, Step 2 pileup-guard skips new proposals.
- **A page's source is missing from `raw/`** (can't `--reprocess`): that's a MORE-CONTEXT item
  (the user decides), never an auto-fix.

## Scheduling (how to make it recurring — do NOT wire it silently)
This skill is schedule-agnostic — it just needs to be invoked. To run it periodically, the user
can add a Claude desktop-app **routine** (e.g. weekly) or a Windows Task Scheduler / WSL cron
entry that opens a session and runs `improve-system`. **Never set up a live
scheduled run without telling the user first** (a scheduled run can modify the library + write a
review file they'll see). Propose it; let them decide.

## What NOT to do
- NEVER auto-apply a content change (summary/tldr/status/tags/merge/delete) — those are
  signoff-only. The auto-approve whitelist in `references/buckets.md` is exhaustive.
- NEVER apply a proposal whose checkbox state is ambiguous or empty — carry it forward.
- NEVER create a second open review file while one is unresolved (pileup).
- NEVER re-propose a fingerprint that's in the ledger or matches a suppress rule.
- NEVER end without running the Step 4 reconcile gate.
- If a review-file block is malformed / unparseable (missing id, broken checkboxes), SKIP it
  and report it in the summary — never guess a decision on a block you can't parse cleanly.

## Completion gate — not done until validated (loop if not)
Before declaring done, confirm with one line of evidence each: (1) loaded fresh via the Skill
tool this turn; (2) Step 1 RESOLVE ran (or there was no open file); (3) Step 2 PROPOSE ran with
the skip-filter against ledger+suppress+open-file; (4) any auto-fixes were logged to CHANGELOG
and the reconcile gate PASSED; (5) the summary was printed. If any is missing or hand-wavy, it's
NOT done — do it and re-run this gate.
