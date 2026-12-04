"""Offline tests for scripts/effort_scan.py (synthetic transcripts in a temp dir; no real data).
Run from the repo root: python skills/mine-sessions/tests/test_effort_scan.py"""
import atexit, json, os, shutil, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
# EFFORT_SCAN_SCRIPT lets the regression block be run against an OLD copy to prove it fails there
SCRIPT = os.environ.get("EFFORT_SCAN_SCRIPT") or os.path.join(HERE, "..", "scripts", "effort_scan.py")
OLD = time.time() - 3600
fails = []


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -- {detail}"))
    if not cond:
        fails.append(name)


def use(i, name, inp, ts="2000-01-10T01:00:00Z"):
    return {"type": "assistant", "timestamp": ts, "message": {"role": "assistant", "content": [
        {"type": "tool_use", "id": i, "name": name, "input": inp}]}}


def res(i, text, err=False, ts="2000-01-10T01:00:01Z", tur=None):
    o = {"type": "user", "timestamp": ts, "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": i, "is_error": err, "content": text}]}}
    if tur is not None:
        o["toolUseResult"] = tur
    return o


def write(root, proj, name, lines, mtime=OLD, raw_extra=""):
    d = os.path.join(root, proj)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, name + ".jsonl")
    with open(p, "w", encoding="utf-8") as f:
        for o in lines:
            f.write(json.dumps(o) + "\n")
        f.write(raw_extra)
    os.utime(p, (mtime, mtime))
    return p


def run(root, ledger, out):
    # remove any earlier digest first, so a crashed run can never be judged on stale output
    if os.path.exists(out):
        os.remove(out)
    r = subprocess.run([sys.executable, SCRIPT, "--out", out, "--root", root, "--ledger", ledger],
                       capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout, r.stderr)
        check(f"script exits 0 ({os.path.basename(out)})", False, f"exit code {r.returncode}")
        print(f"\n{len(fails)} failed")
        sys.exit(1)
    with open(out, encoding="utf-8") as f:
        return json.load(f)


tmp = tempfile.mkdtemp()
# always delete the synthetic transcripts and digests (they include a fake secret), even on failure
atexit.register(shutil.rmtree, tmp, ignore_errors=True)
root = os.path.join(tmp, "projects")
SECRET = "sk-live-" + "A" * 24
# Tool-result texts in this file (a rejection, a file-unchanged stub, a tool_use_error) match text the Claude Code app inserts; it can change between versions.
for s in range(3):  # same error in 3 sessions; one carries a secret in the command
    ts = f"2000-01-1{s}T01:00:00Z"
    lines = [use("a", "Skill", {"skill": "report-tool"}, ts),
             use("b", "Bash", {"command": f"curl -H 'Authorization: Bearer {SECRET}' x" if s == 0 else "python missing.py"}, ts),
             res("b", f"Exit code 2\npython.exe: can't open file 'C:\\\\work\\\\missing.py': [Errno 2] No such file", True, ts),
             use("c", "Bash", {"command": "python t.py"}, ts),
             res("c", 'Traceback (most recent call last):\n  File "t.py", line 3\nUnicodeEncodeError: \'charmap\' codec can\'t encode', True, ts),
             use("d", "Edit", {"file_path": "C:/work/misc/a.md"}, ts),
             res("d", "The user doesn't want to proceed with this tool use. The tool use was rejected", True, ts),
             use("e", "mcp__claude-in-chrome__computer", {"action": "left_click", "tabId": 5, "text": "my password=hunter2"}, ts),
             res("e", "MCP error -32602: Input validation error: Invalid arguments", True, ts)]
    write(root, "C--work-demo-site", f"sess{s}", lines, raw_extra="{not json\n")
# an error in only 2 sessions -> below the bar
for s in range(2):
    write(root, "C--work-web-app", f"two{s}",
          [use("x", "Bash", {"command": "ls"}), res("x", "rare oddity failed", True)])
# heavy re-read: 5 reads x 30k chars + 6 edits in one session; light re-read below the bar
big = "y" * 30000
rr = []
for i in range(5):
    rr += [use(f"r{i}", "Read", {"file_path": "C:\\home\\me\\.claude\\skills\\demo-skill\\state\\data.json"}),
           res(f"r{i}", big)]
