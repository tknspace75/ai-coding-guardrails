"""Check that every quote credited to the user in a graduation repo appears word for word in their transcript messages.

Why: a spliced quote or a wrong date can slip into a handoff, and a cold cloud session trusts quotes as the user's
words. This makes "every quote of the user is real" a check you run, not a claim you make.

How it decides a quote is the user's: for every double-quoted span of 15+ characters in a bullet (continuation lines
joined), it looks at the text BEFORE the span in that bullet and finds the nearest attribution word.
  - User markers: "the user" (also "the user answered", "the user's own words"), "QUOTE", "their words", "their pick", "they said".
  - Other markers: "Claude", "CLAUDE", "RECORD", "notes", " list" (a note by the user or a price list is a record, not dictation).
  The span is checked when the nearest marker is a user marker, or when there is no marker and the bullet sits under a
  heading containing "(quoted)". Spans with no attribution at all are skipped (titles, labels, file names).
Each checked span is split on "..." (or the single ellipsis character) and on [bracketed notes]; every piece of 12+ characters must appear (apostrophes,
case and whitespace normalized) in the user's own messages, mid-turn (queued) messages or AskUserQuestion picks, in any
project, sent between --since (a local date) and --until. The messages are read with user_words.py's own filters
(system reminders, skill bodies, session summaries and pasted documents are not the user's words; a tool result
counts only if it answers an AskUserQuestion call).

Usage: python -I verify_quotes.py REPO_DIR [FILE ...] [--since YYYY-MM-DD] [--until YYYY-MM-DDTHH:MM]
  FILE defaults to GOAL-SOURCES.md HANDOFF.md CLAUDE.md HISTORY.md memory/*.md.
  Exit 0 = all found; exit 1 = a list of NOT FOUND pieces (each is a wrong quote, a splice, or a quote by someone
  else attributed to the user: fix the file); exit 2 = a named FILE is missing, none of the default files exists
  (a wrong REPO_DIR or a typo, not a pass), or no quoted piece credited to the user was found (nothing verified).
  The files checked are printed.
"""
import argparse
import datetime
import glob
import json
import os
import re
import sys

# python -I leaves this script's folder off sys.path; add it back so the sibling user_words.py loads
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import user_words  # noqa: E402

ROOT = user_words.ROOT
USER_MARKERS = ("the user", "The user", "QUOTE", "their words", "their pick", "they said", "They said")
OTHER_MARKERS = ("Claude", "CLAUDE", "RECORD", "notes", " list")


def norm(s):
    # U+FFFD (REPLACEMENT CHARACTER): an apostrophe that was mis-decoded somewhere before it reached the transcript
    s = (s.replace("\N{RIGHT SINGLE QUOTATION MARK}", "'").replace("\N{LEFT SINGLE QUOTATION MARK}", "'")
         .replace("\N{REPLACEMENT CHARACTER}", "'")
         .replace("\N{LEFT DOUBLE QUOTATION MARK}", '"').replace("\N{RIGHT DOUBLE QUOTATION MARK}", '"')
         .replace("\N{HORIZONTAL ELLIPSIS}", "..."))
    return re.sub(r"\s+", " ", s).strip(" .,?!").lower()


