"""Pull the user's own words (and, for named sessions, Claude's replies) about an idea out of every session transcript.

Why: a graduation handoff built from Claude's summaries can misread the user's goal. Their typed
messages in the transcripts are the primary source. This script finds them; it never copies them anywhere but the
output file you name (keep that file in the chat's scratchpad: bulk transcript text must not be pushed to a repo).

Usage:
  python -I user_words.py OUT.md --kw "widget" --kw "pricing" [--since YYYY-MM-DD]   (omit --since to read every transcript)
      Every user message (all projects) matching any keyword (case-insensitive regex), oldest first, with
      local time, project and session id. Ends with a per-session hit count: read the top sessions in full.
      --since is a local date: transcripts last changed before it are skipped, and so are older messages in newer ones.
  python -I user_words.py OUT.md [--until YYYY-MM-DDTHH:MM] --kw ... (add --until to replay a past case)
  python -I user_words.py OUT.md --session a1b2c3d4 [--session e5f6a7b8] [--from YYYY-MM-DDTHH:MM --to YYYY-MM-DDTHH:MM]
      Full dump of the named session(s): the user's messages in full, Claude's replies trimmed to 2,500 characters each
      (enough to see what the user was answering and any research that lives only in the conversation); Claude's
      replies under 200 characters (short status lines) are skipped.
      --from/--to are UTC timestamps as stored in the transcript.
  python -I user_words.py --self-test
      Runs built-in known-positive and known-negative checks (queued messages, AskUserQuestion picks, reminder strip
      including a 100 KB unclosed-tag case, the drive-prefix strip, the keyword alternation). Reads no transcripts;
      exits 0 only if every check passed.

Times: transcripts store UTC; output shows local time. Set HANDOFF_TZ to an IANA zone name (e.g. Europe/Berlin) to
choose the zone; otherwise this machine's local zone is used, and UTC if even that fails. An early-morning UTC message
is often the previous evening locally, so dates matter.

Except with --self-test, exits 1 if there are no transcripts (*.jsonl) under ~/.claude/projects, so a missing store never reads as "no hits".

Skips: tool results, skill bodies, system reminders, session-continuation summaries and launch briefs
("Background (from ..."), which are not the user's words. AskUserQuestion answers ARE kept (they are the user's choices):
only a tool result whose tool_use_id belongs to an AskUserQuestion call seen earlier in the transcript counts as one.
"""
import argparse
import datetime
import glob
import json
import os
import re
import sys
from collections import Counter

ROOT = os.path.expanduser("~/.claude/projects")
# Prefixes of text that is not the user's own words. The ones other than "<" match text the Claude Code app inserts;
# it can change between versions.
NOT_USER = ("<", "Base directory", "Background (from", "This session is being continued", "[Request interrupted")
PASTE = "<pasted_content"  # starts with "<" but IS the user's message (a pasted document), so never skipped


def not_user(t):
    return t.startswith(NOT_USER) and not t.startswith(PASTE)


REMINDER_OPEN, REMINDER_CLOSE = "<system-reminder>", "</system-reminder>"


def strip_reminders(t):
    """Remove every <system-reminder>...</system-reminder> block, shortest match first, like a lazy regex would.

    Plain str.find, so it stays linear on text full of unclosed opening tags. An unclosed tag is left as it is.
    """
    t = t or ""
    out, i = [], 0
    while True:
        a = t.find(REMINDER_OPEN, i)
        if a == -1:
            break
        b = t.find(REMINDER_CLOSE, a + len(REMINDER_OPEN))
        if b == -1:
            break
        out.append(t[i:a])
        i = b + len(REMINDER_CLOSE)
    out.append(t[i:])
    return "".join(out)


ASK_IDS = set()  # ids of AskUserQuestion calls seen so far; only their tool results count as the user's picks


def note_asks(obj):
    """Remember the id of every AskUserQuestion call in this transcript line (an assistant tool_use block)."""
    c = (obj.get("message") or {}).get("content")
    for b in c if isinstance(c, list) else []:
        if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") == "AskUserQuestion":
            ASK_IDS.add(b.get("id"))


