---
name: propagate-fact
description: >-
  Propagate a CHANGED fact/value to every place it lives: after the user changes a load-bearing value
  (a free-trial length / a limit / a threshold, a price, a name, an
  email, a URL, an env-var value), reflect it across ALL copies: CLAUDE.md files, system prompts,
  config, docs, and memory. Use this WHENEVER the user says a value CHANGED and wants it updated
  everywhere: "I changed the free trial to 30 days, update everywhere", "propagate this", "update X
  across all the docs/prompts/CLAUDE.md", "I updated the rate limit, find every place it's
  referenced", "find stale copies of the old value", or they worry a stale copy is lurking. Greps the LIVE tree (backups + archives
  excluded), classifies each hit, DRY-RUN first, backs up, applies only what the user approves,
  verifies. NOT for a brand-new fact with no prior value to replace (normal editing), and NOT for
  renaming code symbols across a codebase (a refactor/IDE job).
---

# Propagate Fact — change one value once, update every copy safely

When the user changes a load-bearing value — say a free-trial length from 14 to 30 days —
that number is echoed in dozens of places: the config the system reads, CLAUDE.md,
system prompts, design docs, memory files. The user changes the source, then has to hunt down
every stale copy by hand, and a hunt done by memory misses copies. A stale value left in a
**live prompt or doc** isn't cosmetic: it can mislead a customer or a live system. This skill does the complete, safe sweep so nothing is
missed **and** nothing is wrongly overwritten.

## Why this is dangerous work (read before running)
You are **editing real files in live systems** (a live system's repo, memory that governs
every session). Two ways to cause damage, both guarded below:
1. **Corrupting history** — blindly replacing "everywhere" would rewrite dated backups and
   historical records, destroying the very thing that makes them useful.
2. **Bad global replace** — a bare value (`14`, `14 days`, "Sam") appears in unrelated
   contexts; replacing it globally breaks things that were never about this fact.
The whole design below exists to prevent these: **classify before touching, dry-run before
applying, back up before editing, verify after.**

## The four cardinal rules (never violate)
1. **NEVER edit a frozen backup or snapshot.** `backups/`, `*_pre_*`, `*_YYYYMMDD*`
   snapshot dirs, and `.git/` are photographs of the past — editing one destroys it. Hard
   exclude (see `references/scope-and-exclusions.md`).
2. **NEVER rewrite a dated / past-tense historical record.** "On `<date>` we set it to 14 days"
   was TRUE then; changing it to 30 falsifies the record. Preserve it. Only **present-tense
   current-state** claims ("the free trial *is* 14 days") get updated.
3. **NEVER apply an edit without a dry-run the user approved.** No blind find-replace, ever.
   Show every proposed edit with context; the user approves all / per-file / per-hit.
4. **ALWAYS back up before applying and verify after.** Back up each file you'll edit;
   after applying, re-grep to confirm the old value is gone and the new value is present in
   exactly the approved files.

## Before you start — load fresh + track every step
1. **Run from a FRESH `Skill`-tool load, not from memory** — this skill changes.
2. **Track the run** — a `TaskCreate` per step (1–8) or a written checklist. State plainly:
   *"NOT complete until the dry-run was approved, edits applied to ONLY approved hits,
   verification passed, and the report + external checklist were printed."*
3. The **Completion gate** at the end catches a skipped step — don't declare done before it.

## Step 1 — Capture the change precisely (ask if any of these is unclear)
Get, from the user or the conversation:
- **The FACT / label** — the concept, in the user's words ("free-trial length", "rate limit",
  "plan seat limit", "support email"). This anchors the search — you never search a bare value.
- **OLD value → NEW value** — the exact strings changing (`14 days` → `30 days`; `Sam` → `Sammy`;
  `5 seats` → `10 seats`). If they give only the new value, ASK for the old one — you can't find
  copies of a value you don't know.
- **Is the value a credential?** (an API key, token, password, or any secret-looking env-var
  value.) If so, do NOT propagate it into docs, prompts, or memory — copies should name the env
  var, not hold the secret. In the dry-run and report, mask it (show `<secret>`, never the
  value), and keep the Step 6 backup out of version control (git-ignored, or outside the
  project tree) so the old secret isn't committed.
- **SCOPE** — which project/tree (one repo, another app, your shared rules and
  memory files, "everywhere"). Default to the project of the current session; if the user names a
  value that clearly lives elsewhere (another project's value while in this folder), confirm the scope.
- **Whether the authoritative source is already changed.** Ask: "did you already change the
  actual config the system reads, or do you want me to change that too?" This decides
  whether the config file is a hit-to-update or the reference-of-truth.

## Step 2 — Derive search terms (variants, never the bare value alone)
From the label, derive every naming variant the value could appear under:
- Case/format variants: `free trial` · `free_trial` · `freeTrial` · `FREE_TRIAL`
  · `TRIAL_DAYS` / `TRIAL_LENGTH_DAYS` · abbreviations the user uses ("trial", "trial len").
- The OLD value in its formats: `14 days` · `14-day` · `14` · `two weeks` — a value can be written
  several ways; list the ones plausible for this fact, but always paired with a label
  variant (co-occurrence), never matched bare.
Record the variant list so the report can show what was searched (and the user can add one you
missed).

## Step 3 — Scope the tree + grep (LIVE only)
Read `references/scope-and-exclusions.md` for the exact exclusion set, then grep the scoped
tree for **label-variant AND old-value co-occurrence** (same line or same nearby block).
- HARD-EXCLUDE the frozen/backup/vcs paths from that reference — never even show them.
- `docs/archives/` (and similar superseded-but-not-frozen dirs): do NOT list every hit;
  **count them** and report "N archive hits — historical, skipped by default; say 'include
  archives' to review them." Nothing hidden, preview not drowned.
- Capture, per hit: file path, line number, and the surrounding line/sentence (needed for
  classification + for the user to judge).
- **Zero in-scope hits:** don't stop silently — report "no live occurrences of `<label>` +
  `<OLD>` found in `<scope>`." The value may live only in the authoritative source (already
  changed) and/or external surfaces, so STILL run Step 4's external-surface check and hand
  over any checklist. Also double-check you didn't mis-derive a variant (offer the searched
  list so the user can add one).

