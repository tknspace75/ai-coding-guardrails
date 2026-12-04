# 5.8 Merge discipline

Detail for section 5.8 of `line-by-line-comprehensive-review/SKILL.md`, kept in this file so SKILL.md stays
under 500 lines (Anthropic skill best practices: load detail when the step needs it). SKILL.md says when to read
this.


Never use `git checkout --theirs` or `--ours` blindly. Both options
discard real work without reading it.

For every merge conflict:

1. `git show HEAD:<path>` — read your side
2. `git show MERGE_HEAD:<path>` — read their side
3. Manually edit the conflicted file to combine both intents
4. Run the project's tests / type-check before staging

In worktrees, for example (work happens in a worktree and lands on `master`; adapt the branch
names and the steps to your repo):
- Only edit files under the worktree path (`.claude/worktrees/<name>/`)
- These steps commit and push, so they run only when the user asks for a merge or a task close
  (directly, or through `forge-change`); the automatic audit never commits or pushes.
- Pushing follows the ship rule in `forge-change` (step 10 and the HARD STOP in its Completion
  gate): commit at task close by default; push only after a one-line yes from the user at each
  close; a master push that reaches real users or a live deploy happens only after the user's
  explicit "ship it". Master moves only by fast-forward.
- Where a push to master deploys nothing: after the user's one-line yes at this close,
  fast-forward master to the worktree's commits and push master; the worktree branch itself need
  not be pushed.
- Where a push to master is a production deploy: after the user's one-line yes at this close,
  push ONE branch for the preview (this push can start a CI/preview build), hand the user the
  link, and STOP. Master moves only after the user's explicit "ship it". Never push the same
  commits under several branch names: each branch push can start its own CI/deploy build.
