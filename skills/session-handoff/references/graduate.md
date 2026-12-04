# GRADUATE: move an idea into its own project and hand it to a new (often cloud) session

**Use when** the user turns one or more brainstorm ideas into their own project: "create a new project folder for X",
"graduate this", "set this up like the previous project", "give these ideas a project of their own and open a
cloud session", "move this idea into a new repo". The new session will usually see
ONLY the new repo, so whatever context is not in the repo does not exist for it.

## Why this procedure exists (what goes wrong without it)
- **One folder and a few keywords miss most of the trail.** Ideas move between projects as they grow, so a search of
  the current folder can miss the first mention, an older rejection of the same mechanism, and objections the user
  raised to Claude's advice.
- **Mid-turn messages are invisible to a naive parser.** Messages the user types while Claude is mid-turn are stored
  as `queued_command` attachments, so a parser that reads only user lines never sees them.
- **A goal written from summaries drifts, and labels swap.** A handoff with no goal step can frame the project as
  Claude's own sketch; the user's own term for the idea often names the exact output they want, and a summary loses it.
  Without explicit labels, one of the user's decisions can read as Claude's suggestion and the reverse.
- **The author cannot see their own blind spots**, so an independent check is part of the procedure.

## The ending (the acceptance test)
A fresh session gets the goal and context right with no corrections. Concretely: a
cold session that reads only the new repo plays the goal back without the user having to correct missing or misread
context. The repo keeps three things apart: what the user decided, what Claude suggested, and what is still open. It also
carries every earlier verdict on the idea. Every step below serves that.

## Before you start
- Load `session-handoff` fresh via the Skill tool (this file is part of it).
- Track G1-G10 (a written list is fine). Not done until the completion gate passes.
- Scratch outputs (transcript extracts) go in this chat's scratchpad, never in the new repo: the bulk text is private
  and must never be pushed to GitHub. Quotes go into the repo by hand, chosen.
- This procedure assumes you keep your own notes outside this repo (brainstorm records, research notes, memory
  folders). Use whatever your setup calls them, and say "not available" for any you don't have.

The skill lives at `~/.claude/skills/session-handoff` (`<skill>` below); its scripts are in `<skill>/scripts/`.

**Adding to a project that already exists** (the user later adds ideas to a graduated project, or the folder or repo
already exists): never overwrite. Read the repo first, re-run G2-G4 for the new aliases only, ADD to `GOAL-SOURCES.md`
and the handoff, re-run G7 and G8 on the changed files, then commit and push only after the user's yes (as in G9).
Tell the running session what changed.

## G1 — Name the idea and its trail
Write down: the idea(s) and the numbers the user used for them, every alias (product, competitor and tool names, Claude's
labels, the money terms), the brainstorm record that holds them, and the session ids where they were discussed (from
your brainstorm notes, the record's header, or step G2's per-session hit counts).

