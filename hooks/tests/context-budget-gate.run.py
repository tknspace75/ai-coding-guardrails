#!/usr/bin/env python
"""Regression suite for context-budget-gate.js.

Run after ANY edit to that hook:
    python tests/context-budget-gate.run.py

Every case pipes a real PreToolUse payload into the hook and asserts on
whether it emitted a deny. The two properties that matter most:
  - a GROWING edit past budget is denied
  - a SHRINKING edit is NEVER denied, even on an over-budget file
    (otherwise the gate would block its own remedy)
and the whole thing FAILS CLOSED on garbage (exit 2 = blocked).
"""
import atexit
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile

# The hook NEXT TO this suite, and the example config next to that hook, so a run
# from a git worktree tests the copy being edited, not the main checkout's copy.
HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.normpath(os.path.join(HERE, "..", "context-budget-gate.js"))
EXAMPLE_CONFIG = os.path.normpath(os.path.join(HERE, "..", "context-budget.example.json"))
# A throwaway always-loaded folder, so Edit cases are judged against a real file on disk.
# The file names are the two example entries in context-budget.example.json.
SK_ROOT = tempfile.mkdtemp(prefix="budget-gate-sk-")
atexit.register(shutil.rmtree, SK_ROOT, True)
SK = os.path.join(SK_ROOT, "always-loaded")
os.makedirs(SK)
RULES = os.path.join(SK, "rules.md")
NOTES = os.path.join(SK, "notes.md")

# Budgets are READ from the config, never hardcoded. A hardcoded budget goes stale when the
# budget is raised, and the DENY cases built on it then fail silently.
# Every "over" / "under" size below is derived from these numbers so a raise cannot rot them.
with io.open(EXAMPLE_CONFIG, encoding="utf-8") as _fh:
    _FILES = json.load(_fh)["files"]
BUDGET_RULES = _FILES["rules.md"]["budget"]
BUDGET_NOTES = _FILES["notes.md"]["budget"]
with io.open(RULES, "w", encoding="utf-8", newline="\n") as _fh:
    _fh.write("# Rules\n\n## Section A\nx\n\n## Section B\ny\n" + "z" * (BUDGET_RULES - 5000))


def size(p):
    try:
        return os.path.getsize(p)
    except OSError:
        return 0


def run(payload, config_path=None):
    env = os.environ.copy()
    env["CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE"] = config_path or EXAMPLE_CONFIG
    p = subprocess.Popen(
        ["node", HOOK],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        env=env,
    )
    out, err = p.communicate(json.dumps(payload).encode("utf-8"), timeout=20)
    return p.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace")


def denied(out):
    if not out.strip():
        return False
    try:
        d = json.loads(out)
        return d.get("hookSpecificOutput", {}).get("permissionDecision") == "deny"
    except ValueError:
        return False


def w(path, content):
    return {"tool_name": "Write", "tool_input": {"file_path": path, "content": content}}


def e(path, old, new, replace_all=False):
    return {"tool_name": "Edit", "tool_input": {
        "file_path": path, "old_string": old, "new_string": new,
        "replace_all": replace_all}}


