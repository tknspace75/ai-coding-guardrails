# Buckets — what is AUTO-APPROVE vs NEEDS-SIGNOFF vs MORE-CONTEXT

## Contents
- AUTO-APPROVE — the EXHAUSTIVE whitelist (nothing else qualifies)
- NEEDS-SIGNOFF — content / judgment changes (→ review file, checkboxes)
- MORE-CONTEXT — genuinely ambiguous, needs the user's input (→ review file, free-text answer)
- Fingerprint — the idempotency key (must be STABLE across runs for the same issue)

The whole safety of this skill rests on this boundary. **When in doubt, it is NOT
auto-approve.** Auto-approve may only do deterministic, git-reversible *structural* fixes —
never anything that touches a page's *content* (its prose, numbers, tldr, status verdict, or
tags). Auto-fixes run only when SKILL.md Step 0 found the library to be a git repo with a clean
tree, so even they are revertible; otherwise every fix below becomes a NEEDS-SIGNOFF proposal.
Content is sign-off-only either way, because content is judgment.

## AUTO-APPROVE — the EXHAUSTIVE whitelist (nothing else qualifies)

These are exactly the deterministic operations `/process-research`'s `--relink` + reconcile
already perform. Apply them, then log a dated one-liner to `CHANGELOG.md`.

1. **Rebuild `index.json` from frontmatter** when it has drifted — i.e. its row count != the
   number of `wiki/*.md`, OR any row's `status`/`tldr`/`tags`/`title` disagrees with that
   page's frontmatter/H1. Frontmatter is the source of truth; the index is a derived cache, so
   a full regenerate is always safe. **Note:** the index always mirrors the page's CURRENT
   frontmatter — so if a page has a pending sign-off proposal (e.g. a status you're flagging
   for review), the rebuilt index reflects the *current* (un-corrected) value, not the proposed
   one. That is expected and self-healing: once the user approves and the change lands in
   frontmatter, the next rebuild picks it up. The index never pre-empts an unapproved decision.