for i in range(6):
    rr += [use(f"w{i}", "Edit", {"file_path": "C:/home/me/.claude/skills/demo-skill/state/data.json"}),
           res(f"w{i}", "The file has been updated.")]
for i in range(5):
    rr += [use(f"s{i}", "Read", {"file_path": "C:/work/web-app/small.md"}), res(f"s{i}", "z" * 100)]
write(root, "C--work-web-app", "reread", rr)
# excluded: temp dir and an in-progress (just modified) session, each with the 3-session error shape
for s in range(3):
    write(root, f"C--home-me-Temp-claude-tmp-{s}", "t", [use("q", "Bash", {"command": "q"}), res("q", "TEMPONLY failed", True)])
write(root, "C--work-live", "live",
      [use("q", "Bash", {"command": "q"}), res("q", "TEMPONLY failed", True)], mtime=time.time())

# subagent sessions: <project>/<session>/subagents/agent-N.jsonl, same error in 3 of them
for s in range(3):
    d_ = os.path.join(root, "C--work-bike-shop", f"parentsess{s}", "subagents")
    os.makedirs(d_, exist_ok=True)
    p_ = os.path.join(d_, f"agent-{s}.jsonl")
    with open(p_, "w", encoding="utf-8") as f:
        for o in [use("g", "Grep", {"pattern": "x"}), res("g", "SUBAGENTONLY error: bad regex", True)]:
            f.write(json.dumps(o) + "\n")
    os.utime(p_, (OLD, OLD))

ledger = os.path.join(tmp, "ledger.json")
json.dump({"decided": [], "suppress": []}, open(ledger, "w"))
out = os.path.join(tmp, "d.json")
d = run(root, ledger, out)
errs = {e["fingerprint"]: e for e in d["repeat_errors"]}
sigs = " | ".join(e["signature"] for e in d["repeat_errors"])

check("E1 error in 3 sessions is listed", any("can-t-open-file" in f for f in errs), sigs)
check("E2 error in only 2 sessions is not listed", "rare oddity" not in sigs, sigs)
check("E3 the user's denial is never counted", "want to proceed" not in sigs and "rejected" not in sigs.lower(), sigs)
check("E4 traceback uses the exception line", "UnicodeEncodeError" in sigs and "Traceback" not in sigs, sigs)
dump = json.dumps(d)
check("E5 no secret survives (command, MCP text)", SECRET not in dump and "hunter2" not in dump, "leak")
mcp = [e for e in d["repeat_errors"] if e["tool"].startswith("mcp__")]
check("E6 MCP example keeps key names only", mcp and mcp[0]["example_inputs"][0].startswith("keys: "), str(mcp[:1]))
check("E7 temp dir and in-progress session skipped", "TEMPONLY" not in sigs, sigs)
check("E8 skills_active recorded", any("report-tool" in e["skills_active"] for e in d["repeat_errors"]), sigs)
fe = next(e for e in d["repeat_errors"] if "can-t-open-file" in e["fingerprint"])
check("E9 session count + dates", fe["sessions"] == 3 and fe["first_seen"] == "2000-01-10" and fe["last_seen"] == "2000-01-12", str(fe))
check("E10 skill_at_error = the skill loaded just before the error", fe.get("skill_at_error") == {"report-tool": 3},
      str(fe.get("skill_at_error")))
sub = [e for e in d["repeat_errors"] if "SUBAGENTONLY" in e["signature"]]
check("SA1 subagent sessions counted under their project", sub and sub[0]["sessions"] == 3
      and list(sub[0]["projects"]) == ["bike-shop"], str(sub))
rr_ = d["heavy_rereads"]
# 5 whole reads back to back, edits only AFTER: reads 2-5 are wasted (4 x 30k = 120k >= 100k bar)
check("R1 heavy re-read listed with edits", len(rr_) == 1 and rr_[0].get("reads_total") == 5
      and rr_[0].get("rereads_wasted") == 4 and rr_[0].get("edits_edit_tool") == 6, str(rr_))
