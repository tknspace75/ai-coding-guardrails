#!/usr/bin/env python3
r"""control_byte_scan.py -- finds mangled string escapes that are easy to miss everywhere else.

WHY THIS EXISTS
---------------
Writing "\b" inside a NON-raw Python string emits byte 0x08 (backspace), not the two
characters a regex needs for a word boundary. It is easy to miss: an editor or `git diff`
shows it as nothing or as a small placeholder glyph (a path can read "C:\work<?>udgets"),
code review reads past it, and a grep for the intended pattern finds nothing. The code
parses, runs, and silently matches nothing.

What that costs:
  * a pattern such as "\bTODO\b", meant to match the whole word, matches nothing on
    every call, so whatever it was meant to catch passes through and nothing reports an
    error.
  * a script that writes text with the same escape puts the control byte into its
    output file, and every later reader of that file gets the damaged text.

The only reliable manual check is asserting exact byte counts after each write; reading
the result back shows nothing. That is not a discipline to rely on, hence a scan.

THE SCAN AND ITS HOOK
---------------------
A PreToolUse check of the text a tool is asked to write cannot catch this. That text is
usually source code, where "\b" is a legitimate escape; the bad byte appears only in what
the source later EMITS. So both checks look where the damage is unambiguous, the file on
disk, at two different times:
  * ~/.claude/hooks/control-byte-guard.js (PostToolUse) checks the files a Claude Code
    call has just changed and reports a hit in the same turn.
  * this monthly scan is the backstop for what that hook cannot see: other programs and
    agents, and files changed through paths the hook could not trace. A hit here also
    means: find how the hook missed it.

WHAT COUNTS AS SUSPECT
----------------------
Any C0 control byte that is not TAB (0x09), LF (0x0A) or CR (0x0D):
    0x07 \a   0x08 \b   0x0B \v   0x0C \f   0x1B ESC   plus NUL and the rest of 0x00-0x1F.
Nearly all of them are accidents in text or source. ESC is the exception: a file can hold
it on purpose for terminal colors, so the hook skips it, while this scan still lists it for
a person to judge. Every FORMFEED is listed too, including the page breaks that PDF text
extractors write after a newline, which the hook lets through.

DESIGN NOTES
------------
* Reports the BYTE, FILE, LINE and COLUMN for every hit, never just a count. A monitor
  that prints only a number is an unvalidated claim (a count alone cannot show which
  hits are real and which are false matches). It never prints
  or stores the file text around a hit: a hit can sit next to a secret, and this output
  feeds an emailed report. Open the file at that line to judge the hit.
* A file it cannot read, or a folder it cannot list, is listed by path and makes the
  verdict INCOMPLETE, never clean.
* --json: the old file is deleted before the scan, the payload carries a "generated"
  date, and a crash writes verdict CRASHED, so a stale earlier result is never read as
  this run's.
* TARGETS are Windows example paths: edit them to your own roots. Exclusions match
  both / and \ separators.
* A failed --self-test makes the verdict UNTRUSTED (self-test failed) unless hits were found.
* --self-test validates the detector in BOTH directions before you trust a zero.
  Its fixtures are built from byte values, not string escapes, so the bug under test
  cannot damage them. A detector that has never been shown a positive is a detector
  you cannot read a zero from.
* Read-only. Never writes to any scanned file. ALWAYS exits 0 so it can never break
  the audit that calls it.
* Skips backups, archives, worktrees and vendored trees. A bad byte in a backup
  cannot execute, and worktree copies are not live code.

USAGE
  python control_byte_scan.py                  # human-readable report
  python control_byte_scan.py --json out.json  # machine-readable, for audit findings
  python control_byte_scan.py --self-test      # prove the detector works, then scan
"""

import datetime
import io
import json
import os
import sys
import traceback

# TAB, LF and CR are the only C0 bytes that legitimately appear in these files.
LEGIT = {0x09, 0x0A, 0x0D}
SUSPECT = {b: n for b, n in {
    0x00: "NUL (\\0)", 0x01: "SOH", 0x02: "STX", 0x03: "ETX", 0x04: "EOT",
    0x05: "ENQ", 0x06: "ACK", 0x07: "BEL (\\a)", 0x08: "BACKSPACE (\\b)",
    0x0B: "VTAB (\\v)", 0x0C: "FORMFEED (\\f)", 0x0E: "SO", 0x0F: "SI",
    0x10: "DLE", 0x11: "DC1", 0x12: "DC2", 0x13: "DC3", 0x14: "DC4",
    0x15: "NAK", 0x16: "SYN", 0x17: "ETB", 0x18: "CAN", 0x19: "EM",
    0x1A: "SUB", 0x1B: "ESC", 0x1C: "FS", 0x1D: "GS", 0x1E: "RS", 0x1F: "US",
}.items() if b not in LEGIT}

