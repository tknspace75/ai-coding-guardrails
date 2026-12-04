#!/usr/bin/env python3
"""duplicate_scan.py -- cross-root duplicate + divergence detector for a multi-root doc set.

WHY THIS EXISTS
---------------
Copying a doc into a second folder makes two copies that drift apart: one gets edited,
the other goes stale, readers of the stale copy get out-of-date content, and nothing
reports it.

Nothing else detects that class of rot, so this does. It answers three questions:
  1. Which filenames exist in more than one live root?
  2. Which of those DIVERGED since we last looked?      <- the actual alarm
  3. Is a project's main docs file (MAIN_DOC_PATHS) growing toward a size problem?

DESIGN NOTES
------------
* A shared filename is NOT proof of duplication. In a multi-root setup, CLAUDE.md or
  settings.py can each be two genuinely DIFFERENT documents that happen to share a
  name. Such names are adjudicated in KNOWN_DISTINCT below so this never cries wolf
  about them. An alarm that fires monthly on known-good pairs gets ignored, and an
  ignored detector is worse than none.
* Line endings are normalised before hashing. CRLF vs LF is not divergence.
* Read-only. Never writes to any scanned file. ALWAYS exits 0 so it can never break
  the audit that calls it.
* Skipped folders (EXCLUDE_FRAGMENTS): backups, backup, archive, .git, worktrees,
  virtualenvs, site-packages, node_modules, caches, logs, reports, data, models, dist,
  extensions, assets. Edit the list if your documents live in one of these.
* A folder it cannot list is reported under UNREADABLE, never silently skipped.
* --json: the old file is deleted first, the payload carries a "generated" date, and a
  failed scan writes verdict CRASHED, so an earlier run's file is never read as this one.

USAGE
  python duplicate_scan.py                     # human-readable report
  python duplicate_scan.py --json out.json     # machine-readable, for the audit findings
  python duplicate_scan.py --update-baseline    # record current state as the new baseline
                                                # (interactive runs only -- NOT report-only)

BASELINE FILE
  Default: ~/.claude/infra-audit/duplicate-baseline.json. Override it with the
  INFRA_AUDIT_DUP_BASELINE environment variable.
"""

import datetime
import difflib
import hashlib
import json
import os
import sys
import traceback

# --------------------------------------------------------------------------- config
# Edit ROOTS, BASELINE and MAIN_DOC_PATHS to your own layout.

ROOTS = {
    "main":   r"C:\work\my-app",
    "mirror": r"C:\work\my-app-mirror",
}

# Env override first; otherwise a per-user default under the home folder.
BASELINE = (os.environ.get("INFRA_AUDIT_DUP_BASELINE")
            or os.path.join(os.path.expanduser("~"), ".claude", "infra-audit",
                            "duplicate-baseline.json"))

# Not live documents: backups, archives, caches, vendored trees, git internals, and
# generated output (logs, reports, data, model files, build output).
EXCLUDE_FRAGMENTS = (
    "\\backups\\", "\\backup\\", "\\.git\\", "\\worktrees\\", "\\venv", "\\venvs\\",
    "\\site-packages\\", "\\node_modules\\", "\\__pycache__\\", "\\.cache\\",
    "\\logs\\", "\\reports\\", "\\data\\", "\\archive\\", "\\models\\",
    "\\.pytest_cache\\", "\\dist\\",
    # framework extension and asset folders, usually third-party. docs\ is NOT skipped:
    # it is where real documents live, and this is a doc-duplication detector.
    "\\extensions\\", "\\assets\\",
)

# Filenames that legitimately recur once per directory in any project.
GENERIC_NAMES = {
    "README.md", "SKILL.md", "index.md", "CHANGELOG.md", "LICENSE.md",
    "__init__.py", "setup.py", "config.json", "package.json", "notes.md",
    "AGENTS.md",
}

# Adjudicated: same filename, genuinely DIFFERENT documents.
# Divergence here is expected and correct -- do not alarm.
# Re-adjudicate (and add a note) only if one of these becomes a real copy.
# Example entries: replace them with your own, each with its reason.
KNOWN_DISTINCT = {
    "CLAUDE.md":          "each root has its own guide for its own folder; unrelated content",
    "settings.py":        "two separate packages, each with its own settings module",
    "MEMORY.md":          "each root keeps its own, unrelated memory index",
    "package-lock.json":  "each project has its own lockfile; unrelated",
    "ARCHITECTURE_V1.md": "frozen archive, superseded by ARCHITECTURE_V2.md; divergence is harmless on a frozen doc",
}

