# Review file — exact format, strict checkbox parsing, and how RESOLVE applies it

The review file is the human-in-the-loop surface. It lives at
`<library-root>/output/review-YYYY-MM-DD.md` (`<library-root>` is the library folder you set). There is **at
most one open review file at a time** (the single-open-file invariant). The user edits it by
checking boxes; a later run reads their decisions and applies them.

## Exact format to WRITE

```markdown
# Research-library review — YYYY-MM-DD

How to use: check ONE box per item below, then re-run `improve-system` (or just say "apply my
review"). Approve = do it. Reject = never propose it again. Approve & don't ask again = do it
AND stop flagging this whole class. Leave an item unchecked to decide later — it stays here.

## Needs sign-off

### [1] <short title>
<!-- id: <fingerprint> -->
**What + why:** <one or two lines>
**Proposed change:** <the exact change — e.g. "set status: archived (page says 'Superseded by
the v2 notes')"  — OR a deterministic apply-action e.g. `/process-research --reprocess <slug>`>

- [ ] approve
- [ ] reject
- [ ] approve & don't ask again

### [2] <next item> ...

## More context needed

### [A] <short title>
<!-- id: <fingerprint> -->
**Question:** <what you need the user to decide, with the relevant facts>
**Your answer:** _____________________________________________
```

Rules for writing:
- Every block carries a hidden, stable `<!-- id: <fingerprint> -->` (from `references/buckets.md`).
- `Proposed change` must be **self-contained**: either the literal diff to make, or a single
  deterministic command (`/process-research --reprocess <slug>`). Never write a vague
  "improve this" — a *different cold session* must be able to apply it without re-deriving.
- Needs-signoff items get the three checkboxes. More-context items get a free-text answer line
  (no checkboxes — they're questions, not apply-able decisions).
- When APPENDING to an existing open file (more proposals found on a later run), add new blocks
  under the right heading; never start a second file.
- **Same-day handling:** the open-file glob ignores `output/resolved/`. So if today's review
  file is still OPEN, append to it; if today's file was already resolved + archived to
  `resolved/` earlier today, the glob finds no open file → write a fresh `review-<date>.md`
  (the archived copy stays untouched in `resolved/`). When that second file is archived later,
  `resolved/` already holds a file of the same name, so archiving adds a suffix (see Archiving).

## Strict checkbox PARSING (how RESOLVE reads the user's edits)

A checkbox line looks like `- [<c>] <label>`. The box is **CHECKED** iff `<c>` contains any
non-whitespace character (`[x]`, `[X]`, `[✓]`, `[√]` all count); **UNCHECKED** iff `<c>` is
empty or whitespace (`[ ]`).

Per needs-signoff block, read its three boxes and decide:
| approve | reject | don't-ask | → decision |
|---|---|---|---|
| checked | unchecked | unchecked | **APPROVE** — apply the change; ledger `approved` |
| any | unchecked | **checked** | **DONT-ASK** — apply the change; ledger `dont-ask` + add a `suppress` rule for its class |
| unchecked | checked | unchecked | **REJECT** — apply nothing; ledger `rejected` (never re-propose) |
| checked | checked | (either) | **AMBIGUOUS** — do nothing, carry the block forward, do NOT guess |
| unchecked | checked | checked | **AMBIGUOUS** (reject vs approve-and-don't-ask) — same as above |
| unchecked | unchecked | unchecked | **PENDING** — carry forward (the user hasn't decided yet) |

**Never apply a content change on an AMBIGUOUS or PENDING box.** That is the cardinal rule —
a wrong auto-apply on a judgment call is exactly what this human-review layer exists to prevent.

For **more-context** blocks: if `Your answer:` has real text, surface that answer in the run
summary so the agent (or the user) can act on it conversationally + (optionally) turn it into a
concrete needs-signoff proposal next run. Do not try to auto-apply free-text answers.

## Archiving

After RESOLVE: if EVERY block in the file was resolved (approved / rejected / dont-ask, or a
more-context answered + acted), move the file to `output/resolved/` (it's a dated record of
decisions — keep it, it's git-tracked). Never overwrite a file in `resolved/`: if
`resolved/review-<date>.md` already exists, save it as `review-<date>-2.md` (then `-3`, and so
on, using the first free name). If ANY block was ambiguous/pending/unanswered, keep
the file open with only the unresolved blocks remaining, so the user still sees exactly what's
outstanding.
