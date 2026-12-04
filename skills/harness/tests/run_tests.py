"""Offline regression tests for inventory.py and index_archive.py. Never touches real settings.

usage: python tests/run_tests.py     (exit 0 = all pass)
Most tests use temp folders and the invented lists in this folder. H11, H21 and H22 run with your real
home folder, but each expects exit 2 from a planted bad source, so they pass on any machine. H28 needs
`py -3.12` (else it is skipped). A1-A5 cover index_archive.py.
The real-setup baseline (H5) is not here: run inventory.py with no options for that.
"""
import datetime
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
INV = os.path.join(HERE, "..", "scripts", "inventory.py")
results = []

PLUGINS = """Installed plugins:

  \u276f alpha-plugin@market
    Version: 1.0.0
    Status: \u2714 enabled
"""
MCPS = """Checking MCP server health...

foo: npx foo - \u2718 Failed to connect
bar: https://bar.example (HTTP) - ! Needs authentication
baz: npx baz - \u2714 Connected
qux: npx qux - disconnected
"""
MAP_OK = """# map
- plugin -> `[plugin:alpha-plugin]` ON
- docs -> `[claudeai:docx]` ON
- foo -> `[mcp:foo]` OFF
- bar -> `[mcp:bar]` needs sign-in
- baz -> `[mcp:baz]` ON
- qux -> `[mcp:qux]` OFF
"""


def run(args, env=None):
    p = subprocess.run([sys.executable, INV, *args], capture_output=True, timeout=120, check=False, env=env)
    return p.returncode, p.stdout.decode("utf-8", "replace") + p.stderr.decode("utf-8", "replace")


def check(name, cond, out):
    results.append((name, cond))
    print(("PASS " if cond else "FAIL ") + name)
    if not cond:
        print("   output: " + out.replace("\n", "\n   ")[:1500])


def fake_home(root, skills=("alpha",)):
    for s in skills:
        os.makedirs(os.path.join(root, ".claude", "skills", s))
        open(os.path.join(root, ".claude", "skills", s, "SKILL.md"), "w").close()
    d = os.path.join(root, "AppData", "Roaming", "Claude", "local-agent-mode-sessions", "skills-plugin", "a", "b",
                     "skills", "docx")
    os.makedirs(d)
    open(os.path.join(d, "SKILL.md"), "w").close()
    return root


def write(root, name, text):
    p = os.path.join(root, name)
    with open(p, "w", encoding="utf-8") as f:
        f.write(text)
    return p


def fixture_run(tmp, map_text, mcps=MCPS, skills=("alpha",)):
    home = fake_home(os.path.join(tmp, "home"), skills)
    return run(["--home", home, "--map", write(tmp, "map.md", map_text), "--plugin-list", write(tmp, "p.txt", PLUGINS),
                "--mcp-list", write(tmp, "m.txt", mcps)])


with tempfile.TemporaryDirectory() as t:
    code, out = fixture_run(t, MAP_OK + "- a -> `[skill:alpha]` ON\n")
    check("H15 clean fixture: exit 0", code == 0 and "No drift" in out, out)

with tempfile.TemporaryDirectory() as t:
    m = MAP_OK + "- a -> `[skill:alpha]` ON\n- b -> `[skill:beta]` ON; Firecrawl is PARKED\n- g -> `[skill:gamma]` PARKED\n"
    code, out = fixture_run(t, m)
    check("H16 a status word later on the line does not exempt an earlier key", code == 1 and "beta" in out
          and "gamma" not in out, out)

with tempfile.TemporaryDirectory() as t:
    code, out = fixture_run(t, MAP_OK + "- a -> `[skill:alpha]` ON\n- again `[skill:alpha]` ON\n")
    check("H17 a key on two lines is drift", code == 1 and "more than one line" in out, out)

with tempfile.TemporaryDirectory() as t:
    code, out = fixture_run(t, MAP_OK + "```\n- example `[skill:alpha]` ON\n```\n")
    check("H18 keys inside a code fence do not count", code == 1 and "NOT on the map [skill]: alpha" in out, out)

with tempfile.TemporaryDirectory() as t:
    m = MAP_OK.replace("`[mcp:foo]` OFF", "`[mcp:foo]` ON").replace("`[mcp:qux]` OFF", "`[mcp:qux]` ON")
    code, out = fixture_run(t, m + "- a -> `[skill:alpha]` ON\n")
    check("H19 an ON MCP that failed or is 'disconnected' is drift; needs-sign-in as mapped is not",
          code == 1 and "[mcp:foo]" in out and "[mcp:qux]" in out and "[mcp:bar]" not in out
          and "[mcp:baz]" not in out, out)

