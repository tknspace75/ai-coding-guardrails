#!/usr/bin/env python3
"""context_budget_check.py -- measures EVERY file budgeted in context-budget.json
(one copy that every AI agent reads, so they all apply the same budgets).
"Always-loaded" here means context files that are auto-loaded into every agent session.

WHY THIS EXISTS
---------------
context-budget-gate.js (PreToolUse) blocks an Edit/Write that would grow a budgeted file past
its budget. It judges each write on its own, so it never sees a shell write or a git
merge of two under-budget copies, and it never looks again at a file that is already
over. This monthly check is the backstop for all of that.

It measures every entry, not a fixed list. context-budget.json has a "paths" section too
(per-project files such as a project's own CLAUDE.md); a check that measured only the
always-loaded files would let a project's CLAUDE.md sit over its budget with no
report saying so.

DESIGN NOTES
------------
* Every number comes from context-budget.json; none is restated here or in the skill. A new
  entry in the JSON is measured with no edit to this script.
* Mirrors the gate's rules so the two cannot disagree (test_context_budget_check.py runs the
  real gate against the same fixtures to prove it):
    - "files" keys are bare filenames, measured in the always-loaded folder; the gate
      matches them only in a path containing "always-loaded", so if ALWAYS_LOADED_DIR
      lacks that segment every "files" entry is reported as one the gate can never match;
    - "paths" keys are absolute paths;
    - both match case-insensitively (the gate lower-cases both sides), so a key whose case
      differs from the file on disk is still measured, on case-sensitive filesystems too;
    - a budget must be a JSON number (the gate skips true/false and strings);
    - a file is over only when its size is strictly greater than its budget.
* Whatever leaves the gate silently off is reported, never skipped: a config it cannot
  parse (the gate fails OPEN), a config with no entries, an entry with no numeric budget,
  a key the gate can never match, a budgeted file that no longer exists. So is a top-level
  section this check does not read, which would otherwise be budgeted but never measured.
* Every JSON payload, a crash included, carries "generated". The --json path is fixed, so a
  file from an earlier run can still sit there; the skill tells the auditor to treat one
  not generated today as "did not run".
* Sizes only. It never opens a budgeted file, so no file content can reach a report.
* Read-only, and it ALWAYS exits 0: a monitor must never break the audit that runs it.
  The JSON output carries "audit_rows" in the infra-audit findings schema.
* Worktree copies are not measured. The gate budgets them at write time; this check
  measures the main checkout, which is what a merge lands on.

USAGE
  python context_budget_check.py                    # human-readable table
  python context_budget_check.py --json out.json    # also write the audit rows as JSON
  --config PATH / --shared-dir PATH            # test fixtures only
"""
import datetime
import io
import json
import os
import re
import sys
import traceback

CHECK_NAME = "Context budget"
# Defaults live under your home folder: the config defaults to the gate's own default (a
# context-budget.json next to an installed ~/.claude/hooks/context-budget-gate.js). CONTEXT_BUDGET_CONFIG /
# ALWAYS_LOADED_DIR point them at your own files. If you move the config, point the gate at the
# same context-budget.json (CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE) so the check and the gate read one copy.
CONFIG_PATH = os.environ.get("CONTEXT_BUDGET_CONFIG") or os.path.expanduser("~/.claude/hooks/context-budget.json")
SHARED_DIR = os.environ.get("ALWAYS_LOADED_DIR") or os.path.expanduser("~/.claude/always-loaded")
SELF = os.path.abspath(__file__).replace("\\", "/")
SCOPE = {
    "files": "It auto-loads into every session of every project.",
    "paths": "It auto-loads into every session opened in its project.",
}
# The gate's REQUIRED_DIR_SEGMENT: a "files" key matches only inside a path containing it.
REQUIRED_DIR_SEGMENT = "always-loaded"
GUARDED = ("ok", "over")
REASON = {
    "missing": "file not found",
    "no_budget": "no numeric budget",
    "unmatched": "the gate can never match its key",
}


def fmt(n):
    return "-" if n is None else "{:,}".format(n)


