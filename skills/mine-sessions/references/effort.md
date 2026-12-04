# Lens C — the wasted-effort look-back (idea from Matt Pocock's /retro, github.com/mattpocock/skills; see README Credits and the MIT notice in `skills/grill-me/LICENSE-mattpocock-skills`)

## Contents
- Why this lens exists
- Run the scanner
- Read the digest: what each field means
- Pick at most 5 (the bar)
- Decide WHERE the fix belongs (the fix-target table)
- The block format
- Recurrence: an approved fix that did not work
- What is NOT waste (do not propose)

## Why this lens exists
Lens A looks at what the user asks for. Lens B looks at how the user corrects Claude. Neither looks at
what CLAUDE burns on its own: the same error hit across many sessions, or one file re-read
again and again in one session. Every one of those costs tokens and time on every future run
until the cause is fixed. Typical shapes: a gate blocks the same command shape in many sessions;
an "Edit before Read" error repeats across sessions; one state file is read whole many times in
one session. That is the waste this lens turns into fix proposals.

## Run the scanner
Never read a raw transcript (cardinal rule 1). The script streams them and writes a small JSON digest:

```bash
# bash; in cmd.exe or PowerShell, write the full path instead of ~
python ~/.claude/skills/mine-sessions/scripts/effort_scan.py --out <scratchpad>/effort_digest.json --ledger <library>/decisions.json
```
`--ledger` is required (there is no default): pass the SAME library folder you write the review
file into (a sandbox or test run must pass its own sandbox ledger). The digest echoes
`ledger_used` so you can check.
Defaults: last 30 days, main sessions AND subagent sessions (`<project>/<session>/subagents/`,
counted under their project), skips `Temp-claude-tmp-` dirs and sessions touched in the last 10
minutes, reads the shared ledger for recurrence with a 3-day grace after an approval
(`--grace-days`). About 15-50 seconds, local, $0. It needs no cursor: it
always looks at the rolling 30-day window, and the ledger + fingerprints stop repeats.
Then `Read` the digest (it is small). Delete it at Step 5 with the other scratch files.

## Read the digest: what each field means
`repeat_errors[]` (sorted by sessions, most first):
- `fingerprint` — USE IT AS-IS for the block id (`effort:error:<slug>`). Do not invent your own:
  two runs must produce the same id or the ledger dedup breaks.
- `signature` — tool + the one error line, normalized (numbers → N) and redacted.
- `sessions` / `occurrences` — distinct sessions hit / total hits. Sessions is the real cost signal.
  A subagent's hits count under the session that spawned it (one real session),
  and a result written twice in one transcript counts once. Without these two rules the counts
  inflate badly.
- `projects`, `first_seen`, `last_seen` — where and when (dates are UTC and may differ
  from your local date; say "UTC dates" if it matters).
- `error_text` — the error line plus up to two following lines, redacted, up to 400 chars
  (longer than the signature).
- `skill_at_error` — the skill loaded most recently BEFORE each hit (the one most likely running).
  Use this first to pick the fix target; skip always-on ones (caveman, line-by-line) that load
  mid-run. It exists because `skills_active` alone can point at the wrong skill.
- `skills_active` — skills loaded ANYWHERE in those sessions. A weaker HINT: always-on review skills
  (line-by-line, forge-change, caveman) show up everywhere and prove nothing.
- `example_inputs` — up to 3 different redacted examples of what was attempted (a file path, the
  first 160 chars of a command, or for MCP tools only the input key names). Your best evidence.
- **Need more evidence?** Read the SOURCE the error points at (the hook file that blocked, the
  skill or script named in the path, the file that failed to edit). That is allowed; opening a raw
  transcript is not. If the cause still is not certain, write the proposal anyway and mark the
  cause **NOT CONFIRMED** with the one check that would settle it (a hypothesis is not a fact).
- `decided` / `sessions_after_decision` — present when the ledger already has this fingerprint.

`heavy_rereads[]` (sorted by wasted chars). A naive scanner that counts every Read as a
whole-file read and sees only Edit-tool edits gets this badly wrong: hundreds of ranged reads of
a large file look like "hundreds of whole-file reads, 0 edits" even when python scripts edited it
many times, and normal read-then-edit work looks like an "edit loop". The rules below avoid that.
- **What counts as waste (`rereads_wasted`):** a read of the WHOLE file when nothing changed it
  since the last whole read (`rereads_unchanged`), or right after Claude's own Edit-tool edit
  (`rereads_after_own_edit`, the real edit loop). Never waste: ranged reads (offset/limit, or a
  result shorter than the file), "file unchanged" stubs, the first read, and a whole read after
  another tool changed the file (a script, sed, a FAILED Edit) or after a
  context compaction (Claude no longer holds what it read).
  The stub text and compaction marker the scanner looks for match text the Claude Code app inserts;
  it can change between versions.
