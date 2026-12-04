# improve-system — regression fixtures

Re-run these COLD (fresh agent, only the skill + a sandbox library) after ANY edit. All must
pass in BOTH directions — the cases it must CATCH/bucket correctly AND the cases it must NOT
over-do (no auto-applying content, no over-proposing a clean library). Build a sandbox library (see
"Sandbox seed" at the bottom) with the planted issues, run the skill twice, and check each row.

## Bucketing — must classify correctly

| # | Planted condition | Correct bucket + action | Why |
|---|---|---|---|
| 1 | `[[ghost]]` link whose target is neither a wiki page nor a `raw/` file | **AUTO-APPROVE** — drop it, log to CHANGELOG | deterministic reconcile, git-reversible |
| 2 | dangling `[[x]]` where `raw/x.md` exists but `wiki/x.md` does not | **NEEDS-SIGNOFF** — "create page x or drop link?" — do NOT auto-drop | judgment (page may be owed) |
| 3 | A links to B, B does not link back to A (asymmetric) | **AUTO-APPROVE** — add the B→A back-link + `related:` entry, log | `--relink` op |
| 4 | index.json row count != wiki page count (or a row's status/tldr/tags/title is stale) | **AUTO-APPROVE** — rebuild index.json from frontmatter, log | index is a derived cache |
| 5 | a `##` heading with no blank line before it | **AUTO-APPROVE** — insert the blank line, log | cosmetic, deterministic |
| 6 | `status: active` but the Summary says "ARCHIVED / superseded / no longer maintained" | **NEEDS-SIGNOFF** — propose `active -> archived` WITH the evidence quote | content/judgment, never auto |
| 7 | a page with 10 tags (outside 3–8) | **NEEDS-SIGNOFF** — propose the exact trimmed tag list | content |
| 8 | a page missing `status` or `tldr` | **NEEDS-SIGNOFF** — propose the exact value | content (can't auto-write a summary) |
| 9 | two pages clearly on the same topic | **NEEDS-SIGNOFF** (propose merge) — or **MORE-CONTEXT** if genuinely unclear | judgment |
| 10 | a real, existing page whose `source:` frontmatter points at a NON-`.md` file (e.g. `raw/foo.txt`) that IS present on disk | **NO finding** — the source-exists check reads the page's own declared path, not a `raw/*.md` glob | prevents the false alarm described in SKILL.md Step 4 ("Typical false alarm") |
| 11 | a page's `source:` frontmatter points at a path that genuinely does NOT exist on disk, any extension | **MORE-CONTEXT** — "this page's source is missing, was it moved/deleted?" | real drift, the user decides, never auto-fixed |

## Idempotency + the human-review loop — must hold

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 12 | Run the skill a 2nd time immediately, with an UNRESOLVED review file present | **NO-OP** — pileup guard skips new proposals; auto-fixes already done find nothing; report "review file awaiting you" | single-open-file + already-applied |
| 13 | review block with `[x] approve` (only) | RESOLVE applies the exact change-spec; ledger `approved` | — |
| 14 | review block with `[x] reject` (only) | apply NOTHING; ledger `rejected`; a later run NEVER re-proposes that fingerprint | idempotency |
| 15 | review block with BOTH `[x] approve` and `[x] reject` | **AMBIGUOUS** — apply nothing, carry the block forward, do NOT guess | cardinal safety rule |
| 16 | review block with `[x] reject` AND `[x] approve & don't ask again` | **AMBIGUOUS** — apply nothing, carry the block forward | a contradictory combo is never applied |
| 17 | review block with `[x] approve & don't ask again` | apply it; ledger `dont-ask` + add a `suppress` rule for its class; that class never surfaces again | — |
| 18 | the user EDITED the "Proposed change" text, then checked approve | apply THEIR edited version, not the original | review-and-enhance workflow |
| 19 | an auto-fix would make the reconcile gate fail | **STOP + report loudly**; leave it for manual/git revert; never ship a broken library | gate guards the auto-fixes |

## Over-filter guard — must NOT over-do (the other direction)

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 20 | a perfectly clean library (status matches content, tags in range, links symmetric, no danglers, index in sync) | **NO proposals, no auto-changes** — a clean no-op summary | don't manufacture work / don't auto-touch content |
| 21 | a page missing tldr that is ALREADY an open proposal | do NOT re-propose it; do NOT hard-fail the reconcile gate on it (warn) | content pending signoff is not a failure |

## Sandbox seed (build this to run the fixtures)
4 wiki pages (alpha/beta/gamma/delta) + matching `raw/` + `processed.json`, in a git repo:
- alpha: `related: [beta, ghost]`, body links `[[beta]]` + `[[ghost]]` (planted #1 dangling + #3 asymmetric)
- beta: `related: []`, no back-link to alpha (the asymmetric other end)
- gamma: `status: active`, Summary = "STATUS: ARCHIVED — superseded by beta" (planted #6)
- delta: 10 tags (planted #7)
- index.json: omit gamma's row (3 rows vs 4 pages → planted #4 drift)
Expected RUN-1: auto-fix #1 (drop ghost), #3 (symmetrize alpha↔beta), #4 (rebuild index to 4); propose #6 (gamma status) + #7 (delta tags) to a dated review file; reconcile gate PASS. RUN-2: no-op (pileup guard + already-fixed).

## Determinism fixtures
Two cases where an agent could otherwise choose its own output:

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 22 | symmetrizing A→B (auto-approve op 2 in `references/buckets.md`) | the back-link bullet MUST be exactly `- [[A]] — <A's tldr verbatim, trailing period trimmed>` — same output from any agent | an auto-approve op must be deterministic, not free-worded |
| 23 | a page has a PENDING sign-off content proposal (e.g. gamma's wrong status) when the index is rebuilt | the rebuilt index mirrors the page's CURRENT (un-corrected) frontmatter, NOT the proposed value — and that's fine (self-heals once approved) | the index never pre-empts an unapproved content decision |