def reject_constant(name):
    # JavaScript's JSON.parse rejects NaN and Infinity, so the gate would fail open on the
    # whole file. Python accepts them by default, which would hide exactly that.
    raise ValueError("non-standard JSON constant %s" % name)


def load_config(path):
    """(cfg, None) on success, (None, one-line reason) on failure."""
    try:
        # utf-8, not utf-8-sig: a byte-order mark breaks the gate's JSON.parse too.
        with io.open(path, "r", encoding="utf-8") as fh:
            cfg = json.loads(fh.read(), parse_constant=reject_constant)
    except (IOError, OSError) as ex:
        return None, "cannot read it (%s)" % (ex.strerror or type(ex).__name__)
    except ValueError as ex:  # includes JSONDecodeError and UnicodeDecodeError
        return None, "it is not valid JSON (%s)" % str(ex)[:150]
    if not isinstance(cfg, dict):
        return None, "its top level is not a JSON object"
    return cfg, None


def find_ci(folder, name):
    """The entry of folder named name, ignoring case as the gate does; None if there is none.
    An exact-case match wins."""
    if os.path.exists(os.path.join(folder, name)):
        return os.path.join(folder, name)
    try:
        hits = sorted(n for n in os.listdir(folder) if n.lower() == name.lower())
    except OSError:
        return None
    return os.path.join(folder, hits[0]) if hits else None


def resolve_ci(path):
    """An absolute path resolved on disk one component at a time, ignoring case (and treating
    \\ and / alike) as the gate does. Returns path unchanged when nothing matches."""
    if os.path.exists(path) or not os.path.isabs(path):
        return path
    drive, rest = os.path.splitdrive(path)
    cur = drive + os.sep
    for part in re.split(r"[\\/]+", rest):
        if part:
            cur = find_ci(cur, part)
            if cur is None:
                return path
    return cur


def evaluate(cfg, shared_dir):
    """One record per budget entry (files first, then paths), plus section-level problems."""
    entries, problems = [], []
    # A section this check does not read would be budgeted but never measured. Keys starting
    # with "_" are notes (_comment).
    for key in cfg:
        if key not in ("files", "paths") and not key.startswith("_"):
            problems.append({"kind": "unknown", "section": key})
    for section in ("files", "paths"):
        block = cfg.get(section, {})
        if not isinstance(block, dict):
            problems.append({"kind": "not_object", "section": section,
                             "type": type(block).__name__})
            continue
        for key, entry in block.items():
            entry = entry if isinstance(entry, dict) else {}
            budget = entry.get("budget")
            if isinstance(budget, bool) or not isinstance(budget, (int, float)):
                budget = None
            if section == "files":
                path = os.path.join(shared_dir, key)
                # The gate matches a "files" key only when the edited path contains
                # REQUIRED_DIR_SEGMENT, so a folder without it is never guarded.
                matchable = ("/" not in key and "\\" not in key
                             and REQUIRED_DIR_SEGMENT in path.replace("\\", "/").lower())
                if matchable:
                    path = find_ci(shared_dir, key) or path
            else:
                matchable = os.path.isabs(key)
                path = resolve_ci(key)
            try:
                size = os.path.getsize(path)
            except OSError:
                size = None
            if not matchable:
                status = "unmatched"
            elif budget is None:
                status = "no_budget"
            elif size is None:
                status = "missing"
            else:
                status = "over" if size > budget else "ok"
            entries.append({
                "section": section, "key": key, "label": entry.get("label") or key,
                "path": path, "size": size, "budget": budget,
                "headroom": None if size is None or budget is None else budget - size,
                "companion": entry.get("companion"), "status": status})
    return entries, problems