2. **Symmetrize cross-links** — for every link `A -> B` (a `[[B]]` in A's `## Cross-references`
   or `B` in A's `related:`), ensure the inverse `B -> A` exists. Add `<A>` to B's `related:`
   array, and add the back-link bullet to B's `## Cross-references` in EXACTLY this form so the
   op is deterministic across agents: `- [[<A>]] — <A's tldr value, verbatim from A's
   frontmatter, trimmed of a trailing period>`. (Idempotent — skip if the `[[<A>]]` link is
   already present on B.)
3. **Drop a dangling link** — a `related:` / `[[x]]` target that is NOT an existing wiki
   basename → remove it from both `related:` and the body. **EXCEPTION (do NOT auto-drop, flag
   as NEEDS-SIGNOFF instead):** if `x` matches a file basename present in `raw/` that has no
   `wiki/x.md` — that link may mean "this page should be created," which is a judgment call.
4. **Normalize heading spacing** — ensure exactly one blank line before every `##` heading.

That is the complete list. If a fix is not one of these four, it is **not** auto-approve.

## NEEDS-SIGNOFF — content / judgment changes (→ review file, checkboxes)

Each becomes a proposal with the *exact* proposed change recorded (so a future cold session
applies a concrete diff, not a re-derivation):
- **L1 token-budget breach** (L1 = your always-loaded rules files)**:** check the sizes of your always-loaded rules files against their
  budgets. **Read the budget numbers from ONE place only**: the budget config the
  `context-budget-gate.js` hook enforces at write time (see `hooks/context-budget.example.json`). Never
  restate the numbers here. (Why: a number kept in several places drifts.) A breach -> a NEEDS-SIGNOFF proposal naming the file, the
  overage, and candidate incident-detail/worked-example blocks to EVICT to on-demand companion
  files, with a pointer left in place. Detection is mechanical; the eviction itself is ALWAYS a
  judgment proposal — L1 content is never auto-edited (the same rule as `correction-rule:`
  blocks). MOVE, never delete; a rule reinforced within the last ~2 weeks is never proposed for
  compaction. Before proposing a budget raise, look for genuine redundancy or a closed incident
  section to evict first.
- **Missing `status` or `tldr`** on a page → propose the exact value to add.
- **Tags out of the 3–8 range** → propose your best-judgment exact trimmed/expanded tag list
  (drop obvious filler, keep the descriptive tags). The user approves or edits it, so the specific
  choice is theirs to confirm — your job is to propose a sensible concrete list, not the final word.
- **Status verdict looks wrong** — page content says it was archived/superseded but
  `status: active` (or vice-versa) → propose `old -> new` with the **evidence quote** from the
  page.
- **Near-duplicate pages** (two pages on the same topic) → propose a merge (which into which,
  what to keep) — or flag keep-both if genuinely distinct (then it's MORE-CONTEXT).
- **Bloated / overlong page** → propose re-summarize via the apply-action
  `/process-research --reprocess <slug>` (deterministic), or a split.
- **Stale page** — its content contradicts a newer page, or its source in `raw/` is newer than
  `compiled:` → propose re-summarize (`--reprocess <slug>`).
- **Orphan / irrelevant page** → propose delete, with the reason.

## MORE-CONTEXT — genuinely ambiguous, needs the user's input (→ review file, free-text answer)

- Two pages overlap but it's unclear whether to merge or both are legitimately distinct.
- A status is genuinely ambiguous (e.g. `active` vs `reference`).
- (Not this bucket: a dangling link that might mean "create this page" is NEEDS-SIGNOFF, per
  the exception in auto-approve item 3 above.)
These are written as a **question with a free-text answer area** (not an apply-able checkbox) —
RESOLVE surfaces the user's answer for the agent to act on conversationally; it is not
auto-applied.

## Fingerprint — the idempotency key (must be STABLE across runs for the same issue)

`fingerprint = "<type>:<target>:<issue-key>"`, lowercased, where:
- **type** ∈ `{index-drift, asymmetry, dangling, heading-spacing, missing-status, missing-tldr,
  tags-count, status-verdict, duplicate, split, resummarize, delete, more-context, dup-merge}`
  (`dup-merge` blocks are authored externally by a duplicate finder — see the L2 duplicate-cleanup
  section below (L2 = your long-term memory service); their target is the sorted hash-prefix pair, e.g.
  `dup-merge:1a2b3c4d+5e6f7a8b`)
- **target** = the wiki page **basename** (slug), or `INDEX` for index-level issues. For
  PAIR issues (duplicate/merge), use BOTH basenames **sorted + joined with `+`** so the order
  can't change the fingerprint.
- **issue-key** = a short normalized descriptor: `status-verdict` → `active->archived`;
  `tags-count` → the count (`9`); `dangling` → the dropped target name; `duplicate` → empty
  (the sorted pair is already in `target`).

Examples:
- `status-verdict:release-notes:active->archived`
- `duplicate:acme-app-competitor-research+acme-app-pricing-strategy:`
- `tags-count:reputation-research:11`

**L2 duplicate-cleanup blocks (`dup-merge:<hash8>+<hash8>`):**
these are WRITTEN by an external duplicate finder (your own memory-consolidation job; not in
this repo and not part of this skill) into the same
review file, under `## Needs sign-off`, each with an embedded deterministic apply command
that takes the memory's content hash. RESOLVE treats
them like any other needs-signoff block: **APPROVE / DONT-ASK -> run the exact embedded command**
(it archives the full memory to a permanent JSONL archive BEFORE soft-deleting, and verifies both;
its exit code 0 = applied, non-zero = report the failure and leave the block open);
**REJECT -> ledger only** (the finder skips ledgered fingerprints, so it never re-proposes).
Never delete an L2 memory outside an approved dup-merge block's own command.

**Skip** any candidate proposal whose fingerprint is already in the ledger's `decided[]` (any
decision), matches a `suppress` rule, or is already a block in the still-open review file.
A `dont-ask` decision adds a `suppress` rule for the whole class — e.g. approving-and-don't-ask
on a `tags-count` proposal suppresses `tags-count:*` going forward (it means: stop flagging tag
counts). Generate the suppress rule as `"<type>:*"` unless a narrower target is
clearly intended.