def _zone():
    """The zone named by HANDOFF_TZ, or None, which means this machine's local zone (DST-aware per timestamp)."""
    name = os.environ.get("HANDOFF_TZ", "").strip()
    if not name:
        return None
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(name)
    except Exception:  # unknown name, or no tz database on this Python
        print(f"WARNING: HANDOFF_TZ={name!r} is not a usable time zone here; using this machine's local zone",
              file=sys.stderr)
        return None


ZONE = _zone()


def to_local(ts):
    """A transcript UTC timestamp as 'YYYY-MM-DD HH:MM UTC+hh:mm' in HANDOFF_TZ, else local time, else UTC."""
    try:
        t = datetime.datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return ts[:16]
    try:
        t = t.astimezone(ZONE)  # ZONE None = this machine's local zone
    except (OSError, OverflowError, ValueError):
        t = t.astimezone(datetime.timezone.utc)
    off = t.strftime("%z")  # e.g. +0100
    label = f"UTC{off[:3]}:{off[3:]}" if off else "UTC"
    return t.strftime("%Y-%m-%d %H:%M ") + label


def epoch(ts):
    """A transcript UTC timestamp as seconds since the epoch, or None if it does not parse."""
    try:
        return datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return None


def texts(obj):
    """Yield (kind, text): kind is 'user', 'answer' (AskUserQuestion pick) or 'claude'.

    Messages the user types while Claude is mid-turn are NOT stored as type "user": they are type "attachment" with
    attachment.type "queued_command" (a sweep that reads only type "user" misses every one of them).
    The field names and strings matched here (queued_command, origin.kind, isMeta, tool_use_id, "user answered") match text the
    Claude Code app inserts; it can change between versions.
    """
    typ = obj.get("type")
    if typ == "attachment":
        att = obj.get("attachment") or {}
        if att.get("type") == "queued_command" and (att.get("origin") or {}).get("kind", "human") == "human":
            pr = att.get("prompt", "")
            if isinstance(pr, list):  # a queued message can carry content blocks (text plus images)
                pr = " ".join(b.get("text", "") for b in pr if isinstance(b, dict))
            yield "user", pr
        return
    c = obj.get("message", {}).get("content")
    if isinstance(c, str):
        yield ("user" if typ == "user" else "claude"), c
        return
    for b in c or []:
        if not isinstance(b, dict):
            continue
        if b.get("type") == "text":
            yield ("user" if typ == "user" else "claude"), b.get("text", "")
        elif typ == "user" and b.get("type") == "tool_result" and b.get("tool_use_id") in ASK_IDS:
            # only the result of an AskUserQuestion call (see note_asks): a Read of a file that contains the
            # phrase below is a tool result too, but not the user's pick
            raw = b.get("content")
            raw = raw if isinstance(raw, str) else json.dumps(raw)
            if "user answered" in raw:
                yield "answer", raw[:1500]


def files(since):
    cut = datetime.datetime.fromisoformat(since).timestamp() if since else 0  # no --since: every transcript
    for f in glob.glob(os.path.join(ROOT, "*", "*.jsonl")):
        if os.path.getmtime(f) >= cut:
            yield f


def project_of(path):
    return re.sub(r"^[A-Za-z]--", "", os.path.basename(os.path.dirname(path)))  # drop the drive prefix


def kw_pattern(kws):
    """One case-insensitive regex that matches when any of the --kw regexes matches."""
    return re.compile("|".join(f"(?:{k})" for k in kws), re.I)


