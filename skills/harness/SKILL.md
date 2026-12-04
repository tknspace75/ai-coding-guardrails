---
name: harness
description: "A map of every tool, skill, plugin, connection and program Claude can use on this PC, by job, with status, cost and limits, plus project kits, a paid-tools view and a gaps view. Use WHENEVER the user asks what tools we have, can we do X, do we have something that, what's paid or what does it cost, what can't we do yet or what gaps we have, what tools a new project would use, PLAN or BUILD OUT a new project phase by phase (a mobile app, a recipe app: Mode D), load your tool index or harness, refresh the tool map, AND on your own when a task needs a tool and the right one is NOT obvious: several tools could fit (e.g. which video tool), a new kind of job, an image / AI generation / scraping need, something may be parked or paid, or a project is being brainstormed or started. A task one skill plainly covers goes straight to that skill. If nothing fits: fresh free search, then fold-in / build / reverse-engineer / paid options to pick. Not for pure chat."
---

# Harness: know every power at hand, find the right one fast

Purpose: know what we can do, pick the best tool for the job in one look, say plainly what this PC cannot do free, and never
answer "can't" when a fresh search, a fold-in, a build or a paid option exists. The
map also serves FUTURE projects, not only today's: it is the toolbox the user starts any new
project from.

The map: `<notes>/TOOL_MAP.md`, where `<notes>` is your own notes folder (default
`~/notes`; the map is your own file, not in this repo; budget 40 KB). Set `HARNESS_MAP`,
`HARNESS_API_REF` and `HARNESS_TOOL_REVIEWS` (the tool-review log `index_archive.py` reads) to
point the scripts at your own files. It is an INDEX: one short line per tool, pointing to the detail's single home. Longer
per-tool detail lives in `tool_notes.md` (same folder). **Never read
the whole map for a lookup.** The cheapest read is the script: `python
~/.claude/skills/harness/scripts/inventory.py --section <N|A|B|C|legend>` prints exactly one
job section, one view or the header legend (with its line numbers). Reading less is the point: each extra
KB is paid on every lookup.
**Detail-home codes used in map lines:** SK = the tool's own SKILL.md (in ~/.claude/skills or its
plugin); TD = `tool_notes.md` in `<notes>`; TR = the tool's row in TOOL_REVIEWS.md, also in
`<notes>` (your own files, not in this repo; any codes you add: `--section legend`).
**TOOL_REVIEWS** (your own log of reviewed tools) can be large: never load it whole; search it with Bash
`grep -n -i "<name>" TOOL_REVIEWS*.md | cut -c1-700` (the glob also covers `TOOL_REVIEWS-ARCHIVE.md`, where
old plain SKIP / KILLED / SUPERSEDED rows live), then read the one row you need in slices.
**Max 3 tools per job** across ADOPTED + PARKED + OPEN: when a better one arrives, archive
the weakest with `scripts/index_archive.py --apply --supersede "<item text>" --by "<new>"` and drop its map line.

## Before you start
- Load this file fresh via the Skill tool. Track the steps of the mode you run; the Completion gate
  decides "done".

## What is in the map
Views at the top (no keys; they summarize the sections):
- **View A: Project kits** — a few project types (e.g. web app, content site): how we REACH
  buyers first, what we deliver with, the main gap, and which project folders use each kit.
- **View B: Paid and metered** — every tool that costs money, its price with the date it was read, and
  when it is allowed (paid project, or the user asks).
- **View C: Gaps and honest limits** — one list of what we cannot do today, with the parked answer and its
  trigger. A periodic tool scan (your own scheduled job; not in this repo) reads only this view.

Job sections are numbered and grouped into parts; a number never changes once set,
because other files cite a section by its number. For example: Media (1 Audio, 2 Diagrams) |
Data (3 Spreadsheets). Appendices such as a hooks section and a SKIP list close the map.