def entry_issue(r, shown):
    label, st = r["label"], r["status"]
    if st == "over":
        if r["companion"]:
            move = (", or move content word for word to its companion (%s) and leave a pointer"
                    % r["companion"])
        else:
            move = " (it has no companion file to move content to)"
        return {
            "title": "%s is %s B over its context budget" % (label, fmt(-r["headroom"])),
            "severity": "medium",
            "detail": "%s B on disk against a %s B budget in context-budget.json. %s The write gate "
                      "judges one Edit/Write at a time, so a shell write or a git merge can "
                      "push a file over without it firing."
                      % (fmt(r["size"]), fmt(r["budget"]), SCOPE[r["section"]]),
            "fix": "The user's call: raise its budget in %s and record why in its note%s. Never "
                   "shorten or delete a real rule or row to fit a number." % (shown, move)}
    if st == "missing":
        return {
            "title": "Context budget entry points at a missing file: %s" % label,
            "severity": "medium",
            "detail": "%s does not exist, so this budget guards nothing. The file or its "
                      "project probably moved." % r["path"],
            "fix": "Find where it lives now and update its key in %s, or remove the entry if "
                   "the project is retired (the user's call)." % shown}
    if st == "no_budget":
        return {
            "title": "Context budget entry has no numeric budget: %s" % label,
            "severity": "medium",
            "detail": "The write gate skips an entry whose budget is not a JSON number, so %s "
                      "is unguarded." % label,
            "fix": 'Set its "budget" to a byte count in %s (the user picks the number).' % shown}
    if st == "unmatched":
        if r["section"] == "files" and "/" not in r["key"] and "\\" not in r["key"]:
            why = ('"files" keys match only inside a path containing "%s", and %s does not: '
                   "the gate checks that segment before it compares names"
                   % (REQUIRED_DIR_SEGMENT, r["path"].replace("\\", "/")))
        elif r["section"] == "files":
            why = ('"files" keys must be a bare filename: the gate compares them to the '
                   "edited file's name only")
        else:
            why = ('"paths" keys must be an absolute path: the gate compares them to the '
                   "edited file's full path")
        return {
            "title": "Context budget entry the gate can never match: %s" % label,
            "severity": "medium",
            "detail": '%s, so "%s" never matches and is unguarded.' % (why, r["key"]),
            "fix": "Rewrite the key in %s." % shown}
    return None


def build_rows(entries, problems, config_path, config_error):
    """(check row, issues) in the infra-audit findings schema."""
    shown = config_path.replace("\\", "/")
    repo = os.path.dirname(shown)
    if config_error:
        detail = "could not read %s: %s" % (shown, config_error)
        return {"name": CHECK_NAME, "status": "fail", "detail": detail}, [{
            "title": "context-budget.json unreadable, so the context-budget gate is off",
            "severity": "high",
            "detail": detail + ". context-budget-gate.js fails OPEN when it cannot read or parse "
                               "this file, so no budgeted file is guarded until it is fixed.",
            "fix": "See what changed: git -C %s diff -- context-budget.json (or log -p). Fix or "
                   "restore the file, then re-run: python %s" % (repo, SELF)}]
    issues = []
    for p in problems:
        if p["kind"] == "not_object":
            issues.append({
                "title": 'context-budget.json "%s" is not an object, so its entries are unguarded'
                         % p["section"],
                "severity": "medium",
                "detail": 'The gate reads "%s" as name -> entry pairs; a %s there matches '
                          "nothing." % (p["section"], p["type"]),
                "fix": "Restore it from git: git -C %s log -p -- context-budget.json" % repo})
        else:
            issues.append({
                "title": 'context-budget.json has a section this check does not read: "%s"'
                         % p["section"],
                "severity": "medium",
                "detail": 'Only "files" and "paths" are measured, the two sections '
                          'context-budget-gate.js reads today. If the gate reads "%s" too, its '
                          "entries are budgeted but never measured here." % p["section"],
                "fix": 'Teach %s and its tests to measure "%s" the way the gate matches it, '
                       'or rename the key with a leading "_" if it is only a note.'
                       % (SELF, p["section"])})
    if not entries:
        issues.insert(0, {
            "title": "context-budget.json has no budget entries, so the context-budget gate guards nothing",
            "severity": "high",
            "detail": 'Neither "files" nor "paths" holds an entry in %s.' % shown,
            "fix": "Restore the entries from git: git -C %s log -p -- context-budget.json" % repo})
        return {"name": CHECK_NAME, "status": "fail",
                "detail": "no budget entries in %s" % shown}, issues
    for r in entries:
        issue = entry_issue(r, shown)
        if issue:
            issues.append(issue)
    n = len(entries)
    over = [r for r in entries if r["status"] == "over"]
    unguarded = [r for r in entries if r["status"] not in GUARDED]
    under = [r for r in entries if r["status"] == "ok"]
    all_clear = len(under) == n and not problems
    head = "%d budgeted file%s%s" % (n, "" if n == 1 else "s", ", all under budget" if all_clear else "")
    parts = []
    if over:
        parts.append("%d OVER budget (%s)" % (len(over), ", ".join(
            "%s by %s B" % (r["label"], fmt(-r["headroom"])) for r in over)))
    if unguarded:
        parts.append("%d not guarded (%s)" % (len(unguarded), ", ".join(
            "%s: %s" % (r["label"], REASON[r["status"]]) for r in unguarded)))
    if under:
        t = min(under, key=lambda r: r["headroom"])
        parts.append("%s: %s, %s B left" % ("tightest" if all_clear else "tightest under budget",
                                            t["label"], fmt(t["headroom"])))
    # over, unguarded and under partition a non-empty entries list, so parts is never empty.
    status = "fail" if over else ("warn" if issues else "ok")
    return {"name": CHECK_NAME, "status": status, "detail": head + "; " + "; ".join(parts)}, issues


