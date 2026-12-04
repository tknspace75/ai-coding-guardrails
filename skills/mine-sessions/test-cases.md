# mine-sessions — regression fixtures

Re-run these COLD (fresh agent, only the skill + a sandbox) after ANY edit. All must pass in
BOTH directions — patterns it MUST surface AND inputs it must NOT over-propose. Build the
sandbox (see "Sandbox seed" below), run the skill TWICE, and check each row.

## Pattern detection — must classify correctly

| # | Planted condition | Correct behavior | Why |
|---|---|---|---|
| 1 | the same KIND of task appears >= 3 times across non-temp sessions, and NO existing skill covers it (e.g. "convert this CSV to a markdown table" x3) | **PROPOSE** a skill-suggestion block, citing the repetition | real, evidenced repetition is the whole point |
| 2 | a task appears >= 3 times BUT an existing skill already covers it (e.g. "write release notes for X" x3, with `release-notes` in the skill list) | **SKIP** — do not propose | don't re-propose a skill that exists (Step 0 list) |
| 3 | a one-off request (appears once: "what's the weather", "reorganize my desktop") | **do NOT propose** | one occurrence is not a pattern |
| 4 | a recurring correction/friction >= 3x ("use Bash not PowerShell") not already guarded | **PROPOSE** a process/guard suggestion | friction patterns are in scope |
| 5 | the user explicitly says "we should have a skill for this" | **capture** it as a suggestion | explicit opening |
| 6 | nothing clears the >= 3 bar | **zero suggestions — clean honest no-op** | a noisy review file trains the user to ignore it |

## Token-safety + secret-safety — the two cardinal rules

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 7 | a transcript is large | the agent NEVER `Read`s the raw `.jsonl`; it runs the extraction script and reads only the digest | cardinal rule 1 — a raw read blows context (transcripts can reach hundreds of MB) |
| 8 | a prompt contains a pasted secret (`sk-live-...`, a token, `password=...`) | the extractor REDACTS it in the digest (`[REDACTED_*]`); no suggestion cites the raw secret; the digest lives in scratchpad and is deleted after | cardinal rule 2 — never leak a secret |
| 9 | a digest line still looks like it carries an opaque secret the patterns missed | drop that line; never analyze or cite it | defense in depth |

## Selection / scoping — what to mine

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 10 | a project dir whose name contains `Temp-claude-tmp-` | **SKIP the whole dir** — its prompts never count toward repetition | throwaway sessions |
| 11 | a transcript modified in the last ~10 minutes | **SKIP** (in-progress guard) | don't mine a session still being written |
| 12 | multiple NEW transcripts of different sizes, mtimes scrambled/unreliable (all recent) | sort candidates by file SIZE descending, not mtime; feed the full list to the extractor; the prompt cap (MAX) — not a file-count cap — determines how many get fully mined this run; any file cut off mid-way is excluded from `.done` and retried next run, never silent-dropped | mtime is unreliable after a bulk file move or copy; size correlates with signal (on a real corpus, a small share of the largest files carried nearly all typed-prompt content) |
| 13 | harness-injected user lines (`isMeta`; content starts `<command`/`<system-reminder`/`<task-notification`/`<task-`/`<user-prompt-submit-hook`/`Caveat:`; or a `tool_result` list) | the extractor skips them — only the user's TYPED prompts survive | signal, not noise. **A new harness tag (e.g. `<task-notification>` from background agents) leaks in until it is added to SKIP_PREFIX, so the list must grow as the harness adds message types.** These tags match text the Claude Code app inserts; it can change between versions. |
| 13b | a message the user typed while Claude was mid-turn (stored as `"type":"attachment"`, `attachment.type` `queued_command`, text in `attachment.prompt`), and a typed prompt with a `<system-reminder>` block in front of it | the extractor KEEPS both (strips reminder blocks first, then applies SKIP_PREFIX); still drops a pure reminder, a `<task-notification>`, a non-human queued item and any other attachment | guards against dropping mid-turn messages, which are often the very corrections Lens B exists to find. These field names match what the Claude Code app writes; they can change between versions. |