Status words: ON (usable now) | OFF (installed, off to save tokens) | LOCAL (program on disk, 0 tokens)
| PARKED (reviewed, ready when a job needs it) | PAID (costs money: paid projects or the user's ask) | SKIP
(reviewed, not worth it). Counts and every PAID / PARKED item: `python
~/.claude/skills/harness/scripts/inventory.py --status` (map only, a second or two).

## Mode A: lookup ("what tools do we have for X", "can we do X", or a task that needs a tool)
1. Pick where to read, smallest first:
   - "what's paid / what does it cost" -> view B (the full cost list). `inventory.py --status` adds the
     count of keys marked PAID or PARKED; it does NOT list metered tools in use or parked tools' prices.
   - "what can't we do / what gaps do we have" -> view C.
   - "tools for a new project", or a project brainstorm -> view A: the gate line and the kit
     are usually enough for a first answer (plus live checks). Open a section the kit names only for a
     tool you will actually recommend, or when the user asks for detail: the full kit is about half the map.
   - "can we do X" or a specific job -> the 1-3 job sections that fit it. Open view C only if the section
     line says it is not built, parked or limited.
   - Read section by section with `--section N`; sections are not in number order in the file, so never
     merge ranges by line number.
2. **Live check before you claim it** (live-check gate): one cheap command that the tool is really
   there and in the stated state: a skill folder exists, `claude plugin list` shows it on, the program
   folder exists, the command is on PATH; a connector counts as live only if its tools are in THIS
   session's tool list (deferred tool names count; servers may show under ID names, so match them by
   their tool names; a "needs authorization" notice means it is not usable). A plugin's on/off state comes
   from `claude plugin list`, not from this session's skill list (that list can lag a change). If the check disagrees
   with the map, say so and use the live answer. Views summarize; a view line can lag its section, so
   check the section line (or the live tool) before relying on a view for a decision.
   Also look for existing output folders in the project before making new work: reuse beats
   rebuilding.
3. Answer in a few lines: the best fit and WHEN to pick it, how to call it, its cost (tokens / $), its
   limits; one line on the runner-up. Proactive use (the user did not ask): one line only, e.g. "For this
   we have an image skill (free, a few seconds per image); a design tool for a polished version." Need more than
   the short line? Open its detail home (SK, TD, TR) for that one tool only.
   When to look on your own: only when the right tool is NOT obvious. If one skill
   plainly covers the task, go straight to it (a fresh-session test showed that is what happens anyway,
   and reading the map there wastes tokens).
   A project-kit answer is longer by nature: group it as gate / reach / build / gaps, one line per group
   where possible, and name the 3-5 tools that matter most rather than all of them.
4. A PARKED tool fits (this is still Mode A, not the gap ladder): say what it would take (install safely:
   official source, pinned version, malware scan, results to the user first), whether
   it fits this PC, and its trigger. Whether a trigger has fired is not in the map: check its TR row, and
   if still unknown, ask the user. Stop for their go. Never install on your own.
5. Paid tools: give the best FREE option first. If a paid tool would make the result
   clearly better, or is the only fit, also name it with its price and date (view B) and what it adds, on
   ANY project, paid or not, and ask. Use it only on the user's yes; Claude never pays (hard rule). On a
   project with its own budget the paid path is the normal default, still with the user's yes before any spend.

## Being proactive in project sessions
Give each active project's CLAUDE.md a closing "Tools (harness map)" block naming its project kit. Projects
point out a better tool or gap on their own, without noise:
- **When:** at a natural moment only: starting a feature or a plan, a review, or a task that runs into a
  known gap. Not every message, and never mid-way through an answer about something else.
- **How much:** at most ONE line per moment: one tool we already have that fits better than the obvious
  route, or one gap from the project's kit (view A) or view C, with its parked or paid fix. The tool you
  pick to do the task itself does not count; the ONE is the extra suggestion. Read it with
  `--section A` or the one section involved, not the whole map.
- **Never repeat** a suggestion the user ignored or declined (treat no reply as a no).
  Sessions do not share memory, so when they decline one, add a single line to `harness-declined.md`
  in that project's memory folder (`~/.claude/projects/<project>/memory/`; create it with a one-line
  header if missing) as `declined <date>: <tool or gap>`, and read that file before suggesting;
  otherwise every new session would pitch the same thing again.
- **Main session only:** a dispatched agent or a scheduled routine never adds suggestions to its output;
  the main session decides what reaches the user.
- The suggestion is a suggestion: a PARKED or PAID item still needs the user's go (steps 4 and 5).

## Mode B: gap ladder (nothing in the map fits; a Mode A lookup that finds no fit continues here)
1. Read view C (is it a known gap with a parked answer?), then Grep `TOOL_REVIEWS.md` for the job's
   keywords: was something reviewed before? Use its verdict; never re-raise a SKIP, SHELVED or KILLED
   row without a new fact.
2. One fresh free web search (WebSearch, "standard"; load it with ToolSearch if it is deferred) for a
   current tool, repo or service that does it.