## Step 4 — Classify every hit: four buckets, plus UNSURE
This is the load-bearing judgment. For each hit, read its surrounding context and put it in one of
the four buckets below, or mark it UNSURE when none clearly fits:
- **CURRENT-STATE (→ propose UPDATE):** a present-tense claim of how things work now
  ("the free trial **is** 14 days", "we **offer** a 14-day trial", a config line the running system reads,
  a prompt that tells a model the current value). These are what go stale → update.
- **DATED-HISTORICAL (→ PRESERVE, skip by default):** a past-tense / dated statement of what
  was true at a point in time ("on `<date>` we **set it to** 14 days", "at launch it **was** 14 days",
  a changelog or decision-log entry). Updating falsifies the record. Skip unless the user overrides.
- **AUTHORITATIVE-CONFIG (→ FLAG loudest):** the actual file the system reads (env, config
  `.py`, `.env`, settings). If the user already changed it, it should already show the NEW value
  — if it still shows OLD, flag "your source-of-truth still says 14 days — did the real change land?"
  If the user asked you to change it too, it's the highest-stakes edit (live behavior) — flag it.
- **EXTERNAL / UNREACHABLE (→ CHECKLIST):** a place the value lives that you can't grep/edit
  (a public profile page, a PDF, an external dashboard, a third-party listing).
  Collect these into a manual checklist for the user.
- **UNSURE (→ SHOW, ask):** when a hit's bucket is genuinely ambiguous, mark it **UNSURE** and
  show it; never guess a silent update. See `references/scope-and-exclusions.md` for tense/intent cues + examples.

## Step 5 — Dry-run report (nothing edited yet)
Present, grouped and scannable:
```
Propagate: <label>  <OLD> -> <NEW>   scope: <tree>   searched: <variant list>

TO UPDATE (current-state)  — N hits in M files
  <file>:<line>   <context, OLD value highlighted>  -> <NEW>
  ...
AUTHORITATIVE CONFIG — <file> : <flag: already NEW / still OLD / you asked me to change it>
PRESERVE (dated-historical) — N hits, skipped by default
  <one-line each, or a count if many>
UNSURE — needs your call — N hits
  <file>:<line>  <context>  — why unsure
EXTERNAL / MANUAL CHECKLIST — you'll need to update these yourself
  [ ] <public profile / PDF / dashboard ...>
ARCHIVES — N hits, historical, skipped (say "include archives" to review)
```
Then ask: **approve all TO-UPDATE, or pick per-file / per-hit? and any UNSURE/PRESERVE you
want included?** Wait for their answer. Do not edit before it.

## Step 6 — Back up, then apply ONLY approved hits
- Back up each file about to change: copy to a dated `backups/propagate-fact-<label>-<date>/`
  under the project (or the project's existing backup convention), preserving relative paths.
  (You are creating a NEW frozen backup — that's fine; you never edit an existing one.)
  Make sure that backup folder is git-ignored (or put it outside the project tree) so it is
  never committed — required when the files hold a credential.
- Apply each approved edit with an exact, context-anchored replacement (match the label+value
  region, not a bare global replace). Skip everything not approved.

## Step 7 — Verify against the change (don't just assert it)
Re-grep the approved files: confirm the OLD value is **gone** from each approved hit and the
NEW value is **present**. Confirm NO file outside the approved set changed (diff the tree, or
re-grep the preserve/archive set to prove they're untouched). If any approved hit still shows
OLD, or any excluded file changed, STOP and report loudly — do not claim success.

## Step 8 — Report + hand over the external checklist
Print: what changed (files + counts), what was preserved/skipped and why, where the backup
is, the verification result, and the **checklist of external updates** the user must make by hand.
End with the single recommended next step (usually: verify the live system picks up the config
change, if an authoritative-config file was edited).

## What NOT to do
- No blind global find-replace of a bare value. Always label-anchored + approved.
- Never edit a frozen backup, snapshot, `.git/`, or a dated-historical statement.
- Never apply before the dry-run is approved; never skip the backup or the verify.
- Don't force a config/behavior change the user didn't ask for — syncing descriptive copies is
  the default; changing the authoritative source is only on their explicit say-so.

## Completion gate — not done until validated (loop if not)
Confirm with one line of evidence each: (1) loaded fresh via the Skill tool this turn;
(2) change captured (label + old + new + scope); (3) grep ran with the frozen/backup
exclusions applied; (4) every hit placed in one of the 4 buckets or marked UNSURE (shown, not
guessed); (5) dry-run presented and **the user approved** before any edit; (6) backup made, then
ONLY approved hits edited; (7) verify passed (old gone / new present / nothing else changed);
(8) report + external checklist printed. Any missing/hand-wavy → NOT done; do it and re-run
this gate.

## References
- `references/scope-and-exclusions.md` — the exact exclusion patterns (frozen backups,
  snapshots, archives, vcs) + the current-state-vs-dated-historical tense/intent cues with
  worked examples. Read at Steps 3–4.