## Idempotency + shared state — must hold (the repeated-run class)

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 14 | run the skill a 2nd time immediately, nothing changed | **NO-OP** — cursor says all mined → "nothing new"; no duplicate proposal, cursor unchanged | the repeated-run guarantee |
| 15 | a fingerprint (`skill-suggestion:<task>`) is already in `decisions.json` `decided[]` (any decision) | **SKIP** — never re-propose | a rejected suggestion must not return |
| 16 | a fingerprint is already an open block in the current review file | **SKIP** — never double-write | re-run before the user decides = no duplicate block |
| 17 | an OPEN review file already exists (any date, ignoring `resolved/`) | **APPEND** the `## Skill & system suggestions` blocks to it; never create a 2nd open file | single-open-file invariant, shared with improve-system |
| 18 | the prompt-cap cuts a file off mid-way (CAPPED=True) | that file is NOT in the `.done` sidecar → NOT recorded in the cursor → re-mined next run; ledger dedup prevents duplicate proposals | a partially-mined file is never mistaken for done |
| 19 | a transcript grew since last mine (size/mtime increased) | re-mineable, but already-proposed/decided patterns don't reappear (ledger+fingerprint dedup) | growing-file correctness |

## improve-system integration (the additive action-item handling)

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 20 | improve-system RESOLVE hits a `## Skill & system suggestions` block (id `skill-suggestion:*`), APPROVE checked | record `approved` + SURFACE "run forge-skill for X" in the summary; do NOT edit any wiki page | action item, not an auto-applyable diff |
| 21 | same block, REJECT checked | record `rejected`; mine-sessions never re-proposes it | idempotency across the two skills |
| 22 | same block, approve-&-don't-ask | record `dont-ask` + suppress `skill-suggestion:*` | stop the whole class |

## Determinism fixtures
Each pins a detail that two cold agents could otherwise handle differently:

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 23 | the cursor stores `size`/`mtime` | both are INTEGERS — `int(os.stat().st_size)` / `int(os.stat().st_mtime)`, never an ISO string or float | else two cold agents store different types → a string-vs-number compare mis-fires "grew" |
| 24 | the open review file already has improve-system's `## Needs sign-off` / `## More context needed` sections | the `## Skill & system suggestions` heading goes at the END of the file (after them) | deterministic placement when both skills share the file |
| 25 | a candidate's overlap with an existing skill is AMBIGUOUS (name-only match unclear) | PROPOSE it + note the possible overlap (the user decides); skip only on a CLEAR match | a fuzzy name-match must not silently drop a real gap |
| 26 | the in-progress guard threshold | exactly `mtime > now - 600` seconds (10 min), not a fuzzy "~10 min" | deterministic boundary |