# Ordered by blast radius: what runs or is auto-loaded comes first. Example roots (Windows
# paths): edit to your own and add as many as you need.
TARGETS = [
    ("Auto-loaded: global CLAUDE.md", r"C:\home\me\.claude\CLAUDE.md"),
    ("Auto-loaded: your rules files", r"C:\work\notes"),
    ("Auto-loaded: project CLAUDE.md", r"C:\work\my-app\CLAUDE.md"),
    ("HOOKS (these execute)", r"C:\home\me\.claude\hooks"),
    ("App code", r"C:\work\my-app\src"),
    ("App scripts", r"C:\work\my-app\scripts"),
    ("Skills", r"C:\home\me\.claude\skills"),
    ("Project notes", r"C:\home\me\.claude\projects"),
]

# Same spirit as duplicate_scan.py's EXCLUDE_FRAGMENTS: not live.
EXCLUDE_FRAGMENTS = (
    "\\backups\\", "\\backup\\", "\\.git\\", "\\worktrees\\", "\\venv",
    "\\node_modules\\", "\\__pycache__\\", "\\site-packages\\", "\\_archive\\",
    "\\archive\\", "\\dist\\", "\\build\\", "\\.pytest_cache\\",
)
EXTS = {".md", ".py", ".js", ".txt", ".json", ".bat", ".sh", ".ps1", ".yaml", ".yml"}


def excluded(path):
    # Fragments are written with backslashes; normalise / so POSIX-style roots match too.
    low = path.lower().replace("/", "\\")
    return any(f in low for f in EXCLUDE_FRAGMENTS)


def walk(root, errors=None):
    """Yield files to scan. A folder os.walk cannot list is appended to `errors` as
    (path, error name), so it counts as unreadable instead of silently vanishing."""
    def _onerror(exc):
        if errors is not None:
            errors.append((getattr(exc, "filename", None) or root, type(exc).__name__))

    if os.path.isfile(root):
        if not excluded(root):
            yield root
        return
    if not os.path.isdir(root):
        return
    for dp, dn, fn in os.walk(root, onerror=_onerror):
        dn[:] = [d for d in dn if not excluded(os.path.join(dp, d) + "\\")]
        if excluded(dp + "\\"):
            continue
        for f in fn:
            if os.path.splitext(f)[1].lower() in EXTS:
                p = os.path.join(dp, f)
                if not excluded(p):
                    yield p


def scan_bytes(b):
    """Return [(offset, byte)] for every suspect control byte."""
    return [(i, b[i]) for i in range(len(b)) if b[i] in SUSPECT]


def self_test():
    """Prove the detector fires on a known-bad file and stays silent on a good one.

    The escapes here are built from CODEPOINTS on purpose. Writing them as "\b" in
    the fixture is exactly the bug being detected, and it would silently corrupt this
    very test.
    """
    import shutil
    import tempfile
    d = tempfile.mkdtemp(prefix="cbscan_selftest_")
    ok = True
    try:
        bs = bytes([8])                 # the bug: a real backspace byte
        good = bytes([92, 98])          # correct: backslash + b, two characters
        tab = bytes([9])

        bad_f = os.path.join(d, "bad.py")
        io.open(bad_f, "wb").write(b"re.compile('" + bs + b"word" + bs + b"')\n")
        n_bad = len(scan_bytes(io.open(bad_f, "rb").read()))

        good_f = os.path.join(d, "good.py")
        io.open(good_f, "wb").write(
            b"re.compile(r'" + good + b"word" + good + b"')" + tab + b"# ok\r\n")
        n_good = len(scan_bytes(io.open(good_f, "rb").read()))

        print("SELF-TEST")
        print("  known-BAD fixture (2 injected 0x08)      -> detected %d (want 2)" % n_bad)
        print("  known-GOOD fixture (real escapes + TAB)  -> detected %d (want 0)" % n_good)
        ok = (n_bad == 2 and n_good == 0)
        print("  verdict: %s" % ("PASS: a zero means no illegal control bytes "
                                 "(mangled \\t, \\n, \\r are not detectable)"
                                 if ok else "FAIL, DO NOT TRUST THIS SCAN"))
        print("")
    finally:
        shutil.rmtree(d, ignore_errors=True)
    return ok


def json_target(args):
    """The --json path, or None."""
    if "--json" in args:
        i = args.index("--json")
        if i + 1 < len(args):
            return args[i + 1]
    return None


def today():
    return datetime.date.today().isoformat()