check("R2 light re-read not listed", all("small.md" not in r["path"] for r in rr_), str(rr_))
check("R3 est_tokens = chars/4", rr_ and rr_[0]["est_tokens"] == rr_[0]["chars"] // 4, str(rr_))
d2 = run(root, ledger, out)
check("I1 fingerprints identical on a re-run",
      [e["fingerprint"] for e in d2["repeat_errors"]] == [e["fingerprint"] for e in d["repeat_errors"]], "drift")
# recurrence: approved 2000-01-05 -> after the 3-day grace (01-08) all 3 sessions (01-10..12) count
json.dump({"decided": [{"fingerprint": fe["fingerprint"], "decision": "approved", "date": "2000-01-05"}],
           "suppress": []}, open(ledger, "w"))
d3 = run(root, ledger, out)
f3 = next(e for e in d3["repeat_errors"] if e["fingerprint"] == fe["fingerprint"])
check("L1 recurrence counted after an approval", f3.get("decided") == "approved" and f3.get("sessions_after_decision") == 3, str(f3))
# approved 2000-01-10 -> grace runs to 01-13, so none of the 01-10..12 sessions count yet
json.dump({"decided": [{"fingerprint": fe["fingerprint"], "decision": "approved", "date": "2000-01-10"}],
           "suppress": []}, open(ledger, "w"))
d4 = run(root, ledger, out)
f4 = next(e for e in d4["repeat_errors"] if e["fingerprint"] == fe["fingerprint"])
check("L1b grace days: no recurrence before the fix could land", f4.get("sessions_after_decision") == 0, str(f4))
open(ledger, "w").write("{broken")
r = subprocess.run([sys.executable, SCRIPT, "--out", out, "--root", root, "--ledger", ledger], capture_output=True, text=True)
check("L2 broken ledger warns, still writes the digest", r.returncode == 0 and "WARNING" in r.stderr, r.stderr)


# ---- Regression set: shapes a naive re-read scanner falsely flags, plus true waste it must catch ----
reg = os.path.join(tmp, "reg")
QM = "C:\\work\\todo-app\\services\\sync_service.py"
# ranged-reads shape: 25 RANGED reads (offset/limit, ~8k chars each = 200k), 0 Edit-tool edits; the edits
# are made by python patch scripts (a heredoc, and a script written with Write then run).
lines = []
for i in range(25):
    lines += [use(f"t{i}", "Read", {"file_path": QM, "offset": 500 + 40 * i, "limit": 120}),
              res(f"t{i}", "x" * 8000, tur={"type": "text", "file": {"filePath": QM, "numLines": 120,
                                                                     "startLine": 500 + 40 * i, "totalLines": 5000}})]
    if i % 10 == 9:
        lines += [use(f"b{i}", "Bash", {"command": "cd todo-app && python - <<'EOF'\np='services/sync_service.py'\n"
                                                   "s=open(p,'rb').read()\nopen(p,'wb').write(s.replace(b'a',b'b'))\nEOF"})]
lines += [use("w", "Write", {"file_path": "C:/work/todo-app/patch_sync.py",
                             "content": "p='services/sync_service.py'\nopen(p,'wb').write(b'')"}),
          use("x", "Bash", {"command": "python C:/work/todo-app/patch_sync.py"})]
write(reg, "C--work-todo-app", "ranged", lines)
# read-then-Edit shape: ranged read of a region, then an Edit of that region, 35 times (6k chars each = 210k)
NA = "C:/work/notes-app/notes_app.py"
lines = []
for i in range(35):
    lines += [use(f"r{i}", "Read", {"file_path": NA, "offset": 60 * i + 1, "limit": 60}), res(f"r{i}", "c" * 6000),
              use(f"e{i}", "Edit", {"file_path": NA}), res(f"e{i}", "The file has been updated.")]
write(reg, "C--work-notes-app", "readedit", lines)
# A REAL waste: the whole file (toolUseResult says all 900 of 900 lines) read 6 times with nothing changed,
# then fixed with sed -i (an edit outside the Edit tool, which must be counted).
WF = "C:/work/misc/big_state.json"
lines = []
for i in range(6):
    lines += [use(f"q{i}", "Read", {"file_path": WF}),
              res(f"q{i}", "w" * 40000, tur={"type": "text", "file": {"filePath": WF, "numLines": 900,
                                                                      "startLine": 1, "totalLines": 900}})]
lines += [use("sd", "Bash", {"command": "sed -i 's/a/b/' C:/work/misc/big_state.json"})]
# whole re-reads separated by shell edits are REQUIRED (the file changed): never wasted
SH = "C:/work/misc/shell_edited.py"
for i in range(6):
    lines += [use(f"h{i}", "Read", {"file_path": SH}), res(f"h{i}", "s" * 40000),
              use(f"hb{i}", "PowerShell", {"command": f"Set-Content -Path C:/work/misc/shell_edited.py -Value {i}"})]
# no offset/limit, but toolUseResult shows only 2000 of 8000 lines: a partial read, never whole
PT = "C:/work/misc/huge.py"
for i in range(6):
    lines += [use(f"u{i}", "Read", {"file_path": PT}),
              res(f"u{i}", "u" * 40000, tur={"type": "text", "file": {"filePath": PT, "numLines": 2000,
                                                                      "startLine": 1, "totalLines": 8000}})]
# "File unchanged" stubs are not reads of content
for i in range(6):
    lines += [use(f"n{i}", "Read", {"file_path": "C:/work/misc/stub.md"}),
              res(f"n{i}", "Wasted call - file unchanged since your last Read." + " " * 30000,
                  tur={"type": "file_unchanged", "file": {"filePath": "C:/work/misc/stub.md"}})]
write(reg, "C--work-misc", "s3", lines)
dr = run(reg, ledger, os.path.join(tmp, "reg.json"))
paths = {r["path"].lower(): r for r in dr["heavy_rereads"]}
check("G1 ranged reads + script edits are NOT flagged", not any("sync_service" in p_ for p_ in paths),
      str(list(paths)))
check("G2 ranged read then Edit, x35, is NOT flagged", not any("notes_app" in p_ for p_ in paths),
      str(list(paths)))
bw = paths.get("c:/work/misc/big_state.json", {})
check("G3 true whole-file re-read IS flagged", bw.get("rereads_wasted") == 5 and bw.get("reads_whole_file") == 6
      and bw.get("rereads_unchanged") == 5, str(bw))
check("G4 sed -i edit counted as an other-tool edit", bw.get("edits_other_tools") == 1
      and bw.get("edits_edit_tool") == 0, str(bw))
check("G5 whole re-reads after shell edits are not waste", "c:/work/misc/shell_edited.py" not in paths, str(list(paths)))
check("G6 toolUseResult partial read (2000 of 8000 lines) is not whole", "c:/work/misc/huge.py" not in paths,
      str(list(paths)))
check("G7 file-unchanged stubs are not counted", "c:/work/misc/stub.md" not in paths, str(list(paths)))
check("G8 digest states the edit-count limit", "NOT seen" in str(dr.get("edit_count_note", "")), str(dr.keys()))
# own-edit loop: whole read, Edit, whole read, Edit ... (re-reading after its OWN edit is the real loop)
OL = "C:/work/misc/own_loop.md"
lines = []
for i in range(6):
    lines += [use(f"o{i}", "Read", {"file_path": OL}), res(f"o{i}", "o" * 30000), use(f"oe{i}", "Edit", {"file_path": OL}),
              res(f"oe{i}", "The file has been updated.")]
reg2 = os.path.join(tmp, "reg2")
write(reg2, "C--work-misc", "s4", lines)
dl = run(reg2, ledger, os.path.join(tmp, "reg2.json"))["heavy_rereads"]
check("G9 whole re-read after its own Edit is counted as the edit loop",
      len(dl) == 1 and dl[0].get("rereads_after_own_edit") == 5 and dl[0].get("edits_edit_tool") == 6, str(dl))

# re-reading after a context compaction is required (Claude lost what it read): never wasted
CP = "C:/work/misc/after_compact.md"
lines = []
for i in range(6):
    lines += [use(f"k{i}", "Read", {"file_path": CP}), res(f"k{i}", "k" * 30000),
              {"type": "system", "subtype": "compact_boundary", "content": "Conversation compacted"}]
reg3 = os.path.join(tmp, "reg3")
write(reg3, "C--work-misc", "s5", lines)
dc = run(reg3, ledger, os.path.join(tmp, "reg3.json"))["heavy_rereads"]
check("G10 whole re-read after a context compaction is not waste", dc == [], str(dc))
# a FAILED Edit ("not read yet", "string not found") is not Claude's own edit: the read it forces is required
FE = "C:/work/misc/failed_edit.md"
lines = [use("f0", "Read", {"file_path": FE}), res("f0", "f" * 30000)]
for i in range(1, 6):
    lines += [use(f"fe{i}", "Edit", {"file_path": FE}),
              res(f"fe{i}", "<tool_use_error>String to replace not found in file.</tool_use_error>", True),
              use(f"f{i}", "Read", {"file_path": FE}), res(f"f{i}", "f" * 30000)]
# Write the file, then 4 rounds of (whole read, Edit): 4 wasted re-reads after its own edits, clears the bar
WL = "C:/work/misc/write_loop.md"
lines += [use("wl", "Write", {"file_path": WL}), res("wl", "File created successfully")]
for i in range(4):
    lines += [use(f"wr{i}", "Read", {"file_path": WL}), res(f"wr{i}", "l" * 30000),
              use(f"we{i}", "Edit", {"file_path": WL}), res(f"we{i}", "The file has been updated.")]
reg4 = os.path.join(tmp, "reg4")
write(reg4, "C--work-misc", "s6", lines)
d6 = {r["path"].lower(): r for r in run(reg4, ledger, os.path.join(tmp, "reg4.json"))["heavy_rereads"]}
check("G11 re-read forced by a failed Edit is not waste", "c:/work/misc/failed_edit.md" not in d6, str(list(d6)))
wl = d6.get("c:/work/misc/write_loop.md", {})
check("G12 Write then 4x (whole read, Edit) is flagged at the bar (4 wasted, 1 Write + 4 Edits)",
      wl.get("rereads_after_own_edit") == 4 and wl.get("edits_edit_tool") == 5, str(wl))

# ---- Repeat-error premise checks: real sessions, not subagents; one hit per result ----
rx = os.path.join(tmp, "rx")
for s_ in range(3):   # 3 subagents of ONE parent session hit the same error: that is 1 session, below the bar
    d_ = os.path.join(rx, "C--work-misc", "oneparent", "subagents")
    os.makedirs(d_, exist_ok=True)
    p_ = os.path.join(d_, f"agent-{s_}.jsonl")
    with open(p_, "w", encoding="utf-8") as f:
        for o in [use("g", "Grep", {"pattern": "x"}), res("g", "ONEPARENT error: bad regex", True)]:
            f.write(json.dumps(o) + "\n")
    os.utime(p_, (OLD, OLD))
for s_ in range(3):   # the same result line written twice in each transcript: 3 hits, not 6
    write(rx, "C--work-misc", f"dup{s_}",
          [use("z", "Bash", {"command": "q"}), res("z", "DUPLINE failed", True), res("z", "DUPLINE failed", True)])
dx = run(rx, ledger, os.path.join(tmp, "rx.json"))
sx = " | ".join(e["signature"] for e in dx["repeat_errors"])
check("X1 subagents of one parent session count as ONE session", "ONEPARENT" not in sx, sx)
dl_ = [e for e in dx["repeat_errors"] if "DUPLINE" in e["signature"]]
check("X2 a result line written twice is one hit", dl_ and dl_[0]["sessions"] == 3 and dl_[0]["occurrences"] == 3,
      str(dl_))

# K: every SECRET alternative, one value it must mask and one near-miss it must leave alone. The values are
# built at run time from made-up letters, so this file holds nothing key-shaped.
import importlib.util
_spec = importlib.util.spec_from_file_location("effort_scan", SCRIPT)
es = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(es)
A = "Ab3" * 10
KEYS = [
    ("sk- key", "sk-" + A[:20], "sk-" + A[:8]),
    ("GitHub token", "ghp_" + A[:20], "ghx_" + A[:20]),
    ("Slack token", "xoxb-" + A[:12], "xoxq-" + A[:12]),
    ("AWS key id", "AKIA" + "ABCDEFGH23456789", "AKIA" + "abcdefgh23456789"),
    ("JWT", "eyJ" + A[:12] + "." + A[:12] + "." + A[:8], "eyJ" + A[:12]),
    ("re_ key", "re_" + A[:22], "re_" + A[:6]),
    ("Google key", "AIza" + A[:30], "AIza" + A[:10]),
    ("client_secret field", "client_secret=" + A[:12], "client_secrets folder"),
    ("GitHub fine-grained token", "github_" + "pat_" + A[:22], "github_" + "pat_" + A[:8]),
    ("GitLab token", "glpat" + "-" + A[:22], "glpat" + "-" + A[:8]),
    ("0x hex", "0x" + "ab12" * 10, "0x" + "ab12" * 5),
    ("Stripe key", "rk_" + "test_" + A[:20], "rk_" + "test_" + A[:8]),
    ("Hugging Face token", "hf_" + A[:30], "hf_" + A[:10]),
    ("Groq key", "gsk_" + A[:22], "gsk_" + A[:8]),
    ("npm token", "npm_" + A[:30], "npm_" + A[:10]),
    ("PyPI token", "pypi" + "-" + A + A[:22], "pypi" + "-" + A[:10]),
    ("Slack webhook", "https://hooks.slack.com/services/" + "T0/B0/" + A[:12],
     "https://hooks.slack.com/other/" + A[:12]),
    ("Discord webhook", "https://discord.com/api/webhooks/" + "12/" + A[:12], "https://discord.com/api/" + A[:12]),
    ("basic-auth URL", "https://" + "user:" + "pw" + A[:6] + "@example.com", "https://user@example.com"),
    ("PEM private key", "-----BEGIN " + "RSA PRIVATE KEY-----\n" + A + "\n-----END " + "RSA PRIVATE KEY-----",
     "-----BEGIN " + "PUBLIC KEY-----"),
]
for name, hit, miss in KEYS:
    check(f"K {name} is masked", hit not in es.redact("x " + hit + " y"), es.redact(hit))
    check(f"K {name} near-miss is left alone", es.redact("x " + miss + " y") == "x " + miss + " y", es.redact(miss))

# T: WRITE_OP stays fast on many unclosed "open(" (the 2000-char cap keeps each try short) and still finds a write
_bad = "open(" * 40000   # 200k chars, the per-command cap in main()
_t0 = time.time()
es.WRITE_OP.search(_bad)
_dt = time.time() - _t0
check("T1 WRITE_OP on 200k chars of unclosed open( finishes under 2 s", _dt < 2.0, f"{_dt:.2f}s")
check("T2 WRITE_OP still finds open(<path>, 'w')", es.WRITE_OP.search("open(" + "p" * 150 + ", 'w')") is not None,
      "no match")
# T3-T5: the redirect check in shell_edits stays fast on 100 KB of adversarial input and still finds redirects
_t0 = time.time()
_r1 = es.shell_edits(("x.py " + ">" * 100000, False), "x.py")
_r2 = es.shell_edits(("x.py > " + "a" * 100000, False), "x.py")
_dt = time.time() - _t0
check("T3 shell_edits redirect check on 100 KB of '>' / path chars finishes under 2 s", _dt < 2.0, f"{_dt:.2f}s")
check("T3b those adversarial inputs are not redirects to x.py", not _r1 and not _r2, f"{_r1} {_r2}")
check("T4 shell_edits still finds > and >> redirects to the file",
      es.shell_edits(("echo hi > c:/work/x.py", False), "x.py")
      and es.shell_edits(("echo hi >> 'out/x.py'", False), "x.py")
      and es.shell_edits(("echo hi >c:/a>b/x.py", False), "x.py"), "no match")
check("T5 shell_edits ignores a command that only names the file", not es.shell_edits(("cat x.py | grep y", False), "x.py"),
      "false match")

print(f"\n{len(fails)} failed" if fails else "\nALL PASS")
sys.exit(1 if fails else 0)