## G2 — Sweep the user's own words (all projects)
1. `python -I <skill>/scripts/user_words.py <scratch>/words.md --kw "<alias>" --kw "<alias>" ... --since <date>`
   - Keywords are regexes; include the aliases from G1 and the core mechanism ("subscription", "app", the service's verb).
   - `--since`: well before the idea first appeared (the earliest related record, or a few months back).
   - It covers every project, includes their AskUserQuestion picks and mid-turn (queued) messages, prints local
     time (set `HANDOFF_TZ` to pick a zone), and ends with hits per session.
2. `python -I <skill>/scripts/user_words.py <scratch>/session-dump.md --session <id> [--session <id>] [--from <UTC> --to <UTC>]`
   for the origin sessions and the top-hit sessions. This adds Claude's replies, which you need for two reasons: what
   the user was answering (a "no" to one idea is not a "no" to the whole lane), and research that lives ONLY in the
   conversation (findings that never reached a file).
3. Read every hit to the end; note the last line read. A message from another project about the same mechanism
   counts: a project's real origin can sit there.
4. Not in the local transcripts: conversations in cloud sessions (claude.ai/code) and in other AI tools (for example
   Codex). If the idea was discussed there, ask the user to paste or export that chat.
   Long pasted documents are listed at the end of the keyword output, not printed: open one only if it is about the
   idea.

## G3 — Sweep every other source class (record what you checked)
- Brainstorm records: the dated file(s), any index or list of dropped ideas, `research/`, `HANDOFF.md` and
  `handoff-assets/` in your brainstorm notes (wherever you keep them).
- Any list of options or tools you keep: rows for the idea, its lanes, and every tool the user named.
- Your research notes folder: earlier brainstorms, especially any KILLED / DEAD / SKIP verdict on the
  same idea or its core mechanism. Earlier verdicts are mandatory content; an older "dead" is a verdict given what was
  known then, so the new session must say which objections still hold.
- Memory: grep every project's memory folder (not only the one beside your brainstorm notes), your decisions log and your rules
  files. Settled cross-project decisions (an earlier plan, a data rule) live there.
- Related projects: any project that is a dependency or the same problem (e.g. a tool that would process the new
  project's data, an app that proves the build). Read their status, quote what matters.

## G4 — Write GOAL-SOURCES.md (the new session's primary source)
- **Labels on every bullet:** `QUOTE` = their exact words (typos kept); `RECORD` = a written note of what they said or
  decided (name the file); `CLAUDE` = what Claude proposed. Never put a CLAUDE or RECORD quote inside a QUOTE bullet:
  give it its own bullet. `verify_quotes.py` checks QUOTE bullets against their messages.
- **Sections, in order:** why the project exists (their ask, quoted); earlier verdicts the plan must answer; where it
  really started (earliest origin, any project); everything they said, in order, with the Claude message they answered
  when it changes the meaning; their bigger goals that constrain it (deadlines, budget, competing priorities);
  already decided by them (each with their quote and date); Claude's suggestions (labeled as Claude's, never as theirs);
  their words that need reconfirming (a premise that changed, a scope that is unclear); background that matters;
  Claude's reading of the goal (labeled); open questions, including questions Claude asked that they never answered.
- **Status in their last words**, not a label Claude wrote ("parked" vs their later "let's pick this back up").
- **Keep their scope words at full strength** in the proposed goal: if they said "all formats", "every platform" or
  "end to end", the goal says that too. Narrowing it ("only one platform", "start with X") is a suggestion: label
  it CLAUDE and put it in the agenda, not in the goal. (A goal that quietly drops one of their scope words no longer
  says what the user asked for.)
- **Dates in local time** (the script prints them in `HANDOFF_TZ` or this machine's zone; transcripts store UTC).

## G5 — Set up the repo (match the last graduated project if one exists: open its repo and copy its shape; otherwise use the file list below)
- Folder name: Claude's pick when the user defers; short, plain.
- `CLAUDE.md`: what it is; status; read-first order starting with `GOAL-SOURCES.md`; who the user is; their rules QUOTED;
  cloud vs local; a glossary of every acronym and tool name used in the repo; folder map.
- `GOAL-SOURCES.md`, `HANDOFF.md`, `HISTORY.md` (origin to now), `memory/MEMORY.md` plus fact files, `research/`
  (copies of the records the plan rests on), `history/.gitkeep` (git drops empty folders), `.gitignore` (secrets;
  `HANDOFF.md` is NOT ignored here, the cloud must read it).
- Everything in this folder is pushed to GitHub at G9. The repo is private, but the files still leave this machine:
  do not copy whole rules, voice or memory files from your own setup; quote only the lines the project needs.
- Local memory link (optional, only after the user's yes): point the project's Claude Code memory folder at the
  repo's `memory/` folder with a symlink (a directory junction on Windows). Tell the user first: once linked, every
  memory fact saved in that project later lands in the repo and goes to GitHub with the next push. Without a yes,
  skip the link and keep `memory/` as a plain copy.
- Pointers: add a line about the new project wherever your own notes track projects (for example a projects list or
  the idea's memory note). Do not commit them yet: G9 commits them, by path, under the same yes.
- Local-only sources the cloud cannot open: quote the parts that matter into `GOAL-SOURCES.md` and name the path.
- Scan every copied file for keys, passwords and personal details such as an address or phone number; redact
  (`[REDACTED: ...]`).

## G6 — Write HANDOFF.md (the WRITE template)
Do not commit it yet; G9 commits it. Agenda item 0 is the goal in their words. Keep separate sections for what they
decided, Claude's suggestions, and what to reconfirm. NEXT ACTION: greet the user, play back the goal from
`GOAL-SOURCES.md`, propose one goal statement, ask them to
correct it in their own words, one question, build nothing.

## G7 — Verify mechanically
- `python -I <skill>/scripts/verify_quotes.py <repo>` must exit 0. Each NOT FOUND is a wrong quote, a splice, or a
  quote by someone else sitting in a user bullet: fix the file, not the script.
- Every number in the memory and handoff files: find it in its source file (a quick script that checks each number's
  presence is enough).

## G8 — Independent review (fresh context), then verify its findings
Spawn ONE Agent, `model: "opus"` (route-models T2), read-only, no sub-agents, with the brief below (if it fails or
times out, run it once more, never skip it). Give it the work
product and the raw-source locations, never your reasoning. When it reports, CHECK EACH FINDING against the source
before changing anything: a subagent report is a claim (a fact in the report can look stale until a later note
is read). Fix, re-run G7. If it found any A, B or D finding, run it once more after the fixes (two rounds
max).

**Brief (fill the brackets):**
> You are an independent auditor with a fresh context. READ-ONLY: do not edit, create, commit or push anything, and do
> not spawn sub-agents. The work product: `[repo path]`, a planning repo a cloud session will read alone. The ask, in
> the owner's words: "[the ask]". Compare with `[last graduated repo, or none]`. Raw sources (ground truth): Claude Code
> transcripts under `~/.claude/projects/*/*.jsonl` (the owner's messages are type "user" text,
> AskUserQuestion answers inside tool_result, and type "attachment" with attachment.type "queued_command"; these
> field names match text the Claude Code app inserts and can change between versions); key
> sessions `[ids]`; brainstorm records `[paths]`; the research notes folder `[path]`; memory folders
> `[paths]`. Never open
> `.env`, credential files or any personal-profile file. Report numbered findings with file, line and evidence:
> A missing material (anything the owner said, decided or asked, or any research or earlier verdict, absent from the
> repo); B wrong quotes (not word for word, spliced, wrong date); C wrong facts (numbers, laws, prices vs the sources);
> D mislabeling (a Claude suggestion shown as the owner's decision or the reverse; anything that would steer the goal
> wrong); E setup and cloud-readability gaps (files, git tracking, local paths the cloud cannot open, undefined terms);
> F privacy (address, credentials, third parties' private data). Most important first, then a one-paragraph verdict,
> under 1,200 words.

## G9 — Push to a private GitHub repo
This step creates a private GitHub repo and pushes to it, and commits the G5 pointer lines in their own repos, only
after the user has seen what will be committed and to which repo and said yes (see SKILL.md).
`git init -b main`; `git config gc.auto 0` and `gc.autoDetach false` (so git never starts a background garbage
collection that can hold files open mid-setup); user name/email from a sibling repo; stage by
path; commit. Check first with `gh repo view <owner>/<name>` (never create twice), then
`gh repo create <owner>/<name> --private --source . --remote origin --push`. Confirm `visibility: PRIVATE` and
`git ls-remote origin main`. Then commit the G5 pointer lines in each repo that holds them, by path (no push).

## G10 — Start the planning session
- If the user wants a cloud session in the new repo, `start_session` with `target: "cloud"` and
  `repository: "<owner>/<name>"` works only while this chat is open on the user's screen; otherwise it refuses
  (observed behavior of the Claude Code app; it can change between versions). Try once, and once more only if the user is clearly looking at this chat.
- If refused: put a start line on their clipboard and read it back to confirm, as in SKILL.md W7 (`Set-Clipboard` on
  Windows PowerShell, `pbcopy` on macOS, `wl-copy`/`xclip` on Linux), and print it in a
  `text` block with the path: New session, Cloud, pick the repo, paste. The start line says to read `GOAL-SOURCES.md`
  first, then `HANDOFF.md` and its read-first list, then open agenda item 0.
- A cloud session cannot message back. `SendMessage` to it is one-way; its replies show only in its own chat
  (observed behavior of the Claude Code app; it can change between versions).

## Completion gate (write one evidence line per step)
G1 aliases and session ids listed; G2 both script outputs read to the end (last line named); G3 each source class
checked (what was found or `none, checked <path>`); G4 GOAL-SOURCES has every section, labels, local-time dates; G5
every file in place (and the memory link, if the user said yes), scan clean; G6 HANDOFF written with goal as item 0; G7 verify_quotes exit 0 and numbers
checked; G8 reviewer findings each verified and fixed (rounds noted); G9 the user's yes, repo PRIVATE and pushed,
pointer lines committed; G10 session started
or start line on the clipboard. Any line without evidence: go back and do it.
