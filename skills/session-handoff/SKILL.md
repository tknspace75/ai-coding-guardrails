---
name: session-handoff
description: >-
  Write ONE complete handoff file so a FRESH Claude chat continues the user's work without losing context,
  and put the resume line on their clipboard. Use it WHENEVER the user presses the Handoff button (from
  the usage-band mod in this repo; it sends "Run the session-handoff skill now") or says "handoff",
  "write a handoff", "continue this in a new chat", "running low on context". RESUME: a fresh chat
  pointed at a HANDOFF.md checks it against git, re-reads its files, then only reviews, advises and
  asks. GRADUATE: when the user moves an idea into its own project folder or repo for a new or cloud
  session, it sweeps the user's own words across every project, writes GOAL-SOURCES.md, verifies
  quotes by script and runs an independent review; only after the user's explicit yes does it create
  a private GitHub repo, commit HANDOFF.md and push, and commit its pointer lines in other repos.
  Not for permanent knowledge (memory).
---

# Session Handoff — a new chat continues exactly where this one stopped

The user works in long sessions that span several repos, tools and decisions. When they move to a new
chat, everything not written down is gone: what they asked for and in what words, how they want the
work done, what was decided and why, what is half-built, what is really verified, what is running,
and what is waiting on them. This skill writes ONE file that a brand-new Claude reads in a minute to
carry on as if it had been here all along, and puts the line that starts the new chat on their
clipboard.

Three modes: **WRITE** (this chat is ending), **RESUME** (a fresh chat picks up) and **GRADUATE** (an
idea moves into its own project and a new, often cloud, session that sees only that repo). RESUME
includes a trust check, because the most dangerous handoff is a stale one silently steering a new chat.
GRADUATE includes a context sweep and an independent review, because a new project's handoff is built
from many past sessions, not this one, and a handoff built from summaries can misread the user's goal.

