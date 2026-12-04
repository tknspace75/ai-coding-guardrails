"""effort_scan.py - Lens C of mine-sessions: where did the AI waste effort?

Streams Claude Code transcripts (never loads one whole), keeps ONLY tool-call metadata, and writes a
small, secret-redacted JSON digest of two waste patterns:
  1. REPEAT ERRORS  - the same error signature in >= --min-sessions different sessions
  2. HEAVY RE-READS - one file read WHOLE again >= --min-reads times in one session with nothing new to see
                      (no other tool changed it since the last whole read), totalling >= --min-chars chars.
                      Ranged reads (offset/limit, or a result shorter than the file) and the first whole
                      read before an edit never count; a whole re-read right after Claude's own Edit-tool
                      edit DOES count (the edit loop).

Usage:
  python effort_scan.py --out <digest.json> --ledger <decisions-ledger.json> [--days 30] [--root <projects dir>]
                        [--min-sessions 3] [--min-reads 4] [--min-chars 100000] [--top 15]
  (--min-reads / --min-chars apply to WASTED whole-file re-reads per session, not to all reads)

Never prints transcript text: an error is kept as one normalized, redacted signature line plus a redacted
error_text (the error line and up to two following lines, max 400 chars); tool inputs are reduced
to a file path, the first 160 chars of a shell command (redacted) or the first 80 chars of a Glob/Grep
pattern (redacted); every other tool (MCP tools included) keeps its file_path, if any, and otherwise only its
input key NAMES.
"""
import argparse, collections, datetime as dt, glob, json, os, re, sys, time

# Same pattern set as references/extract.md's PATTERNS list (keep the two in sync).
SECRET = re.compile(
    r"(sk-[A-Za-z0-9_\-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9\-]{10,}|AKIA[0-9A-Z]{16}"
    r"|eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}(\.[A-Za-z0-9_\-]{6,})?|re_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_\-]{30,}"
    r"|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_\-]{20,}|0x[0-9a-fA-F]{40,}"
    r"|[rs]k_(live|test)_[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{30,}|gsk_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{30,}"
    r"|pypi-[A-Za-z0-9_\-]{50,}|https://hooks\.slack\.com/services/[A-Za-z0-9/_\-]+"
    r"|https://(canary\.|ptb\.)?discord(app)?\.com/api/webhooks/[A-Za-z0-9/_\-]+"
    r"|\b[A-Za-z][A-Za-z0-9+.\-]{0,20}://[^\s/:@]{1,256}:[^\s/@]{1,256}@"
    r"|(?s:-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$))"
    r"|(?i:\b(api[_-]?key|secret|token|password|passwd|bearer|authorization|client_secret)\b[\"']?\s*[:=]\s*\S+))")
# Lines that mean the USER said no or stopped Claude: their decisions, never "wasted effort".
# These strings match text the Claude Code app inserts; they can change between versions.
USER_STOP = re.compile(r"(?i)doesn't want to proceed|user (rejected|denied|declined)|request interrupted|"
                       r"tool use was rejected|permission (to use .* )?(was )?denied by the user|user said:")
ERR_WORD = re.compile(r"(?i)error|failed|denied|blocked|not found|invalid|cannot|can't|refus|timed out|"
                      r"exception|no such|not supported|unknown|missing|traceback")
NOISE = re.compile(r"(?i)image omitted")
# A shell command or script that WRITES a file it names (edits made outside the Edit tool, e.g. a python
# patch script on a CRLF file). Over-matching only makes a re-read look needed, never wasted (safe side).
# The open( arguments are capped at 2000 chars, which bounds the work on many unclosed "open(" (about
# 0.3 s on 200k chars) while still seeing a write whose long path runs past a few hundred chars.
WRITE_OP = re.compile(r"sed\s+(-\w+\s+)*-i|perl\s+-\w*i|\btee\b|set-content|add-content|out-file|write_text|"
                      r"write_bytes|\.write\(|writelines|open\([^)]{0,2000}['\"][rwa]?[wa+]b?['\"]|shutil\.(copy|move)|"
                      r"os\.(replace|rename)|\b(cp|mv|copy-item|move-item)\s|"
                      r"git\s+(checkout|restore|apply|stash|reset|cherry-pick|revert|merge|pull|am)\b|\bpatch\s")
