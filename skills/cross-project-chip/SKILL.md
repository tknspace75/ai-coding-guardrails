---
name: cross-project-chip
description: >-
  Package a cross-project request as a spawn_task CHIP into a DIFFERENT project's own folder, so
  that project's session investigates and returns a report doc here. Use WHENEVER the user wants
  information / context / an investigation / a playbook from ANOTHER project: "pull X from the
  recipe-app project", "get the PROJECT playbook so we can reuse it here", "have the API /
  research session look at X", "what does the PROJECT project know about X",
  "ask the PROJECT session about X", "check the OTHER project for X", "do the same thing the
  PROJECT session did", or ANY phrasing naming another project as the SOURCE of something needed
  HERE. Reach for THIS first, even when an inline read looks faster (step 1 decides); don't
  quietly open another project's files. Asks for another project's lessons / playbook /
  approach / "what did we learn" are INVESTIGATIONS, never pure file reads. NOT for continuing the
  SAME task in a fresh session (session-handoff), and NOT when the info lives in the CURRENT
  project.
---

# Cross-Project Chip — route a cross-project ask through that project's OWN session

With more than one project on the go, a session often needs context, findings, or an
investigation that belong to a *different* project. By default this skill opens a
`spawn_task` chip that starts a fresh session in the target project's own folder, where it
works with that project's CLAUDE.md, memory and full context, rather than having the current
session reach across and read the other project's files inline. The findings return as ONE
durable report doc that the requesting session reads directly.

Why this works better than reading across projects for anything that needs judgment: a
session in the target project knows its pitfalls, its outdated notes and its live state; the
requesting session stays on task without filling its context with another project's files;
and the report doc arrives word for word instead of being summarized and passed along.

## Before you start
- **Load this file FRESH via the Skill tool** — it changes; a remembered version is stale.
- The run is 5 steps + a read-back half. Do them in order; the completion gate at the end
  checks each.

## Step 1 — Qualify the ask (don't chip blindly)

Five checks, in order (check 5's path math comes from Step 3 — pull it forward):

1. **Is the info actually in ANOTHER project?** If it lives in the current project, no
   chip — just do the work here.
2. **Is this really a continuation?** "Continue/finish this work in a fresh session" is
   `session-handoff`'s job (a HANDOFF.md baton pass within the SAME task). This skill is
   for a *request into* a different project with findings *returned*. Impulse test:
   "continue this over there" → handoff; "learn something from over there" → this skill.
3. **Is it a PURE known-file read?** If the user names the exact file(s) and the ask needs
   zero target-project judgment, investigation, or live-account access, an inline read is
   faster and lossless (Claude already has filesystem access to every project). Don't
   silently chip AND don't silently inline — surface the tradeoff in one line via
   `AskUserQuestion`: **"Chip it (recommended default)"** first, **"Inline read (pure
   file fetch — faster here)"** second. The user decides.
4. **Does the ask involve live ACTIONS in the target project** (send, post, deploy,
   change config, message anyone)? The default chip scope is read + one report write.
   For actions, confirm the exact scope with the user BEFORE building the chip, then state
   that authorization explicitly inside the chip prompt.
