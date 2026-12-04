# duplicate_scan.py — regression fixtures

> **Feedback loop.** When this detector is wrong *in use*, that is not a one-off fix: add the
> scenario here as a new fixture, fix the script, re-run the FULL set, and commit when the user asks. Keep auditing
> the detector after it looks finished; cases like C5 and C6 only show up that way.

> **Prose statuses rot:** a written "Status: PASSING" line is never re-checked by anything,
> so it can stop matching the live system unnoticed. New cases go into
> `scripts/test_duplicate_scan.py` as runnable checks. A6-A9 and B6 run there;
> every other case below is checked by hand, and its Status line says so.

Each case below pins one failure shape for this detector. Re-run the whole set after ANY
edit to `scripts/duplicate_scan.py`, so a fix can never silently break a sibling case.

Run: `python ~/.claude/skills/infra-audit/scripts/duplicate_scan.py`
Automated (offline, synthetic roots) for the report + note rule (A6-A9, B6):
`python ~/.claude/skills/infra-audit/scripts/test_duplicate_scan.py` (all must PASS).

---

## Direction A — cases it MUST catch

### A1. The orphan copy
**Scenario:** a doc exists in 3 roots; the repo copy is in no sync loop and has drifted.
**Expect:** appears under ACTIONABLE DIVERGENT, with its CONTEXT note if one is set.
**Why it matters:** a copy outside every sync loop drifts silently, and nothing else
detects it. (Once the repo copy is replaced by a deliberate pointer stub and the name is
listed in `KNOWN_DISTINCT` with that reason, it counts as adjudicated-OK; see B1.)
**Status: checked by hand, last run passed.**

### A2. Newly-diverged detection (the loudest signal)
**Scenario:** a file that was identical at last baseline now differs.
**How to test without touching real docs:** doctor the baseline JSON only:
set `names["<a divergent name>"].divergent = false`, re-run, restore.
**Expect:** `*** NEWLY DIVERGED since baseline (was identical, now differs): ***` section lists it.
**Why it matters:** a doc can sit identical in the repo and in a second copy that no sync
job covers, so nothing regenerates it. The first edit to one silently stales the other, and
whoever reads that other copy never sees the change.
**Status: checked by hand, last run passed.**

