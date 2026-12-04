"""Offline regression set for context_budget_check.py -- run after ANY edit to the check:
    python test_context_budget_check.py        (all must PASS; exit code 1 on any FAIL)
Fixtures live in a temp folder. The real context-budget.json and the budgeted files are only
read, never written. Cases 13 and 13b feed the REAL context-budget-gate.js the same fixtures,
so a change to the gate's matching or fail-open rules that this check does not mirror
fails here. The gate is CONTEXT_BUDGET_GATE if set, else this repo's own hooks/context-budget-gate.js, else
an installed ~/.claude/hooks/context-budget-gate.js. Cases 13 and 13b need node on PATH and
FAIL (they do not skip) without it. Case 14 runs the check against the live config and
asserts it measured every entry; it is SKIPPED (and says so) when there is no live config,
as in a fresh clone (set CONTEXT_BUDGET_CONFIG to point it at yours)."""
import atexit, builtins, datetime, importlib.util, io, json, os, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "context_budget_check.py")
spec = importlib.util.spec_from_file_location("context_budget_check", SRC)
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
HOME_GATE = os.path.expanduser("~/.claude/hooks/context-budget-gate.js")
REPO_GATE = os.path.normpath(os.path.join(HERE, "..", "..", "..", "hooks", "context-budget-gate.js"))
GATE = os.environ.get("CONTEXT_BUDGET_GATE") or (REPO_GATE if os.path.isfile(REPO_GATE) else HOME_GATE)
results = []
skipped = []


def check(name, cond):
    results.append((name, bool(cond)))


root = tempfile.mkdtemp(prefix="ctxbudget-")
# Removed at exit, so an exception part-way through still cleans up the temp tree.
atexit.register(shutil.rmtree, root, ignore_errors=True)
shared = os.path.join(root, "always-loaded")   # the gate needs this segment in the path
proj = os.path.join(root, "proj")
os.makedirs(os.path.join(shared, "sub"))
os.makedirs(proj)


def put(path, size):
    with open(path, "wb") as fh:
        fh.write(b"x" * size)
    return path


def cfg_file(obj, name="cfg.json"):
    p = os.path.join(root, name)
    data = obj if isinstance(obj, (bytes, str)) else json.dumps(obj)
    with open(p, "wb") as fh:
        fh.write(data.encode("utf-8") if isinstance(data, str) else data)
    return p


def run(cfg_path):
    cfg, err = c.load_config(cfg_path)
    entries, problems = ([], []) if err else c.evaluate(cfg, shared)
    row, issues = c.build_rows(entries, problems, cfg_path, err)
    return row, issues, entries


def quiet(fn):
    old = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = io.StringIO(), io.StringIO()
    try:
        fn()
    finally:
        sys.stdout, sys.stderr = old


a_md = put(os.path.join(shared, "a.md"), 100)
claude = put(os.path.join(proj, "CLAUDE.md"), 500)
base = {"files": {"a.md": {"budget": 150}},
        "paths": {claude: {"budget": 510, "label": "proj/CLAUDE.md",
                           "companion": "CHANGELOG.md"}}}

# 1. all under budget -> ok, no issues, tightest file named with its headroom
row, iss, _ = run(cfg_file(base))
check("all under -> row ok, 0 issues", row["status"] == "ok" and iss == [])
check("all under -> detail names the tightest file",
      row["detail"] == "2 budgeted files, all under budget; tightest: proj/CLAUDE.md, 10 B left")

# 2. exactly at budget is NOT over (the gate allows size == budget)
put(claude, 510)
row, iss, _ = run(cfg_file(base))
check("size == budget -> not over", row["status"] == "ok" and iss == [])

# 3. one byte over a paths entry -> fail + one MEDIUM issue naming it
put(claude, 511)
row, iss, _ = run(cfg_file(base))
check("paths entry 1 B over -> row fail", row["status"] == "fail")
check("... exactly one MEDIUM issue, titled with label + excess",
      len(iss) == 1 and iss[0]["severity"] == "medium"
      and iss[0]["title"] == "proj/CLAUDE.md is 1 B over its context budget")
check("... fix offers raise or its companion, never trimming",
      "CHANGELOG.md" in iss[0]["fix"] and "Never shorten or delete" in iss[0]["fix"])
check("... row detail names the over file and the tightest of the rest",
      "1 OVER budget (proj/CLAUDE.md by 1 B)" in row["detail"]
      and "tightest under budget: a.md, 50 B left" in row["detail"])
put(claude, 500)

# 4. files entry over -> measured in the always-loaded folder; no companion -> says so
put(a_md, 151)
row, iss, _ = run(cfg_file(base))
check("files entry over -> fail, issue names it",
      row["status"] == "fail" and iss[0]["title"] == "a.md is 1 B over its context budget")
check("... no companion -> fix says there is none", "no companion" in iss[0]["fix"])
put(a_md, 100)

