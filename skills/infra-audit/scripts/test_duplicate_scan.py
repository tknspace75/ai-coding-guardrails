"""Offline regression set for duplicate_scan.py's REPORT + MEMORY NOTE rule.
    python test_duplicate_scan.py        (all must PASS; exit code 1 on any FAIL)
Builds synthetic roots in a temp folder; never reads or writes the real notes or the real
baseline. Why each case exists: ../references/duplicate-scan-test-cases.md (A6-A9, B6)."""
import atexit
import importlib.util
import os
import shutil
import sys
import tempfile
import time

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "duplicate_scan.py")
spec = importlib.util.spec_from_file_location("duplicate_scan", SRC)
ds = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ds)

root = tempfile.mkdtemp(prefix="dupscan_")
# Removed at exit, so an exception part-way through still cleans up the temp tree.
atexit.register(shutil.rmtree, root, ignore_errors=True)
MAIN, MIRROR = os.path.join(root, "main"), os.path.join(root, "mirror")
os.makedirs(os.path.join(MAIN, "research"))
os.makedirs(os.path.join(MIRROR, "memory"))
ds.ROOTS = {"main": MAIN, "mirror": MIRROR}
ds.BASELINE = os.path.join(root, "no-baseline.json")
ds.MAIN_DOC_PATHS = []
results = []


def check(name, cond):
    results.append((name, bool(cond)))


def report_text(tag):
    return "# %s full report\n\n" % tag + "\n".join(
        "Finding %d for %s: measured value %d, with the method and the caveats." % (i, tag, i * 7)
        for i in range(120)) + "\n"


def note_text(tag, link=True, frontmatter=True, copy_report=False):
    head = ("---\nname: %s\ndescription: \"summary of the %s report\"\nmetadata:\n  type: project\n---\n\n"
            % (tag, tag)) if frontmatter else ""
    body = report_text(tag) if copy_report else "\n".join(
        "Short takeaway %d about %s." % (i, tag) for i in range(15)) + "\n"
    return head + body + ("\nFull report: research/%s.md\n" % tag if link else "")


def pair(tag, report_age_after_note=0.0, **kw):
    rp = os.path.join(MAIN, "research", tag + ".md")
    np_ = os.path.join(MIRROR, "memory", tag + ".md")
    open(rp, "w", encoding="utf-8").write(report_text(tag))
    open(np_, "w", encoding="utf-8").write(note_text(tag, **kw))
    t = time.time() - 10 * 86400
    os.utime(np_, (t, t))
    os.utime(rp, (t + report_age_after_note, t + report_age_after_note))


pair("by_design")                                             # B6: summary note linking its report
pair("stale", report_age_after_note=3 * 86400)                # A7: report changed 3 days after the note
pair("same_day_edit", report_age_after_note=90 * 60)          # B6b: report finished 90 min later
pair("copy", copy_report=True)                                # A6: the note repeats the report
pair("no_link", link=False)                                   # A8: frontmatter but no link
pair("no_frontmatter", frontmatter=False)                     # A9: links but is not a memory note

rep = ds.build_report()
actionable = {d["name"]: d for d in rep["actionable_divergent"]}
by_design = {d["name"] for d in rep["report_note_pairs"]}

check("B6: summary note that links its report is by design, not actionable",
      "by_design.md" in by_design and "by_design.md" not in actionable)
check("B6b: report finished 90 minutes after its note is still by design",
      "same_day_edit.md" in by_design and "same_day_edit.md" not in actionable)
check("A7: report modified 3 days after its note stays ACTIONABLE as 'may be stale'",
      "stale.md" in actionable and "MAY BE STALE" in (actionable["stale.md"].get("context") or ""))
check("A6: a note that repeats the report stays ACTIONABLE as a probable fork",
      "copy.md" in actionable and "probable fork" in (actionable["copy.md"].get("context") or ""))
check("A8: a note that does not link the report stays ACTIONABLE",
      "no_link.md" in actionable and "no_link.md" not in by_design)
check("A9: a plain document (no frontmatter) stays ACTIONABLE",
      "no_frontmatter.md" in actionable and "no_frontmatter.md" not in by_design)
check("counts: 6 divergent, 2 by design, 4 actionable",
      len(rep["divergent"]) == 6 and len(by_design) == 2 and len(actionable) == 4)

# KNOWN_DISTINCT still wins over the automatic rule.
ds.KNOWN_DISTINCT = dict(ds.KNOWN_DISTINCT, **{"stale.md": "explicitly adjudicated"})
rep2 = ds.build_report()
check("explicit KNOWN_DISTINCT entry wins over the stale check",
      "stale.md" not in {d["name"] for d in rep2["actionable_divergent"]})

for name, ok in results:
    print("PASS" if ok else "**FAIL**", name)
print("%d/%d passed" % (sum(ok for _, ok in results), len(results)))
sys.exit(0 if all(ok for _, ok in results) else 1)
