# Chip-prompt template + worked example

## Contents
- The template
- title / tldr for the chip
- Worked example — the canonical case

The chip prompt is the ONLY context the spawned session gets — it cannot see the
requesting conversation, and it opens cold in the target project. Every section below
carries weight; fill all of them (write "none" rather than dropping one silently).
Mirror the `spawn_task` tool's own bar: fully self-contained, actionable without this
conversation.

## The template

```
You are opened in the <TARGET> project (<target real path>). This is a RESEARCH
REQUEST from the <REQUESTING> project — investigate here, then hand the findings back
as a report file at the exact path below.

## Background — who's asking and why
<2–6 lines: what the requesting project is, its current goal, why it needs this, and
what it will do with the findings. Include any incident or context from the requesting
session that should SHAPE the answer (e.g. "we just got burned by X — tailor the
lessons around that"). This is what lets the target session judge relevance and depth
instead of guessing.>

## What we need
<bulleted and exact — the questions to answer / the material to extract. Concrete
enough that "done" is checkable against this list.>

## Where to look (hints, not limits)
<known files/areas in the target project worth starting from.>
You know this project better than the requester does — use your own CLAUDE.md, project
memory, and docs to go beyond these hints. If the project's live state contradicts a
hint, trust the live state and say so in the report.

## Deliverable — ONE report file at EXACTLY this path
Write the complete findings to:
`<ABSOLUTE REPORT PATH — <requesting real root>\research\<topic-slug>.md>`

- This path is OUTSIDE your working folder ON PURPOSE. Your session runs in a
  disposable git worktree that gets cleaned up — a report written inside your own cwd
  can vanish. Do NOT relocate this file into your working folder. Create the parent
  `research\` folder if it doesn't exist. Writing there may raise one permission
  prompt — expected; the user will approve it.
- If a file already exists at that path with UNRELATED content, write to the same name
  with a `-YYYY-MM-DD` suffix instead of overwriting.

Start the report with this header (it makes the file self-explanatory to any future
session, even if both sessions are long gone):

    # <topic> — report for <requesting project>
    _Requested by the <requesting> session <YYYY-MM-DD> · source: <target> project ·
    written by the <target> session_

    ## The ask
    <1–2 lines restating what was requested>

Then the findings in organized sections. End with **Verified vs assumed** (what you
confirmed against live files/state vs what you're inferring) and any **open questions**
the requester should know about.

## Scope
Read + this one report write ONLY. No commits or pushes, no live actions (nothing
sent, posted, deployed, or reconfigured), no messaging anyone.
<If the user explicitly authorized actions for this chip: replace the line above with the
exact authorized scope.>

## Final message
End by printing the absolute report path plus 3–5 bullets of the key findings, so
the user sees the essentials at a glance without opening the file.
```

## title / tldr for the chip

- **title** (≤60 chars, imperative): `Report <topic> for <requesting project>`
  e.g. `Report notes-app's release checklist for recipe-app`
- **tldr** (1–2 plain sentences, no file paths): what the spawned session will do and
  why the requesting project needs it.

## Worked example — the canonical case

The user, in the recipe-app session: *"pull the notes-app's release checklist so we
can use the same steps here."* (All project names and paths here are fictional;
`C:\work\` stands in for your projects root.)

- Requesting cwd: `C:\work\recipe-app\.claude\worktrees\example-0000`
  → real root `C:\work\recipe-app` (worktree suffix stripped).
- Target: notes-app → `C:\work\notes-app` (verified to exist).
- Report path: `C:\work\recipe-app\research\notes-app-release-checklist.md`

Chip (`cwd: C:\work\notes-app`):

- **title:** `Report notes-app's release checklist for recipe-app`
- **tldr:** Open a notes-app session that writes up its release checklist as a report,
  so the recipe-app project can adopt the same release steps.
- **prompt:**

```
You are opened in the notes-app project (C:\work\notes-app). This is a
RESEARCH REQUEST from the recipe-app project — investigate here, then hand the
findings back as a report file at the exact path below.

## Background — who's asking and why
recipe-app is the user's app for saving and planning recipes. Its releases are done
by hand from memory, so steps get skipped. notes-app already releases from a written
checklist with a test run before each release; recipe-app wants the same steps for its
next release. The findings will become recipe-app's own release checklist.

## What we need
- The release steps notes-app follows today, in order, and which are scripted and
  which are manual.
- The checks that run before a release (tests, build, version bump) and what stops a
  release when one fails.
- Any step that has caused trouble, and how it was fixed.
- Which steps would carry over to a different project, and which are specific to
  notes-app.

## Where to look (hints, not limits)
- The project's release scripts and CI config and their state.
- RELEASE_*.md docs in the repo root; project memory on releases.
You know this project better than the requester does — use your own CLAUDE.md, project
memory, and docs to go beyond these hints. If the project's live state contradicts a
hint, trust the live state and say so in the report.

## Deliverable — ONE report file at EXACTLY this path
Write the complete findings to:
`C:\work\recipe-app\research\notes-app-release-checklist.md`

- This path is OUTSIDE your working folder ON PURPOSE. Your session runs in a
  disposable git worktree that gets cleaned up — a report written inside your own cwd
  can vanish. Do NOT relocate this file into your working folder. Create the parent
  research\ folder if it doesn't exist. Writing there may raise one permission
  prompt — expected; the user will approve it.
- If a file already exists at that path with UNRELATED content, write to the same name
  with a -YYYY-MM-DD suffix instead of overwriting.

Start the report with this header:

    # notes-app release checklist — report for recipe-app
    _Requested by the recipe-app session YYYY-MM-DD · source: notes-app project ·
    written by the notes-app session_

    ## The ask
    Write up notes-app's release checklist — steps, pre-release checks, traps,
    and transferable lessons — for use by recipe-app.

Then the findings in organized sections. End with **Verified vs assumed** and any
**open questions** the requester should know about.

## Scope
Read + this one report write ONLY. No commits or pushes, no live actions (nothing
sent, posted, deployed, or reconfigured), no messaging anyone.

## Final message
End by printing the absolute report path plus 3–5 bullets of the key findings, so
the user sees the essentials at a glance without opening the file.
```

Then the requesting session tells the user: chip's up, expect the report at
`recipe-app\research\notes-app-release-checklist.md`, the one out-of-folder
permission prompt is expected, and (optional) a model suggestion for the chip session.