# 5. missing file -> warn + MEDIUM issue, never a silent skip
row, iss, _ = run(cfg_file(dict(base, paths={os.path.join(proj, "GONE.md"): {"budget": 10}})))
check("missing file -> row warn + missing-file issue",
      row["status"] == "warn" and any("missing file" in i["title"] for i in iss))

# 6. budgets the gate skips (not a JSON number) -> reported; a float is a number
for bad in (True, "150", None):
    row, iss, _ = run(cfg_file({"files": {"a.md": {"budget": bad}}}))
    check("budget %r -> warn + no-numeric-budget issue" % (bad,),
          row["status"] == "warn" and "no numeric budget" in iss[0]["title"])
row, iss, _ = run(cfg_file({"files": {"a.md": {"budget": 150.0}}}))
check("float budget -> guarded, ok", row["status"] == "ok" and iss == [])

# 7. keys the gate can never match -> reported
put(os.path.join(shared, "sub", "b.md"), 10)
row, iss, _ = run(cfg_file({"files": {"sub/b.md": {"budget": 100}},
                            "paths": {"proj/CLAUDE.md": {"budget": 100}}}))
check("folder in a files key + relative paths key -> 2 unmatched issues",
      sum("can never match" in i["title"] for i in iss) == 2 and row["status"] == "warn")

# 7b. keys match case-insensitively, as in the gate (on case-sensitive filesystems too)
row, iss, ents = run(cfg_file({"files": {"A.MD": {"budget": 150}},
                               "paths": {claude.upper().replace("\\", "/"): {"budget": 510}}}))
check("keys in another case -> both measured, row ok",
      row["status"] == "ok" and [e["size"] for e in ents] == [100, 500])

# 8. config failures -> fail + exactly one HIGH issue (the gate fails OPEN on each)
for name, text in (("missing", None), ("not JSON", "{nope"),
                   ("NaN budget", '{"files": {"a.md": {"budget": NaN}}}'),
                   ("byte-order mark", b"\xef\xbb\xbf" + json.dumps(base).encode("utf-8")),
                   ("top level a list", "[]")):
    p = os.path.join(root, "absent.json") if text is None else cfg_file(text, "bad.json")
    row, iss, _ = run(p)
    check("config %s -> fail + 1 HIGH" % name,
          row["status"] == "fail" and len(iss) == 1 and iss[0]["severity"] == "high")

# 9. no entries at all -> fail + HIGH
row, iss, _ = run(cfg_file({"files": {}, "paths": {}}))
check("no entries -> fail + HIGH", row["status"] == "fail" and iss[0]["severity"] == "high")

# 10. a section that is not an object is reported; the other section is still measured
row, iss, ents = run(cfg_file({"files": {"a.md": {"budget": 150}}, "paths": []}))
check("paths not an object -> MEDIUM issue, files still measured",
      len(ents) == 1 and row["status"] == "warn"
      and any('"paths" is not an object' in i["title"] for i in iss))

# 10b. a top-level section this check does not read is flagged; "_" notes are ignored
row, iss, ents = run(cfg_file({"_comment": "x", "files": {"a.md": {"budget": 150}},
                               "globs": {"*.md": {"budget": 1}}}))
check("unknown section -> warn + one MEDIUM issue naming it; _comment ignored",
      row["status"] == "warn" and len(iss) == 1 and '"globs"' in iss[0]["title"])

# 11. sizes only: evaluating never opens a budgeted file
cfg_path = cfg_file(base)
seen, real_open, real_io_open = [], builtins.open, c.io.open


def spy(p, *a, **k):
    seen.append(os.path.normcase(os.path.abspath(str(p))))
    return real_open(p, *a, **k)


builtins.open, c.io.open = spy, spy
try:
    run(cfg_path)
finally:
    builtins.open, c.io.open = real_open, real_io_open
check("never opens a budgeted file",
      not {os.path.normcase(a_md), os.path.normcase(claude)} & set(seen))

# 12. main(): missing config still writes audit_rows; a crash is reported, not raised
out = os.path.join(root, "out.json")
quiet(lambda: c.main(["--config", os.path.join(root, "absent.json"), "--json", out]))
p = json.load(open(out))
check("main: missing config -> JSON with fail row + HIGH issue",
      p["audit_rows"]["checks"][0]["status"] == "fail"
      and p["audit_rows"]["issues"][0]["severity"] == "high")
real_eval = c.evaluate
c.evaluate = lambda cfg, d: 1 / 0
try:
    quiet(lambda: c.main(["--config", cfg_file(base), "--shared-dir", shared, "--json", out]))
finally:
    c.evaluate = real_eval
p = json.load(open(out))
check("crash -> CRASHED + fail row + HIGH issue",
      p["verdict"] == "CRASHED" and p["audit_rows"]["checks"][0]["status"] == "fail"
      and p["audit_rows"]["issues"][0]["severity"] == "high")

