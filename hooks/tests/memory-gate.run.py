"""Live-fire the memory-gate Stop hook. Reading the code is not proof.

Re-run this whole file after ANY edit to memory-gate.js.
"""
import atexit, json, os, shutil, subprocess, sys, tempfile

# The hook NEXT TO this suite, not a hardcoded path, so a run from a git worktree
# tests the copy being edited, not the main checkout's copy.
HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.normpath(os.path.join(HERE, "..", "memory-gate.js"))
TMP = tempfile.mkdtemp()
atexit.register(shutil.rmtree, TMP, True)
_n = [0]


def transcript(user_text, tools=(), sidechain=False):
    """Minimal transcript: a user turn, then assistant entries using `tools`."""
    _n[0] += 1
    p = os.path.join(TMP, f"t{_n[0]}.jsonl")
    rows = [
        {"type": "user", "message": {"role": "user",
         "content": [{"type": "text", "text": "earlier unrelated message"}]}},
        {"type": "assistant", "message": {"role": "assistant",
         "content": [{"type": "text", "text": "earlier reply"}]}},
        {"type": "user", "isSidechain": sidechain,
         "message": {"role": "user", "content": [{"type": "text", "text": user_text}]}},
    ]
    for t in tools:
        name, path = t[0], t[1]
        cmd = t[2] if len(t) > 2 else None
        blk = {"type": "tool_use", "id": "x", "name": name, "input": {}}
        if path:
            blk["input"]["file_path"] = path
        if cmd:
            blk["input"]["command"] = cmd
        rows.append({"type": "assistant", "message": {"role": "assistant",
                     "content": [blk]}})
    # a tool_result envelope must NOT be mistaken for a new user turn
    rows.append({"type": "user", "message": {"role": "user",
                "content": [{"type": "tool_result", "tool_use_id": "x", "content": "ok"}]}})
    rows.append({"type": "assistant", "message": {"role": "assistant",
                "content": [{"type": "text", "text": "done"}]}})
    with open(p, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")
    return p


def run(payload):
    r = subprocess.run(["node", HOOK], input=json.dumps(payload),
                       capture_output=True, text=True, timeout=20)
    return r.returncode, r.stdout.strip()


def blocked(out):
    if not out:
        return False
    try:
        return json.loads(out).get("decision") == "block"
    except ValueError:
        return False


ASK = "Please update your memory with this, and save it to memory."
SAVE_MCP = [("mcp__memory__memory_store", None)]
SAVE_FILE = [("Edit", r"C:\notes\always-loaded\rules.md")]
# A save into a per-project memory folder (<projects>/<project>/memory/).
SAVE_PROJECT_MEM = [("Write", r"C:\home\me\.claude\projects\C--code-app\memory\note.md")]
# An extra notes folder named "project-notes", which the hook (MEM_PATH) also counts as a
# memory folder: a save there counts.
SAVE_NOTES_FOLDER = [("Write", r"C:\docs\project-notes\note.md")]
# A folder merely CONTAINING "memory" in its name is not a memory layer.
NOT_MEMORY = [("Write", r"C:\code\agent-memory-tool\src\index.py"),
              ("Write", r"C:\code\shared-project-notes-docs\readme.txt")]
READ_ONLY = [("mcp__memory__memory_search", None)]
UNRELATED = [("Bash", None), ("Read", r"C:\some\code.py")]
# Shell-command saves into a memory dir.
MEMDIR = "C:/home/me/.claude/projects/C--code-app/memory"
SHELL_PY_SAVE = [("Bash", None,
    'cd "' + MEMDIR + '" && python - <<' + "'EOF'\n"
    "p='MEMORY.md'; b=open(p,'rb').read()\nopen(p,'wb').write(b)\nEOF")]
SHELL_PY_W = [("Bash", None,
    'cd "C:/x/memory" && python -c "s=1; open(' + "'note.md','w'" + ').write(str(s))"')]
SHELL_REDIRECT = [("Bash", None, 'echo "- [x](x.md): y" >> "' + MEMDIR + '/MEMORY.md"')]
PS_SAVE = [("PowerShell", None,
    r'Add-Content -Path "C:\home\me\.claude\projects\C--code-app\memory\MEMORY.md" -Value "x"')]
SHELL_READ_ONLY = [("Bash", None, 'cat "' + MEMDIR + '/MEMORY.md" 2>/dev/null | grep -c x')]
SHELL_WRITE_ELSEWHERE = [("Bash", None, 'python -c "open(' + "'C:/code/out.txt','w'" + ').write(1)"')]
SHELL_MEMORY_IN_NAME = [("Bash", None, "cp a.py C:/code/agent-memory-tool/src/b.py")]

CASES = [
    # (name, user text, tools used, expect_block)
    ("ask + NO save at all",          ASK, [],          True),
    ("ask + only a memory SEARCH",    ASK, READ_ONLY,   True),
    ("ask + unrelated tools only",    ASK, UNRELATED,   True),
    ("ask + MCP memory_store",        ASK, SAVE_MCP,    False),
    ("ask + edit always-loaded",   ASK, SAVE_FILE,   False),
    ("ask + write per-project memory folder", ASK, SAVE_PROJECT_MEM, False),
    ("ask + write project-notes folder", ASK, SAVE_NOTES_FOLDER, False),
    ("ask + 'memory' only in a name", ASK, NOT_MEMORY,  True),
    ("ordinary task, no ask",         "Run the report script and show me the results.",
                                            [],          False),
    ("ordinary task + tools",         "Commit and push to master.", UNRELATED, False),
    ("ask + python byte-safe save memdir", ASK, SHELL_PY_SAVE, False),
    ("ask + python open(w) in memory dir", ASK, SHELL_PY_W,    False),
    ("ask + >> redirect into MEMORY.md", ASK, SHELL_REDIRECT,  False),
    ("ask + PowerShell Add-Content mem", ASK, PS_SAVE,         False),
    ("ask + shell READ of MEMORY.md",   ASK, SHELL_READ_ONLY,  True),
    ("ask + shell write NOT in memory", ASK, SHELL_WRITE_ELSEWHERE, True),
    ("ask + cp into *-memory-* name",   ASK, SHELL_MEMORY_IN_NAME, True),
    ("'update all memory' phrasing",  "Update all memory files with this.",
                                            [],          True),
    ("remember-this phrasing",        "Remember this for next time, I prefer annual billing.",
                                            [],          True),
]

print(f"hook   : {HOOK}")
print("=" * 72)
fails = 0
for name, text, tools, expect in CASES:
    p = transcript(text, tools)
    code, out = run({"transcript_path": p, "stop_hook_active": False})
    got = blocked(out)
    ok = (got == expect) and code == 0
    fails += 0 if ok else 1
    print(f"[{'PASS' if ok else 'FAIL'}] {name:32s} expect={expect!s:5} got={got!s:5} exit={code}")

# --- safety invariants -------------------------------------------------------
p = transcript(ASK, [])
code, out = run({"transcript_path": p, "stop_hook_active": True})
ok = (not blocked(out)) and code == 0
fails += 0 if ok else 1
print(f"[{'PASS' if ok else 'FAIL'}] {'stop_hook_active (loop guard)':32s} expect=False got={blocked(out)!s:5} exit={code}")

p = transcript(ASK, [], sidechain=True)
code, out = run({"transcript_path": p, "stop_hook_active": False})
ok = (not blocked(out)) and code == 0
fails += 0 if ok else 1
print(f"[{'PASS' if ok else 'FAIL'}] {'sidechain ask ignored':32s} expect=False got={blocked(out)!s:5} exit={code}")

# compaction summaries quote old asks -- must not count as a fresh ask
# The opening words are only the prefix isSynthetic() in memory-gate.js looks for; they match
# text the Claude Code app inserts; it can change between versions.
SYNTH = ("This session is being continued from a previous conversation. The user said "
         "update your memory with all of that.")
p = transcript(SYNTH, [])
code, out = run({"transcript_path": p, "stop_hook_active": False})
ok = (not blocked(out)) and code == 0
fails += 0 if ok else 1
print(f"[{'PASS' if ok else 'FAIL'}] {'compaction summary ignored':32s} expect=False got={blocked(out)!s:5} exit={code}")

for name, payload in [
    ("malformed json stdin", "NOT JSON {{{"),
    ("missing transcript_path", json.dumps({"stop_hook_active": False})),
    ("nonexistent transcript", json.dumps({"transcript_path": r"C:\nope\missing.jsonl"})),
    ("empty stdin", ""),
]:
    r = subprocess.run(["node", HOOK], input=payload, capture_output=True, text=True, timeout=20)
    ok = r.returncode == 0 and not blocked(r.stdout.strip())
    fails += 0 if ok else 1
    print(f"[{'PASS' if ok else 'FAIL'}] {name:32s} expect fail-open  exit={r.returncode}")

print("=" * 72)
print("ALL PASS" if fails == 0 else f"{fails} FAILURE(S)")

p = transcript(ASK, [])
_, out = run({"transcript_path": p, "stop_hook_active": False})
if out:
    print("\n--- block reason as Claude receives it ---")
    print(json.loads(out)["reason"][:420] + " ...")

# Exit non-zero on any failure, so anything checking the exit code sees it (a printed
# "N FAILURE(S)" with exit 0 would read as success).
sys.exit(1 if fails else 0)