SCRIPT_EXT = (".py", ".ps1", ".sh", ".js", ".mjs", ".cjs", ".bat", ".cmd")
EDIT_TOOLS = ("Edit", "Write", "MultiEdit", "NotebookEdit")
HOME_SLUG = re.sub(r"[^A-Za-z0-9]", "-", os.path.expanduser("~")) + "-"


def redact(s):
    return SECRET.sub("[REDACTED]", s or "")


def normalize(s, n=120):
    s = redact(s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\b[0-9a-f]{12,}\b", "<hex>", s)
    s = re.sub(r"\d+", "N", s)
    return s[:n]


def slug(s, n=60):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s[:n].strip("-")


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(x.get("text", "") for x in content if isinstance(x, dict) and x.get("type") == "text")
    return ""


def error_line(txt):
    lines = [l for l in txt.splitlines() if l.strip() and not re.match(r"\s*Exit code \d+\s*$", l)]
    if not lines:
        return ""
    # A Python traceback's useful line is the LAST "SomethingError: ..." line, not "Traceback (...)".
    if any(l.lstrip().startswith("Traceback") for l in lines):
        exc = [l for l in lines if re.match(r"\s*[A-Za-z_][\w.]*(Error|Exception|Exit)\b", l)]
        if exc:
            return exc[-1]
    return next((l for l in lines if ERR_WORD.search(l) and not NOISE.search(l)), lines[0])


def error_context(txt, line1, n=400):
    """The error line plus the next two lines (validation errors often continue after a '['), redacted."""
    lines = [l for l in txt.splitlines() if l.strip()]
    try:
        i = lines.index(line1)
    except ValueError:
        i = 0
    return re.sub(r"\s+", " ", redact(" ".join(lines[i:i + 3]))).strip()[:n]


def short_input(name, inp):
    if not isinstance(inp, dict):
        return ""
    if inp.get("file_path"):
        return "file: " + inp["file_path"].replace("\\", "/")
    if name in ("Bash", "PowerShell") and inp.get("command"):
        return "cmd: " + re.sub(r"\s+", " ", redact(inp["command"]))[:160]
    if name in ("Glob", "Grep") and inp.get("pattern"):
        return "pattern: " + redact(str(inp["pattern"]))[:80]
    return "keys: " + ",".join(sorted(inp.keys()))[:120]


def norm_path(fp):
    return str(fp).replace("\\", "/").lower()


def read_kind(inp, tur, txt):
    """'whole' | 'ranged' | 'stub' for one successful Read. tur = the line's toolUseResult (only when the
    line holds exactly this one result), else None and the offset/limit input decides.
    The toolUseResult fields (type, file_unchanged, numLines, totalLines, startLine) and the stub text
    matched below (wasted call / file unchanged) match what the Claude Code app writes; they can change
    between versions."""
    if isinstance(tur, dict):
        t = tur.get("type")
        if t == "file_unchanged":
            return "stub"
        f = tur.get("file")
        if t == "text" and isinstance(f, dict) and isinstance(f.get("numLines"), int) \
                and isinstance(f.get("totalLines"), int):
            start = f.get("startLine") if isinstance(f.get("startLine"), int) else 1
            return "whole" if start <= 1 and f["numLines"] >= f["totalLines"] else "ranged"
    if re.match(r"\s*(wasted call|file unchanged)", txt[:80], re.I):
        return "stub"
    off, lim = inp.get("offset"), inp.get("limit")
    try:
        if (off is not None and int(off) > 1) or lim is not None:
            return "ranged"
    except (TypeError, ValueError):
        return "ranged"
    return "whole"


def shell_text(cmd, scripts):
    """(text, writes) for one shell command: the command plus the body of any script this session wrote
    that it names, and whether that text writes anything at all (checked once per command, not per file)."""
    t = cmd
    for sb, body in scripts.items():
        if sb in cmd:
            t += "\n" + body
    return t, WRITE_OP.search(t) is not None


def shell_edits(sh, base):
    """True if this shell command (see shell_text) writes a file named `base`."""
    t, writes = sh
    if base not in t:
        return False
    # '>' is left out of the path class so each redirect's path run stops at the next '>': the old
    # class let every '>' in a long run rescan the rest of the text (quadratic). It matches the same
    # inputs, because the last '>' before `base` starts a match whose path part holds no '>'.
    return writes or re.search(r">>?\s*['\"]?[^\s'\"|;&>]*" + re.escape(base), t) is not None


def classify_session(events, min_whole=2, min_chars=0):
    """events: ordered (seq, kind, key, chars, extra). Returns {key: stats} where a WASTED re-read is a
    whole-file read whose previous whole read (or Claude's own Edit-tool edit) left nothing new to see.
    Only files with >= min_whole whole reads totalling >= min_chars can clear the bar, so only they are
    classified (keeps the per-file shell scan cheap)."""
    by_key, shell_cmds, whole_n, whole_c = collections.defaultdict(list), [], collections.Counter(), \
        collections.Counter()
    compacts = []
    for seq, kind, k, c, x in events:
        if kind == "shell":
            shell_cmds.append((seq, x))
            continue
        if kind == "compact":
            compacts.append((seq, "compact", 0, None))
            continue
        by_key[k].append((seq, kind, c, x))
        if kind == "read" and x == "whole":
            whole_n[k] += 1
            whole_c[k] += c
    out = {}
    for key in whole_n:
        if whole_n[key] < min_whole or whole_c[key] < min_chars:
            continue
        base = key.rsplit("/", 1)[-1]
        evs = by_key[key] + compacts + \
            [(seq, "edit_other", 0, None) for seq, x in shell_cmds if shell_edits(x, base)]
        evs.sort(key=lambda e: e[0])
        st = {"reads_total": 0, "reads_whole_file": 0, "reads_ranged": 0, "reads_stub": 0,
              "rereads_wasted": 0, "rereads_unchanged": 0, "rereads_after_own_edit": 0,
              "wasted_chars": 0, "all_read_chars": 0,
              "edits_edit_tool": 0, "edits_other_tools": 0}
        state = None   # None | "seen" (whole read, nothing changed) | "own_edit" | "changed" (other tool)
        for _seq, kind, chars, x in evs:
            if kind == "read":
                st["reads_total"] += 1
                st["all_read_chars"] += chars
                st["reads_" + {"whole": "whole_file", "ranged": "ranged", "stub": "stub"}[x]] += 1
                if x == "whole":
                    if state in ("seen", "own_edit"):
                        st["rereads_wasted"] += 1
                        st["wasted_chars"] += chars
                        st["rereads_after_own_edit" if state == "own_edit" else "rereads_unchanged"] += 1
                    state = "seen"
            elif kind == "edit_tool":
                st["edits_edit_tool"] += 1
                state = "own_edit"
            elif kind in ("edit_other", "stale"):
                if kind == "edit_other":
                    st["edits_other_tools"] += 1
                state = "changed"
            elif kind == "compact":
                state = None
        out[key] = st
    return out


def proj_tag(path):
    parent = os.path.dirname(path)
    if os.path.basename(parent) == "subagents":          # <project>/<session>/subagents/x.jsonl
        parent = os.path.dirname(os.path.dirname(parent))
    d = os.path.basename(parent)
    # drop the projects-root prefix (Claude Code names C:\work\x as C--work-x, replacing each
    # non-alphanumeric char with '-'; HOME_SLUG is your home folder named the same way; add your own)
    return d.replace("C--work-", "").replace(HOME_SLUG, "")[:40]


def decided_dates(ledger_path):
    out = {}
    if ledger_path and not os.path.exists(ledger_path):
        print(f"WARNING: ledger not found at {ledger_path}; decided items are NOT filtered or "
              "recurrence-checked (use a C:/ style path, not /c/)", file=sys.stderr)
    if ledger_path and os.path.exists(ledger_path):
        try:
            d = json.load(open(ledger_path, encoding="utf-8"))
            for e in d.get("decided", []):
                fp = e.get("fingerprint") or e.get("id")
                if fp and fp.startswith("effort:"):
                    out[fp] = (e.get("decision", ""), e.get("date", ""))
        except Exception as e:  # a broken ledger must be visible, not silently treated as empty
            print(f"WARNING: ledger unreadable ({type(e).__name__}); recurrence check skipped", file=sys.stderr)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--root", default=os.path.expanduser("~/.claude/projects"))
    ap.add_argument("--ledger", required=True, help="the decisions ledger JSON (improve-system's) in your review folder")
    ap.add_argument("--min-sessions", type=int, default=3)
    ap.add_argument("--min-reads", type=int, default=4)
    ap.add_argument("--min-chars", type=int, default=100000)
    ap.add_argument("--top", type=int, default=15)
    ap.add_argument("--grace-days", type=int, default=3,
                    help="after an approval, ignore this many days (time to actually apply the fix)")
    a = ap.parse_args()

    # a wrong or missing --root must fail loudly, never produce an empty digest that reads as "no waste"
    if not os.path.isdir(a.root):
        print(f"ERROR: --root is not a folder: {a.root}", file=sys.stderr)
        sys.exit(2)
    now = time.time()
    # main sessions AND subagent sessions (each subagent run is AI effort too)
    cands = glob.glob(os.path.join(a.root, "*", "*.jsonl")) + \
        glob.glob(os.path.join(a.root, "*", "*", "subagents", "*.jsonl"))
    files = sorted(p for p in cands
                   if "Temp-claude-tmp-" not in p
                   and now - os.path.getmtime(p) < a.days * 86400
                   and now - os.path.getmtime(p) > 600)          # skip in-progress sessions
    if not files:
        print(f"WARNING: no transcripts in the last {a.days} days under {a.root}; an empty digest here "
              "means nothing was scanned, not that no waste was found", file=sys.stderr)

    errs = {}            # sig -> {tool, sessions:{sess: last_ts}, occ, projects:Counter, skills:Counter, example}
    rstats = {}          # (sess, fp) -> classify_session() stats for that file in that session
    read_meta = {}       # (sess, fp) -> (proj, last_ts, path, skills)
    bytes_scanned = 0
    for p in files:
        proj, sess = proj_tag(p), os.path.splitext(os.path.basename(p))[0]
        # repeat errors count REAL sessions: a subagent's hits belong to the session that spawned it
        # (counting each subagent as its own session would inflate the session count)
        esess = os.path.basename(os.path.dirname(os.path.dirname(p))) \
            if os.path.basename(os.path.dirname(p)) == "subagents" else sess
        bytes_scanned += os.path.getsize(p)
        pending, skills, sess_keys, seen_res = {}, set(), set(), set()
        events, scripts, seq = [], {}, 0   # per-file read/edit order; scripts this session wrote
        last_skill = "(none)"   # the most recently loaded skill = the one most likely running
        with open(p, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                # compact_boundary matches text the Claude Code app inserts; it can change between versions
                if '"compact_boundary"' in line:
                    try:
                        if json.loads(line).get("subtype") == "compact_boundary":
                            # context was compacted: Claude lost what it read, so the next read is required
                            seq += 1
                            events.append((seq, "compact", None, 0, None))
                    except Exception:
                        pass
                if '"tool_use"' not in line and '"tool_result"' not in line:
                    continue
                try:
                    o = json.loads(line)
                except Exception:
                    continue
                ts = (o.get("timestamp") or "")[:10]
                c = (o.get("message") or {}).get("content")
                if not isinstance(c, list):
                    continue
                n_res = sum(1 for b in c if isinstance(b, dict) and b.get("type") == "tool_result")
                tur = o.get("toolUseResult") if n_res == 1 else None
                for b in c:
                    if not isinstance(b, dict):
                        continue
                    seq += 1
                    if b.get("type") == "tool_use":
                        nm, inp = b.get("name", ""), b.get("input") or {}
                        pending[b.get("id")] = (nm, inp)
                        if nm == "Skill" and isinstance(inp, dict) and inp.get("skill"):
                            skills.add(str(inp["skill"]))
                            last_skill = str(inp["skill"])
                        elif nm in EDIT_TOOLS and isinstance(inp, dict) and \
                                (inp.get("file_path") or inp.get("notebook_path")):
                            wp = norm_path(inp.get("file_path") or inp.get("notebook_path"))
                            # the edit event itself is added at its RESULT (a failed edit is not an edit)
                            if nm == "Write" and wp.endswith(SCRIPT_EXT):   # a patch script run later
                                scripts[wp.rsplit("/", 1)[-1]] = str(inp.get("content") or "").lower()[:200000]
                        elif nm in ("Bash", "PowerShell") and isinstance(inp, dict) and inp.get("command"):
                            events.append((seq, "shell", None, 0,
                                           shell_text(str(inp["command"]).lower()[:200000], scripts)))
                        continue
                    if b.get("type") != "tool_result":
                        continue
                    rid = b.get("tool_use_id")
                    if rid:
                        if rid in seen_res:   # the same result written twice in one transcript: count once
                            continue
                        seen_res.add(rid)
                    nm, inp = pending.get(b.get("tool_use_id")) or ("?", {})
                    txt = text_of(b.get("content"))
                    if nm in EDIT_TOOLS and isinstance(inp, dict) and \
                            (inp.get("file_path") or inp.get("notebook_path")):
                        # success = Claude's own edit. ANY failure ("not read yet", "modified since",
                        # "string not found") makes the next read required, so it resets like an outside change.
                        events.append((seq, "stale" if b.get("is_error") else "edit_tool",
                                       norm_path(inp.get("file_path") or inp.get("notebook_path")), 0, None))
                    if b.get("is_error"):
                        if USER_STOP.search(txt[:400]):
                            continue
                        line1 = error_line(txt)
                        if not line1 or NOISE.search(line1):
                            continue
                        sig = nm + ": " + normalize(line1)
                        e = errs.setdefault(sig, {"tool": nm, "sessions": {}, "occ": 0,
                                                  "projects": collections.Counter(),
                                                  "skills": collections.Counter(), "examples": [],
                                                  "skill_at_error": collections.Counter(),
                                                  "error_text": error_context(txt, line1)})
                        e["occ"] += 1
                        e["skill_at_error"][last_skill] += 1
                        if esess not in e["sessions"]:
                            e["projects"][proj] += 1
                            for s in skills:
                                e["skills"][s] += 1
                        e["sessions"][esess] = max(e["sessions"].get(esess, ""), ts)
                        ex = short_input(nm, inp)
                        if len(e["examples"]) < 3 and ex not in e["examples"]:
                            e["examples"].append(ex)
                    elif nm == "Read" and isinstance(inp, dict) and inp.get("file_path"):
                        fp = str(inp["file_path"]).replace("\\", "/")
                        k = (sess, fp.lower())
                        events.append((seq, "read", fp.lower(), len(txt), read_kind(inp, tur, txt)))
                        read_meta[k] = (proj, ts, fp, [])
                        sess_keys.add(k)
        for key, st in classify_session(events, a.min_reads, a.min_chars).items():
            rstats[(sess, key)] = st
        # skills loaded anywhere in the session are a HINT for where a re-read habit comes from
        for k in sess_keys:
            pr, ts, fp, _ = read_meta[k]
            read_meta[k] = (pr, ts, fp, sorted(skills))

    decided = decided_dates(a.ledger)

    def after(ddate):
        """First date that counts as 'after the decision' (decision date + grace days)."""
        try:
            return (dt.date.fromisoformat(ddate[:10]) + dt.timedelta(days=a.grace_days)).isoformat()
        except ValueError:
            return ""
    out_err = []
    for sig, e in errs.items():
        if len(e["sessions"]) < a.min_sessions:
            continue
        fp = "effort:error:" + slug(sig)
        item = {"fingerprint": fp, "tool": e["tool"], "signature": sig, "sessions": len(e["sessions"]),
                "occurrences": e["occ"], "projects": dict(e["projects"].most_common(6)),
                "skills_active": dict(e["skills"].most_common(5)),
                "skill_at_error": dict(e["skill_at_error"].most_common(5)),
                "first_seen": min(e["sessions"].values() or [""]), "last_seen": max(e["sessions"].values() or [""]),
                "error_text": e["error_text"], "example_inputs": e["examples"]}
        if fp in decided:
            dec, ddate = decided[fp]
            item["decided"] = dec
            cut = after(ddate)
            item["sessions_after_decision"] = sum(1 for v in e["sessions"].values() if cut and v > cut)
        out_err.append(item)
    out_err.sort(key=lambda x: (-x["sessions"], -x["occurrences"]))

    out_rr = []
    for k, st in rstats.items():
        # the bar counts ONLY wasted whole-file re-reads; ranged reads and needed whole reads are normal work
        if st["rereads_wasted"] < a.min_reads or st["wasted_chars"] < a.min_chars:
            continue
        proj, ts, fp, sk = read_meta[k]
        tail = "/".join(fp.split("/")[-2:])
        out_rr.append(dict(st, fingerprint="effort:reread:" + slug(proj + "-" + tail), project=proj, path=fp,
                           chars=st["wasted_chars"], est_tokens=st["wasted_chars"] // 4, date=ts,
                           skills_active=sk[:5]))
    out_rr.sort(key=lambda x: -x["chars"])
    # one candidate per fingerprint (the same file heavy in several sessions = one proposal, summed)
    summed = ("reads_total", "reads_whole_file", "reads_ranged", "reads_stub", "rereads_wasted", "rereads_unchanged",
              "rereads_after_own_edit", "wasted_chars",
              "all_read_chars", "edits_edit_tool", "edits_other_tools", "chars", "est_tokens")
    merged = {}
    for r in out_rr:
        m = merged.get(r["fingerprint"])
        if m:
            m["sessions"] += 1
            m["max_session_tokens"] = max(m["max_session_tokens"], r["est_tokens"])
            for f_ in summed:
                m[f_] += r[f_]
            m["date"] = max(m["date"], r["date"])
        else:
            merged[r["fingerprint"]] = dict(r, sessions=1, max_session_tokens=r["est_tokens"])
    out_rr = sorted(merged.values(), key=lambda x: -x["chars"])
    for r in out_rr:
        if r["fingerprint"] in decided:
            r["decided"], ddate = decided[r["fingerprint"]]
            cut = after(ddate)
            r["seen_after_decision"] = bool(cut and r["date"] > cut)

    digest = {"window_days": a.days, "dates_are": "UTC (transcript timestamps)", "ledger_used": a.ledger,
              "files_scanned": len(files), "gb_scanned": round(bytes_scanned / 1e9, 2),
              "thresholds": {"min_sessions": a.min_sessions, "min_reads": a.min_reads, "min_chars": a.min_chars},
              "reread_rule": ("heavy_rereads counts only WASTED whole-file re-reads: a read of the whole file "
                              "when nothing changed it since the last whole read, or right after Claude's own "
                              "Edit-tool edit. Ranged reads (offset/limit) and stubs never count."),
              "edit_count_note": ("edits = Edit/Write/MultiEdit/NotebookEdit plus Bash/PowerShell commands (and "
                                  "scripts written this session) that name the file and write to it. A script "
                                  "that never names the file is NOT seen, so treat edits as a floor."),
              "repeat_errors": out_err[:a.top], "heavy_rereads": out_rr[:a.top],
              "more_errors_not_shown": max(0, len(out_err) - a.top),
              "more_rereads_not_shown": max(0, len(out_rr) - a.top)}
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(digest, f, indent=1)
    print(f"FILES={len(files)} GB={digest['gb_scanned']} REPEAT_ERRORS={len(out_err)} HEAVY_REREADS={len(out_rr)} "
          f"OUT={a.out}")


if __name__ == "__main__":
    main()