def main():
    args = sys.argv[1:]
    if "--help" in args or "-h" in args:
        print(__doc__)
        return 0

    json_out = json_target(args)
    if json_out and os.path.exists(json_out):
        # Delete the previous run's file first: if this run dies before writing, the caller
        # finds no file, never an earlier CLEAN result posing as this one.
        try:
            os.remove(json_out)
        except OSError:
            pass

    selftest_ok = None
    if "--self-test" in args:
        selftest_ok = self_test()

    findings = []
    missing = []
    unreadable = []
    total_files = 0
    print("CONTROL-BYTE SCAN (mangled string escapes)")
    print("=" * 74)
    for label, root in TARGETS:
        if not os.path.exists(root):
            # LOUD, never silent: a vanished target scans 0 files and would print "clean", which
            # reads as "nothing wrong" when it means we stopped looking (the class duplicate_scan.py
            # guards with SCAN ROOT MISSING).
            missing.append({"surface": label, "path": root})
            print("  %-44s %5s files  MISSING  <<<" % (label, "-"))
            continue
        n_files = n_hits = n_unread = 0
        walk_errors = []
        for path in walk(root, walk_errors):
            try:
                b = io.open(path, "rb").read()
            except Exception as exc:
                # Could not read is NOT clean: list it so coverage reads as incomplete.
                n_unread += 1
                unreadable.append({"surface": label, "path": path,
                                   "error": type(exc).__name__})
                continue
            n_files += 1
            for off, byte in scan_bytes(b):
                n_hits += 1
                line = b[:off].count(b"\n") + 1
                col = off - (b.rfind(b"\n", 0, off) + 1) + 1
                findings.append({
                    "surface": label,
                    "file": path,
                    "line": line,
                    "column": col,
                    "byte": "0x%02X" % byte,
                    "byte_name": SUSPECT[byte],
                })
        for wpath, werr in walk_errors:
            # A folder it could not list is NOT clean either: same treatment as a file.
            n_unread += 1
            unreadable.append({"surface": label, "path": wpath, "error": werr})
        total_files += n_files
        status = ("%d SUSPECT  <<<" % n_hits) if n_hits else "clean"
        if n_unread:
            status += "  (%d UNREADABLE  <<<)" % n_unread
        print("  %-44s %5d files  %s" % (label, n_files, status))

    print("")
    print("TOTAL: %d files scanned, %d suspect control bytes" % (total_files, len(findings)))
    if missing:
        print("")
        print("*** TARGET MISSING -- coverage is INCOMPLETE; a clean result does NOT cover these: ***")
        for m in missing:
            print("  %s -> %s" % (m["surface"], m["path"]))
    if unreadable:
        print("")
        print("*** UNREADABLE FILES -- not scanned; a clean result does NOT cover these: ***")
        for u in unreadable:
            print("  %s -> %s (%s)" % (u["surface"], u["path"], u["error"]))

    if findings:
        print("")
        print("=" * 74)
        print("EVERY HIT (judge each -- a count alone is not evidence)")
        print("=" * 74)
        for f in findings:
            short = (f["file"].replace("C:\\home\\me\\", "~\\")
                     .replace("C:\\work\\", ""))
            print("")
            print("  %s : line %d, column %d" % (short, f["line"], f["column"]))
            print("     %s = %s" % (f["byte"], f["byte_name"]))
        print("")
        print("FIX: rewrite the escape using codepoints, never a string escape.")
        print("     bytes([92,98]) gives a literal backslash+b. Then ASSERT the exact")
        print("     byte count after writing -- reading the file back will not show it.")

    if json_out:
        payload = {
            "check": "control_byte_scan",
            "generated": today(),
            "files_scanned": total_files,
            "suspect_count": len(findings),
            "self_test": ("pass" if selftest_ok else
                          ("fail" if selftest_ok is False else "not_run")),
            "verdict": ("SUSPECT BYTES FOUND" if findings else
                        "UNTRUSTED (self-test failed)" if selftest_ok is False else
                        "INCOMPLETE (target missing or file unreadable)"
                        if (missing or unreadable) else "CLEAN"),
            "missing_targets": missing,
            "unreadable_files": unreadable,
            "findings": findings,
        }
        try:
            with io.open(json_out, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, indent=2)
            print("")
            print("JSON written: %s" % json_out)
        except Exception:
            print("WARNING: could not write JSON to %s" % json_out)
            traceback.print_exc()

    return 0


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # A monitor must never break its caller. Report and exit 0.
        print("control_byte_scan.py crashed, reporting and exiting 0:")
        traceback.print_exc()
        # Leave a CRASHED verdict, so the audit reads "did not run", never an old result.
        try:
            _out = json_target(sys.argv[1:])
            if _out:
                with io.open(_out, "w", encoding="utf-8") as fh:
                    json.dump({"check": "control_byte_scan", "generated": today(),
                               "verdict": "CRASHED",
                               "error": traceback.format_exc().splitlines()[-1]},
                              fh, indent=2)
        except Exception:
            traceback.print_exc()
    sys.exit(0)
