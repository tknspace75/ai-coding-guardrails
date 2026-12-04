---
name: wrap-up
description: Wrap up a session. Update docs and memory for this session's work, then, when the user triggers it, commit and push only this session's changes. The user's wrap-up request is the go-ahead for the push: where a push deploys nothing it commits and pushes to master (or main) with no further prompt; where a push to master is a live production deploy, or it is unsure, it pushes a branch instead (or asks) and waits for the user's explicit go. Triggered by a request to wrap up, wrap this up, or commit and push this session (for example from a custom button or slash command that sends this text). Hard rule: private work (a folder marked private, see step 0) is never committed or pushed.
---

# Wrap up this session

The request (for example a custom button or slash command that sends this text): update docs and memory for this session's work, then commit and push only this session's changes safely. "Safely" includes the production-deploy stop in step 2.

"Everything from the session" means THIS session's own work. Other Claude or Codex sessions may be editing the same repos right now: leave their uncommitted work alone, even when it is mixed into the same repo, and commit and push only ours. Each session commits and pushes its own work when it finishes.

## 0. Private work never reaches Git (HARD RULE, decide this before anything else)

Some work must stay out of version control, for example a folder of personal notes or credentials. A folder is private when CLAUDE.md lists it as private or it holds a `.private` marker file. If this session worked there:
- Update only that folder's own files (its docs and notes). Back up a file before changing it.
- Step 2 does NOT run for that work. No `git init`, add, commit or push of any kind.
- General lessons may also go to the shared memory, but only after the user says yes to the exact lines, and never anything sensitive.
- Report: the private files updated, any backup made, any lessons saved with the user's OK, and a note that nothing went to Git. End with a one-line next step.

If the same session also changed a normal repo (a skill, a shared rule), that repo gets the normal steps below, and its changes must hold no private details.

## 1. Catch up (before any commit)
- Update the docs and memory this session's work affects: the project's status block or CLAUDE.md, memory files plus their index line, a decisions entry if one was made. Re-read what you changed, do not trust your summary.

## 2. Commit and push, safely
For every repo this session touched:
1. `git status`, then stage ONLY the files this session changed, by path. Never `git add -A` or `git add .`.
2. Never stash, reset, revert, checkout over, or commit another session's edits. Their uncommitted work stays untouched. Do not ask whether to commit everything: the answer is always only ours.
3. A file that mixes our lines with another session's (for example an append-only log several sessions write to): work out which lines are ours yourself. Commit only our own lines by building the index copy yourself (the committed version plus only our added lines, via `git hash-object -w` and `git update-index --cacheinfo`, or `git apply --cached` with a patch of only our hunks). Leave the working file untouched. Before pushing, show the user the staged diff of each such file (`git diff --cached -- <file>`) and push only after they OK it. If our lines cannot be told apart from theirs, leave the file uncommitted and say so.
4. Push when the repo has a remote (no remote: commit locally). Where the push goes follows the ship rule in `forge-change` (its HARD STOP: never ship to real users on your own). The user's wrap-up request counts as that skill's one-line yes/no confirm before a close-time push, so no second prompt is needed for the NO case below; it never counts as a "ship it". The test, for every repo: would a push to master (or main) reach real users or trigger a live deploy?
   - NO (source-only code, skills, notes; a push deploys nothing): push to master (or main).
   - YES (a live production app or site that deploys on push): do NOT push master. By default, commit this session's work on a branch and push the branch, but if a branch push on this host itself creates a preview deploy (some hosts do, and it may be publicly reachable), or you cannot tell, ask before pushing the branch. Then hand the user the preview link if the host makes one (otherwise the branch name), and wait for an explicit "ship it" before master moves. A heads-up is not a yes.
   - UNSURE: treat it as YES and ask.
5. A push rejected because the remote moved: stop and tell the user. Never rebase or stash over other sessions' work.

## 3. Report
Per repo: commit hash, pushed to master / pushed to a branch waiting for "ship it" / local-only, and anything left uncommitted on purpose (name the mixed files). End with a one-line next step.