def corpus(since, until):
    cut = datetime.datetime.fromisoformat(since).timestamp() if since else 0  # no --since: every transcript
    parts = []
    for f in glob.glob(os.path.join(ROOT, "*", "*.jsonl")):
        if os.path.getmtime(f) < cut:  # quick skip: a file last changed before --since holds no newer message
            continue
        with open(f, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if '"AskUserQuestion"' in line:  # remember the question's id so only its result counts as a pick
                    try:
                        user_words.note_asks(json.loads(line))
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
                e = user_words.epoch(o.get("timestamp", "")) if cut else None
                if e is not None and e < cut:
                    continue  # a file touched after --since still holds older messages
                # texts() keeps typed text, human mid-turn (queued_command) messages and AskUserQuestion picks. The
                # field names and strings it matches are text the Claude Code app inserts; it can change between versions.
                for kind, t in user_words.texts(o):
                    t = user_words.strip_reminders(t).strip()
                    if not t or (kind == "user" and user_words.not_user(t)):
                        continue
                    t = drop_pastes(t).strip()  # a pasted document is not their own words; text typed next to it is
                    if t:
                        parts.append(t)
    return "\n".join(norm(p) for p in parts)


def drop_pastes(t):
    """Remove every <pasted_content ...>...</pasted_content> block (an unclosed one runs to the end). Linear time."""
    out, i = [], 0
    while True:
        j = t.find(user_words.PASTE, i)
        if j < 0:
            out.append(t[i:])
            break
        out.append(t[i:j])
        k = t.find("</pasted_content>", j)
        if k < 0:
            break
        i = k + len("</pasted_content>")
    return " ".join(out)


def bullets(text):
    """Yield (line_no, bullet_text, under_quoted_heading) for every bullet, continuation lines joined."""
    quoted_heading = False
    cur, start, cur_heading = None, 0, False
    for i, line in enumerate(text.splitlines(), 1):
        if line.startswith("#"):
            if cur is not None:
                yield start, cur, cur_heading
                cur = None
            quoted_heading = "(quoted)" in line.lower()
            continue
        m = re.match(r"\s*(?:[-*>]|\d+\.)\s+(.*)", line)
        if m:
            if cur is not None:
                yield start, cur, cur_heading
            cur, start, cur_heading = m.group(1), i, quoted_heading
        elif cur is not None and line.strip():
            cur += " " + line.strip()
        elif cur is not None:
            yield start, cur, cur_heading
            cur = None
    if cur is not None:
        yield start, cur, cur_heading


def user_spans(bullet, under_quoted_heading):
    """Yield the quoted spans (15+ chars) in this bullet that are attributed to the user."""
    for m in re.finditer(r'"([^"]*)"', bullet):  # pairs quote marks in order, so "Park it" never pairs with the next
        span = m.group(1)
        if len(span) < 15:
            continue
        # attribution words inside an EARLIER quote do not count ("... (the user's own condition)" inside a record)
        before = re.sub(r'"[^"]*"', '""', bullet[:m.start()])
        k = max(before.rfind(w) for w in USER_MARKERS)
        o = max(before.rfind(w) for w in OTHER_MARKERS)
        if k > o or (k == -1 and o == -1 and under_quoted_heading):
            yield span


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("repo")
    ap.add_argument("files", nargs="*")
    ap.add_argument("--since", default="")
    ap.add_argument("--until", default="", help="UTC timestamp; ignore messages after it (replaying a past case)")
    a = ap.parse_args()
    names = a.files or (["GOAL-SOURCES.md", "HANDOFF.md", "CLAUDE.md", "HISTORY.md"]
                        + sorted(os.path.relpath(f, a.repo) for f in glob.glob(os.path.join(a.repo, "memory", "*.md"))))
    if a.files:
        gone = [n for n in names if not os.path.exists(os.path.join(a.repo, n))]
        if gone:
            print(f"MISSING in {a.repo}: {', '.join(gone)}")
            sys.exit(2)
    names = [n for n in names if os.path.exists(os.path.join(a.repo, n))]
    if not names:
        print(f"no files to check in {a.repo} (wrong REPO_DIR?)")
        sys.exit(2)
    print(f"files checked: {', '.join(names)}")
    corp = corpus(a.since, a.until)
    checked, missing = 0, []
    for name in names:
        path = os.path.join(a.repo, name)
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        for line_no, bullet, quoted_heading in bullets(text):
            for span in user_spans(bullet, quoted_heading):
                span = span.replace("\N{HORIZONTAL ELLIPSIS}", "...")  # split on a Unicode ellipsis too
                # no \s* around the separators: strip() below drops that whitespace anyway, and a leading \s* is
                # slow on long whitespace runs
                for piece in re.split(r"\.\.\.|\[[^\]]*\]", span):
                    piece = piece.strip()
                    if len(piece) < 12:
                        continue
                    checked += 1
                    if norm(piece) not in corp:
                        missing.append(f"{name}:{line_no}: {piece[:140]}")
    print(f"checked {checked} quoted pieces credited to the user")
    if missing:
        print(f"NOT FOUND in the user's messages ({len(missing)}):")
        for line in missing:
            print("  " + line)
        sys.exit(1)
    if not checked:
        print("no quoted pieces credited to the user: nothing was verified (check the QUOTE labels)")
        sys.exit(2)
    print("all found")


if __name__ == "__main__":
    main()
