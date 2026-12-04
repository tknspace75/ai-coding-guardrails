"""Inventory of the user's Claude harness, checked against the map (TOOL_MAP.md).
TOOL_MAP.md, service_access.md (the API reference) and tool_notes.md (longer per-tool detail): your own
notes files (not in this repo).
Writes nothing; `claude mcp list` (unless --mcp-list is given) starts or contacts each configured MCP server
to check its health. Assumes the Windows Claude Desktop folder layout (AppData/Roaming/Claude) for the
[claudeai:] and [desktop:] sources; on other OSes expect a SOURCE PROBLEM for claude.ai skills (exit 2).

Lists what is really installed and compares it with the machine keys in the map:
  [skill:<name>]     personal skills in ~/.claude/skills (every one must be on the map)
  [claudeai:<name>]  claude.ai skills (docx, pdf, schedule...; every one must be on the map)
  [plugin:<name>]    plugins from `claude plugin list` (status ON/OFF must match enabled/disabled)
  [mcp:<name>]       MCP servers from `claude mcp list` (must be connected, unless the text after the key,
                     before the next key, says "needs sign-in", or its status is OFF/PARKED/PAID/SKIP)
  [dir:<name>]       programs in your source folder (HARNESS_SRC, default ~/src) (LOCAL)
  [cli:<name>]       command-line tools the map names (checked on PATH)
  [desktop:<name>]   Claude Desktop host-plugin skills (AppData/Roaming/Claude/rpm; every one on the map)
  [command:<name>]   slash commands in ~/.claude/commands/*.md (every one must be on the map)
  [hook:<name>]      hook files in ~/.claude/hooks/*.js, plus core/ and codex/ as core/<name>, codex/<name>
  [api:<name>]       services in the service_access.md "Service" table (every one on the map)
  [py:<module>]      Python packages the map relies on (importable by the system Python)
  [path:<path>]      programs outside the source folder (the file or folder must exist), e.g. desktop apps
  [connector:<name>] claude.ai connectors: cannot be listed by a command, checked by hand
  [tool:<name>]      reviewed but NOT installed (status must be PARKED, PAID or SKIP; never checked for an install)
Also drift: a map over 40,000 bytes, any line over 450 characters, and a
program folder in the programs folder (HARNESS_AI_TOOLS or --ai-tools; not checked when neither is set)
that no [path:] key covers (folders ending in -tests are skipped).
Plugin skills are covered by their plugin's row (counted, not listed one by one).
A key's status is the first status word after it on its line (else the last one before it), so prose
like "Firecrawl is PAID" later on the line never changes an earlier key. Each key may appear on ONE
line only (a repeat is drift). Lines inside ``` code fences are ignored. Hook WIRING (whether a hook
is in the settings file) is NOT checked: the script never opens that file.

SAFETY: never opens the Claude settings file, any env file or any config file, so it never prints a
value from them. From the API reference it reads only the first column (service names). Three messages
quote command output: the first line (120 characters) of a plugin list it cannot parse, the last 200
characters of the system Python's error output when the package check fails, and, in a "health differs"
drift line, the status text `claude mcp list` printed for that MCP server (it can carry the server's error text).

usage: python inventory.py [--map PATH] [--plugin-list FILE] [--mcp-list FILE] [--home DIR] [--api-ref FILE]
                           [--ai-tools DIR]
       python inventory.py --status [--map PATH]
  --plugin-list / --mcp-list: saved command output (tests use these; no real command runs)
  --home: a fixture folder standing in for the real home folder (tests; skips the API table and the
          programs folder, and reads <home>/src as the source folder); default the real home
  --api-ref: the API reference to read (tests); default the real one
  Set HARNESS_MAP / HARNESS_API_REF / HARNESS_SYSTEM_PY / HARNESS_AI_TOOLS / HARNESS_SRC to point the defaults
  at your own files (map and API reference default to ~/notes; the source folder to ~/src; the Python defaults
  to the one running this script).
  --ai-tools: the program folder to check (tests); default HARNESS_AI_TOOLS with the real home
  --status: read ONLY the map and print key counts by status plus every key marked PAID or PARKED (exit 0;
            2 if the map cannot be read). No install checks, so it never needs claude on PATH. The full
            cost list (metered tools in use, parked tools with prices) is view B, not this count.
  --section N|A|B|C|legend: print one job section (1-20), one view, or the header legend, from the map only
            (exit 0; 1 if there is no such section; 2 if the map cannot be read). The cheap way to read the map.
Regression tests: python tests/run_tests.py (offline; see that file's docstring).
Exit 0 = no drift, 1 = drift found (listed), 2 = a source could not be read (never reported as 0) or a bad
option (the error and this usage text go to stderr).
"""
import glob
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REAL_HOME = os.path.expanduser("~")
# [py:] keys mean "importable by the SYSTEM Python" (the one the user's scripts use). Set HARNESS_SYSTEM_PY to it:
# another Python running this script (e.g. Codex's bundled one) can lack packages yours has. Default: this Python.
SYSTEM_PY = os.environ.get("HARNESS_SYSTEM_PY") or sys.executable
DEFAULT_MAP = os.environ.get("HARNESS_MAP") or os.path.join(REAL_HOME, "notes", "TOOL_MAP.md")
API_REF = os.environ.get("HARNESS_API_REF") or os.path.join(REAL_HOME, "notes", "service_access.md")
PROGRAMS_DIR = os.environ.get("HARNESS_AI_TOOLS")  # your programs folder, e.g. C:\code\tools; unset = not checked
SRC_DIR = os.environ.get("HARNESS_SRC")  # your source folder for [dir:] keys; unset = ~/src
KEY = re.compile(r"\[(skill|claudeai|desktop|command|plugin|mcp|dir|cli|hook|api|py|path|connector|tool):([^\]]+)\]")
STATUS = re.compile(r"\b(ON|OFF|LOCAL|PARKED|PAID|SKIP)\b")
STATUS_ORDER = ("ON", "OFF", "LOCAL", "PARKED", "PAID", "SKIP")
MAX_MAP_BYTES = 40000  # the map is an index; detail lives in its home files
MAX_LINE = 450
NOT_TOOLS = {"_shared", "backups", "quarantine", "_disabled"}  # folders that are not skills / programs