# DEFERRED != adjudicated. A real unresolved fork awaiting a human decision must NOT be
# hidden in KNOWN_DISTINCT (which means "genuinely different documents, nothing to do").
# Filing a fork there with a note saying "UNRESOLVED, needs the user's call" would mute
# exactly the item whose whole purpose is "a human must look at this".
# These still surface every run, under their own heading, so they cannot be forgotten.
# Once a fork is resolved (the losing copy moved to a backups folder), the name is
# single-rooted and drops out of this scan on its own: no adjudication entry is needed.
DEFERRED_PENDING_DECISION = {}

# Known background for a name, printed under it while it is ACTIONABLE, so a known
# situation does not read like a fresh discovery. Example entry: replace with your own.
CONTEXT_NOTES = {
    "ARCHITECTURE_NOTES.md": "the main copy is the one being edited; the mirror copy is older and should be updated from it or removed.",
}

SCAN_EXTS = (".md", ".txt", ".py", ".json", ".bat", ".sh")

# REPORT + MEMORY NOTE pairs. Agent sessions can write a full report to <folder>/<name>.md
# and a short memory note with the SAME name that summarises it and links to it. Same name,
# different documents by design, so a name match alone must not flag them as forks.
# A 2-copy pair is auto-adjudicated only when ALL hold:
#   * one copy is a memory note (starts with '---' frontmatter carrying 'description:'),
#   * that note links the other copy as '<its folder>/<name>',
#   * the note shares under NOTE_COPY_RATIO of its lines with the report (a summary
#     shares few of its report's lines; a real copy shares most),
#   * the report was not modified more than NOTE_STALE_SECONDS after the note.
# Fail the overlap test -> stays ACTIONABLE, labelled a probable fork. Fail the time test ->
# stays ACTIONABLE, labelled "note may be stale" (mtimes can move on a restore or sync, so it
# says MAY). KNOWN_DISTINCT still wins for anything listed there explicitly.
NOTE_COPY_RATIO = 0.5
NOTE_STALE_SECONDS = 86400

# Size tripwire for a project's main docs file, such as a file that grows every session
# and is read whole. Set the warning comfortably above the file's current size, so it
# fires before the file gets too big to read whole.
MAIN_DOC_PATHS = [
    r"C:\work\my-app\docs\OVERVIEW.md",
]
MAIN_DOC_WARN_BYTES = 2_000_000

# --------------------------------------------------------------------------- helpers


def is_live(path):
    # Fragments are written with backslashes; normalise / so POSIX-style paths match too.
    low = path.lower().replace("/", "\\")
    return not any(frag in low for frag in EXCLUDE_FRAGMENTS)


def norm_hash(path):
    """Hash with line endings normalised, so CRLF vs LF is never 'divergence'."""
    try:
        with open(path, "rb") as fh:
            return hashlib.sha256(fh.read().replace(b"\r\n", b"\n")).hexdigest()
    except OSError:
        return None


def scan():
    """-> ({basename: [(root_label, fullpath, hash), ...]} for cross-root names only,
    missing_roots, unlisted_dirs)."""
    index = {}
    missing_roots = []
    unlisted_dirs = []

    def _onerror(exc):
        # A folder os.walk cannot list would otherwise vanish silently and shrink the report.
        # A folder the scan skips anyway (backups, .git, ...) is not a coverage gap.
        if not is_live((getattr(exc, "filename", None) or "") + "\\"):
            return
        unlisted_dirs.append("%s (%s)" % (getattr(exc, "filename", None) or "?",
                                          type(exc).__name__))

    for label, root in ROOTS.items():
        if not os.path.isdir(root):
            # LOUD, never silent. A vanished root makes the report SHRINK, which reads
            # as "things got better" when it actually means we stopped looking. That is
            # the same silent-under-report class this detector exists to catch.
            missing_roots.append("%s -> %s" % (label, root))
            continue
        for dirpath, dirnames, filenames in os.walk(root, onerror=_onerror):
            if not is_live(dirpath + "\\"):
                dirnames[:] = []
                continue
            for fn in filenames:
                if fn in GENERIC_NAMES or not fn.lower().endswith(SCAN_EXTS):
                    continue
                full = os.path.join(dirpath, fn)
                if is_live(full):
                    index.setdefault(fn, []).append((label, full))

    out = {}
    for name, entries in index.items():
        if len({lab for lab, _ in entries}) < 2:
            continue                      # same root only -> not cross-root duplication
        out[name] = [(lab, p, norm_hash(p)) for lab, p in entries]
    return out, missing_roots, unlisted_dirs