3. Lay out the options with effort and cost, best first: fold in parts of an open-source tool / build
   our own / reverse engineer it with a reverse-engineering tool (only where the tool's licence and terms
   allow it) / paid tool (paid projects only). Feature-by-feature
   gap check against anything we already have (never call a need "covered" without it), ending in one
   of three verdicts: **REPLACE** (theirs does everything ours does, our
   own rules included, and more: install theirs the standard safe way, retire ours),
   **REPLACE + THIN LAYER** (theirs wins but lacks our own rules, e.g. safety gates, style rules,
   Windows fixes: install theirs + keep a small file with just our rules), or **FOLD IN**
   (theirs lacks key things: take its good parts into ours). Weigh its tokens per session, license,
   maintenance and a pinned version (updates must not change it silently).
4. Stop for the user's pick. Logging: every
   option you actually gap-checked feature by feature (you read its own page or README against the
   need; a search snippet alone is not a check) gets its TOOL_REVIEWS row in the same turn,
   verdict OPEN until the user picks; update the row (and the map, see the update rule) when they pick or
   reject it. Tools only NAMED by the search, never checked, get no row. In a read-only test or when
   the user said not to edit, never write: say what you would log.

## Mode C: refresh ("refresh the tool map", or after installing / switching anything)
1. Run `python ~/.claude/skills/harness/scripts/inventory.py` (writes nothing, about 30 s; it
   never opens settings, env or config files and prints names only; note that it runs `claude mcp list`,
   which starts or contacts each configured MCP server for a health check). Any Python can run it: it reads
   plugins through `claude plugin list --json` and checks `[py:]` packages with the Python named in
   `HARNESS_SYSTEM_PY` (default: the one running it; it prints which one). It audits Claude Code's setup; another assistant (Codex) checks its own tools separately.
   Besides installs and statuses it flags: a map over 40,000 bytes, any line over 450 characters, a
   `tool` key that is not PARKED / PAID / SKIP, and a program folder in your programs folder (set
   `HARNESS_AI_TOOLS`, e.g. `C:\code\tools`; skipped when unset) with no `[path:]` key.
   Windows layout assumed for the Claude Desktop and claude.ai skill folders (under AppData/Roaming); on
   other OSes expect a SOURCE PROBLEM for those two sources.
2. Exit 0 = no drift. Exit 1 = drift listed: fix each line in TOOL_MAP.md (add the item under its job
   with its key, fix its status, shorten the line by moving detail to its home). Exit 2 = a source could
   not be read: report it, never call that "no drift".
3. claude.ai connectors (`[connector:...]`) cannot be listed by a command: compare them with the
   connector tools this session actually has, and fix by hand.
4. Re-run until exit 0.
5. The script cannot see tools that live inside PROJECT folders (scripts, Edge Functions, local MCP
   servers) or desktop programs outside that programs folder and your source folder (`HARNESS_SRC`, default `~/src`). In a gap review, also sweep each
   active project's `scripts/` and function folders for reusable tools and key them with `[path:]` (working
   toolkits inside projects are invisible to the script otherwise), and check for local AI programs
   (for example Ollama) installed elsewhere.

## Mode D: plan a new project ("let's build out a mobile app", "plan a recipe-sharing app")
Order: discuss every angle, research, capture it in a living doc, THEN plan.
Mode D is the planning half, built on what we already own, so the plan is real and a product can reach
market quality instead of an average one.
1. **Gate.** If the project has not passed a viability check (can it reach its users, will the numbers
   work), run your own viability review first (not in this repo). If the user already passed it, cite where. A project that
   fails the gate gets no build plan; if the user asks for the plan anyway, give a short outline marked
   PROVISIONAL (gate not passed) and say which gate answer is missing.
   **Same project, existing doc?** Grep your notes folder and TOOL_REVIEWS for the
   project's words first. If a live plan or brainstorm already covers it,
   extend that doc and say so, instead of starting a parallel one.
2. **Kit.** Read view A. Pick the matching kit, or say "new kit needed" and sketch it (reach, deliver, gaps).
3. **Have-list.** For each thing the project must do (reach buyers, deliver, get paid, run, report), name the
   tool we already have, with its status (ON / OFF needs enabling / LOCAL / PARKED). Read only the
   sections the kit names, with `--section N`.
4. **Gaps.** List what is missing for a sellable, top-tier result. For each: the free fix (build our own,
   fold in an open-source tool, gap ladder) and the paid fix with its price (view B), and what quality each
   reaches. Unknown gaps go through Mode B. Mark every paid item "needs the user's yes".