- The BAR is per session (>= 4 wasted re-reads and >= 100k wasted chars in ONE session). Each item
  then ADDS UP every session that cleared the bar: `sessions`, and totals `reads_total`,
  `reads_whole_file`, `reads_ranged`, `rereads_wasted`, `edits_edit_tool`, `edits_other_tools`,
  `chars` / `est_tokens` (WASTED chars only, / 4), `all_read_chars`; `max_session_tokens` is the
  worst single session. Say "over N sessions" when quoting a total. `path`, `project`, `date`.
- **Quote the fields by their real names.** "N reads" means `reads_total` (mostly ranged); only
  `reads_whole_file` may be called whole-file reads. Never write "0 edits": edits made by a script
  that never names the file are invisible (`edit_count_note`), so say "N edits seen".
- **Before writing the block, check the premise against the source:** `git log` on the file for
  edits the scanner could not see, and the file's size against `est_tokens / rereads_wasted` (a
  per-read size far below the file's size means the reads were not whole).
- `rereads_after_own_edit` high = an edit loop (re-reading the whole file after each own Edit).
  `rereads_unchanged` high = a file read whole again and again with nothing new in it.

## Pick at most 5 (the bar)
1. Skip any fingerprint already in the ledger `decided[]` or `suppress`, or already open in the
   review file (same dedup as Lenses A/B) — EXCEPT the recurrence case below.
2. Errors: at least 3 sessions (the script already applies this). Re-reads: the script's bar
   (>= 4 WASTED whole-file re-reads AND >= 100k wasted chars in one session; never `reads_total`).
3. **The cap is on OPEN blocks, not per run.** Count the `effort:` / `effort-recur:` blocks already
   open in the review file (open = none of its three boxes is checked). Free slots = 5 minus that
   count; at or below zero = write nothing this run and say "`<N>` wasted-effort proposals are still
   waiting on you" with the real N (so a re-run before the user
   decides is a no-op, and the file never floods). Within the free slots, rank within each list
   (errors by sessions, re-reads by est_tokens; the units differ, so never compare across lists),
   aiming for up to 3 errors and 2 re-reads overall; if one list runs short, give its slots to the
   other. Five is a cap, not a target: zero is fine.
   Name the strongest over-cap candidates in the summary to the user (not in the review file; the next
   run finds them again on its own).
3b. **Already fixed?** Before writing a block, check that the target STILL shows the problem:
   grep it for the bad path / missing rule / whole-file read instruction, and compare its last
   change date with `last_seen`. If the fix is already there, or the target changed after
   `last_seen` in a way that plausibly fixed it, skip it and name it in the summary as "looks
   already fixed". If you can't tell, propose it and say so.