def keyword_mode(out, kws, since, until=""):
    pat = kw_pattern(kws)
    rows, per, pastes = [], Counter(), []
    cut = datetime.datetime.fromisoformat(since).timestamp() if since else 0  # same local-date cut as files()
    for f in files(since):
        sid = os.path.basename(f)[:8]
        with open(f, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if '"AskUserQuestion"' in line:  # an assistant line asking a question: remember its id
                    try:
                        note_asks(json.loads(line))
                    except ValueError:
                        pass
                if '"type":"user"' not in line and '"queued_command"' not in line:
                    continue
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                if o.get("isMeta") or o.get("type") not in ("user", "attachment"):
                    continue
                if until and o.get("timestamp", "") > until:
                    continue
                e = epoch(o.get("timestamp", "")) if cut else None
                if e is not None and e < cut:
                    continue  # a file touched after --since still holds older messages
                for kind, t in texts(o):
                    # strip system reminders FIRST: a message can start with one and still carry their words after it
                    t = strip_reminders(t).strip()
                    if not t or (kind == "user" and not_user(t)):
                        continue
                    if pat.search(t):
                        per[(project_of(f), sid)] += 1
                        if len(t) > 8000 or PASTE in t:  # a pasted document, not their dictation
                            pastes.append((o.get("timestamp", ""), project_of(f), sid, len(t)))
                        else:
                            rows.append((o.get("timestamp", ""), project_of(f), sid, kind, t))
    rows.sort()
    seen = set()
    with open(out, "w", encoding="utf-8") as w:
        w.write(f"# User messages matching {kws} since {since} (local time)\n\n")
        for ts, proj, sid, kind, t in rows:
            key = t[:200]
            if key in seen:
                continue
            seen.add(key)
            label = "USER" if kind == "user" else "USER'S PICK (AskUserQuestion)"
            w.write(f"### {to_local(ts)} | {proj} | session {sid} | {label}\n{t}\n\n")
        if pastes:
            w.write("## Long pasted documents that matched (not printed; open with --session if about the idea)\n")
            for ts, proj, sid, n in sorted(set(pastes)):
                w.write(f"- {to_local(ts)} | {proj} | session {sid} | {n} chars\n")
            w.write("\n")
        w.write("## Hits per session (read the top ones in full with --session)\n")
        for (proj, sid), n in per.most_common():
            w.write(f"- {n:4d}  {proj}  session {sid}\n")
    print(f"{len(seen)} messages -> {out}; sessions with hits: {len(per)}")


def session_mode(out, sids, lo, hi):
    with open(out, "w", encoding="utf-8") as w:
        for sid in sids:
            hits = glob.glob(os.path.join(ROOT, "*", f"{sid}*.jsonl"))
            if not hits:
                w.write(f"# session {sid}: NOT FOUND\n\n")
                continue
            f = hits[0]
            w.write(f"# session {sid} ({project_of(f)})\n\n")
            with open(f, encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    try:
                        o = json.loads(line)
                    except ValueError:
                        continue
                    note_asks(o)
                    ts = o.get("timestamp", "")
                    if o.get("type") not in ("user", "assistant", "attachment") or o.get("isMeta"):
                        continue
                    if (lo and ts < lo) or (hi and ts > hi):
                        continue
                    for kind, t in texts(o):
                        t = strip_reminders(t).strip()
                        if not t or (kind == "user" and not_user(t)):
                            continue
                        if kind == "user" and t.startswith(PASTE):
                            w.write(f"### {to_local(ts)} | USER (PASTED, not their own words)\n{t[:2500]}\n\n")
                            continue
                        if kind == "claude":
                            if len(t) < 200:
                                continue  # short status lines carry no research
                            t = t[:2500]
                        label = {"user": "USER", "answer": "USER'S PICK", "claude": "CLAUDE"}[kind]
                        w.write(f"### {to_local(ts)} | {label}\n{t}\n\n")
    print(f"dumped {len(sids)} session(s) -> {out}")


def self_test():
    """Known-positive and known-negative checks for the parsers and regexes above, on built-in fixture lines.

    Reads no transcripts. Prints each failure; returns 0 only if checks ran and every one passed.
    """
    import time
    fails, ran = [], [0]

    def check(name, got, want):
        ran[0] += 1
        if got != want:
            fails.append(f"{name}: got {got!r}, want {want!r}")

    # mid-turn messages: a human queued_command is the user's; one from another origin is not
    q = {"type": "attachment", "attachment": {"type": "queued_command", "prompt": "use the staging database"}}
    check("queued_command kept", list(texts(q)), [("user", "use the staging database")])
    q_other = {"type": "attachment",
               "attachment": {"type": "queued_command", "prompt": "x", "origin": {"kind": "task"}}}
    check("non-human queued_command dropped", list(texts(q_other)), [])
    check("other attachment dropped", list(texts({"type": "attachment", "attachment": {"type": "file"}})), [])

    # AskUserQuestion picks: only the result of an AskUserQuestion call counts, not a Read that quotes the phrase
    ASK_IDS.clear()
    json_line = json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "name": "AskUserQuestion", "id": "ask1"}]}})
    note_asks(json.loads(json_line))
    pick = {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "ask1", "content": 'The user answered "weekly digest"'}]}}
    check("AskUserQuestion pick kept", [k for k, _ in texts(pick)], ["answer"])
    read = {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "read1", "content": "a file whose text says user answered"}]}}
    check("other tool result dropped", list(texts(read)), [])
    ASK_IDS.clear()

    # reminders: removed when closed, left as they are when unclosed, and fast on 100 KB of unclosed tags
    check("reminder stripped",
          strip_reminders("keep it short<system-reminder>x</system-reminder> please"), "keep it short please")
    check("unclosed reminder kept", strip_reminders("a <system-reminder> b"), "a <system-reminder> b")
    big = REMINDER_OPEN * (100_000 // len(REMINDER_OPEN) + 1)
    t0 = time.perf_counter()
    check("100 KB unclosed tags unchanged", strip_reminders(big) == big, True)
    check("100 KB unclosed tags under 1 s", time.perf_counter() - t0 < 1.0, True)

    # not_user: app-inserted prefixes are skipped; a paste and plain dictation are kept
    check("reminder-led text skipped", not_user("<system-reminder>x"), True)
    check("skill body skipped", not_user("Base directory for this skill: x"), True)
    check("paste kept", not_user("<pasted_content>doc</pasted_content>"), False)
    check("dictation kept", not_user("keep it short"), False)

    # drive-prefix strip: one letter plus "--" only
    check("drive prefix dropped", project_of(os.path.join("p", "C--work-demo", "s.jsonl")), "work-demo")
    check("no prefix unchanged", project_of(os.path.join("p", "work-demo", "s.jsonl")), "work-demo")
    check("two letters not a drive", project_of(os.path.join("p", "AB--demo", "s.jsonl")), "AB--demo")

    # keyword alternation: any keyword, case-insensitive; each keyword's own "|" stays inside its group
    pat = kw_pattern(["widget", "pric(e|ing)"])
    check("kw matches any, any case", bool(pat.search("New WIDGET idea")), True)
    check("kw regex matches", bool(pat.search("the pricing page")), True)
    check("kw near miss not matched", bool(pat.search("a gadget with a prize")), False)
    check("kw group kept", bool(kw_pattern(["a|b", "zz"]).search("z")), False)

    for f in fails:
        print("FAIL " + f)
    if not ran[0] or fails:
        print(f"self-test: {len(fails)} of {ran[0]} checks failed")
        return 1
    print(f"self-test pass: {ran[0]} checks ran, all passed")
    return 0


def main():
    if sys.argv[1:] == ["--self-test"]:
        sys.exit(self_test())
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--kw", action="append", default=[])
    ap.add_argument("--since", default="")
    ap.add_argument("--session", action="append", default=[])
    ap.add_argument("--from", dest="lo", default="")
    ap.add_argument("--to", dest="hi", default="")
    ap.add_argument("--until", default="", help="UTC timestamp; ignore messages after it (testing on a past case)")
    a = ap.parse_args()
    if not glob.glob(os.path.join(ROOT, "*", "*.jsonl")):
        sys.exit(f"no transcripts (*.jsonl) under {ROOT}: nothing to search, so no result would mean anything")
    if a.session:
        session_mode(a.out, a.session, a.lo, a.hi or a.until)
    elif a.kw:
        keyword_mode(a.out, a.kw, a.since, a.until)
    else:
        sys.exit("give --kw (one or more) or --session (one or more)")


if __name__ == "__main__":
    main()