with tempfile.TemporaryDirectory() as t:
    code, out = fixture_run(t, MAP_OK + "- a -> `[skill:alpha]` ON\n", mcps=MCPS.replace(
        "bar: https://bar.example (HTTP) - ! Needs authentication", "bar: https://bar.example (HTTP) - \u2714 Connected"))
    check("H20 a mapped needs-sign-in MCP that is now connected is drift (map must stay true)",
          code == 1 and "[mcp:bar]" in out, out)

with tempfile.TemporaryDirectory() as t:
    m = MAP_OK.replace("`[mcp:bar]` needs sign-in", "`[mcp:bar]` ON (needs sign-in until a project needs it) `[skill:alpha]` ON")
    code, out = fixture_run(t, m)
    check("H25 the SKILL.md example '[mcp:x] ON (needs sign-in ...)' with another key after it is clean",
          code == 0 and "No drift" in out, out)

real = ["--plugin-list", os.path.join(HERE, "plugin_list_clean.txt"), "--mcp-list", os.path.join(HERE, "mcp_list_clean.txt")]
with tempfile.TemporaryDirectory() as t:
    code, out = run(real + ["--api-ref", os.path.join(t, "missing.md")])
    check("H21 API reference missing: exit 2, never 'No drift'", code == 2 and "api reference" in out
          and "No drift:" not in out, out)
    code, out = run(real + ["--api-ref", write(t, "noapi.md", "# renamed\n| Name | x |\n|---|---|\n| GitHub | y |\n")])
    check("H22 API table header renamed: exit 2", code == 2 and "no rows" in out, out)

MAP_LISTS = """# map keying everything in plugin_list_clean.txt and mcp_list_clean.txt
- a -> `[skill:alpha]` ON
- docs -> `[claudeai:docx]` ON
- p1 -> `[plugin:alpha-tools]` ON
- p2 -> `[plugin:beta-docs]` ON
- p3 -> `[plugin:gamma-render]` OFF
- p4 -> `[plugin:delta-lint]` ON
- m1 -> `[mcp:beta-docs]` ON (needs sign-in until a project needs it)
- m2 -> `[mcp:browser-tools]` ON
- m3 -> `[mcp:mailbox]` ON
- m4 -> `[mcp:notes-memory]` ON
"""
with tempfile.TemporaryDirectory() as t:
    home = fake_home(os.path.join(t, "home"))
    mp = write(t, "map.md", MAP_LISTS)
    code, out = run(["--home", home, "--map", mp] + real)
    check("H6 control: the clean lists against their map exit 0", code == 0 and "No drift" in out, out)
    code, out = run(["--home", home, "--map", mp, "--plugin-list", os.path.join(HERE, "plugin_list_planted.txt"),
                     "--mcp-list", os.path.join(HERE, "mcp_list_planted.txt")])
    check("H6 planted mismatches: exit 1 with the 4 expected lines", code == 1 and all(
        s in out for s in ("newtool", "[plugin:gamma-render]: map says OFF", "mailbox-renamed",
                           "on the map but NOT installed [mcp]: mailbox")), out)

with tempfile.TemporaryDirectory() as t:
    code, out = run(["--home", fake_home(os.path.join(t, "home")), "--map", write(t, "map.md", MAP_LISTS),
                     "--plugin-list", write(t, "g.txt", "garbage\n"), "--mcp-list", os.path.join(HERE, "mcp_list_clean.txt")])
    check("H7 unparseable plugin list: exit 2 + NOT FULLY CHECKED", code == 2 and "NOT FULLY CHECKED" in out
          and "No drift:" not in out, out)

PLUGINS_JSON = """[
  {"id": "alpha-plugin@market", "version": "1.0.0", "scope": "user", "enabled": false},
  {"id": "beta-plugin@market", "version": "2.0.0", "scope": "user", "enabled": true}
]"""
with tempfile.TemporaryDirectory() as t:
    home = fake_home(os.path.join(t, "home"))
    m = MAP_OK + "- a -> `[skill:alpha]` ON\n"
    code, out = run(["--home", home, "--map", write(t, "map.md", m), "--plugin-list", write(t, "p.json", PLUGINS_JSON),
                     "--mcp-list", write(t, "m.txt", MCPS)])
    check("H26 JSON plugin list (the live path): OFF/ON mismatch and an unmapped plugin are drift",
          code == 1 and "[plugin:alpha-plugin]" in out and "really OFF" in out and "beta-plugin" in out, out)
    code, out = run(["--home", home, "--map", write(t, "map2.md", m), "--plugin-list", write(t, "bad.json", '[{"id": "x"}]'),
                     "--mcp-list", write(t, "m2.txt", MCPS)])
    check("H27 malformed JSON plugin list: exit 2, never 'No drift'", code == 2 and "could not parse" in out
          and "No drift:" not in out, out)