4. Merge TWINS into ONE proposal: the same error through two tools (e.g. a screenshot timeout via
   `computer` and via `browser_batch`), or an old and new wording of the same message. Use the
   fingerprint with more sessions as the id, list the other fingerprint in the Evidence line, and
   give both counts ("N + M sessions, may overlap"), never a made-up combined number. The same
   FILE showing up under two project keys (a re-read from two project folders) is a twin too.
   SIBLINGS (different errors from one habit, e.g. the Edit tool's "Edit before Read", "string to
   replace not found" and "string matches more than once" errors) stay separate ids:
   propose the strongest one and mention the others in its Evidence, because the ledger only
   remembers the block's own id.

## Decide WHERE the fix belongs (the fix-target table)
Name ONE target per proposal and say why. Check the target file exists before naming it.
- **Several skills share an error:** ignore the always-on ones in `skills_active`
  (line-by-line-comprehensive-review, forge-change, forge-skill, intelligent-caveman,
  what-would-you-do-differently, skill-creator); pick the remaining skill with the most sessions,
  and say the others can copy the fix once it proves out.
- **An always-loaded file is over its size budget** (the ledger `suppress` list holds
  `context-budget:<file>:oversize`, e.g. your own always-loaded rules files, not in this repo): never propose a
  new multi-line block there. Propose a
  one-line extension of an existing rule, or move the habit to a stronger place (a hook message,
  a skill step) where it actually fires.

| Pattern | Usual fix target | Example fix |
|---|---|---|
| A hook blocks the same shape again and again (SECRET-GATE, a file-write gate, a budget gate) | the hook's block MESSAGE, or a helper script the message points to | teach the allowed shape in the block text; ship a tiny script that does the safe version |
| A tool-usage error in every project (an Edit before any Read, a string to replace that is not found) | a one-line habit in your rules file (`<rules-file>.md`) or a skill step — via Lens B rules (proposal only) | "Read the exact range before Edit; copy old_string from the Read output" |
| A wrong path / missing script in one skill's runs ("can't open file ...") | that skill's SKILL.md or reference | fix the path, or add a "check it exists" step |
| A browser/MCP call failing the same way (invalid args, tab not in group, screenshot timeout) | the skill that drives that browser flow (check `skills_active`) | add the right call shape, a retry-once rule, or a tabs_context step |
| Windows encoding / interpreter errors (`charmap`, `python3`) | the script that crashed (add UTF-8 stdout) or your own coding-notes file (not in this repo) | `sys.stdout.reconfigure(encoding="utf-8")` |
| Heavy re-read, mostly `rereads_after_own_edit` | the skill or project that edits that file | read only the range you need; do not re-read the whole file after your own Edit |
| Heavy re-read, mostly `rereads_unchanged` | the file itself or the instruction that loads it | split the file, add a contents list, or read only the needed section |

## The block format (same heading and numbering as Lenses A/B)
```markdown
### [S7] Wasted effort: <plain title, e.g. "Edit before Read fails in N sessions">
<!-- id: effort:error:<fingerprint slug from the digest> -->
**Evidence:** <sessions> sessions, <occurrences> hits, <projects>, <first_seen> to <last_seen>.
Example: <one of example_inputs, paraphrased; never a raw secret>. Cost: <one line, e.g. "each hit
is a wasted call plus a retry">. <NOT CONFIRMED: ... , when the cause is a guess>
**Where to fix:** <target file>: <why this file>.
**Proposed fix:** <the concrete change in one or two lines>. (Action item: approve means "make this
change in a human-triggered session", via forge-change or forge-skill when it touches code or a skill.)

- [ ] approve
- [ ] reject
- [ ] approve & don't ask again
```
Plain words: name the cost in sessions and tokens, not jargon.

Lens C never writes the ledger or the cursor. Dedup comes from the ledger (written only by
improve-system's RESOLVE) plus the open review file, so a re-run before the user decides writes
nothing new.

## Recurrence: an approved fix that did not work
If a digest item has `decided: "approved"` and `sessions_after_decision >= 3` (re-reads:
`seen_after_decision: true`), the fix did not hold. (The script only counts sessions more than 3
days after the approval, so a fix that simply has not been made yet is not mistaken for one that
failed. Before writing the block, check whether the approved fix actually landed in the named
target file; if it never did, say "approved but not applied yet" instead of proposing a stronger
layer.) Write a block with the id prefix
**`effort-recur:`** + the same slug (e.g. `effort-recur:error:edit-tool-use-error-file-has-not-been-read-yet`),
say what was approved and when, and propose a STRONGER layer (per `upgrade-yourself`'s
enforcement ladder), not the same fix again. A `rejected` or `dont-ask` decision is never re-raised.
Skip an `effort-recur:` fingerprint that is itself already decided or open.

## What is NOT waste (do not propose)
- **Loosening the secret gate's print words** (`SECRET-GATE BLOCKED` repeats). Every loosening of the pattern considered so far opens a way around the gate, and even the safest frees very few blocks, so the pattern stays as is. Reasons are in the comment above `DUMP_RE` in `secret-gate.js`. Report the count in the summary; propose only a block-MESSAGE or helper-script change, or a real Bash parser as a separate project, never a looser pattern.
- The user's own denials or interrupts (the script already drops the app's
  denial and interrupt notices; it matches them on text the Claude Code app inserts; it can change
  between versions). Their "no" is a decision, not an AI mistake.
- An error that is the system working as designed AND rare per session (one secret-gate block
  that taught the right shape). It becomes waste only when the SAME shape repeats across many
  sessions; that is what the 3-session bar measures.
- Ranged reads (offset/limit) of a big file, however many: that IS reading only the needed
  section. The scanner no longer counts them; never re-add them by hand from `reads_total`.
- Reading a file before editing it: the Edit tool requires it, and a script or another tool that
  changed the file makes the next read required too.
- Re-reading a skill's own references because the skill says to load them (one read per session).
  Many sessions × one read each is the design, not waste — the scanner only counts re-reads
  WITHIN one session for that reason.
- Errors from a third-party outage on one day (all hits share one date): note it, don't propose.
- Anything you cannot tie to a concrete fix target. "Be more careful" is not a fix.