Parts of the template (Where it started, Running state, Verification, Read first, deflected
questions, absolute paths, whole-conversation review) were adapted from the free session-handoff skill by
Nate Herk ([youtube.com/@nateherk](https://www.youtube.com/@nateherk)), rewritten for this setup. Its
chat-only, no-git and no-memory rules were deliberately NOT adopted: a chat-only summary dies with
`/clear`, this skill requires checking real state, and lasting facts belong in memory.

## Before you start
- **Load this file FRESH via the Skill tool, not from memory.** It changes.
- Decide the mode: **WRITE** (the user is ending or pausing this chat), **RESUME** (a fresh chat was
  handed an existing `HANDOFF.md`) or **GRADUATE** (an idea gets its own project folder and repo plus a
  handoff for a new session). GRADUATE: read `references/graduate.md` now and follow its G1-G10; it
  uses the WRITE template at its step G6. A WRITE whose new session will run in a NEW project folder is
  a GRADUATE.
- WRITE has 8 steps. Track them (a written list is fine) and do not call the handoff done until the
  completion gate at the end of WRITE passes. In a long session a step WILL get skipped otherwise.

## 0. Handoffs for private folders (decide before W1)
If the work is in a folder that must stay out of Git, keep the handoff there: W3 lists the changed files
instead of running Git, W5 has no `.gitignore` step, W8 gates 4 and 8 do not apply, RESUME checks those
files rather than Git, and GRADUATE never moves that work into a repo. Any normal repo the session also
changed follows the steps below as written.

---

## WRITE — produce the handoff

### W1 — Review the WHOLE conversation, not the last few turns
Handoffs fail by summarizing the recent tail. Go back to the first message. If the chat was compacted
(the context starts with a summary of earlier work), the summary is lossy: open the saved transcript
it names (a `.jsonl` path under `~/.claude/projects/`) and pull the user's own messages so their exact asks
and corrections are not lost: `python -I scripts/user_words.py <scratch>/chat.md --session <id>`. It
reads `"type":"user"` lines AND the mid-turn messages they typed while you were working, which are stored
as `"type":"attachment"` with `attachment.type` `queued_command` (a search of user lines alone misses
every one of them). These field names match text the Claude Code app inserts; it can change between
versions.
While reviewing, collect, IN THE USER'S OWN WORDS where they matter:
- what they originally asked for, and how the work grew from there;
- every instruction about HOW to work (e.g. "keep PRs under 300 lines", "run the tests before every
  commit", "use the staging database only");
- every ask they made that is not finished yet;
- questions they asked that got deflected or never answered, and questions you asked them that they
  never answered.

### W2 — Save lasting facts to memory FIRST
The handoff is throwaway; memory is not. Before writing it, make sure every durable fact from this
chat (a decision, a preference, a new rule, a status change) is already saved to the right memory
layer. If something is not saved, save it now and list it under "Memory
saved this chat". Never put a lasting decision ONLY in the handoff: the next handoff overwrites it.
The test for "lasting": would it still matter after THIS job is finished? A preference or decision
that outlives the job goes to memory. A rule the user scoped to this job ("for this whole job, ...")
stays quoted in the handoff, not in memory.

### W3 — Gather the real state (sources of truth, not recollection)
- **Every repo this chat touched**, not just the current folder: list them from what you actually
  edited, committed or pushed this chat (no filesystem sweep). For each, run
  `git -C <repo> status --short`, `git -C <repo> log --oneline -5`, the branch, and unpushed commits
  (`git -C <repo> log --oneline @{u}..HEAD`, or "no upstream"). This is ground truth for "Changes
  shipped". A repo with no remote is fine; say so.
- **Changes outside any repo:** plugins or mods installed or updated, settings changed, scheduled
  tasks created, messages or emails sent, files deleted, anything on a live system. A new chat cannot
  see these in git.
- **Running state:** background tasks or shells you started (what each is and how to stop it at the
  OS level; the new chat cannot reach the old task ID), dev servers and ports, open worktrees and
  branches. Write "none" when there are none.
- **Task list:** pending / in-progress / completed items if a task list was used.
- **Plan file:** if plan mode or a plan document drove the work, its absolute path; it goes FIRST in
  "Read first".

### W4 — Rescue files that would vanish
A chat's scratchpad and temp folders belong to that chat; the new chat may not be able to open them.
For every file the handoff points to that lives in a scratchpad or temp folder and still matters, copy
it into `<project root>/handoff-assets/` and point to the copy. If it does not matter, say it is
disposable. Never point the next chat at a path it cannot open. Before copying, remove files left in
`handoff-assets/` by an older handoff that this one no longer points to, so stale copies don't pile up.

### W5 — Write `HANDOFF.md` at the current project root
Path: `HANDOFF.md` at the repo root of the current working directory (or the cwd if it is not a
repo), even when the work spans several repos: the new chat opens in this folder, and the other repos
are named with absolute paths inside the file. One stable path so the resume line always finds it.
Overwrite an older handoff for the SAME task or one marked `RESUMED`. If an existing `HANDOFF.md` is
for a DIFFERENT task and has no `RESUMED` marker, another chat may still need it: ask the user before
overwriting. If the folder is a git repo and `HANDOFF.md` is not git-ignored, add it (and
`handoff-assets/`) to `.gitignore`: it is working state,
not a committed artifact. Do not commit that `.gitignore` edit yourself; list it under "Changes
shipped" as UNCOMMITTED so it goes out with the user's next normal commit.

Use this structure exactly. Use absolute paths everywhere (the next chat may start in another folder).
Write "none" for an empty section; never drop a section, because a stable shape is what lets the next
chat trust it.

```markdown
# HANDOFF — <what this work is, in a few words>
_Written <YYYY-MM-DD HH:MM> · cwd <absolute path> · <repo>: HEAD <short-sha> (<branch>) for each repo touched_

## Where it started
<2-3 sentences: what the user first asked for, and how the work grew>

## Goal
<one sentence: the intent, not the last thing done>

## The user's instructions and working rules (quoted)
- "<their words>" — <what it governs>

## Current state
<2-5 lines a stranger could orient from>

## Decisions made
- <decision> — chose X over Y because Z   (keep the rejected option so it is not re-litigated)

## Changes shipped
- <absolute path or repo> — <what changed> — <committed <sha>, pushed | committed, NOT pushed | UNCOMMITTED>
- Outside any repo: <installs, settings, sends, deletes> — or "none"

## Memory saved this chat
- <memory file or layer> — <the fact> — or "none"

## Verified vs unverified   (be brutally honest)
- VERIFIED: <what was actually run or observed, and how>
- UNVERIFIED: <written or assumed but NOT tested>

## How to check things still work
- `<command>` — <expected result>

## Running state
- Background tasks: <what, how to stop> — or "none"
- Servers / ports: <url> — or "none"
- Worktrees / branches: <paths> — or "none"

## The user's open asks (quoted)
- "<their words>" — <status: not started | partly done | blocked on X>
- Unanswered questions: <either direction> — or "none"

## Waiting on the user
- <live check they must do, decision they must make> — or "none"

## Deferred / blocked
- <item> — <why: deferred by choice | blocked on X | waiting on Y>

## Read first, in order
1. <absolute path> — <why>   (plan file first if one exists; then key files, memory notes, skills to load)

## NEXT ACTION
<the single exact next step, executable with zero transcript: name the file, command, decision. If it
needs the user's input first, that IS the next action.>

## Suggested model for the next chat
<model + effort, one line, with the reason>
```

### W6 — Honesty is the whole point
The **Verified vs unverified** split is load-bearing: work reported "done" that was never run is the
exact failure it exists to stop. If you did not run or observe it, it is UNVERIFIED. The
**quoted** sections matter just as much: a paraphrase of the user's instruction is how a new chat ends up
working the way they already told the last one not to. Re-read the handoff as the new Claude would,
with no memory of this chat: if any line only makes sense with the transcript, rewrite it.
**No secrets in the file.** `HANDOFF.md` sits on disk and may sit in a synced or backed-up folder.
Never write a password, API key, token or a client's private data into it, even inside a quote: mask
it (`[REDACTED: api key]`) and say where the real value lives.

### W7 — Put the resume line on the user's clipboard and print it
Resume line (absolute path, so it works from any folder):
`Read <absolute path to HANDOFF.md>, run the session-handoff RESUME check, and tell me where things stand.`
Put it on the clipboard, then confirm it landed by reading it back: on Windows, PowerShell
(`Set-Clipboard -Value '<line>'`, then `Get-Clipboard`); on macOS, `pbcopy` / `pbpaste`; on Linux,
`wl-copy` / `wl-paste` or `xclip -selection clipboard` / `xclip -o -selection clipboard`.
**Print the same line in chat inside its own fenced code block tagged `text`** (three backticks +
`text` on the line before, three backticks on the line after, nothing else inside), so the app shows
a one-click Copy button on it and the user never has to highlight the line by hand. Never put it
inline in a sentence, in a quote, or in a `bash`/`powershell` block (those get a Run button
instead). Then tell the user in one line: open a
new chat (or `/clear`) and paste. If the clipboard step fails, say so and give the code block; do not
claim it is copied.

### W8 — WRITE completion gate (not done until all hold)
1. Loaded fresh via the Skill tool this turn.
2. Reviewed the WHOLE conversation (and the transcript file if the chat was compacted).
3. Lasting facts saved to memory first, listed under "Memory saved this chat".
4. Ran git for EVERY repo touched, including unpushed commits; outside-repo changes listed.
5. Running state checked (background tasks, servers, worktrees) and written, "none" if none.
6. Scratch or temp files the handoff needs were copied to `handoff-assets/`.
7. `HANDOFF.md` written at the project root with every section; the user's instructions and open asks
   QUOTED; nothing untested marked verified; NEXT ACTION stands alone; no secrets in it.
8. `HANDOFF.md` (and `handoff-assets/`) git-ignored if in a repo.
9. Resume line on the clipboard (confirmed by reading it back) and printed in its own ```text code
   block (copy button), not inline.
If any fails, finish it before saying the handoff is done.

---

## RESUME — pick up from an existing handoff (with a trust check)

When a fresh chat is pointed at `HANDOFF.md`:

1. **Read `HANDOFF.md`**, then every file in its **Read first** list, in order. If `HANDOFF.md` is
   not at the given path, say so and ask the user where it is; never reconstruct one from guesses.
2. **Check it against reality before trusting it.** For EACH repo in the header, run
   `git -C <repo> log --oneline -5` and `git -C <repo> status --short` and compare with the header sha
   and "Changes shipped".
   - Consistent → the handoff is live.
   - HEAD moved far past it, the described changes are absent, or it is clearly for finished work →
     possibly STALE: say so plainly and do not lean on its NEXT ACTION.
   - Not a repo → check that the "Read first" files and "Changes shipped" exist on disk as described.
   - A handoff with a `RESUMED` marker was already picked up once: say so.
3. **Read-only until approved.** A resume is never
   permission to do anything. After the read-only checks, STOP and tell the user:
   - where things stand (in plain bullets);
   - their working rules from the handoff, repeated back, so they can confirm the rules still apply;
   - their open asks and what is waiting on them;
   - whether the NEXT ACTION still makes sense given the real state, and your recommendation;
   - then ASK what to do. No edits, commits, sends, clicks toward a change or live-system actions
     until they say go in THIS chat. The NEXT ACTION is the plan, not the approval, even if the resume
     line says "continue".
   - **Ask as plain text at the end of your reply, NOT with the AskUserQuestion card**, so the user
     answers by typing (or dictating) in the prompt box. "What do you want to work on next?" is
     open-ended; a card with a few guessed buttons boxes them in. Use the card
     only for a real either/or decision, e.g. "this handoff looks stale: continue from it or stop?".
4. **Mark it resumed** once the user approves picking it up: add
   `_RESUMED <YYYY-MM-DD HH:MM> — superseded, do not reuse_` under the title (do not delete it; the
   next WRITE overwrites it cleanly).

---

## GRADUATE — an idea moves into its own project (full steps: `references/graduate.md`)

When the next session will work in a NEW project folder (often a cloud session that sees only that
repo), the handoff cannot come from this chat alone: the idea was shaped across many past sessions and
projects. Follow `references/graduate.md` (G1-G10). In short:
- Sweep the user's own words across every project with `scripts/user_words.py` (keyword mode, then the
  key sessions in full, which also shows what they were answering and research that lives only in the
  conversation). Outputs stay in the scratchpad.
- Sweep every other source class where it exists (say "not available" for any that don't): earlier
  research notes (especially earlier KILLED / DEAD verdicts), idea lists, every project's memory, shared
  decisions, related projects.
- Write `GOAL-SOURCES.md` with QUOTE / RECORD / CLAUDE labels: what the user decided, what Claude
  suggested and what is still open stay apart; status in their last words; local-time dates.
- Set up the repo per `references/graduate.md` step G5; `HANDOFF.md` is committed, not git-ignored
  (the cloud must read it).
- `scripts/verify_quotes.py <repo>` must exit 0; then ONE independent fresh-context reviewer (Opus),
  each finding verified before fixing.
- Before any commit or push, show the user what will be committed and to which repo, and wait for an
  explicit yes. Then commit, push to a private repo, and start the session or hand the user the start line.

## What this is NOT
- **Not permanent memory.** Lasting facts go to memory (W2); the handoff is throwaway.
- **Not a substitute for committing.** If work is worth keeping, commit it; the handoff records state.
- **Not `/compact`.** Compact shrinks this chat in place; this writes a file a different chat reads.
- **Not a retrospective.** No "what went well"; state, rules, asks and the next step only.