cur_rules = size(RULES)
anchor = "## Section A"
room_rules = BUDGET_RULES - cur_rules                     # may be <= 0 if the file is already over
grow_past = max(1000, room_rules + 1000)            # always lands past the budget
grow_under = max(1, min(200, room_rules // 2))      # stays under while there is room

CASES = [
    # (name, payload, expect_deny)
    ("Write RULES far over budget -> DENY",
     w(RULES, "x" * (BUDGET_RULES + 20000)), True),

    ("Write RULES comfortably under budget -> allow",
     w(RULES, "x" * (BUDGET_RULES // 2)), False),

    ("Write RULES tiny (a big shrink) -> allow",
     w(RULES, "x" * 10), False),

    ("Write RULES exactly AT budget -> allow (boundary)",
     w(RULES, "x" * BUDGET_RULES), False),

    ("Write RULES one byte OVER budget -> DENY (boundary)",
     w(RULES, "x" * (BUDGET_RULES + 1)), True),

    ("Edit RULES growing past budget -> DENY",
     e(RULES, anchor, anchor + ("y" * grow_past)), True),

    ("Edit RULES growing but still under budget -> allow",
     e(RULES, anchor, anchor + ("y" * grow_under)), False),

    ("Edit RULES shrinking -> allow (must never block cleanup)",
     e(RULES, anchor, "##"), False),

    ("Edit RULES size-neutral -> allow",
     e(RULES, anchor, "## Section a"[:len(anchor)]), False),

    ("Write notes.md over budget -> DENY",
     w(NOTES, "x" * (BUDGET_NOTES + 1000)), True),

    ("Write to unrelated file -> allow",
     w(r"C:\work\web-app\src\app\page.tsx", "x" * 200000), False),

    ("Same basename OUTSIDE always-loaded -> allow",
     w(r"C:\some\other\place\rules.md", "x" * 200000), False),

    ("Worktree copy of an always-loaded file over budget -> DENY "
     "(cfg.files already matched it; pinned as a regression case)",
     w(r"C:\work\notes\.claude\worktrees\wt-name"
       r"\always-loaded\rules.md", "x" * (BUDGET_RULES + 1000)), True),

    ("Wrong tool (Bash) -> allow",
     {"tool_name": "Bash", "tool_input": {"command": "echo hi"}}, False),

    ("Read tool on a budgeted file -> allow (not our event)",
     {"tool_name": "Read", "tool_input": {"file_path": RULES}}, False),

    ("Missing file_path -> allow",
     {"tool_name": "Write", "tool_input": {"content": "x" * 90000}}, False),

    ("Empty payload -> allow (fail open)",
     {}, False),

    ("MultiEdit growing past budget -> DENY",
     {"tool_name": "MultiEdit", "tool_input": {"file_path": RULES, "edits": [
         {"old_string": anchor, "new_string": anchor + ("z" * grow_past)},
         {"old_string": "## Section B", "new_string": "## Section B" + ("z" * 5000)},
     ]}}, True),

    ("MultiEdit net shrink -> allow",
     {"tool_name": "MultiEdit", "tool_input": {"file_path": RULES, "edits": [
         {"old_string": anchor, "new_string": "#"},
     ]}}, False),

    # ---- THE GATE MUST NEVER BLOCK ITS OWN REMEDY -----------------------
    # Relocation writes LARGE content into the companion files. If any of
    # these were ever gated, the fix the deny message tells you to perform
    # would itself be blocked, and the hook would be unescapable.
    ("companion rules-long.md, huge -> allow",
     w(os.path.join(SK, "rules-long.md"), "x" * 300000), False),

    ("companion notes-long.md, huge -> allow",
     w(os.path.join(SK, "notes-long.md"), "x" * 300000), False),

    ("unbudgeted file in the folder (extra.md), huge -> allow",
     w(os.path.join(SK, "extra.md"), "x" * 300000), False),
]

# ---- cfg.paths (exact-path matching) --------------
# Uses a throwaway fixture config, never the example config (context-budget.example.json),
# so these cases can't change the example budgets and don't need a real over-budget
# project file sitting on disk.
FAKE_PROJECT_MD = r"C:\work\_budget_gate_test_fixture\CLAUDE.md"
FAKE_BUDGET = 2000

PATH_CASES = [
    ("cfg.paths: exact match, growing over budget -> DENY",
     w(FAKE_PROJECT_MD, "x" * (FAKE_BUDGET + 500)), True),

    ("cfg.paths: exact match, under budget -> allow",
     w(FAKE_PROJECT_MD, "x" * (FAKE_BUDGET - 500)), False),

    ("cfg.paths: same basename, DIFFERENT path, not always-loaded -> allow "
     "(proves path match is exact, not a basename fallback)",
     w(r"C:\work\some-other-project\CLAUDE.md", "x" * 900000), False),

    ("cfg.paths: same basename, in always-loaded dir but not in cfg.files or "
     "cfg.paths -> allow",
     w(os.path.join(SK, "CLAUDE.md"), "x" * 900000), False),
]

# ---- cfg.paths also covers the project's git worktrees -------
# Sessions edit a project from <root>\.claude\worktrees\<name>\, and a normal
# merge carries those edits to master. An exact-path match alone never sees
# that copy, so the file could grow past budget there with no gate firing.
# Real files in a temp dir, because an Edit is
# judged against the size of the file on disk. The "must not match" cases use
# Write, so they cannot pass just because a file is missing.
WT_ANCHOR = "## Anchor"


def make_worktree_cases(root):
    """Create fixture files under root. Returns (cfg.paths key, cases)."""
    proj = os.path.join(root, "proj")
    wts = os.path.join(proj, ".claude", "worktrees")
    over = os.path.join(wts, "wt-aaaa-000000", "CLAUDE.md")     # 300 B over budget
    under = os.path.join(wts, "wt-bbbb-111111", "CLAUDE.md")  # 500 B under budget
    for p, n in ((over, FAKE_BUDGET + 300), (under, FAKE_BUDGET - 500)):
        os.makedirs(os.path.dirname(p))
        head = ("# Fixture\n\n" + WT_ANCHOR + "\n").encode("utf-8")
        with io.open(p, "wb") as f:
            f.write(head + b"x" * (n - len(head)))
    # The same file as `over`, with / separators and other case (NTFS ignores case).
    variant = os.path.join(proj, ".CLAUDE", "WorkTrees", "WT-AAAA-000000",
                           "claude.md").replace("\\", "/")
    grow = FAKE_BUDGET + 500
    return os.path.join(proj, "CLAUDE.md"), [
        ("worktree copy: Edit growing past budget -> DENY",
         e(over, WT_ANCHOR, WT_ANCHOR + "y" * 200), True),

        ("worktree copy: Write growing past budget -> DENY",
         w(over, "x" * grow), True),

        ("worktree copy: / separators and different case -> DENY",
         e(variant, WT_ANCHOR, WT_ANCHOR + "y" * 200), True),

        ("worktree copy: Edit shrinking an over-budget copy -> allow",
         e(over, WT_ANCHOR, "#"), False),

        ("worktree copy: Edit growing but still under budget -> allow",
         e(under, WT_ANCHOR, WT_ANCHOR + "y" * 100), False),

        ("unrelated project's worktree CLAUDE.md -> allow",
         w(os.path.join(root, "other", ".claude", "worktrees", "wt-aaaa-000000",
                        "CLAUDE.md"), "x" * grow), False),

        ("worktree name is ONE segment: .claude/worktrees/a/b/CLAUDE.md -> allow",
         w(os.path.join(wts, "wt-aaaa-000000", "nested", "CLAUDE.md"), "x" * grow), False),

        ("'..' is not a worktree name: .claude/worktrees/../CLAUDE.md -> allow",
         w(os.path.join(wts, "..", "CLAUDE.md"), "x" * grow), False),
    ]


def run_path_cases():
    """Returns (failures, number of checks run)."""
    example_before = io.open(EXAMPLE_CONFIG, encoding="utf-8").read()
    fixture_dir = tempfile.mkdtemp(prefix="budget-gate-test-")
    failures = []
    try:
        wt_key, wt_cases = make_worktree_cases(fixture_dir)
        fixture_cfg = os.path.join(fixture_dir, "fixture.json")
        with io.open(fixture_cfg, "w", encoding="utf-8") as f:
            json.dump({
                "files": {},
                "paths": {
                    FAKE_PROJECT_MD: {"budget": FAKE_BUDGET, "companion": "CHANGELOG.md"},
                    wt_key: {"budget": FAKE_BUDGET, "companion": "CHANGELOG.md"},
                },
            }, f)

        cases = PATH_CASES + wt_cases
        for name, payload, expect in cases:
            rc, out, err = run(payload, config_path=fixture_cfg)
            got = denied(out)
            ok = (got == expect) and rc == 0
            if not ok:
                failures.append((name, "expected deny=%s got deny=%s rc=%d %s"
                                 % (expect, got, rc, err.strip()[:120])))
            print("  %-4s %s" % ("ok" if ok else "FAIL", name))
    finally:
        shutil.rmtree(fixture_dir, ignore_errors=True)

    # Prove the example config is untouched by any of the above.
    example_after = io.open(EXAMPLE_CONFIG, encoding="utf-8").read()
    ok = example_before == example_after
    print("  %-4s Example context-budget config untouched by path-case fixture run" %
          ("ok" if ok else "FAIL"))
    if not ok:
        failures.append(("example config mutated", "fixture run must never touch the example config"))
    return failures, len(cases) + 1


def main():
    print("hook   : %s" % HOOK)
    print("rules.md size: %s B   budget %s B   (notes.md budget %s, from context-budget.example.json)"
          % ("{:,}".format(cur_rules), "{:,}".format(BUDGET_RULES), "{:,}".format(BUDGET_NOTES)))
    print("=" * 72)
    failures = []
    for name, payload, expect in CASES:
        try:
            rc, out, err = run(payload)
        except Exception as exc:
            failures.append((name, "EXCEPTION %s" % exc))
            print("  ERROR  %s  (%s)" % (name, exc))
            continue
        got = denied(out)
        ok = (got == expect)
        if rc != 0:
            ok = False
            err = err + " [nonzero exit %d]" % rc
        if not ok:
            failures.append((name, "expected deny=%s got deny=%s rc=%d %s"
                             % (expect, got, rc, err.strip()[:120])))
        print("  %-4s %s" % ("ok" if ok else "FAIL", name))

    print("-" * 72)
    print("cfg.paths (exact path; plus its worktree copies):")
    path_failures, path_checks = run_path_cases()
    failures.extend(path_failures)

    print("=" * 72)
    # Malformed stdin (not valid JSON at all) -- the gate failed, so it must fail
    # CLOSED: exit 2 with its "gate itself failed" reason.
    p = subprocess.Popen(["node", HOOK], stdin=subprocess.PIPE,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        out, err = p.communicate(b"{not json at all", timeout=20)
        ok = (p.returncode == 2 and not out.strip() and b"gate itself failed" in err)
    except subprocess.TimeoutExpired:
        p.kill()
        out, err = p.communicate()
        ok = False
    print("  %-4s Malformed stdin -> exit 2 block (fail closed)" % ("ok" if ok else "FAIL"))
    if not ok:
        failures.append(("malformed stdin", "rc=%d out=%r" % (p.returncode, out[:80])))

    # Secret checker missing (utilities/secret-redactor.js cannot load): a write the
    # secret check covers must BLOCK (exit 2); a write it does not cover still passes.
    nored = tempfile.mkdtemp(prefix="budget-nored-")
    try:
        shutil.copy(HOOK, os.path.join(nored, "context-budget-gate.js"))
        env = dict(os.environ, CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE=os.path.join(nored, "none.json"))
        for label, fp, want_rc in (
                ("always-loaded .md", "C:/x/always-loaded/notes.md", 2),
                ("file outside the check", "C:/x/plain/notes.md", 0)):
            try:
                p = subprocess.run(["node", os.path.join(nored, "context-budget-gate.js")], env=env, capture_output=True,
                                   input=json.dumps({"tool_name": "Write",
                                                     "tool_input": {"file_path": fp, "content": "hello"}}).encode(),
                                   timeout=20)
                rc = p.returncode
                ok = rc == want_rc and (want_rc == 0 or b"secret checker" in p.stderr)
            except subprocess.TimeoutExpired:
                rc, ok = -1, False
            print("  %-4s Secret checker missing, %s -> exit %d" % ("ok" if ok else "FAIL", label, want_rc))
            if not ok:
                failures.append(("secret checker missing: " + label, "rc=%d (-1 = timed out)" % rc))
    finally:
        shutil.rmtree(nored, ignore_errors=True)

    print()
    total_cases = len(CASES) + 3 + path_checks
    if failures:
        print("FAILED: %d" % len(failures))
        for n, why in failures:
            print("   - %s :: %s" % (n, why))
        return 1
    print("ALL %d CASES PASS" % total_cases)
    return 0


if __name__ == "__main__":
    sys.exit(main())