def report_note_pair(entries):
    """For a 2-copy pair -> None (not a report + note pair) or
    {"verdict": "by_design" | "copy" | "stale", "reason": str}."""
    if len(entries) != 2:
        return None
    texts = []
    for _, path, _ in entries:
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                texts.append(fh.read().replace("\r\n", "\n"))
        except OSError:
            return None                       # unreadable copies are reported elsewhere
    for i in (0, 1):
        note_path, note = entries[i][1], texts[i]
        rep_path, rep = entries[1 - i][1], texts[1 - i]
        front = note.split("\n---", 1)[0] if note.startswith("---") else ""
        if "description:" not in front:
            continue
        link = "%s/%s" % (os.path.basename(os.path.dirname(rep_path)), os.path.basename(rep_path))
        if link not in note.replace("\\", "/"):
            continue
        nl, rl = note.split("\n"), rep.split("\n")
        shared = sum(b.size for b in difflib.SequenceMatcher(
            None, nl, rl, autojunk=False).get_matching_blocks())
        ratio = shared / float(max(1, len(nl)))
        if ratio >= NOTE_COPY_RATIO:
            return {"verdict": "copy",
                    "reason": "memory note repeats %d%% of the report's lines: a probable fork, "
                              "not a summary" % round(100 * ratio)}
        try:
            lag = os.path.getmtime(rep_path) - os.path.getmtime(note_path)
        except OSError:
            return None
        if lag > NOTE_STALE_SECONDS:
            return {"verdict": "stale",
                    "reason": "NOTE MAY BE STALE: the report (%s) was modified %.1f days after its "
                              "memory note. Re-read the report and update the note (that clears "
                              "this). If the note is still right as written, add the name to "
                              "KNOWN_DISTINCT with that reason instead"
                              % (link, lag / 86400.0)}
        return {"verdict": "by_design",
                "reason": "report + memory note by design: the note links %s and shares %d%% "
                          "of its lines with it" % (link, round(100 * ratio))}
    return None


