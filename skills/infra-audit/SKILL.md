---
name: infra-audit
description: Monthly self-maintenance audit of the user's Claude Code infrastructure — catches silent failures, config rot, doc drift, dead automation, and backup or secret files left downloadable in a web folder, before they cost a week. Run when the user says /infra-audit, asks whether any backups or secrets are exposed on a website, or suggest it if it hasn't run in 30+ days.
---

# Infra Audit — Monthly Self-Maintenance

A memory layer, a backup job or a capture hook can fail silently for weeks while nothing notices. Event-triggered habits catch operational failures; only a scheduled sweep catches *infrastructure* rot. This is that sweep.

Bash (Git Bash) for most probes; use PowerShell where it's the right tool (scheduled-task state — `schtasks` via Bash can return a false empty, so use the `Get-ScheduledTask` cmdlet). Redact any secrets in output.

**Two modes — pick by how you were invoked:**
- **Default** (the user runs `/infra-audit` interactively, watching): run every check and report. Only these local, reversible fixes are allowed **without asking**: creating a missing audit history file (see Output), and writing the duplicate scan's baseline (`--update-baseline`) after you have reviewed its report. **Everything else needs the user's yes first** (scheduled tasks, `settings.json`, memory databases, backups, server files, always-loaded rules files such as CLAUDE.md, symlinks): report it with the exact fix.
- **`report-only`** (how the monthly routine invokes it — `/infra-audit report-only`): run every check, **DETECT and REPORT but make NO changes**, with one exception: append the audit history line (see Output), the single write this mode makes outside throwaway temp files (the scanners' `--json` output and the findings JSON). Do not auto-fix, do not delete danglers, do not evict blocks from always-loaded rules files. List what you *would* fix under a "needs your OK" heading. An unattended run must never modify any other file while nobody is watching, and it must **email the report** (see Output).

## Checks

### 1. Silent-failure hunt (the big one)
- Long-term memory service (optional; skip and report UNAVAILABLE if you run no memory service): `curl -s --max-time 8 http://127.0.0.1:<port>/api/health` (`<port>` = your memory service's port) → expect healthy JSON. Then check the newest row timestamp in the memory service's database (for example `<memory-db-file>`, its SQLite file; `sqlite3 ... "SELECT MAX(created_at) ..."` or via the API) — if it's older than ~7 days, auto-capture is silently dead.
- Capture queue: if `~/.claude/memory-capture/capture-queue.jsonl` (the default in `hooks/utilities/capture-queue.js`; the `MEMORY_CAPTURE_QUEUE` environment variable overrides it) exists and is non-empty, stores are failing. A non-empty `capture-queue.dead.jsonl` beside it holds captures that failed every retry: report those too.
- Scheduled tasks: PowerShell `Get-ScheduledTask -TaskPath "\<your-task-folder>\*" | ForEach-Object { $_ | Get-ScheduledTaskInfo }` (`<your-task-folder>` = the Task Scheduler folder holding your jobs; an empty result is UNVERIFIED, wrong folder or no access, never "no failing tasks") → flag any `LastTaskResult` nonzero (ignore 267009 = running, 267011 = has not run yet, 267014 (0x41306) = terminated, which is normal for an always-on service the task starts). Spot-check logs of any task that matters. (Bash `schtasks` can return a false empty count — use the cmdlet.)
- Backup job (optional; skip and report UNAVAILABLE if you run no backup job; every backup job is a silent-failure surface): `Get-ScheduledTaskInfo -TaskName <your-backup-task>` → `LastRunTime` should be within one schedule interval (keep the interval you check against in step with the task's real schedule); `LastTaskResult` 0 = OK (267011 = has not run yet, expected only right after setup; 267009 = running now; any other nonzero = a failed backup). The newest log in the backup's log folder should be recent, **NON-zero size**, and free of `error`/`ERROR` lines (a 0-byte or error-filled log = a failed/stalled backup). A lingering lock file while no backup is running = a **STALE lock that makes every future run skip**: flag it high-severity. Backups silently not running is the failure this check exists to catch, so treat any stall as top of the report.
- Web app deploys: if the host has a deploy API or CLI, confirm the latest deployment is ready and recent if there were pushes.

### 2. Config/doc drift
- Dangling symlinks: `find ~/.claude/skills -xtype l` → report them for review. Do not delete
  or move them in either mode.
- Hook wiring vs docs: does every hook in `~/.claude/settings.json` point at a file that exists? If you keep your own hook doc (for example `~/.claude/hooks/config.json`; not a Claude Code file and not in this repo), does it describe what's actually wired?
- CLAUDE.md truth check: do the claims in the global CLAUDE.md + your always-loaded rules files match reality? (Memory tools actually available? Counts/dates roughly current? Status snapshots stale >1 month → flag for moving to an on-demand doc.)
- Stale numbers: note-count claims vs `find <notes-vault> -name "*.md" | wc -l`; DB sizes; anything with a hardcoded count.

### 3. Known structural risks
- Doc duplication across roots: ⚠ **"one live copy per doc" is a goal, not a fact.** Two copies of one doc drift apart: one gets edited, the other goes stale, and whoever reads the stale copy gets out-of-date content with nothing reporting it. Hence the check below.
- **Cross-root duplicate + divergence scan** — the detector for that whole class:
  ```bash
  python ~/.claude/skills/infra-audit/scripts/duplicate_scan.py --json "$TEMP/dupes.json"
  ```
  (Commands in this skill are Git Bash; in PowerShell write `$env:TEMP` instead of `$TEMP`.
  The `--json` path is yours to choose — use the session scratchpad or `$TEMP`; it is a
  throwaway feed into the audit findings JSON, not an artifact to keep. `--help` prints usage.)
  Read-only, always exits 0 (a monitor must never break its caller). Reports:
  - **ACTIONABLE DIVERGENT** — two live copies, different content, not yet adjudicated. **This is the row that matters.**
  - **AWAITING THE USER'S DECISION** — real forks of the same document that need a human call on which copy wins. Kept in their own bucket **on purpose**: an unresolved fork must never be filed under "adjudicated/fine", or the one list whose job is "a human must look at this" becomes the list hiding it.
  - **NEWLY DIVERGED** — was identical at last baseline, now differs. **The loudest signal**: two copies of a doc can sit identical where **no** sync job covers them, so nothing keeps them in step. The first edit to one of them silently stales the other, and whoever reads the other copy never sees the change.
  - **NEW duplicates** since baseline.
  - **Main docs file size tripwire** (`MAIN_DOC_PATHS`, warns above `MAIN_DOC_WARN_BYTES`, both in the script): a large doc that keeps growing and that prompts read whole. Preventive: it warns before the file gets too big to read in one go.
  - **`report-only` mode: do NOT pass `--update-baseline`** (it writes state; unattended runs modify nothing but the history line). In an interactive run, pass it after you have reviewed and accepted the current state as the new normal.
  - **REPORT + MEMORY NOTE pairs**: a full report in `research/<name>.md` plus a same-named memory note that links it and shares under half its lines is by design, listed in its own informational section and never ACTIONABLE. It turns ACTIONABLE again, with the reason, if the note copies the report ("probable fork") or the report was modified more than a day after the note ("note may be stale"). Offline tests: `scripts/test_duplicate_scan.py`.
  - Known same-name-but-genuinely-different docs (the example list: `CLAUDE.md`, `settings.py`, `ARCHITECTURE_V1.md`) are adjudicated inside the script and deliberately muted. **A filename collision is not duplication**, and a same-named pair is easy to misread as rot before it is checked. If you find a new one, add it to `KNOWN_DISTINCT` **with the reason**, don't just ignore the row.
- **Mangled string escapes (near-invisible corruption) -- the monthly sweep for a bug that is easy to miss everywhere else:**
  ```bash
  python ~/.claude/skills/infra-audit/scripts/control_byte_scan.py --self-test --json "$TEMP/ctrlbytes.json"
  ```
  Read-only, always exits 0. **Pass `--self-test` on every unattended run** -- it proves the
  detector fires on a known-bad fixture and stays silent on a known-good one BEFORE you read
  anything into a clean result. That is not ceremony: the escape in a test fixture can get
  mangled the same way, so a "known-good" fixture can itself hold real backspace bytes, and
  only a positive control exposes that. The JSON carries
  `self_test: pass|fail|not_run` so the audit report can say which (a failed self-test with no
  hits makes the verdict `UNTRUSTED (self-test failed)`). A non-empty
  `missing_targets` (a scanned folder that no longer exists) or `unreadable_files` (a file it
  could not open or a folder it could not list) is a `warn` row plus a medium issue naming each
  one: that coverage is incomplete, never "clean".
  **Both scans' JSON (`ctrlbytes.json` above and `dupes.json`):** each script deletes its old
  `--json` file before scanning and stamps the new one with a `generated` date, and on a crash
  writes `"verdict": "CRASHED"` instead. If either file is missing or unreadable, its
  `generated` date is not today (a file left by an earlier run), or its verdict is `CRASHED`,
  add a `fail` row naming that scan AND a `high` issue "`<scan name>` did not run" (fix: run the
  command above by hand and read its traceback). A row alone is not enough: the email reads
  ALL CLEAR when `issue_count` is 0 and no row failed (a failed row alone gives CHECK FAILED).
  **What it catches:** writing a backslash-b inside a NON-raw Python string emits byte 0x08,
  not the two characters a regex word boundary needs. The editor and `git diff` show it as
  nothing or a small placeholder glyph, code review reads past it, and a grep for the pattern
  finds nothing; the code parses, runs, and matches nothing. Any regex hit this way matches
  nothing on every call, so whatever it guards passes through, and an example in an
  auto-loaded rules file can be damaged the same way, so every session reads the damaged
  version. Flags any C0 control byte that is not TAB/LF/CR (0x07 BEL, 0x08 BACKSPACE, 0x0B
  VTAB, 0x0C FORMFEED, 0x1B ESC, NUL and the rest). ESC can be intentional (terminal colors),
  so judge an ESC hit before fixing it.
  The write-time guard `~/.claude/hooks/control-byte-guard.js` (PostToolUse) flags
  these the moment a Claude Code call leaves them; this monthly scan is the backstop for anything it
  cannot see (other agents and programs, files changed through paths it could not trace). A hit
  here also means: find how the guard missed it.
  **Surfaces scanned (`TARGETS` in the script), worst blast radius first:** the auto-loaded
  files (CLAUDE.md and rules files), `~/.claude/hooks` (these EXECUTE), your app's code roots,
  skills, and every per-project notes dir; a run takes seconds. Backups,
  archives and worktrees are excluded: a bad byte in a backup cannot execute, and worktree
  copies are not live code.
  **Reports byte + file + line + column for every hit, never a bare count** --
  a count alone is an unvalidated claim (a short search pattern can also match unrelated
  text, as a search for `cat` also counts `category`, and inflate every number it reports). It never prints the file text around a hit (a
  hit can sit next to a secret, and the output feeds the emailed report): open the file at
  that line to judge it.
  **Baseline: a clean scan (0 hits) once set up.** So
  ANY nonzero result is new corruption, not pre-existing noise -- treat it as actionable
  (an ESC hit may be intentional: judge it).
  **Fix for a hit:** rebuild the escape from codepoints (`bytes([92,98])` for backslash-b),
  never a string escape, then ASSERT the exact byte count after writing. Reading the file back
  will not reveal it.
  **Why both read files on disk:** a check of the text a tool is asked to write (PreToolUse)
  sees the source, where a backslash-b is legitimate; the bad byte appears only in what that
  source later EMITS. Scanning shell text instead would false-positive on every legitimate
  regex. Disk is the only layer where the damage is unambiguous, so the hook checks the files
  a call just changed, right after it runs, and this scan sweeps every target monthly.

  > **KNOWN LIMITATION.**
  > This scan CANNOT catch a mangled backslash-t. That one collapses to a TAB (0x09), which is
  > a legitimate byte in every file type here, so it is indistinguishable from real
  > indentation. A documented path such as `C:\work\tools\...` can come out as
  > `C:\work<TAB>ools\...` and the scan reports the file CLEAN, correctly by its own rules.
  > **So a clean result means no illegal control bytes, NOT that every escape survived.**
  > For any path or regex written into a doc or script, verify it by EXTRACTING the string
  > from the file and using it, never by retyping it and watching that work: retyping it
  > hides the corruption. Same family of escapes still un-catchable:
  > backslash-t (TAB), backslash-n (LF) and backslash-r (CR).
- Scan exclusions intact (optional): if your security software has scan exclusions, confirm each excluded path still exists and holds what you meant to exclude; flag any that does not.
- **Context budget: every file budgeted in your `context-budget.json` (one copy, read by every agent).**
  Point the gate at the same file (`CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE`; its own default is a
  `context-budget.json` next to the hook), and this check with `CONTEXT_BUDGET_CONFIG` / `ALWAYS_LOADED_DIR`,
  so the two read one copy.
  ```bash
  python ~/.claude/skills/infra-audit/scripts/context_budget_check.py --json "$TEMP/l1budget.json"
  ```
  Read-only, under a second, always exits 0, reports sizes only (never file content). It
  measures EVERY entry: `files` (bare names, measured in your always-loaded rules folder,
  `ALWAYS_LOADED_DIR`, loaded in every session; the gate matches these names only inside a folder
  named `always-loaded`)
  and `paths` (absolute paths such as a project's own CLAUDE.md, loaded in that project's
  sessions), so a new entry is covered with no edit here. It also flags whatever leaves the
  `context-budget-gate.js` hook silently off: an unreadable or empty JSON, an entry with no numeric
  budget, a key the gate can never match, a budgeted file that no longer exists.
  **Never write a budget number into this skill; the JSON is their only home.** A budget
  kept in more than one place drifts until the copies disagree.
  **Why a monthly check when the gate exists:** the gate judges one Edit/Write at a time. Shell
  writes and git merges get past it (two copies under budget can merge into one over it), and it
  never looks again at a file already over. So a project's CLAUDE.md can sit over budget
  on master with nothing reporting it unless every entry is measured.
  **Fold its results in VERBATIM, as in check 5:** append `audit_rows.checks[0]` to `checks` and
  every `audit_rows.issues` entry to `issues`, counted in `issue_count`. An over-budget file is
  always an issue, so the email can never read ALL CLEAR over one. If the JSON file is missing or
  unreadable, or its `generated` date is not today (a file left by an earlier run), add a `fail`
  row "Context budget" AND a `high` issue "Context budget check did not run" (fix: run the command
  above by hand and read its traceback).
  **A breach is the user's call, in either mode:** raise the budget in `context-budget.json` (saying why
  in its `note`), or move content word for word to the entry's `companion` and leave a pointer.
  Never delete or shorten a real rule or row to fit a number. The row detail names the file with
  the least headroom, so one about to hit the gate shows up before it blocks a session.
  **After ANY edit to the script**, run
  `python ~/.claude/skills/infra-audit/scripts/test_context_budget_check.py` and require
  every case to PASS (the live-config case reports SKIP when there is no live config). It also
  runs the real gate against its test files, so the check and the gate cannot drift apart.

### 4. Access freshness
- For each row of your programmatic-access table (in your own notes; not in this repo): run the cheapest possible read probe (e.g. `gh auth status`, a cloud CLI's account list, one cheap read call per API or MCP server). Mark dead credentials.

### 5. Web-folder exposure
A backup copy inside a web-served folder is a public download, and a config copy there exposes
every secret the config holds. A backup does not always carry a backup-shaped name, so this
check judges folders, not just names. The `webroot-backup-gate.js` hook stops Claude from creating new ones; this
check catches everything else (site or hosting backup tools, git `.orig` files,
anything done by hand).

**Only point this scan at servers and sites you own or are authorized to audit.**

```bash
python ~/.claude/skills/infra-audit/scripts/webroot_scan.py --self-test --json "$TEMP/webscan.json"
```
Read-only, about 20 seconds. It always exits 0, so the exit code says nothing: the JSON is the
result. It makes one SSH listing of each web root on the server (names and sizes only, never contents), a few HEAD requests to the live site, and a
walk of every `public/`, `static/`, `public_html/`, `htdocs/`, `wwwroot/` and `www/` folder under your
local root (`WEBROOT_LOCAL_ROOT`, default `~/work`). It opens no console
window and needs no Windows scheduled task: it runs inside this routine.

**Fold its results in VERBATIM, never re-derive them.** The scanner writes `audit_rows` already in
this skill's findings schema (see Output):
- append `audit_rows.checks[0]` to your `checks` array as-is;
- append every entry of `audit_rows.issues` to your `issues` array as-is, and count them in `issue_count`;
- if the JSON file is missing or unreadable, add BOTH a `fail` checks row named "Web-folder
  exposure scan" saying so AND a `high` issue titled "Web-folder exposure scan did not run" with
  the fix "run the command above by hand and read its traceback". The issue is required: the
  email subject reads ALL CLEAR or CHECK FAILED but never names the scan, so a row alone would
  hide which scan never ran. (The scanner follows the same rule: every failed proof step in its own
  output already comes with an issue.)
- an issue whose title ends in "N downloadable" with N above 0 is a live public download and
  outranks every other finding in this audit: put its title, verbatim, in `biggest_risk`. If
  several qualify, use the one with the largest N and append " (+K more)", K being the number of
  other qualifying issues. If none qualify, this check leaves `biggest_risk` to the others.

The `--json` file is a throwaway, overwritten every run; any writable path works.

**The `verdict` field:**

| verdict | row | what it means |
|---|---|---|
| CLEAN | ok | self-test passed, every web root was seen (sentinels), HTTP controls passed, nothing flagged |
| CHECK | warn | nothing public found, but a proof step failed (HTTP controls, unknown site address, blind local sweep, unreadable listing records, an off-web folder not mode 700) or only local-only leftovers exist |
| ACTION NEEDED | fail | a backup-shaped file sits in a live web root or a deployed site's public folder, OR the scan was blind (self-test failed, server unreachable, listing incomplete, sentinels missing), OR server-side code is being served as source |
| CRASHED | fail | the scanner itself broke; its row says how |

**Never move or delete anything from this check, in EITHER mode.** A report-only run changes
nothing here (see Two modes). In an interactive run a flagged server file is still a LIVE PRODUCTION
change: show the user the issue and its `fix`, and move files only after they say yes. The fix path:
move to a dated backup folder in the server account's home, outside every
web root (the issue's `fix` names the exact path; mkdir -p, chmod 700), purge the cache
for those URLs, re-run this scan, confirm CLEAN. The hook allows that move; it blocks copies INTO
web folders.

**Scope limit:** the server half covers only what your SSH helper connects to
(`WEBROOT_SSH_HELPER_DIR`: the folder holding your own ssh_helper.py; not in this repo). Any other
server is not covered until its credentials are wired into the scanner. Statically hosted sites are covered through
their local `public/` folders.

**After ANY edit to `webroot_scan.py`**, run its offline regression set and require every case to
PASS: `python ~/.claude/skills/infra-audit/scripts/test_webroot_scan.py`. What each case
guards: `references/webroot-scan-test-cases.md`.

### 6. Second-agent integration (report only)
If another AI agent shares this setup, it keeps its own copies of the instructions and skills current
at its own session start; this is the independent check. **Never rebuild, re-sync, rename or delete
anything from the audit.** If that agent has its own `--check` scripts (optional; not in this repo),
run them and report each command's exit code and every STALE item by name; if it has none, report
this check as UNAVAILABLE. A denied or unavailable query, or an unreadable path, is reported as
UNVERIFIED, never as zero and never as all clear.
- **Scheduled-task count:** PowerShell `Get-ScheduledTask -TaskPath "\<your-task-folder>\*"`, total and enabled,
  compared with the last recorded count (an empty result is UNVERIFIED, never a count of zero). Say which kind of session this was (elevated or not). Any
  change is a finding to attribute, never to fix.
- **Waiting messages between agents** (optional; your own message queue, not in this repo; if you run
  none, report this item as UNAVAILABLE)**:** report unread messages older than 30 days, by recipient.
  **INFO ONLY:** one checks row with status `ok` and the counts in its detail. Never add it to
  `issues`, never let it set the subject to ISSUE. Only an UNVERIFIED (tools down) is a `warn` row.
- The audit still writes its history line and sends its scheduled email as usual.

### 7. Harness map drift
Run `python ~/.claude/skills/harness/scripts/inventory.py` (read-only; never opens settings,
env or config files). Exit 0 = ✅. Exit 1 = ❌ one issue per drift line, fix = "add/fix that line in
`TOOL_MAP.md` (your own tool map; not in this repo) using the harness skill's key
types, re-run until exit 0". Exit 2 = ❌ "source could
not be read", never reported as clean. Report-only runs list the drift; they do not edit the map.
The same run also flags a map over its byte budget (`MAX_MAP_BYTES` in `inventory.py`), any line over its line limit (`MAX_LINE`, same file), a `tool`
key not marked PARKED / PAID / SKIP, and a program folder in the programs folder `inventory.py` checks (`HARNESS_AI_TOOLS` or `--ai-tools`) with no `[path:]` key (fix = shorten,
move detail to its home, or key it). Views A/B/C (the harness map's views: A project kits, B paid and
metered, C gaps; see `skills/harness/SKILL.md`) carry no keys: skim view B's price dates and view C for
anything older than 90 days and list them as ⚠️ "re-check".

## Output

A tight report: ✅/❌ table per check, what was auto-fixed, what needs the user (with exact steps), and a one-line "biggest rot risk right now". Append one summary line with date to `<notes-dir>/audit-history.md` (a location you choose; create if missing) so trend is visible. This append is the only write a `report-only` run makes outside throwaway temp files (the scanners' `--json` output and the findings JSON). Do NOT pad the report.

### Unattended runs — email a FORMATTED report (every run, not just failures)
When run as the monthly routine (`report-only`), after building the report + appending the history line, email a rendered report (the helper turns the JSON below into a color-coded HTML email: verdict banner, a ✅/⚠️/❌ checks table, and each issue as a card with its fix in monospace — easy to scan + diagnose):
1. Write the findings to a JSON file (UTF-8) in this schema:
   ```json
   {
     "date": "YYYY-MM-DD",
     "issue_count": 0,
     "biggest_risk": "one line",
     "checks": [ {"name": "...", "status": "ok|warn|fail", "detail": "one line"} ],
     "issues": [ {"title": "...", "severity": "high|medium", "detail": "...", "fix": "exact command/steps"} ],
     "note": "Unattended report-only run -- no files were modified except the audit history line and throwaway temp files.",
     "history": "path to audit-history.md (shown in the footer)"
   }
   ```
   One `checks` row per check you ran (status + a one-line detail). One `issues` entry per ❌ / needs-your-OK finding, each with a **concrete `fix`** (the exact command or steps). `issue_count` = number of issues.
2. Send it (subject is auto-derived from the JSON — `[Infra-Audit] <date>: <ALL CLEAR|N ISSUES|CHECK FAILED>`):
   ```
   python ~/.claude/skills/infra-audit/scripts/send_report_email.py --to you@example.com --report-json <findings.json>
   ```
   It reads SMTP credentials from one `.env` file: `--env`, else the `INFRA_AUDIT_SMTP_ENV` environment variable. One of the two is required.
3. **Email EVERY run**, even all-green (`issue_count` 0) — the email's *presence* is the "auditor is alive" heartbeat. Failure-only alerting would make a dead auditor indistinguishable from a healthy system (the meta-silent-failure this whole skill exists to prevent).
4. Confirm the helper printed `OK:`. If it printed `ERROR:` (nothing was sent: credentials unreadable, body unreadable, or the SMTP send failed) or `WARN:` (JSON couldn't render, so the raw text went out instead), note it prominently in `audit-history.md`, the one place that persists when email can't.
   *(The helper also supports a plain send: `--subject "..." --body-file <txt>`.)*

## Scheduled runs (wire once, don't double-wire)
**Only create this routine when the user asks; never set it up unasked.** It needs a client with `scheduled-tasks` tools (optional; if yours has none, say scheduling is UNAVAILABLE and stop). It runs monthly as a routine, for example taskId **`monthly-audit`** with a monthly cron such as `0 3 1 * *` (03:00 on the 1st; pick a time clear of your other scheduled jobs), invoked as `/infra-audit report-only`. Manage via `list_/update_scheduled_task`; do NOT create a Windows Task Scheduler entry for this (routines are the correct tool for a recurring Claude skill). To pause: `update_scheduled_task` with `enabled:false`. **The routine's stored prompt restates every check in one line** (the prompt file the scheduling tool keeps for that task): when a check changes, update that line too with `update_scheduled_task`, or the unattended run gets two instructions that disagree (for example, a stored line that still describes an older version of a check).