def print_report(entries, total, row, issues, config_path):
    print("CONTEXT BUDGET CHECK  (every entry in %s)" % config_path.replace("\\", "/"))
    if entries:
        print("  %-6s %-30s %12s %12s  %s" % ("from", "file", "size B", "budget B", "headroom"))
        for r in entries:
            if r["status"] == "over":
                room = "OVER by %s" % fmt(-r["headroom"])
            elif r["status"] == "ok":
                room = "%s left" % fmt(r["headroom"])
            else:
                room = "NOT GUARDED: %s" % REASON[r["status"]]
            print("  %-6s %-30s %12s %12s  %s" % (r["section"], r["label"][:30], fmt(r["size"]),
                                                  fmt(r["budget"]), room))
        print("  always-loaded files total: %s B" % fmt(total))
    print("")
    print("ROW    [%s] %s" % (row["status"].upper(), row["detail"]))
    for i in issues:
        print("ISSUE  [%s] %s" % (i["severity"].upper(), i["title"]))


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if "--help" in argv or "-h" in argv:
        print(__doc__)
        return

    def opt(name, default):
        if name in argv:
            i = argv.index(name)
            if i + 1 < len(argv):
                return argv[i + 1]
        return default

    json_out = opt("--json", None)
    config_path = opt("--config", CONFIG_PATH)
    shared_dir = opt("--shared-dir", SHARED_DIR)
    payload = {"check": "context_budget_check", "config": config_path,
               "generated": datetime.datetime.now().isoformat(timespec="seconds")}
    try:
        cfg, err = load_config(config_path)
        entries, problems = ([], []) if err else evaluate(cfg, shared_dir)
        row, issues = build_rows(entries, problems, config_path, err)
        total = sum(r["size"] for r in entries if r["section"] == "files" and r["size"])
        payload.update({
            "verdict": {"ok": "CLEAN", "warn": "CHECK", "fail": "ACTION NEEDED"}[row["status"]],
            "entries": entries, "files_total_bytes": total,
            "audit_rows": {"checks": [row], "issues": issues}})
        print_report(entries, total, row, issues, config_path)
    except Exception as ex:
        traceback.print_exc()
        row = {"name": CHECK_NAME, "status": "fail",
               "detail": "check crashed: %s: %s" % (type(ex).__name__, str(ex)[:160])}
        payload.update({"verdict": "CRASHED", "audit_rows": {"checks": [row], "issues": [{
            "title": "Context budget check crashed", "severity": "high", "detail": row["detail"],
            "fix": "Run it by hand to see the traceback: python %s" % SELF}]}})
    if json_out:
        try:
            with io.open(json_out, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, indent=2)
            print("JSON written: %s" % json_out)
        except Exception:
            print("WARNING: could not write JSON to %s" % json_out)
            traceback.print_exc()


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(errors="replace")
    except Exception:
        pass
    try:
        main()
    except Exception:
        print("context_budget_check.py crashed, reporting and exiting 0:")
        traceback.print_exc()
    sys.exit(0)