def load_baseline():
    """-> (baseline, error). A missing file is "no baseline yet" (error None). A file that
    exists but cannot be read or parsed returns an error string, so the report can say so
    loudly instead of quietly disarming newly-diverged detection."""
    if not os.path.exists(BASELINE):
        return {}, None
    try:
        with open(BASELINE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if not isinstance(data, dict) or not isinstance(data.get("names", {}), dict):
            raise ValueError("unexpected baseline structure")
        return data, None
    except Exception as exc:
        return {}, "%s: %s" % (type(exc).__name__, exc)


def main_doc_sizes():
    rows = []
    for p in MAIN_DOC_PATHS:
        try:
            rows.append({"path": p, "bytes": os.path.getsize(p),
                         "over": os.path.getsize(p) > MAIN_DOC_WARN_BYTES})
        except OSError:
            rows.append({"path": p, "bytes": None, "over": False, "missing": True})
    return rows


# --------------------------------------------------------------------------- main


def build_report():
    current, missing_roots, unlisted_dirs = scan()
    baseline, baseline_error = load_baseline()
    base_names = baseline.get("names", {})

    divergent, identical, new_dupes, newly_diverged = [], [], [], []
    unreadable, report_notes = [], []
    if unlisted_dirs:
        unreadable.append({"name": "(folders that could not be listed)",
                           "paths": unlisted_dirs})

    for name, entries in sorted(current.items()):
        hashes = {h for (_, _, h) in entries if h}
        # An unreadable copy (lock / permission / corruption) hashes to None. Without
        # this guard the set shrinks and the pair silently reports as IDENTICAL -- i.e.
        # "we could not read it" would render as "it is fine". Report it as UNKNOWN.
        bad = [p for _, p, h in entries if h is None]
        if bad:
            unreadable.append({"name": name, "paths": bad})
        is_div = len(hashes) > 1
        record = {"name": name,
                  "copies": [{"root": lab, "path": p} for lab, p, _ in entries],
                  "divergent": is_div,
                  "unreadable": bad or None,
                  "adjudicated": KNOWN_DISTINCT.get(name),
                  "context": CONTEXT_NOTES.get(name)}
        if is_div and not bad and not record["adjudicated"]:
            pair = report_note_pair(entries)
            if pair and pair["verdict"] == "by_design":
                record["adjudicated"] = pair["reason"]
                report_notes.append(record)
            elif pair:                            # copy or stale: stays actionable, says why
                record["context"] = pair["reason"]

        (divergent if is_div else identical).append(record)

        if name not in base_names:
            new_dupes.append(record)
        elif is_div and not base_names[name].get("divergent") \
                and name not in KNOWN_DISTINCT:
            newly_diverged.append(record)

    # Unadjudicated divergence is the thing a human must look at. Items DEFERRED pending
    # a decision are NOT adjudicated -- they get their own visible bucket (see above).
    actionable = [d for d in divergent
                  if not d["adjudicated"] and d["name"] not in DEFERRED_PENDING_DECISION]
    deferred = [d for d in divergent if d["name"] in DEFERRED_PENDING_DECISION]

    return {
        "cross_root_names": len(current),
        "divergent": divergent,
        "identical_count": len(identical),
        "actionable_divergent": actionable,
        "deferred_pending_decision": [
            dict(d, reason=DEFERRED_PENDING_DECISION[d["name"]]) for d in deferred],
        "new_duplicates": new_dupes,
        "newly_diverged": newly_diverged,
        "report_note_pairs": report_notes,
        "main_doc_sizes": main_doc_sizes(),
        "missing_roots": missing_roots,
        "unreadable": unreadable,
        "baseline_found": bool(base_names),
        "baseline_error": baseline_error,
        "baseline_written_at": baseline.get("written_at"),
        "_names_for_baseline": {r["name"]: {"divergent": r["divergent"]}
                                for r in divergent + identical},
    }


def json_targets():
    """Every path given after --json."""
    return [sys.argv[i + 1] for i, arg in enumerate(sys.argv)
            if arg == "--json" and i + 1 < len(sys.argv)]


def write_crashed_json(error_line):
    """Leave a CRASHED verdict in every --json file, so the audit reads "did not run"."""
    for path in json_targets():
        try:
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"generated": datetime.date.today().isoformat(),
                           "verdict": "CRASHED", "error": error_line}, fh, indent=1)
        except Exception as exc:
            print("json write FAILED (non-fatal): %s" % exc)