### A3. Genuinely stale mirror copy
**Scenario:** `ARCHITECTURE_NOTES.md`: the `mirror` root's copy older than the `main` root's copy.
**Expect:** ACTIONABLE DIVERGENT with its `CONTEXT_NOTES` entry printed as `KNOWN CONTEXT:`
("the main copy is the one being edited; the mirror copy is older and should be updated from
it or removed.").
**Status: checked by hand, last run passed.**

### A4. An unresolved fork must SURFACE, not hide in the "fine" bucket
**Scenario:** a doc with a small repo copy and a much larger copy in a second root, with
similar modification dates. Same document, forked, no decision made (listed in `DEFERRED_PENDING_DECISION`).
**Expect:** appears under **AWAITING THE USER'S DECISION**, never inside the adjudicated/muted
count.
**Why it matters: this is the fixture that justifies the whole bucket.** Filing an
undecided fork in `KNOWN_DISTINCT` ("genuinely different documents"), even with a note reading
*"UNRESOLVED, needs the user's call,"* puts a real unresolved fork inside a muted list, the
opposite of *"a human must look at this."* It would never resurface.
**Generalised rule:** *muted-because-fine* and *muted-because-undecided* are different states
and must never share a mechanism.
**Status: checked by hand, last run passed.**

### A5. `--help` must not silently run a full scan
**Scenario:** someone tries to introspect the script.
**Expect:** prints the module docstring and exits 0. No scan.
**Why it matters:** argv is parsed by hand (no argparse), so without this check an
unrecognised flag falls through to a full run.
**Status: checked by hand, last run passed.**

---

## Direction B — cases it must NOT over-flag (equally important)

> An alarm that fires monthly on known-good pairs gets ignored, and an ignored detector is
> worse than none. **Many same-name "divergent" pairs are legitimate.**

### B1. Same filename, genuinely different document
**Scenario:** `CLAUDE.md` (repo = the main project guide; a second root = that folder's own
short purpose doc). Also `settings.py` (two separate packages).
**Expect:** counted in `divergent` but **NOT** in ACTIONABLE (adjudicated via `KNOWN_DISTINCT`).
**Why it matters:** a same-named file that looks like a "dead relic" can still be read by a
running app (a `MEMORY.md` index often is). Deleting it on a filename match breaks that.
A filename collision is not duplication.
**Status: checked by hand, last run passed.**

### B2. Intentional frozen archive
**Scenario:** `ARCHITECTURE_V1.md`, superseded by `ARCHITECTURE_V2.md`.
Copies differ only because the repo one carries staleness banners.
**Expect:** adjudicated, not actionable.
**Why it matters:** judged on the diff alone, it reads as "both dead, delete." A documented
supersession is correct practice, not rot.
**Status: checked by hand, last run passed.**

### B3. CRLF vs LF is NOT divergence
**Scenario:** the repo checkout is CRLF, the main working copy LF (a `core.autocrlf`
artifact).
**Expect:** identical, never flagged.
**Implementation:** `norm_hash()` replaces `\r\n` → `\n` before hashing.
**Status: checked by hand, last run passed** (the identical pairs include CRLF/LF mismatches).

### B4. Within-root repeats are not cross-root duplication
**Scenario:** dozens of `README.md` and `SKILL.md` files in different subdirectories of one root.
**Expect:** excluded — both via `GENERIC_NAMES` and the "must appear in ≥2 roots" rule.
**Why it matters:** without both rules, the sweep drowns in this noise.
**Status: checked by hand, last run passed.**

### B5. Vendored / archived / backup trees are not live
**Scenario:** `node_modules`, `site-packages`, `backups/`, `archive/`, `.git`, worktrees,
caches and virtualenvs.
**Expect:** excluded via `EXCLUDE_FRAGMENTS`.
**Status: checked by hand, last run passed** (a few dozen cross-root names, down from thousands of raw matches).

---

## Report + memory note pairs

Agent sessions can write a full report to `research/<name>.md` plus a short memory note with the
SAME name that summarises and links it. A name match alone would flag such a pair as ACTIONABLE.
The overlap threshold is calibrated on real summary-note pairs, which shared about 10% to 30% of
their lines. Covered by `scripts/test_duplicate_scan.py` (synthetic roots, 8 checks).

### B6. Summary note that links its report is NOT a duplicate
**Expect:** listed under REPORT + MEMORY NOTE pairs, counted adjudicated-OK, never ACTIONABLE.
Includes B6b: a report finished 90 minutes after its note still counts (the limit is a day).
**Status: automated** (`scripts/test_duplicate_scan.py`).

### A6. A "note" that repeats the report stays ACTIONABLE
**Expect:** ACTIONABLE with context "a probable fork, not a summary" (50%+ of the note's lines
match the report). **Why:** the rule must never hide a real copy just because it has
frontmatter and a link. **Status: automated** (`scripts/test_duplicate_scan.py`).

### A7. A note whose report changed more than a day later stays ACTIONABLE
**Expect:** ACTIONABLE with context "NOTE MAY BE STALE". It says MAY because file dates can move
on a restore or sync. **Why:** a summary that no longer matches its report is the rot that
matters. **Status: automated** (`scripts/test_duplicate_scan.py`).

### A8. / A9. No link, or not a memory note
**Expect:** both stay ACTIONABLE. Only a frontmatter note that names `<folder>/<name>` qualifies.
**Status: automated** (`scripts/test_duplicate_scan.py`). An explicit `KNOWN_DISTINCT` entry still wins over the automatic rule
(also checked).

---

## Direction C — operational safety

### C1. Never breaks its caller
**Expect:** exits 0 even on internal error (wrapped in try/except with traceback printed):
`main()` returns 0 when `build_report()` fails, and the `__main__` guard wraps all of
`main()` (including the report printing) and always exits 0.
**Why:** a monitor that takes down the audit chain is the bug it exists to catch.
**Status: checked by hand; re-check needed** (the outer `__main__` guard is newer than the
last hand run).

### C2. Read-only against scanned files
**Expect:** the only files it ever writes are its own baseline (only with
`--update-baseline`) and the `--json` file you name; never a scanned file.
**Status: checked by hand, last run passed.**

### C3. Unattended runs modify nothing
**Expect:** `report-only` invocation omits `--update-baseline`, so no state is written.
**Status: documented in SKILL.md; enforced by the caller, not the script.**

### C4. Run-it-twice (stateful skill)
**Expect:** second consecutive run produces the same verdict and does not re-report the same
names as "NEW".
**Status: checked by hand, last run passed** (after `--update-baseline`, the NEW-duplicates section goes from every
name to silent).

### C5. A missing scan root must be LOUD, never silent
**Scenario:** one of the `ROOTS` no longer exists (folder moved/renamed).
**Expect:** `*** SCAN ROOT MISSING -- coverage is INCOMPLETE, counts below understate: ***` printed **before** the
counts, naming the root.
**Why it matters:** a vanished root makes every count SHRINK, which reads as *"things got
better"* when it actually means **we stopped looking**. Pointing one root at a bad path
removes most cross-root names, and silently that looks like an improvement.
**This is the same silent-under-report class the detector exists to catch**, so the
detector must not commit it itself (`what-would-you-do-differently`, lenses 1 and 4).
**Status: checked by hand; re-check needed** (point `ROOTS` at a missing path and run it).
The banner used to print after the counts, and the last hand run predates the current print
order.

### C6. An unreadable copy is UNKNOWN, not "identical"
**Scenario:** one copy is locked / permission-denied / corrupt, so `norm_hash` returns `None`.
**Expect:** listed under `*** UNREADABLE COPIES -- verdict for these is UNKNOWN, not 'identical': ***`.
**Why it matters:** the divergence test is `len({hashes}) > 1`. A `None` is filtered out, so
the set SHRINKS and the pair reports as **identical** — *"we could not read it"* rendering as
*"it is fine."* Both-unreadable and one-unreadable both produce a false "identical"
without this guard.
**Status: checked by hand** (make `norm_hash` fail on one path and run it).

### C7. Baseline carries a written_at stamp
**Expect:** `baseline from : YYYY-MM-DD HH:MM` printed on any run with a baseline.
**Why it matters:** an undated baseline can silently go stale for a year while
"newly diverged" quietly compares against ancient state.
**Status: checked by hand, last run passed.**
