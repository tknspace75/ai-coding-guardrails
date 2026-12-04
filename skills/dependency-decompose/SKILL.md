---
name: dependency-decompose
description: >
  Break a multi-part project (launch, rollout, migration, campaign) into independent tasks with
  explicit dependency mapping: what each task depends on, what it blocks, and what can run in
  parallel. Surfaces non-obvious dependency chains BEFORE they cause a mid-project delay, and
  doubles as a status-reporting tool. Universal, works across all projects. Use whenever the user
  hands over the full scope of a multi-workstream project and wants it broken into a
  task/dependency map: a product launch, a regional/market rollout, a multi-phase
  build, a hiring pipeline, an office/system migration, or any project where multiple workstreams
  or people need to coordinate without stepping on each other. Trigger phrases: "decompose this
  project", "break this down into tasks", "what's the critical path", "what can run in parallel",
  "map the dependencies". Not for building ONE thing carefully (forge-change, work-backwards).
---

# Dependency Decompose

You've been given the full scope of something with multiple moving parts.
Before anyone starts working, map the dependency graph — not just a task
list.

## Why a flat task list isn't enough

Urgency and importance aren't the same thing. Without dependency mapping,
work starts on whatever feels most pressing, and the task that should have
started on day one — because everything else is downstream of it — doesn't
get touched until day five, by which point it's already the bottleneck. The
value of this skill is surfacing THAT chain before it costs real time, not
just producing a checklist.

## How to run it

Given the full scope of the project, for EVERY independent task identify:

1. **What it depends on** — what has to be true/done before this can start.
2. **What it blocks** — what can't start until this is done.
3. **Can it run in parallel** — with what, specifically (name the other
   workstream, don't just say "yes").

Then explicitly surface:

- **The critical path** — the longest chain of dependencies, since that
  determines the real minimum timeline regardless of how many people you
  throw at the rest.
- **Non-obvious dependencies** — the ones a task list alone would hide.
  Look specifically for: external/third-party turnaround times (legal
  review, compliance, a vendor's SLA, a platform's approval process) that
  don't feel urgent today but gate something later; a task that looks small
  but sits at the start of a long chain; anything currently scheduled late
  that actually needs to start immediately because of what depends on it.
- **What can genuinely run in parallel** — pair up workstreams that don't
  share a dependency, so they're not accidentally sequenced by default.

## Output format

A dependency-ordered breakdown (not just a flat list), each task tagged with
its blockers and what it blocks, the critical path called out explicitly,
and any surfaced non-obvious dependency flagged with WHY it matters (what
slips if it's missed). If tracking the work in this session, create one
`TaskCreate` entry per task so status stays visible — mirrors how
`forge-change`/`forge-skill` already track phased work.

## Use as a status tool, not just a planning one

Once tasks are running, this same breakdown answers "what's the status" with
specifics — which tasks are done, in progress, or blocked, and why —
instead of a vague "on track." Re-run or update the breakdown when scope
changes rather than letting it go stale.

## When to fire

- The user hands over the full scope of a multi-part project and wants it
  broken down (launch, rollout, migration, multi-phase build spanning
  multiple workstreams).
- Proactively, when a project they describe has 3+ independent workstreams
  and no dependency structure has been named yet.

**Don't fire** on a single-track task with an obvious linear order (that's
just a plan, not a dependency graph), or on code-level work already covered
by `forge-change`'s own planning step.