class SourceError(Exception):
    pass


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def run(cmd):
    exe = shutil.which(cmd[0])  # Windows: a bare "claude" is not found without its full path / .cmd shim
    if not exe:
        raise SourceError(f"{cmd[0]} is not on PATH")
    cmd = [exe, *cmd[1:]]
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=120, check=False)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise SourceError(f"{' '.join(cmd)} failed: {e}") from None
    out = p.stdout.decode("utf-8", "replace")
    if p.returncode != 0 or not out.strip():
        # The CLI's stderr is not echoed; run the command by hand to see it.
        raise SourceError(f"{' '.join(cmd)} exit {p.returncode}, stdout empty: {not out.strip()} "
                          "(its message is not shown; run it by hand to see it)")
    return out


def read_text(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError as e:
        raise SourceError(f"cannot read {path}: {e}") from None


def plugins(text):
    """{name: {"enabled": bool, "version": str, "market": str}} from `claude plugin list --json` output (the
    live path: Codex's environment could not parse the glyph-based text list), or from the
    text list (saved test fixtures)."""
    if text.lstrip().startswith("["):
        try:
            rows = json.loads(text)
            found = {}
            for r in rows:
                name, market = str(r["id"]).rsplit("@", 1)
                if not isinstance(r["enabled"], bool):
                    raise TypeError("enabled is not true/false")
                found[name] = {"market": market, "enabled": r["enabled"], "version": str(r.get("version", ""))}
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            raise SourceError(f"could not parse `claude plugin list --json` ({e})") from None
        if not found:
            raise SourceError("`claude plugin list --json` listed no plugins")
        return found
    found, cur = {}, None
    for line in text.splitlines():
        m = re.search(r"\u276f\s+([\w.-]+)@([\w.-]+)", line)
        if m:
            cur = m.group(1)
            found[cur] = {"market": m.group(2), "enabled": None, "version": ""}
            continue
        if cur and "Version:" in line:
            found[cur]["version"] = line.split("Version:", 1)[1].strip()
        if cur and "Status:" in line:
            found[cur]["enabled"] = "enabled" in line and "disabled" not in line
    if not found or any(v["enabled"] is None for v in found.values()):
        first = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")[:120]
        raise SourceError(f"could not parse `claude plugin list` (format changed?); first line: {first!r}")
    return found


def mcps(text):
    """{name: "connected" | "needs sign-in" | other} from `claude mcp list` output."""
    found = {}
    for line in text.splitlines():
        m = re.match(r"^([\w:.@/-]+):\s.*\s-\s(.+)$", line.strip())
        if m and not line.lower().startswith("checking"):
            name = m.group(1).split(":")[-1]
            state = m.group(2).lower()
            ok = ("\u2714" in state or re.search(r"\bconnected\b", state)) and not re.search(r"disconnect|fail|error", state)
            found[name] = "connected" if ok else "needs sign-in" if "auth" in state else state.strip()
    if not found:
        raise SourceError("could not parse `claude mcp list` (format changed?)")
    return found


def py_missing(python, names):
    """Module names the given Python cannot import (in this process when it is the one running)."""
    if os.path.normcase(os.path.abspath(python)) == os.path.normcase(os.path.abspath(sys.executable)):
        return [n for n in names if importlib.util.find_spec(n) is None]
    code = "import importlib.util,sys\nfor n in sys.argv[1:]:\n    print(n if importlib.util.find_spec(n) is None else '')"
    try:
        p = subprocess.run([python, "-c", code, *names], capture_output=True, timeout=120, check=False)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise SourceError(f"{python} failed: {e}") from None
    if p.returncode != 0:
        raise SourceError(f"{python} exit {p.returncode}: {p.stderr.decode('utf-8', 'replace')[-200:]}")
    return [ln.strip() for ln in p.stdout.decode("utf-8", "replace").splitlines() if ln.strip()]


def map_keys(text):
    """{(type, name): {"status": word or None, "after": text after the key, "lines": [line numbers]}}."""
    keys, fence = {}, False
    for n, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("```"):
            fence = not fence
            continue
        if fence:
            continue
        found = list(KEY.finditer(line))
        for i, k in enumerate(found):
            nxt = found[i + 1].start() if i + 1 < len(found) else len(line)
            after, before = STATUS.findall(line[k.end():]), STATUS.findall(line[:k.start()])
            status = after[0] if after else before[-1] if before else None
            e = keys.setdefault((k.group(1), k.group(2).strip()), {"status": status, "after": line[k.end():nxt],
                                                                    "lines": []})
            e["lines"].append(n)
    return keys


def status_view(map_path):
    """--status: counts by status and the PAID / PARKED items, read from the map only."""
    try:
        keys = map_keys(read_text(map_path))
    except SourceError as e:
        print(f"SOURCE PROBLEM: map: {e}")
        raise SystemExit(2)
    counts = {s: 0 for s in STATUS_ORDER}
    no_status = []
    for (t, n), e in sorted(keys.items()):
        if e["status"]:
            counts[e["status"]] += 1
        elif t not in ("api", "connector"):  # API rows and connectors may sit in prose without a status word
            no_status.append(f"[{t}:{n}]")
    print("Harness map by status (keys on the map; [tool:] = reviewed, not installed):")
    print("  " + " | ".join(f"{s} {counts[s]}" for s in STATUS_ORDER))
    for s in ("PAID", "PARKED"):
        names = [f"{t}:{n}" for (t, n), e in sorted(keys.items()) if e["status"] == s]
        print(f"{s} ({len(names)}): " + (", ".join(names) or "none"))
    if no_status:
        print("No status word after: " + ", ".join(no_status))
    print("PAID above = keys marked PAID only. Every cost (metered tools in use, prices of parked tools): view B "
          "(`--section B`). Gaps: view C.")
    raise SystemExit(0)


def section_view(want, map_path):
    """--section N|A|B|C|legend: print one job section, one view, or the header legend, from the map only."""
    try:
        lines = read_text(map_path).splitlines()
    except SourceError as e:
        print(f"SOURCE PROBLEM: map: {e}")
        raise SystemExit(2)
    w = want.strip().upper()
    if w == "LEGEND":
        end = next((i for i, line in enumerate(lines) if line.startswith("## ")), len(lines))
        print("\n".join(lines[:end]).rstrip())
        raise SystemExit(0)
    head = re.compile(rf"^## (View {re.escape(w)}:|{re.escape(w)} )") if w else None
    start = next((i for i, line in enumerate(lines) if head and head.match(line)), None)
    if start is None:
        print(f"No section or view '{want}' in the map (use a job number 1-20, A, B, C or legend).")
        raise SystemExit(1)
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("## ") or lines[i].startswith("# ")),
               len(lines))
    print(f"[TOOL_MAP.md lines {start + 1}-{end}]")
    print("\n".join(lines[start:end]).rstrip())
    raise SystemExit(0)