5. **Would this DUPLICATE a chip that already exists or already ran?** A cold session
   has no memory of an earlier chip, so it will blind-spawn a second one unless it
   checks. Two checks, no tool required:
   - **Report already delivered?** Once you compute the report path (Step 3), check
     whether that file ALREADY EXISTS — and also scan the `research\` folder listing for
     a same-source-and-topic near-match under a slightly different slug. **Confirm
     existence definitively** (`ls` / Read the exact path, or list the `research\`
     folder) — don't gate on a single fuzzy `Glob` hit, which can false-positive and
     make you wrongly SKIP a needed chip. If a real report hits, a prior chip likely
     already answered this — Read it and use it. Only if it's clearly stale/partial,
     tell the user and ask before re-spawning. Never blind-spawn over a delivered report.
   - **Chip already in flight?** If you spawned a chip for this same ask earlier THIS
     session, or the user says one's already running, don't spawn a duplicate — point at
     the existing one. (There's no tool to enumerate pending chips, so this leans on
     session awareness; the report-path check above catches it deterministically once
     that chip lands.)

**Ambiguous project name** ("the recipe project" — recipe-app or recipe-site?):
ask which one, listing the real candidates by name. Never guess-and-spawn: a guessed
name sends the work to the wrong project.

## Step 2 — Resolve the target folder

- Map the spoken name to its real path under `<projects-root>` (the folder that holds all
  your projects) using your auto-loaded project map (your own; not in this repo — the live
  source, don't trust memory). Paths in this skill and its examples are Windows-style
  (`\` separators); use your platform's equivalent.
  Watch the known traps: a spoken name that differs from its folder (an app called by its
  short name living in `notes-app`, a site living in `bike-shop-site`), and two sibling
  projects with similar names.
- **Verify the folder exists** (quick `ls`/Glob) before spawning — a chip pointed at a
  wrong path opens a useless session. If the name maps to NO real folder, don't spawn —
  tell the user the name didn't resolve and ask which project they mean (same as the
  ambiguous-name case).
- The chip's `cwd` is the target project's REAL root. Never point `cwd` at any
  `.claude\worktrees\` path.

## Step 3 — Compute the report path (the sharp edge — get this exactly right)

Chip sessions run in a **disposable git worktree** (`<project>\.claude\worktrees\<name>`)
that can be auto-removed on cleanup. A report written inside the spawned session's own
cwd can VANISH with it. So the REQUESTING session computes an absolute, stable path and
writes it into the chip — path choice is never left to the spawned session.

1. **Requesting project's REAL root:** take the current session's cwd.
   - If it contains `\.claude\worktrees\` → real root = everything before `\.claude\`
     (this session may itself be running in a worktree — that's exactly the trap).
   - Else if cwd is a subfolder of a project → use the git root / the project folder
     directly under `<projects-root>`.
   - Else → the cwd itself.
2. **Report path** = `<real-root>\research\<topic-slug>.md` — lowercase-hyphen slug
   naming source + topic, e.g. `notes-app-release-checklist.md`. Keep the slug
   predictable: `<source>-<topic>`, matching the worked-example pattern, so a later
   cold session computes the SAME name and the dedup check (Step 1 check 5) actually
   lands. When dedup-checking, don't rely on an exact filename match alone — glance at
   the whole `research\` folder listing for a same-source-and-topic near-match (a prior
   session may have used a slightly different slug), and treat that as an existing
   report too.

## Step 4 — Build the chip prompt (comprehensive and self-contained)

**Read `references/chip-template.md` now** and fill every section. The spawned session
has ZERO access to this conversation — the chip prompt is its entire world. It must
carry: who's asking and why, exactly what's needed, where to look, the exact report path
(with the do-not-relocate warning), scope limits, and the print-the-path final-message
instruction.

- **title**: ≤60 chars, imperative — `Report <topic> for <requesting project>`.
- **tldr**: 1–2 plain sentences, what + why. No file paths (per the tool's own contract).

## Step 5 — Spawn it + tell the user

- **Final dedup gate before spawning:** re-confirm the report path (Step 3) doesn't
  already exist and you haven't already spawned this same chip this session (Step 1
  check 5). Blind-spawning a duplicate is what this gate prevents.
- `spawn_task { title, tldr, prompt, cwd: <target real root> }`.
- `spawn_task` / `dismiss_task` exist only in some Claude surfaces. If `spawn_task` is not
  available, say so plainly and offer the written-prompt fallback (as in the Codex route
  below). Never claim a chip was spawned when it wasn't.
- Replacing a stale chip for the same ask? Spawn the new one FIRST, then `dismiss_task`
  the old id (so the user never sees zero chips for a live ask).
- Tell the user, compactly: the chip name, one line on what it will do, **the exact report
  path to expect**, plus two operational notes:
  (a) the spawned session's report write lands *outside its own folder* — it may raise
  ONE permission prompt; that's expected, approve it;
  (b) if the ask is judgment-heavy, suggest the model to set when they open the chip
  (one line, e.g. "worth the strongest model for this one" — default is fine for routine reads).

## The read-back half (when the chip has run)

- When the user returns or says it's done — a completion notification may or may not reach
  this session; **the deterministic path is the contract, not the notification** — Read
  the report path and continue the original work from it.
- Report missing at the path? Say so plainly and check with the user (chip not run yet, or
  the spawned session hit a wall). Don't silently re-spawn.
- Chip vanished before it was clicked (app restart — chip ids don't persist across
  restarts)? Nothing was lost: just re-run this skill and re-spawn.
- Even a brand-new session of the requesting project can recover the report with zero
  transcript: it lives at `<real-root>\research\<slug>.md` and its header says who asked
  for it and why (the template mandates that header).

## Why a durable report doc (and not copy-paste)

- Full-fidelity findings survive verbatim; the requesting Claude reads the file directly
  — zero copy-paste labor for the user, no summarize-and-relay loss.
- It survives restarts: the file + its self-describing header stand alone even if both
  sessions are gone.
- **Copy-paste fallback** (rare): a tiny single-fact answer (one number, one setting)
  where a doc is overkill — then the chip says the final message IS the deliverable and
  skips the file. Default remains the doc.

## Completion gate — not done until every line holds

1. Loaded fresh via the Skill tool this run.
2. Ask qualified: target ≠ current project; not a handoff; pure-read tradeoff surfaced
   if applicable; action scope confirmed if applicable; dedup checked (report path
   doesn't already exist; no duplicate chip already spawned this session).
3. Target folder verified to exist; chip `cwd` = real root, not a worktree path.
4. Report path: absolute, under the REQUESTING project's real root (worktree suffix
   stripped), in `research\`.
5. Chip prompt contains every template section — incl. the do-not-relocate line and the
   print-path final message.
6. The user told: chip up, exact report path, permission-prompt heads-up.

If any line fails, fix it before declaring done.

## Codex route

The default in Codex is the written-prompt fallback. Optional: if your Codex setup has a
tool that starts a new task in another project (the name varies by setup), use it only
when the user explicitly asks to start a new task. Otherwise, and always for a subtask of
the current request, use the fallback: write the self-contained prompt to `<target project>\research\`
and keep the computed report path under the requesting project's `research\` folder.
Read the prompt back to check it, and remove it once the target session has picked it up. Do not create a user-owned
thread just to simulate Claude's `spawn_task` chip.
