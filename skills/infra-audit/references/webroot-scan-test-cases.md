# webroot_scan.py -- regression cases and why each exists

Run after ANY edit to `scripts/webroot_scan.py` (offline, no SSH, no HTTP, about 2 seconds):

```bash
python ~/.claude/skills/infra-audit/scripts/test_webroot_scan.py
```

All must PASS (exit code 0). The scanner's own `--self-test` covers the classifier; this set
covers everything around it: the proof steps, the failure paths, and the row verdict. The rule
behind every case: **a scan that could not see must never report "clean".**

| # | Case | Must produce | Why it exists |
|---|---|---|---|
| 1 | Classifier replaced by one that flags nothing | self-test FAILS | A control that cannot fail proves nothing. |
| 1b | Classifier replaced by one that flags everything | self-test FAILS | Same, other direction. |
| 1c | Real classifier | self-test passes | Baseline. |
| 2 | SSH connection fails | row `fail`; error text has the server address and account identifiers masked | The server half silently missing must not read as clean. |
| 3 | Listing cut off (no END / DONE marker) | row `fail`, "BLIND" | A half-read listing is the partial-read failure class. |
| 4 | Listing complete but wp-config.php / index.php / version.php absent | row `fail`, "sentinels missing" | Proves the traversal really reached the web root. |
| 5 | Clean listing, site address unknown | row `warn` (never `ok`) | Without HTTP controls, "downloadable or not" is unproven. |
| 5b | Off-web folder with mode 755 | reported not ok | Off-web backups must be owner-only (700). |
| 6 | A backup file, site unknown | row `fail`, exposure NOT-PROBED | A finding is a finding even when it cannot be probed. |
| 6b | Two malformed listing records | counted (2), row not `ok` | A silently skipped record could hide a file. |
| 6c | version.php returned at its exact on-disk size | row `fail`, "PHP SERVED AS SOURCE", PHP findings EXPOSED | PHP copies are never requested because a request RUNS them; this proves that premise every run. |
| 6d | version.php returns 403 | PHP findings NOT-PROBED, controls pass | The other direction of 6c. |
| 7 | Local root missing | row `warn`, "LOCAL SWEEP BLIND" | A local walk that saw nothing must not read as clean. |
| 8 | Synthetic tree: deployed site's public/ holds a .bak | row `fail`, one HIGH issue | Anything in a deployed public/ folder is public. |
| 8b | Synthetic tree: local-only static/ holds a .orig | one combined MEDIUM issue | Local leftovers are reported without crying wolf monthly. |
| 9 | Scanner crashes mid-run | JSON verdict CRASHED with a `fail` row | The monthly email must say the check broke, not skip it. |
| 10 | Every failure above (2, 3, 4, 5, 5b, 6b, 6c, 7) | at least one issue (HIGH when blind, MEDIUM when unproven), not only a row | The audit email counts issues to build its subject. A failed row with no issue gets only a bare "CHECK FAILED" with nothing under "Action needed", and a `warn` row with no issue reads ALL CLEAR, announcing a scan that could not see as clean. A harness that asserts only rows misses both. |
| 11 | Everything proven and nothing flagged | row `ok` and ZERO issues | The other direction of 10: a clean scan must not cry wolf. |

## Cases the classifier self-test pins (inside `webroot_scan.py`)

- **Backup-named folders** (for example a theme's `_backups/`): flagged whatever the file
  names inside them are, since a rule that checks file names only cannot see a backup copy
  that kept its normal name. Known-bad: `wp-content/themes/example-site/_backups/.../functions.php`.
- **Dated editing copies**: `wp-config.php.bak-20200102`, `functions.php.bak-20200104`
  and friends.
- **Known false-alarm shapes**, pinned as known-good: vendored library files and folders
  whose names merely contain a backup-like word (an installer class under `vendor/`, a
  third-party SDK's own `Backup/` folder).
- **Site content that must never be flagged**: ordinary content folders and images whose
  names merely start with `backup-` or `old-` (exact fixture paths: `KNOWN_GOOD` in the
  script).
- **Whole-theme manual copies** that must be flagged, for example a theme folder copied
  as `mytheme_old/` (more shapes: `KNOWN_BAD` in the script).

## Cold-test cases for the SKILL.md section (check 5)

Re-run these with a fresh subagent (only the SKILL.md path, no build context) after any edit to
check 5's text. All scenarios must pass, and any ambiguity the agent reports (for example
`biggest_risk` with 0 or 2+ matches, or the throwaway `--json` path) gets fixed in the text.

| Scenario | The agent must |
|---|---|
| A run with a flagged folder (some files downloadable) | append `audit_rows.checks[0]` and both issues verbatim, `issue_count` counts them, `biggest_risk` = that issue's title |
| JSON file missing or unreadable | add a `fail` row "Web-folder exposure scan" AND a `high` issue "Web-folder exposure scan did not run" (without the issue the email lists nothing to act on) |
| Two sites with downloadable files | `biggest_risk` = the larger N's title verbatim, plus " (+1 more)" |
| Nothing downloadable | leave `biggest_risk` to the other checks |
| Any flagged file | move NOTHING, in report-only or interactive mode, without the user's yes |

## Adding a case

When the scan is ever wrong in use (a real backup missed, or a false alarm in the monthly
email), add the path to `KNOWN_BAD` / `KNOWN_GOOD` in `webroot_scan.py` (classifier) or a case
here (everything else), fix the scanner, and re-run both sets before committing.