with tempfile.TemporaryDirectory() as t:
    m = MAP_OK + "- a -> `[skill:alpha]` ON\n- x -> `[tool:xparked]` PARKED\n- y -> `[tool:ypaid]` PAID\n"
    code, out = fixture_run(t, m)
    check("H29 [tool:] keys marked PARKED/PAID are clean and never checked for an install", code == 0
          and "No drift" in out, out)
with tempfile.TemporaryDirectory() as t:
    code, out = fixture_run(t, m + "- z -> `[tool:zon]` ON\n")
    check("H30 a [tool:] key marked ON is drift (a reviewed, not-installed item cannot be ON)", code == 1
          and "[tool:zon]" in out, out)

with tempfile.TemporaryDirectory() as t:
    code, out = fixture_run(t, MAP_OK + "- a -> `[skill:alpha]` ON " + "x" * 460 + "\n")
    check("H31 a line over 450 characters is drift, with its line number", code == 1 and "over 450" in out
          and "line 8" in out, out)
with tempfile.TemporaryDirectory() as t:
    big = MAP_OK + "- a -> `[skill:alpha]` ON\n" + ("- filler line of text for the size budget\n" * 1100)
    code, out = fixture_run(t, big)
    check("H32 a map over 40,000 bytes is drift", code == 1 and "40,000" in out, out)

with tempfile.TemporaryDirectory() as t:
    ai = os.path.join(t, "programs")
    for d in ("tool-a", "tool-b", "tool-c-tests"):
        os.makedirs(os.path.join(ai, d))
    home = fake_home(os.path.join(t, "home"))
    m = MAP_OK + "- a -> `[skill:alpha]` ON\n- img -> `[path:" + os.path.join(ai, "tool-a").replace("\\", "/") + "]` LOCAL\n"
    code, out = run(["--home", home, "--map", write(t, "map.md", m), "--plugin-list", write(t, "p.txt", PLUGINS),
                     "--mcp-list", write(t, "m.txt", MCPS), "--ai-tools", ai])
    check("H33 an unmapped folder in the programs folder is drift; a mapped one and a -tests folder are not",
          code == 1 and "tool-b" in out and "tool-a" not in out.split("DRIFT:")[-1] and "tool-c-tests" not in out, out)

with tempfile.TemporaryDirectory() as t:
    m = MAP_OK + "- a -> `[skill:alpha]` ON\n- x -> `[tool:xparked]` PARKED\n- y -> `[tool:ypaid]` PAID\n"
    code, out = run(["--status", "--map", write(t, "map.md", m)], env=dict(os.environ, PATH=""))
    check("H34 --status reads only the map (works without claude on PATH): counts + PAID and PARKED names",
          code == 0 and "PAID 1" in out and "ypaid" in out and "xparked" in out and "ON " in out, out)

with tempfile.TemporaryDirectory() as t:
    m = ("# map\nLegend line about SK and TR\n\n## View B: Paid\n- paid line\n\n## 1 Video\n- video line\n"
         "## 10 Docs\n- docs line\n# MAKE\n## 2 Images\n- img\n")
    p = write(t, "map.md", m)
    code, out = run(["--section", "1", "--map", p], env=dict(os.environ, PATH=""))
    check("H39 --section 1 prints only section 1 (not 10), map only", code == 0 and "video line" in out
          and "docs line" not in out and "lines 7-8" in out, out)
    code, out = run(["--section", "b", "--map", p])
    check("H40 --section b prints view B (case-insensitive) and stops at the next heading", code == 0
          and "paid line" in out and "video line" not in out, out)
    code, out = run(["--section", "legend", "--map", p])
    check("H41 --section legend prints the header only", code == 0 and "Legend line" in out and "paid line" not in out, out)
    code, out = run(["--section", "99", "--map", p])
    check("H42 --section for a missing section: exit 1 with a hint", code == 1 and "No section" in out, out)

py312 = subprocess.run(["py", "-3.12", "-c", "import sys;print(sys.executable)"], capture_output=True, timeout=60,
                       check=False) if shutil.which("py") else None