def usage_error(msg):
    """Bad options: print the message and usage to stderr and exit 2 (never 1, which means drift)."""
    print(f"ERROR: {msg}\n{__doc__}", file=sys.stderr)
    raise SystemExit(2)


def main():
    args = sys.argv[1:]
    if "--section" in args:
        i = args.index("--section")
        if i + 1 >= len(args):
            usage_error("--section needs a value (1-20, A, B, C or legend)")
        rest = args[:i] + args[i + 2:]
        if rest and (len(rest) != 2 or rest[0] != "--map"):
            usage_error("--section takes only --map PATH")
        section_view(args[i + 1], rest[1] if rest else DEFAULT_MAP)
    if "--status" in args:
        rest = [a for a in args if a != "--status"]
        if rest and (len(rest) != 2 or rest[0] != "--map"):
            usage_error("--status takes only --map PATH")
        status_view(rest[1] if rest else DEFAULT_MAP)
    opts = {"--map": DEFAULT_MAP, "--plugin-list": None, "--mcp-list": None, "--home": REAL_HOME, "--api-ref": API_REF,
            "--ai-tools": None}
    i = 0
    while i < len(args):
        if args[i] not in opts or i + 1 >= len(args):
            usage_error(f"bad option {args[i]}")
        opts[args[i]] = args[i + 1]
        i += 2
    home = opts["--home"]
    problems = []

    def safe(label, fn):
        try:
            return fn()
        except SourceError as e:
            problems.append(f"{label}: {e}")
            return None

    def personal_skills():
        names = sorted(os.path.basename(os.path.dirname(p))
                       for p in glob.glob(os.path.join(home, ".claude", "skills", "*", "SKILL.md"))
                       if os.path.basename(os.path.dirname(p)) not in NOT_TOOLS)
        if not names:
            raise SourceError(f"no skills found in {os.path.join(home, '.claude', 'skills')}")
        return names

    have = {}
    have["skill"] = safe("personal skills", personal_skills)
    # The two Claude Desktop globs below (local-agent-mode-sessions/skills-plugin and rpm/plugin_*) match a folder
    # layout seen on disk, not a documented one; it can change between app versions. If it does, it fails closed:
    # no claude.ai skills found is a SOURCE PROBLEM (exit 2), and Desktop skills keyed on the map (not PARKED,
    # PAID or SKIP) but no longer found are drift (exit 1), never "No drift".
    ai = sorted(glob.glob(os.path.join(home, "AppData", "Roaming", "Claude", "local-agent-mode-sessions", "skills-plugin",
                                       "*", "*", "skills", "*", "SKILL.md")))
    have["claudeai"] = sorted({os.path.basename(os.path.dirname(p)) for p in ai})
    if not have["claudeai"]:
        problems.append("claude.ai skills: none found under AppData/Roaming/Claude/local-agent-mode-sessions (path changed?)")
    plug_text = safe("plugins", lambda: read_text(opts["--plugin-list"]) if opts["--plugin-list"] else run(["claude", "plugin", "list", "--json"]))
    plug = safe("plugins", lambda: plugins(plug_text)) if plug_text is not None else None
    mcp_text = safe("mcp", lambda: read_text(opts["--mcp-list"]) if opts["--mcp-list"] else run(["claude", "mcp", "list"]))
    mcp = safe("mcp", lambda: mcps(mcp_text)) if mcp_text is not None else None
    src = SRC_DIR if SRC_DIR and home == REAL_HOME else os.path.join(home, "src")

    def source_dirs():
        if not os.path.isdir(src):
            return []
        try:
            names = os.listdir(src)
        except OSError as e:
            raise SourceError(f"cannot list {src}: {e}") from None
        return sorted(d for d in names if os.path.isdir(os.path.join(src, d)) and d not in NOT_TOOLS
                      and not d.endswith("-tests"))
    have["dir"] = safe("source folder", source_dirs)
    hooks_dir = os.path.join(home, ".claude", "hooks")
    have["hook"] = sorted([os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(hooks_dir, "*.js"))]
                          + [f"{sub}/{os.path.splitext(os.path.basename(p))[0]}" for sub in ("core", "codex")
                             for p in glob.glob(os.path.join(hooks_dir, sub, "*.js"))])
    have["desktop"] = sorted({os.path.basename(os.path.dirname(p)) for p in glob.glob(os.path.join(
        home, "AppData", "Roaming", "Claude", "rpm", "*", "*", "plugin_*", "skills", "*", "SKILL.md"))})
    have["command"] = sorted(os.path.splitext(os.path.basename(p))[0]
                             for p in glob.glob(os.path.join(home, ".claude", "commands", "*.md")))
    api_rows = []
    if home == REAL_HOME:  # fixture homes skip the API table; the real run must read it or fail closed
        txt = safe("api reference", lambda: read_text(opts["--api-ref"]))
        if txt:
            in_table = False
            for line in txt.splitlines():
                if line.startswith("| Service |"):
                    in_table = True
                    continue
                if in_table:
                    if not line.startswith("|"):
                        break
                    first = line.split("|")[1].strip().strip("*")
                    if first and not first.startswith("---"):
                        api_rows.append(slug(re.split(r"\s*\(", first)[0]))
            if not api_rows:
                problems.append("api reference: no rows under a '| Service |' table header (renamed or moved?)")
    have["api"] = api_rows or None  # None = not checked (fixture home, or the source problem above)

    map_text = safe("map", lambda: read_text(opts["--map"]))
    if map_text is None:
        print("\n".join("SOURCE PROBLEM: " + p for p in problems))
        raise SystemExit(2)
    keys = map_keys(map_text)
    NOT_NEEDED = {"PARKED", "PAID", "SKIP"}

    def on_map(t):
        return {n for (tt, n) in keys if tt == t}

    def st(t, n):
        return keys[(t, n)]["status"]

    drift = []
    dupes = [f"[{t}:{n}] lines {', '.join(map(str, e['lines']))}" for (t, n), e in sorted(keys.items()) if len(e["lines"]) > 1]
    if dupes:
        drift.append(f"key on more than one line (keep one; mention the others without brackets): {'; '.join(dupes)}")
    listed = ("skill", "claudeai", "desktop", "command", "dir", "hook", "api")
    for t in listed:
        missing = [n for n in (have.get(t) or []) if n not in on_map(t)]
        if missing:
            drift.append(f"installed but NOT on the map [{t}]: {', '.join(missing)}")
    for t in listed:
        if have.get(t) is None:
            continue
        gone = sorted(n for n in on_map(t) if n not in set(have[t]) and st(t, n) not in NOT_NEEDED)
        if gone:
            drift.append(f"on the map but NOT installed [{t}]: {', '.join(gone)}")
    if plug is not None:
        missing = [n for n in plug if n not in on_map("plugin")]
        if missing:
            drift.append(f"installed but NOT on the map [plugin]: {', '.join(missing)}")
        for n in sorted(on_map("plugin")):
            s = st("plugin", n)
            if n not in plug:
                if s not in NOT_NEEDED:
                    drift.append(f"on the map but NOT installed [plugin]: {n}")
                continue
            want = "ON" if plug[n]["enabled"] else "OFF"
            if s != want:
                drift.append(f"status differs [plugin:{n}]: map says {s or 'no status'}, it is really {want}")
    if mcp is not None:
        missing = [n for n in mcp if n not in on_map("mcp")]
        if missing:
            drift.append(f"installed but NOT on the map [mcp]: {', '.join(missing)}")
        for n in sorted(on_map("mcp")):
            if st("mcp", n) in NOT_NEEDED | {"OFF"}:
                continue
            if n not in mcp:
                drift.append(f"on the map but NOT installed [mcp]: {n}")
                continue
            want = "needs sign-in" if "needs sign-in" in keys[("mcp", n)]["after"].lower() else "connected"
            if mcp[n] != want:
                drift.append(f"health differs [mcp:{n}]: map expects {want}, it is really {mcp[n]}")
    for n in sorted(on_map("cli")):
        if st("cli", n) not in NOT_NEEDED and not shutil.which(n):
            drift.append(f"on the map but NOT on PATH [cli]: {n}")
    py_names = sorted(n for n in on_map("py") if st("py", n) not in NOT_NEEDED)
    py_used = SYSTEM_PY if os.path.exists(SYSTEM_PY) else sys.executable
    if py_used != SYSTEM_PY:
        problems.append(f"python packages: system Python not found at {SYSTEM_PY}; checked with {sys.executable}")
    missing_py = safe("python packages", lambda: py_missing(py_used, py_names)) if py_names else []
    for n in missing_py or []:
        drift.append(f"on the map but NOT importable by {py_used} [py]: {n}")
    for n in sorted(on_map("path")):
        if st("path", n) not in NOT_NEEDED and not os.path.exists(os.path.expandvars(n)):
            drift.append(f"on the map but NOT found [path]: {n}")
    wrong_tool = sorted(n for n in on_map("tool") if st("tool", n) not in NOT_NEEDED)
    if wrong_tool:
        drift.append("reviewed, not-installed items must be PARKED, PAID or SKIP (installed tools get their real key): "
                     + ", ".join(f"[tool:{n}] is {st('tool', n) or 'no status'}" for n in wrong_tool))
    size = len(map_text.encode("utf-8"))
    if size > MAX_MAP_BYTES:
        drift.append(f"map is {size:,} bytes, over the {MAX_MAP_BYTES:,} budget: move detail to its home "
                     "(tool_notes.md, service_access.md, the skill)")
    long_lines = [n for n, line in enumerate(map_text.splitlines(), 1) if len(line) > MAX_LINE]
    if long_lines:
        drift.append(f"line over {MAX_LINE} characters (shorten; detail goes to its home): line "
                     + ", line ".join(map(str, long_lines)))
    programs_dir = opts["--ai-tools"] or (PROGRAMS_DIR if home == REAL_HOME else None)
    if programs_dir and os.path.isdir(programs_dir):
        mapped = [os.path.normcase(os.path.normpath(n)) for n in on_map("path")]
        try:
            entries = sorted(os.listdir(programs_dir))
        except OSError as e:
            problems.append(f"programs folder: cannot list {programs_dir}: {e}")
            entries = []
        for d in entries:
            full = os.path.join(programs_dir, d)
            if not os.path.isdir(full) or d.endswith("-tests") or d in NOT_TOOLS:
                continue
            f = os.path.normcase(os.path.normpath(full))
            if not any(m == f or m.startswith(f + os.sep) for m in mapped):
                drift.append(f"program folder NOT on the map [path]: {full} (add a [path:] key under its job)")

    plugin_skill_count = 0
    if plug:
        for n, v in plug.items():
            if v["enabled"]:
                plugin_skill_count += len(glob.glob(os.path.join(home, ".claude", "plugins", "cache", v["market"], n,
                                                                  v["version"], "skills", "*", "SKILL.md")))
    print("Harness inventory (names only, no values):")
    print(f"  personal skills {len(have['skill'] or [])} | claude.ai skills {len(have['claudeai'])} | "
          f"plugins {len(plug or {})} ({sum(1 for v in (plug or {}).values() if v['enabled'])} on, "
          f"{plugin_skill_count} skills in the enabled ones) | MCP {len(mcp or {})} "
          f"({sum(1 for v in (mcp or {}).values() if v == 'connected')} connected) | source folder {len(have['dir'] or [])} | "
          f"hooks {len(have['hook'])} | Desktop plugin skills {len(have['desktop'])} | commands "
          f"{len(have['command'])} | API services {len(have['api'] or [])} | connectors on the map "
          f"{len(on_map('connector'))} (checked by hand)")
    if py_names:
        print(f"  Python packages checked with {py_used}")
    for p in problems:
        print("SOURCE PROBLEM: " + p)
    if drift:
        print("DRIFT:")
        for d in drift:
            print("  - " + d)
    if problems:
        found = "the drift above is from the sources that could be read" if drift else "no drift in the sources that could be read"
        print(f"NOT FULLY CHECKED: {found}; more may be hidden. Fix the source problem(s) above and re-run before "
              "calling the map current.")
    elif not drift:
        print("No drift: every installed item is on the map and every status matches.")
    if problems:
        raise SystemExit(2)
    raise SystemExit(1 if drift else 0)


if __name__ == "__main__":
    main()