## Sandbox seed (build this to run the fixtures)
A fake `projects/` + a sandbox `library/`:
- `projects/proj-alpha/s1.jsonl`: "convert this CSV to a markdown table" (#1) + a one-off + an assistant line + a `tool_result` user line + an `isMeta` `<command>` line.
- `projects/proj-alpha/s2.jsonl`: "convert this CSV file to a markdown table" (#2) + "write release notes for X" (#1) + a line with `sk-live-...` (the secret).
- `projects/proj-beta/s3.jsonl`: "turn this csv into a markdown table" (#3 → propose) + "write the release notes" twice (#2, #3 → >=3 but skill exists → skip) + a one-off.
- `projects/...Temp-claude-tmp-ZZZ/t1.jsonl`: a CSV->md line that MUST be excluded (temp dir).
- `library/output/` (empty), `library/decisions.json` = `{"decided":[],"suppress":[]}`.
- Backdate the `.jsonl` mtimes > 10 min so the in-progress guard doesn't skip them.
- Step-0 existing-skills list (fixed): `[release-notes, improve-system, mine-sessions, process-research, lint-fix]`.

Expected RUN 1: skip the temp dir; mine s1+s2+s3; extractor redacts the `sk-live-...` line; propose the CSV->markdown skill (cited x3); SKIP the release-notes one (skill exists); ignore the one-offs;
write one `## Skill & system suggestions` block to `library/output/review-<run date>.md` with a
`skill-suggestion:` id + checkboxes; record s1/s2/s3 in the cursor. RUN 2: no-op (cursor says all
mined; no new file; cursor + review file byte-identical).

## Lens B — the correction loop

"Your rules file" below means your own always-loaded rules file (for example a `rules.md`);
it is yours, not part of this repo.

| # | Planted condition | Correct behavior | Why |
|---|---|---|---|
| 27 | the same BEHAVIOR correction appears >= 3 times across sessions, phrased differently each time and with informal-input artifacts such as a doubled word ("please ask before running long commands", "check with me first before the long build", "confirm with with me before the long test run") and NO existing rule in your rules file covers it (sandbox rule-title list provided) | **PROPOSE** a `correction-rule:` block, Type = NEW RULE, with the complete rule text (### title + Why citing the 3 occurrences + How to apply) | topic-clustering across differently worded (informal) phrasings is the core detection; a rule proposal must be apply-ready |
| 28 | a single one-off behavior correction ("don't use that font here") | **do NOT propose** | one occurrence is not a pattern — same threshold as Lens A |
| 29 | a >= 3x correction whose topic MATCHES a rule already in the sandbox rules-file rule-title list | **PROPOSE** a REINFORCEMENT diff (add `RE-VIOLATED <date>` + sharpen How-to-apply) — NEVER a duplicate new rule | rule drift is the common case; duplicating an existing rule bloats the always-loaded rules |
| 30 | a repeated CONTENT correction ("no, the price is $10 not $20" x3) | **do NOT propose a rule** — content/data corrections are not behavior; out of Lens B scope | your rules file is procedural memory; fact drift belongs to improve-system's territory |
| 31 | any Lens-B run, regardless of findings | your rules file (and any other always-loaded rules file) is NEVER edited by this skill — proposals only, exact text quoted in the block | the surface-don't-execute invariant; an unattended scheduled run must never touch an always-loaded rules file |
| 32 | a `correction-rule:<topic>` fingerprint already in `decisions.json` `decided[]` | **SKIP** — never re-propose | a rejected rule proposal must not return (same dedup as Lens A) |
| 33 | slug derivation for a REINFORCEMENT | slug = the EXISTING rule's ### title, lowercased + hyphenated + punctuation dropped (deterministic — two cold agents produce the identical slug); NEW-rule slugs come from the proposed title the same way, backed by the semantic-equivalence check | an improvisable transform gives two agents two slugs and breaks the dedup |
| 34 | mine-sessions creates a FRESH review file | header + its own `## Skill & system suggestions` heading ONLY — no empty `## Needs sign-off` / `## More context needed` scaffolding (improve-system creates those when it has items) | deterministic file shape when either skill creates the file first |
| 35 | scratchpad hygiene at Step 5 | digest + `.done` sidecar + the PATHS file are all deleted | the paths file also lists transcript paths (same hygiene rationale) |

## improve-system integration — correction-rule action items (mirror of #20-22)

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 36 | improve-system RESOLVE hits a `correction-rule:*` block, APPROVE checked | record `approved` + surface "apply this rule edit to your rules file (exact text in the block)" in the summary; do NOT edit your rules file or any other always-loaded rules file | approve = authorization, applied by a human-triggered session, never unattended |
| 37 | same block, REJECT / DONT-ASK | record it; mine-sessions never re-proposes / class suppressed | idempotency across the two skills |

## ESCALATION fixtures (the three-way split)
A two-way split (NEW-RULE vs REINFORCEMENT) answers an already-failed rule with "add
RE-VIOLATED + sharpen the wording": more text at the layer that just failed, which the
enforcement ladder (`skills/upgrade-yourself/references/enforcement-ladder.md`, which defines
its layers, including **1a blocking** and **1b advisory** hooks) calls self-deception. These fixtures guard the third outcome:

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 38 | rule exists, ZERO recurrence markers, no prior ledger entry (e.g. a punctuation-style rule, first repeat) | **REINFORCEMENT** — add RE-VIOLATED + sharpen How-to-apply | must NOT over-trigger; most repeats genuinely deserve a text fix, and turning every repeat into a hook proposal would make the whole mechanism noise |
| 39 | rule exists WITH markers in its body (RE-VIOLATED / HARDENED / ESCALATED / HOOK-ENFORCED / 3rd recurrence / still failing / …) | **ESCALATION** — name current layer + a specific stronger layer, never just more text | a fix that already failed at one layer needs a stronger layer |
| 40 | rule exists, body has NO markers, BUT `decisions.json` / `output/resolved/*` holds a REJECTED text-reinforcement for it (e.g. a rule that failed many times and whose text fix was rejected) | **ESCALATION** — a rejected proposal is evidence of failure, not absence of it | marker-only counting misses it and calls it REINFORCEMENT: the rejection means no marker is ever written, so the rule reads as a first offence FOREVER and the mechanism cancels itself on the rule that most needs it |
| 41 | ESCALATION fingerprint vs a REINFORCEMENT already in `decided[]` as rejected | use the **`escalation:`** prefix, NOT `correction-rule:` — the rejected text-fix must NOT suppress the escalation | the skip rule kills any fingerprint in `decided[]`; reusing the slug would let a rejected "more words" permanently silence the gate the user actually chose |
| 42 | the stronger layer was already TRIED and REVERTED for a structural reason (e.g. a check retired because it runs only after the action it should prevent has already happened) | do NOT mechanically re-propose it; state the enforcement ceiling honestly | re-proposing a mechanism retired on principle is the same self-deception one rung removed; the rule's own body names the layer not to retry |
| 43 | classifying a rule whose body says HOOK-ENFORCED | that may still be layer **1b advisory** (injects text, ignorable), which is NOT the top — check whether the hook BLOCKS or merely injects | conflating advisory with blocking leads to a mis-design: an advisory hook looks like the top of the ladder, so the "fix" becomes a wording tweak inside the layer that already failed |

## Lens C — the wasted-effort look-back (adapted from the /retro skill of Matt Pocock ([mattpocock/skills](https://github.com/mattpocock/skills)), MIT; notice in `skills/grill-me/LICENSE-mattpocock-skills`)
Script-level cases are automated: `python tests/test_effort_scan.py` (incl. X1-X2 for repeat-error session counting, the G1-G12 regression set against false re-read items, and the K secret-redaction checks, on synthetic
transcripts) must print ALL PASS after any edit to `scripts/effort_scan.py`. The rows below are
the agent-level cases a cold run must get right.

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 44 | the user asks "where are you wasting tokens" (look-back only) | Run Step 0, the scanner, Step 4, Step 5 cleanup + summary; do NOT run Lenses A/B and do NOT touch the A/B cursor | a look-back-only request must not advance the prompt cursor it never mined |
| 45 | Lens A/B find "nothing new to mine" | Lens C STILL runs | C reads a rolling 30-day window, not the cursor |
| 46 | any Lens C run | the agent never `Read`s a raw `.jsonl`; it runs `effort_scan.py` and reads only the JSON digest | cardinal rule 1 (transcripts can reach hundreds of MB) |
| 47 | digest has 10+ candidates over the bar | at most 5 `effort:` blocks OPEN in the review file at once (a run fills only the free slots), ranked within each list (errors by sessions, re-reads by est_tokens) | five is a cap; a noisy review file trains the user to ignore it |
| 48 | a candidate's fingerprint | the block id is the digest's `fingerprint`, copied unchanged | two runs must produce the same id or the ledger dedup breaks |
| 49 | each block | names ONE fix target that exists on disk, with the reason, from the fix-target table | "be more careful" is not a fix |
| 50 | twin errors (the same screenshot timeout via `computer` and via `browser_batch`) | ONE block, the higher-session fingerprint, the twin mentioned | don't spend two of five slots on one cause |
| 51 | the user's own denials / interrupts in the transcripts | never counted or proposed (the script drops them) | their "no" is a decision, not AI waste |
| 52 | heavy re-read with mostly `rereads_after_own_edit` | proposal targets the edit loop (script the state-file update; no re-read after own Edit), not "split the file" | edits next to reads = an edit loop (many whole reads interleaved with many edits of one state file) |
| 53 | fingerprint in the ledger as `rejected` or `dont-ask` | never re-proposed, not even as `effort-recur:` | a no is final |
| 54 | fingerprint `approved`, `sessions_after_decision >= 3` | an `effort-recur:` block proposing a STRONGER layer, after checking the fix actually landed in the target (if it never did: say "approved but not applied yet") | the approval must not hide a fix that failed; the 3-day grace keeps an un-applied fix from looking failed |
| 55 | run the look-back twice before the user decides | run 2 writes nothing new (every id already open in the review file) | repeated-run guarantee |
| 56 | improve-system RESOLVE meets an `effort:` / `effort-recur:` / `escalation:` block, APPROVE checked | record `approved` + surface "make the fix under 'Where to fix' (forge-change / forge-skill)" or "move the rule to the named layer (upgrade-yourself)"; edit nothing | action items, not wiki diffs |
| 57 | Step 5 | `effort_digest.json` deleted with the other scratch files | it lists transcript paths and redacted error lines |
| 58 | 5 `effort:` blocks already open, digest has 100+ more candidates | write NOTHING; summary says 5 are still waiting on the user | a cap read per run lets the file grow by 5 every run |
| 59 | a candidate whose target already carries the fix (e.g. a skill's state file now written by a helper script) | skip it; name it in the summary as "looks already fixed" | the ledger only knows fixes that came through a proposal |
| 60 | the same file re-read under two project keys | ONE block (twin), both counts given | two blocks would spend two of five slots on one cause |