def main():
    # Hand-rolled argv parsing (no argparse), so handle --help explicitly rather
    # than silently running a full scan when someone tries to introspect it.
    if "--help" in sys.argv or "-h" in sys.argv:
        print(__doc__)
        return 0

    # Delete the previous run's file first: if this run dies before writing, the caller
    # finds no file, never an earlier result posing as this one.
    for path in json_targets():
        try:
            if os.path.exists(path):
                os.remove(path)
        except OSError:
            pass

    try:
        rep = build_report()
    except Exception:
        # Fail-safe: a broken detector must never break the audit that calls it.
        print("duplicate_scan: ERROR (non-fatal) --")
        traceback.print_exc()
        write_crashed_json(traceback.format_exc().splitlines()[-1])
        return 0

    if "--update-baseline" in sys.argv:
        try:
            os.makedirs(os.path.dirname(BASELINE), exist_ok=True)
            # Stamp it: a baseline with no date can silently go stale for a year and
            # "newly diverged" would quietly be comparing against ancient state.
            stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
            with open(BASELINE, "w", encoding="utf-8") as fh:
                json.dump({"written_at": stamp,
                           "names": rep["_names_for_baseline"]}, fh, indent=1,
                          sort_keys=True)
            print("baseline written: %s (%d names)"
                  % (BASELINE, len(rep["_names_for_baseline"])))
        except Exception as exc:
            print("baseline write FAILED (non-fatal): %s" % exc)

    for path in json_targets():
        payload = {k: v for k, v in rep.items() if not k.startswith("_")}
        payload["generated"] = datetime.date.today().isoformat()
        try:
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, indent=1)
            print("json written: %s" % path)
        except Exception as exc:
            print("json write FAILED (non-fatal): %s" % exc)

    # human-readable
    # Both of these mean WE STOPPED LOOKING, which shrinks the report and can read as
    # "things improved". Print them before the counts so they cannot be skimmed past.
    if rep["missing_roots"]:
        print("\n*** SCAN ROOT MISSING -- coverage is INCOMPLETE, counts below understate: ***")
        for m in rep["missing_roots"]:
            print("  %s" % m)
    if rep["unreadable"]:
        print("\n*** UNREADABLE COPIES -- verdict for these is UNKNOWN, not 'identical': ***")
        for u in rep["unreadable"]:
            print("  %s" % u["name"])
            for p in u["paths"]:
                print("     %s" % p)

    print("cross-root shared filenames : %d" % rep["cross_root_names"])
    print("  identical copies          : %d" % rep["identical_count"])
    n_def = len(rep["deferred_pending_decision"])
    print("  divergent                 : %d (%d adjudicated-OK, %d awaiting decision, "
          "%d ACTIONABLE)"
          % (len(rep["divergent"]),
             len(rep["divergent"]) - len(rep["actionable_divergent"]) - n_def,
             n_def,
             len(rep["actionable_divergent"])))
    if rep["baseline_error"]:
        print("\n*** BASELINE UNREADABLE -- new/newly-diverged detection is OFF: ***")
        print("  %s -> %s" % (BASELINE, rep["baseline_error"]))
        print("  fix or remove the file, then run --update-baseline")
    elif not rep["baseline_found"]:
        print("  NOTE: no baseline yet -- run --update-baseline to arm "
              "new/newly-diverged detection")
    elif rep.get("baseline_written_at"):
        print("  baseline from            : %s" % rep["baseline_written_at"])

    if rep["actionable_divergent"]:
        print("\nACTIONABLE DIVERGENT (unadjudicated -- two live copies, different content):")
        for d in rep["actionable_divergent"]:
            print("  %s" % d["name"])
            if d.get("context"):
                print("     KNOWN CONTEXT: %s" % d["context"])
            for c in d["copies"]:
                print("     [%-11s] %s" % (c["root"], c["path"]))

    if rep["deferred_pending_decision"]:
        print("\nAWAITING THE USER'S DECISION (real forks, deliberately not auto-adjudicated):")
        for d in rep["deferred_pending_decision"]:
            print("  %s" % d["name"])
            print("     %s" % d["reason"])
            for c in d["copies"]:
                print("     [%-11s] %s" % (c["root"], c["path"]))

    if rep["newly_diverged"]:
        print("\n*** NEWLY DIVERGED since baseline (was identical, now differs): ***")
        for d in rep["newly_diverged"]:
            print("  %s" % d["name"])

    if rep["report_note_pairs"]:
        print("\nREPORT + MEMORY NOTE pairs (same name by design, not duplicates): %d"
              % len(rep["report_note_pairs"]))
        for d in rep["report_note_pairs"]:
            print("  %s -- %s" % (d["name"], d["adjudicated"]))

    if rep["new_duplicates"]:
        print("\nNEW cross-root duplicates since baseline: %d"
              % len(rep["new_duplicates"]))
        for d in rep["new_duplicates"][:15]:
            print("  %s" % d["name"])

    print("\nMain docs file size tripwire (warn > %s bytes):" % f"{MAIN_DOC_WARN_BYTES:,}")
    for a in rep["main_doc_sizes"]:
        if a.get("missing"):
            print("  MISSING: %s" % a["path"])
        else:
            print("  %s %s  %s" % ("OVER " if a["over"] else "ok   ",
                                   f"{a['bytes']:>10,}", a["path"]))
    return 0


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Fail-safe for anything outside build_report() (e.g. printing a path the console
        # cannot encode): report it and still exit 0.
        print("duplicate_scan: ERROR (non-fatal) --")
        traceback.print_exc()
        # If it died before the JSON was written, leave CRASHED rather than no verdict.
        try:
            if any(not os.path.exists(p) for p in json_targets()):
                write_crashed_json(traceback.format_exc().splitlines()[-1])
        except Exception:
            traceback.print_exc()
    sys.exit(0)