# 12b. every payload carries today's "generated" date: the skill's staleness rule reads it
today = datetime.date.today().isoformat()
stamps = []
for args in (["--config", cfg_file(base), "--shared-dir", shared],
             ["--config", os.path.join(root, "absent.json")]):
    quiet(lambda: c.main(args + ["--json", out]))
    stamps.append(json.load(open(out)).get("generated", ""))
c.evaluate = lambda cfg, d: 1 / 0
try:
    quiet(lambda: c.main(["--config", cfg_file(base), "--shared-dir", shared, "--json", out]))
finally:
    c.evaluate = real_eval
stamps.append(json.load(open(out)).get("generated", ""))
check("normal, missing-config and crash payloads all carry today's generated date",
      len(stamps) == 3 and all(s.startswith(today) for s in stamps))


# 13. differential: the REAL gate guards an entry exactly when this check says it does
def gate_denies(path, cfg_path, n_bytes):
    env = dict(os.environ, CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE=cfg_path)
    payload = {"tool_name": "Write", "tool_input": {"file_path": path, "content": "x" * n_bytes}}
    r = subprocess.run(["node", GATE], input=json.dumps(payload).encode("utf-8"),
                       capture_output=True, env=env, timeout=20)
    return b'"deny"' in r.stdout


scenarios = [
    ("files, numeric budget", {"files": {"a.md": {"budget": 150}}}, a_md),
    ("files, key in upper case", {"files": {"A.MD": {"budget": 150}}}, a_md),
    ("files, budget true", {"files": {"a.md": {"budget": True}}}, a_md),
    ("files, budget string", {"files": {"a.md": {"budget": "150"}}}, a_md),
    ("files, key with a folder", {"files": {"sub/b.md": {"budget": 5}}},
     os.path.join(shared, "sub", "b.md")),
    ("paths, absolute key", {"paths": {claude: {"budget": 510}}}, claude),
    ("paths, key upper case + forward slashes",
     {"paths": {claude.upper().replace("\\", "/"): {"budget": 510}}}, claude),
    ("paths, relative key", {"paths": {"proj/CLAUDE.md": {"budget": 5}}}, claude),
]
for name, cfg, path in scenarios:
    cp = cfg_file(cfg, "diff.json")
    ent = c.evaluate(c.load_config(cp)[0], shared)[0][0]
    num = ent["budget"] if ent["budget"] is not None else 0
    n = max(ent["size"] or 0, num) + 1   # would breach the budget if the gate matched
    try:
        denied = gate_denies(path, cp, n)
        check("gate agrees: %s (check says %s)" % (name, ent["status"]),
              denied == (ent["status"] in c.GUARDED))
    except Exception as ex:
        check("gate agrees: %s -- could not run node + gate (%s)" % (name, ex), False)

# 13b. the REAL gate fails OPEN on configs this check reports as unreadable, as its issue says
good = json.dumps({"files": {"a.md": {"budget": 150}}})
variants = [("valid control", good.encode("utf-8"), True),
            ("byte-order mark", b"\xef\xbb\xbf" + good.encode("utf-8"), False),
            ("NaN in another entry",
             good.replace("}}}", '}, "x.md": {"budget": NaN}}}').encode("utf-8"), False)]
for name, data, guarded in variants:
    cp = cfg_file(data, "gate-open.json")
    flagged = c.load_config(cp)[1] is not None
    try:
        denied = gate_denies(a_md, cp, 151)
        check("real gate %s on %s, and the check %s it" % (
              "guards" if guarded else "fails open", name, "reads" if guarded else "flags"),
              denied == guarded and flagged == (not guarded))
    except Exception as ex:
        check("real gate on %s -- could not run node + gate (%s)" % (name, ex), False)

# 14. live config: exits 0 and measures every entry in it (read-only).
# A fresh clone has no live config: skip these two checks and say so, never crash.
if os.path.isfile(c.CONFIG_PATH):
    live = os.path.join(root, "live.json")
    r = subprocess.run([sys.executable, SRC, "--json", live], capture_output=True, timeout=60)
    cfg_live = json.load(io.open(c.CONFIG_PATH, encoding="utf-8"))
    expected = len(cfg_live.get("files", {})) + len(cfg_live.get("paths", {}))
    p = json.load(open(live))
    check("live run exits 0", r.returncode == 0)
    check("live run measures every entry (%d)" % expected,
          len(p.get("entries", [])) == expected and len(p["audit_rows"]["checks"]) == 1)
else:
    skipped.append("case 14 (live run exits 0, measures every entry): no live config at %s; "
                   "set CONTEXT_BUDGET_CONFIG to run it" % c.CONFIG_PATH)

for name, ok in results:
    print("PASS" if ok else "**FAIL**", name)
for name in skipped:
    print("SKIP", name)
print("%d/%d passed%s" % (sum(ok for _, ok in results), len(results),
                          ", %d skipped" % len(skipped) if skipped else ""))
sys.exit(0 if all(ok for _, ok in results) else 1)