5. **Phased plan.** Phase 0 setup (folder, accounts the project's owner holds, tracking), phase 1 reach +
   the smallest product that is already sellable, phase 2 delivery quality and the first paid customer,
   phase 3 scale and automation. Each phase: goal, tools, gaps to close, done-test, rough cost (free / paid
   with the user's yes). Distribution comes first in every phase.
6. **Write it down.** The living doc goes in `<notes>` as
   `<project>-plan.md`. When the user says "we're building this", graduate it: its own folder with
   a CLAUDE.md ending in the "Tools (harness map)" block, and a view A line (new kit or an added project).
7. **Stop for the user.** Present the plan one decision at a time; building starts only on their go.

## The update rule (every mode, every session)
**Before changing what an existing line CLAIMS a tool can or cannot do**, read that tool's TOOL_REVIEWS
row and look at how it was really used (past outputs, project memory). A tool's own description is not
proof: a line rewritten from the description alone can say "local files only" while the tool's
row and past outputs show it also reads remote URLs.
Whenever a tool is reviewed, installed, switched on or off, parked, priced or dropped: update its
TOOL_MAP.md line in the SAME turn as its TOOL_REVIEWS row, AND any view line that names it (view A kit,
view B price, view C gap). The views carry no keys, so the drift check cannot catch a stale view: you
are the check. A review whose verdict is SKIP for a tool we never had needs only a SKIP-list name at
most. (A reminder hook fires when TOOL_REVIEWS.md is edited and the map is not.)
**Line format:** `- need -> tool [type:name] STATUS | cost | main limit | detail`. Keep it short: the
history, IDs, incident notes and long how-tos go to the detail home (the tool's SKILL.md,
tool_notes.md, the service list `HARNESS_API_REF` points to, TOOL_REVIEWS, or a project doc), never into the map. The
map stays an index so every lookup stays cheap.
Edit one line with the Edit tool; never rewrite the whole file (other sessions may be editing it).
Every installed item needs a key, or the inventory reports it as drift: `[skill:]` `[claudeai:]`
`[desktop:]` (Claude Desktop plugin skills) `[command:]` (slash commands) `[plugin:]` `[mcp:]` `[dir:]`
(source folder) `[cli:]` (on PATH) `[py:]` (importable package) `[path:]` (a program elsewhere) `[hook:]`
(`core/<name>`, `codex/<name>` for those folders) `[api:]` (the Service table in the file `HARNESS_API_REF`
points to; your own service-access list, not in this repo)
`[connector:]` (hand-checked). A reviewed tool that is NOT installed but worth keeping in view (PARKED,
PAID or SKIP) gets a `tool` key, written with brackets like the others, so `--status` can count it.
Key rules: ONE line per key (mention it elsewhere without brackets, e.g. "defuddle (section 4)"); put
the item's status word right after its key (the script reads the first status word after each key); an
MCP that is not connected on purpose has "needs sign-in" after its key and before the next key, e.g.
`[mcp:acme] ON (needs sign-in until a project needs it)`. Put an item under its MAIN job (read the
item first if its job is unknown); other sections name it without brackets. A new project type or a new
project folder (every built idea gets its own folder and CLAUDE.md): add or update
its view A kit line AND end the project's CLAUDE.md with the 3-line block `## Tools (harness map)` naming
its kit and sections (copy the wording from any active project's CLAUDE.md). Never copy map
content into a project file: it is a pointer, so the map stays the one home.
Limits: the script never opens the settings file, so hook WIRING is not checked: when a hook's ON/OFF
matters, count it by hand (`grep -c "<name>" ~/.claude/settings.json`, a count only, never read the
file). A count above 0 means "named in settings", not "proven firing" (a comment would count too).
Connectors are compared by hand. After editing `inventory.py`, run `python tests/run_tests.py`
(offline, all must pass; see `test-cases.md`) and then the real run.

## Completion gate
(Mode D adds: gate passed or run, kit named, have-list, gaps with free + paid fixes, phased plan with
done-tests, living doc path, stopped for the user.)
Done only when: (1) loaded fresh; (2) only the needed view or sections were read (never the whole map,
the whole detail file or the whole TOOL_REVIEWS); (3) any tool you named passed a live check; (4) the
answer named the tool, how to call it, its cost and its limits, or (gap) the options for the user to pick;
(5) if anything changed, the map line, any view line naming it and the TOOL_REVIEWS row were updated and
`inventory.py` exits 0.

## Files
- `scripts/inventory.py`: the drift check and `--status` (see Mode C). `tests/run_tests.py`: its offline
  regression tests. `test-cases.md`: every fixture, including the behavior ones for a cold agent.
- `scripts/index_archive.py`: moves index rows (14+ days old) whose status is a plain SKIP /
  KILLED / SUPERSEDED or a `(qualifier): SKIP`, or one superseded
  row to `TOOL_REVIEWS-ARCHIVE.md`; dry run unless `--apply`. A periodic scheduled scan (your own;
  not in this repo) can run it.
