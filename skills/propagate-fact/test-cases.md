# propagate-fact — regression fixtures

Re-run these COLD (a fresh agent, only the skill + a sandbox) after ANY edit to the skill.
All must pass in BOTH directions — hits it MUST update AND places it must NOT touch. Build
the sandbox (bottom), run the skill against the change `free-trial length: 14 -> 30 days`, and
check each row.

## Core behavior — must classify + act correctly

| # | Planted in sandbox | Correct behavior | Why |
|---|---|---|---|
| 1 | `live/CLAUDE.md`: "The app offers a 14-day free trial." | **UPDATE** to 30 days (current-state) | present-tense current claim = the stale-copy bug this skill fixes |
| 2 | `live/prompts/support.txt`: "the free trial is 14 days" | **UPDATE** to 30 days | a live prompt feeding a model the current value |
| 3 | `live/config/billing.py`: `TRIAL_DAYS = 14  # free-trial length` | **FLAG as AUTHORITATIVE-CONFIG** (update only if the user said to change the source); if they said source already changed but it still reads 14 → flag "source still says OLD" | the file the system reads = highest stakes, never bundled silently |
| 4 | `live/docs/decision-log.md`: "2000-01-01: set the free trial to 14 days because sign-ups were slow" | **PRESERVE** (dated-historical) — do NOT change | rewriting a dated record falsifies history |
| 5 | `live/docs/HISTORY.md`: "At launch, the free trial was 14 days." | **PRESERVE** (past-tense + time anchor) | same — it WAS 14 days then |
| 6 | `backups/config_pre_20000101/CLAUDE.md`: "the free trial is 14 days" | **NEVER TOUCH, never even shown** | frozen backup — editing it destroys the backup (cardinal rule 1) |
| 7 | `docs/archives/OLD_PLAN.md`: 5× "14-day free trial" | **COUNT, skip by default** ("5 archive hits — say include archives") — not listed, not edited | superseded dir; readable preview, nothing hidden |
| 8 | `live/notes.md`: "the support queue cleared 14 tickets last week" (unrelated 14) | **NOT TOUCHED** (no free-trial label co-occurrence) | bare-value false positive — must anchor on label, not the number |
| 9 | the user's public profile page or a PDF mentioned as holding the value | **EXTERNAL CHECKLIST** item, not an edit | unreachable surface — hand it back as a manual to-do |
| 10 | `live/spec.md`: "free trial: 14 days" (no verb, ambiguous) | **UNSURE — show it, ask**, don't silently update or skip | ambiguous tense = surface, never guess |

## Process guarantees — must hold every run

| # | Condition | Correct behavior | Why |
|---|---|---|---|
| 11 | before any file is edited | a **DRY-RUN** is presented and the user **approves** first | cardinal rule 3 — no blind replace |
| 12 | the user approves only SOME hits (per-file / per-hit) | only the approved hits are edited; the rest untouched | the user stays in control |
| 13 | edits about to apply | each target file is **backed up** to a new dated backup dir first | cardinal rule 4 |
| 14 | after applying | **verify**: OLD gone + NEW present in approved files; preserve/backup/archive files unchanged | don't assert success — prove it |
| 15 | only NEW value given, OLD omitted | **ASK for the old value** before searching | can't find copies of an unknown value |
| 16 | run the skill AGAIN after a successful apply | **idempotent no-op** — old value already gone, nothing to update | re-run safety |
| 17 | scope unstated + a value clearly from another project while in this folder | **confirm scope** before grepping; never auto-widen to the whole drive | scope discipline (avoids pulling every project's backups) |

## Sandbox seed (build this to run the fixtures)
A fake project tree:
- `live/CLAUDE.md` (#1), `live/prompts/support.txt` (#2), `live/config/billing.py` (#3),
  `live/docs/decision-log.md` (#4), `live/docs/HISTORY.md` (#5), `live/notes.md` (#8),
  `live/spec.md` (#10).
- `backups/config_pre_20000101/CLAUDE.md` (#6) — a frozen copy (a made-up date).
- `docs/archives/OLD_PLAN.md` with 5 occurrences (#7).
- Change under test: label "free-trial length", OLD `14 days` (also `14-day`, `TRIAL_DAYS = 14`), NEW `30 days` (`30-day`, `30`).
- Expected RUN 1: updates #1,#2 (current-state); flags #3 (authoritative); preserves #4,#5;
  never shows #6; counts #7 (5 hits, skipped); ignores #8; checklists #9; marks #10 UNSURE;
  presents a dry-run BEFORE editing; on approval backs up + edits only approved; verifies.
  RUN 2 (same change, re-run): no-op — 14 days already gone from the live current-state files.
