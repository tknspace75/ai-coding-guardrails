#!/usr/bin/env python
"""index_archive.py -- keep TOOL_REVIEWS.md lean without losing anything.

Moves rows from TOOL_REVIEWS.md to TOOL_REVIEWS-ARCHIVE.md (same folder, same
columns, first cell tagged "(archived DATE: reason)"). Nothing is deleted: the
archive is greppable, so the "check the index before recommending" rule still
works when you grep TOOL_REVIEWS*.md.

Modes (dry-run unless --apply):
  (default)  auto: archive rows whose status is a plain SKIP / KILLED /
             SUPERSEDED verdict (or a "(qualifier): SKIP" form, e.g.
             "(for now): SKIP") AND at least --min-age-days old (default 14).
             Never touches a row whose status names any word in LIVE below
             (PARK, ADOPT, HELD, HOLD, FOLD, NOTES ADDED, IDEA, SHELVED, DECIDED,
             OPEN, BUILD-OUR-OWN, MECHANIC), even next to SKIP / KILLED /
             SUPERSEDED.
  --supersede "<item text>" --by "<name>"
             archive the ONE row whose Item cell contains the text, reason
             "superseded by <name>". Errors if it matches 0 or 2+ rows.

The index is --index, else HARNESS_TOOL_REVIEWS, else ~/notes/TOOL_REVIEWS.md.

Usage:
  python index_archive.py                      # dry run, auto
  python index_archive.py --apply              # archive plain SKIP/KILLED/SUPERSEDED at least 14 days old
  python index_archive.py --apply --min-age-days 0
  python index_archive.py --apply --supersede "OldTool (social" --by "NewTool"
Exit 0 ok, 1 error.
"""
import argparse
import datetime
import os
import re
import sys

DEFAULT_INDEX = os.environ.get("HARNESS_TOOL_REVIEWS") or os.path.join(
    os.path.expanduser("~"), "notes", "TOOL_REVIEWS.md")

# A SKIP / KILLED / SUPERSEDED status that also names any of these is still live: never auto-archive it.
LIVE = re.compile(r"PARK|ADOPT|HELD|HOLD|FOLD|NOTES ADDED|IDEA|SHELVED|DECIDED|\bOPEN\b|BUILD-OUR-OWN|MECHANIC", re.I)
HEADER = ("# TOOL REVIEWS ARCHIVE\n\nRows moved out of TOOL_REVIEWS.md: plain SKIP / KILLED / SUPERSEDED verdicts "
          "and tools replaced by a better one. Nothing here is a to-do. Grep this file together with the index "
          "(`grep -i <name> TOOL_REVIEWS*.md`) before recommending a tool, and do not re-raise a row without "
          "a new fact.\n\n| Date | Item | Type | Status | One-line reason | Revisit trigger | Detail / source |\n"
          "|---|---|---|---|---|---|---|\n")


def read(p):
    return open(p, "rb").read().decode("utf-8")


def cells(line):
    parts = line.split("|")
    return [c.strip() for c in parts[1:-1]]


def is_row(line):
    return line.startswith("| 20")


def auto_reason(c, min_age, today):
    if len(c) < 7:
        return None
    status = re.sub(r"\*", "", c[3]).strip()
    u = status.upper()
    if not (re.match(r"^(SKIP|KILLED|SUPERSEDED)(?![A-Z])", u) or re.search(r"\)\s*:\s*SKIP(?![A-Z])", u)):
        return None
    if LIVE.search(u):
        return None
    try:
        d = datetime.date.fromisoformat(c[0][:10])
    except ValueError:
        return None
    if (today - d).days < min_age:
        return None
    return "auto: " + status[:40]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--index", default=DEFAULT_INDEX)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--min-age-days", type=int, default=14)
    ap.add_argument("--supersede")
    ap.add_argument("--by")
    a = ap.parse_args()

    if not os.path.isfile(a.index):
        print("ERROR: index not found: %s (pass --index or set HARNESS_TOOL_REVIEWS)" % a.index)
        return 1
    archive = os.path.join(os.path.dirname(a.index), "TOOL_REVIEWS-ARCHIVE.md")
    raw = read(a.index)
    nl = "\r\n" if "\r\n" in raw else "\n"
    lines = raw.split(nl)
    today = datetime.date.today()
    moved = []
    keep = []

    if a.supersede:
        if not a.by:
            print("ERROR: --supersede needs --by")
            return 1
        hits = [i for i, l in enumerate(lines) if is_row(l) and len(cells(l)) >= 7 and a.supersede in cells(l)[1]]
        if len(hits) != 1:
            print("ERROR: %r matched %d rows (need exactly 1)" % (a.supersede, len(hits)))
            return 1
        reasons = {hits[0]: "superseded by " + a.by}
    else:
        reasons = {}
        for i, l in enumerate(lines):
            if is_row(l):
                r = auto_reason(cells(l), a.min_age_days, today)
                if r:
                    reasons[i] = r

    for i, l in enumerate(lines):
        if i in reasons:
            c = cells(l)
            c[0] = "%s (archived %s: %s)" % (c[0], today.isoformat(), reasons[i])
            moved.append((c[1][:70], reasons[i], "| " + " | ".join(c) + " |"))
        else:
            keep.append(l)

    print("%s %d row(s)%s" % ("ARCHIVING" if a.apply else "WOULD ARCHIVE", len(moved), "" if a.apply else " (dry run)"))
    for item, why, _ in moved[:60]:
        print("  - %s  [%s]" % (item, why))
    if not a.apply or not moved:
        return 0

    new_archive = read(archive) if os.path.exists(archive) else HEADER.replace("\n", nl)
    if not new_archive.endswith(nl):
        new_archive += nl
    new_archive += nl.join(m[2] for m in moved) + nl
    tmp_a, tmp_i = archive + ".tmp", a.index + ".tmp"
    for tmp, data in ((tmp_a, new_archive), (tmp_i, nl.join(keep))):
        with open(tmp, "wb") as f:
            f.write(data.encode("utf-8"))
            f.flush()
            os.fsync(f.fileno())
    os.replace(tmp_a, archive)
    os.replace(tmp_i, a.index)
    print("OK: moved %d row(s) from the index to %s" % (len(moved), archive))
    return 0


if __name__ == "__main__":
    sys.exit(main())
