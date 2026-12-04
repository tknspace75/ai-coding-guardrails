"""inline-script-check.py -- helper for inline-script-gate.js (Rule 2).

Reads a Bash command on stdin. Pulls out inline Python (a quoted heredoc fed to python,
or a python -c body), and prints one line:
  HALVE-BREAKS   the code compiles as typed but NOT after the Bash tool's backslash halving
  OK             anything else (no inline python, compiles both ways, or already broken as typed)

Why: observed on Windows Git Bash, the Bash tool can turn each backslash PAIR into one backslash
before the command runs, even inside a quoted heredoc or single quotes (probed:
`cat <<'EOF'` with a\\b printed a\b; a pair right before a double quote is kept).
Python code that needs \\ then dies with "unterminated string literal".

Never raises: any error prints OK (the gate fails open).
"""
import re
import sys

BS = "\\"

# The interpreter: python / python3 / python3.12 / py (with an optional .exe and closing quote of a
# quoted path). (?<![\w.]) keeps the "py" of a "tool.py" file name from matching. Flags may carry a
# separate value only for -X and -W (python -X utf8 -), so "python -u tool.py <<EOF" (a script reading
# stdin DATA) is not mistaken for inline Python.
PYEXE = r"(?<![\w.])py(?:thon3?(?:\.\d+)?)?(?:\.exe)?\"?(?:\s+(?:-[XW]\s+[^\s<'\"]+|-[-\w.]+))*?"
QHD = re.compile(PYEXE + r"\s+(?:-\s*)?<<-?\s*(['\"])(\w+)\1[^\n]*\n(.*?)\n\2[ \t]*(?:\n|$)", re.S)
SQC = re.compile(PYEXE + r"\s+-c\s+'([^']*)'", re.S)
DQC = re.compile(PYEXE + r"\s+-c\s+\"((?:[^\"\\]|\\.)*)\"", re.S)
DQ_UNESCAPE = re.compile(r'\\([\\"$`])')


def halve(s):
    """Each backslash pair becomes one, except a pair right before a double quote."""
    out, i, n = [], 0, len(s)
    while i < n:
        if s[i] == BS and i + 1 < n and s[i + 1] == BS and not (i + 2 < n and s[i + 2] == '"'):
            out.append(BS)
            i += 2
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


def sources(cmd):
    """(as typed, as run) pairs. The tool halves the RAW text first; bash then unescapes a
    double-quoted -c body, so the 'as run' side is unescape(halve(raw)), in that order."""
    out = [(m.group(3), halve(m.group(3))) for m in QHD.finditer(cmd)]
    out += [(m.group(1), halve(m.group(1))) for m in SQC.finditer(cmd)]
    out += [(DQ_UNESCAPE.sub(r"\1", m.group(1)), DQ_UNESCAPE.sub(r"\1", halve(m.group(1))))
            for m in DQC.finditer(cmd)]
    return out


def compiles(src):
    try:
        compile(src, "<inline>", "exec")
        return True
    except (SyntaxError, ValueError):
        return False


def check(cmd):
    if BS * 2 not in cmd or not re.search(r"\bpy(thon3?)?\b", cmd):
        return "OK"
    for typed, run in sources(cmd):
        if typed == run:
            continue
        if compiles(typed) and not compiles(run):
            return "HALVE-BREAKS"
    return "OK"


def self_test():
    cases = [
        # MUST flag: valid as typed, broken after halving
        ("python - <<'EOF'\nx = 'a' + '" + BS * 2 + "'\nprint(x)\nEOF", "HALVE-BREAKS"),
        ("python - <<'EOF'\np = 'C:" + BS * 2 + "Users" + BS * 2 + "'\nEOF", "HALVE-BREAKS"),
        # MUST NOT flag
        ("python -c 'print(\"C:" + BS * 2 + "\")'", "OK"),  # pair before a double quote is kept
        ("python -c 'print(1)'", "OK"),
        ("python - <<'EOF'\nprint('a" + BS * 2 + "nb')\nEOF", "OK"),  # halved: 'a\nb' still compiles
        ("echo 'a" + BS * 2 + "'", "OK"),  # no python
        ("python - <<'EOF'\nprint('x'\nEOF", "OK"),  # broken as typed: not this gate's business
        ("ls", "OK"),
        # regression cases
        ("python -X utf8 - <<'EOF'\nx = '" + BS * 2 + "'\nEOF", "HALVE-BREAKS"),  # flag with a value
        ("python3.12 - <<'EOF'\nx = '" + BS * 2 + "'\nEOF", "HALVE-BREAKS"),  # versioned name
        ("python tool.py <<'EOF'\n{\"p\": \"C:" + BS * 2 + "Users\"}\nEOF", "OK"),  # stdin DATA, not code
        ("python -u tool.py <<'EOF'\nx = '" + BS * 2 + "'\nEOF", "OK"),  # stdin DATA, not code
        ("python -c \"x = '" + BS * 2 + "'\"", "OK"),  # DQ: bash alone already gives x='\' (broken as typed)
        ("python -c \"x = '" + BS * 4 + "'\"", "HALVE-BREAKS"),  # DQ: typed x='\\' ok; halved then bash: x='\'
        ("python -c \"print(1)\"", "OK"),
    ]
    bad = 0
    for cmd, want in cases:
        got = check(cmd)
        ok = got == want
        bad += not ok
        print(("PASS" if ok else "FAIL"), want, got, ascii(cmd[:60]))
    print("ALL PASSED" if not bad else "%d FAILED" % bad)
    return 0 if not bad else 1


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    try:
        data = sys.stdin.buffer.read().decode("utf-8", "replace")
        print(check(data))
    except Exception:
        print("OK")