other_py = py312.stdout.decode("utf-8", "replace").strip() if py312 is not None and py312.returncode == 0 else ""
if other_py and os.path.normcase(other_py) != os.path.normcase(sys.executable):
    with tempfile.TemporaryDirectory() as t:
        home = fake_home(os.path.join(t, "home"))
        m = MAP_OK + "- a -> `[skill:alpha]` ON\n- std -> `[py:json]` LOCAL\n"
        p = subprocess.run(["py", "-3.12", INV, "--home", home, "--map", write(t, "map.md", m), "--plugin-list",
                            write(t, "p.txt", PLUGINS), "--mcp-list", write(t, "m.txt", MCPS)], capture_output=True,
                           timeout=180, check=False, env=dict(os.environ, HARNESS_SYSTEM_PY=sys.executable))
        out = p.stdout.decode("utf-8", "replace")
        check("H28 run by another Python: packages are checked with HARNESS_SYSTEM_PY, and the output names it",
              "NOT importable" not in out and f"checked with {sys.executable}" in out, out)
else:
    print("SKIP H28 (py -3.12 not available, or it is the Python running these tests)")

# index_archive.py: status rules, live words, age cutoff, --supersede match count
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))
import index_archive  # noqa: E402

ARCH = os.path.join(HERE, "..", "scripts", "index_archive.py")
day = datetime.date(2026, 1, 31)


def arow(date, status):
    return [date, "Item", "tool", status, "reason", "trigger", "detail"]


ar = index_archive.auto_reason
check("A1 old plain SKIP / KILLED / SUPERSEDED rows are archived (a word like 'reopen' is not OPEN)",
      all(ar(arow("2026-01-01", s), 14, day) for s in ("SKIP", "**KILLED**", "SUPERSEDED", "SKIP (reopen later)")), "")
check("A2 SKIPPED is not a plain SKIP", ar(arow("2026-01-01", "SKIPPED"), 14, day) is None, "")
check("A3 a SKIP that also names a live item stays", all(ar(arow("2026-01-01", s), 14, day) is None for s in (
    "SKIP (PARKED alternative)", "SKIP - reopen if OPEN", "SKIP, held", "SKIP; ADOPTED other", "SKIP (FOLDED in)")), "")
check("A4 the age cutoff: 14 days old is archived, 11 days old stays",
      ar(arow("2026-01-17", "SKIP"), 14, day) is not None and ar(arow("2026-01-20", "SKIP"), 14, day) is None, "")
# index_archive.py reads rows by position (7 cells, first cell a 20xx date); header names are not parsed.
IDX = ("| Date | Name | Kind | Status | Note | Recheck when | Link |\n"
       "|---|---|---|---|---|---|---|\n"
       "| 2026-01-01 | OldTool (social) | tool | PARKED | r | t | d |\n"
       "| 2026-01-02 | OtherTool | tool | PARKED | r | t | d |\n"
       "| 2026-01-03 | OtherTool two | tool | PARKED | r | t | d |\n")
with tempfile.TemporaryDirectory() as t:
    ip = write(t, "TOOL_REVIEWS.md", IDX)

    def arch(*a):
        p = subprocess.run([sys.executable, ARCH, "--index", ip, *a], capture_output=True, timeout=60, check=False)
        return p.returncode, p.stdout.decode("utf-8", "replace") + p.stderr.decode("utf-8", "replace")

    c0, o0 = arch("--apply", "--supersede", "NoSuchTool", "--by", "X")
    c2, o2 = arch("--apply", "--supersede", "OtherTool", "--by", "X")
    c1, o1 = arch("--apply", "--supersede", "OldTool (social", "--by", "NewTool")
    with open(ip, encoding="utf-8") as f:
        idx_after = f.read()
    ap = os.path.join(t, "TOOL_REVIEWS-ARCHIVE.md")
    arch_text = open(ap, encoding="utf-8").read() if os.path.exists(ap) else ""
    check("A5 --supersede: 0 or 2 matches exit 1 and move nothing; exactly 1 moves that row only",
          c0 == 1 and "matched 0" in o0 and c2 == 1 and "matched 2" in o2 and c1 == 0
          and "OldTool" not in idx_after and "OtherTool two" in idx_after
          and "superseded by NewTool" in arch_text, o0 + o2 + o1)

env = dict(os.environ, PATH="")
code, out = run([], env=env)
check("H11 claude not on PATH: exit 2 (SOURCE PROBLEM)", code == 2 and "not on PATH" in out, out)

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
