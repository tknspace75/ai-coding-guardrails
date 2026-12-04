---
name: route-models
description: >-
  A default model+effort ROUTING POLICY (adjust the tiers to your plan) for all
  background/dispatched work — load this
  BEFORE dispatching ANY subagent (Agent tool) or Workflow so every agent runs on the
  cheapest model that can genuinely do its job, automatically, without the user thinking
  about it. Applies to: Agent tool calls, Workflow agent() calls, any multi-agent
  fan-out. Core law: EVERY dispatch sets `model` EXPLICITLY (with no
  CLAUDE_CODE_SUBAGENT_MODEL pin, an omitted model
  inherits the MAIN session model, which is a cost bug if the user is on Fable/Opus).
  Includes the tier table (Sonnet=grunt, Opus=judgment AND critical-at-xhigh,
  Fable=escalation only), effort tiers for Workflow agents, and the
  fail-twice-escalate-one-tier ladder. NOT for the main session's own model — that is
  manual-only via /model (judge it yourself, recommend in ONE line, then WAIT).
---

# route-models — the right model for every dispatched task, automatically

The goal: the user never has to think about model choice.
The main session model is the user's call (harness limitation: only `/model` changes it).
No hook or setting suggests a model change, so judge it yourself: recommend a bump in ONE line when a prompt
genuinely warrants it, then STOP and WAIT for the user to run `/model`.
Everything DISPATCHED is Claude's call, governed by this policy.

**Sources.** The Agent tool's `model` choice and the `CLAUDE_CODE_SUBAGENT_MODEL` variable are
Claude Code features: see the subagents and settings docs
(code.claude.com/docs/en/sub-agents, code.claude.com/docs/en/settings). The Workflow
`agent()` / `parallel()` / `pipeline()` calls are part of the harness, not this repo; check
your harness's docs. **If you don't have Workflows, skip every Workflow part below** (the
Agent-tool rules still apply).

## The one law: EVERY dispatch names its model explicitly

Do not set a global `CLAUDE_CODE_SUBAGENT_MODEL` pin in settings.json: it silently
overrides ALL per-agent model requests (observed in test probes on one Claude Code
version, where agents ran on the pinned model whatever the override said; recheck on
yours). Without the pin:

- `model` set explicitly → honored.
- `model` omitted → the agent INHERITS the main session model. If the user is on the most
  expensive model (for example Fable), your "quick exploration agent" just ran on it. **Omitting
  `model` is a bug unless you deliberately want main-model inheritance.**

This applies to BOTH the Agent tool (`model` param) and Workflow `agent()` calls
(`opts.model`). Workflow agents ALSO take `opts.effort` — set it per the table below.
(The Agent tool has no effort param; model choice is the only lever there.)

## The tier table

The model names below are the current family's aliases; update them when the family changes.

| Tier | Model | Effort (Workflow) | What belongs here |
|---|---|---|---|
| T0 — grunt | `sonnet` | `low`–`medium` | File/web reading, searching, scraping, summarizing, data extraction, mechanical edits, list-building, format conversion, probe/test agents |
| T1 — standard | `sonnet` | `high` | Research with judgment (market evidence, competitor analysis), structured multi-step work, standard implementation, report writing |
| T2 — judgment | `opus` | `high` | Code review of nontrivial diffs, design/synthesis from many inputs, adversarial verification of important findings, judge panels, planning documents |
| T3 — critical | `opus` | `xhigh` | Architecture decisions, money/safety-critical code (payments, billing, auth), the hardest debugging, final synthesis where a wrong answer is expensive |
| T4 — escalation | `fable` | `xhigh` | ONLY after a T3 `opus` agent failed twice, or when the user names Fable. One or two agents, never a fan-out |

**T3 = `opus` is a working choice, not a measured one.** If Opus at xhigh underperforms on
critical work, revert T3 to `fable` and drop T4.

Defaults when unsure: research/collection → T0-T1. Verification of findings that
matter → T2. **T3 is deliberate and rare** — one or two agents in a workflow at most,
never a fan-out tier (cost discipline: an oversized fan-out is costly on any model; a
Fable fan-out is the worst version of that mistake).

## The escalation ladder

If a dispatched agent FAILS its task twice (wrong answer, incomplete, schema-invalid):
1. Re-dispatch ONE tier up, attaching the failure output ("a cheaper agent produced
   this — identify what it missed and do it right").
2. Never escalate more than one tier per failure round; never escalate a fan-out
   wholesale (escalate only the failed items).
3. If T3 fails twice, go to T4 (`fable`) once; if T4 fails, the task comes back to the MAIN session — that's the user's signal that
   the ask itself needs reshaping, not more compute.

## The verifier pattern (optional, for critical outputs)

For outputs that feed real decisions (money, launches, deletions): one T0 Sonnet
verifier checks the work-product against the task intent ("does this actually answer
what was asked? name any gap") before results are accepted. Cheap insurance;
independent eyes. Don't attach verifiers to routine work.

**The verifier MUST run in a fresh, independent context — never the same
conversation/agent that produced the work it's checking.** A verifier that inherits
the worker's chat isn't checking anything, it's agreeing with itself in a different
font. This is the same failure as trusting a subagent's own "agent-verified" claim
without a live re-check (see `premise-freshness-gate.js`) — self-grading looks
consistent and can still be completely wrong. Pass the verifier the WORK-PRODUCT
only (the finding, the diff, the output), not the worker's reasoning or transcript.

## Before structuring any Workflow: run the fake-edge test

Before writing the `parallel()`/`pipeline()` calls, walk each planned step and ask:
**does this step actually need the specific output of the step before it, or are they
just written in that order?** If the answer is "just the order I typed them in," they
have no real dependency and belong in the same `parallel()` batch, not sequential
`pipeline()` stages. Sequential stages that don't consume each other's output are pure
wasted latency, one at a time. Fan out true independents; only pipeline true
dependents.

## What this skill does NOT govern

- **Main session model** — manual via `/model` only. When a judgment-heavy chunk is
  coming: recommend the bump in one line, then STOP and WAIT for the user. Recommending
  is not permission.
- **Fan-out SIZE** — governed by your own cost-discipline rules (not in this repo). A
  sensible baseline: scope to work size, ≤~15 agents, no per-finding whole-file re-reads,
  forbid recursive sub-agents in every dispatch prompt. This skill picks the model; those
  rules cap the count.
- **Effort of the main session** — leave the user's saved effort default alone.

## Self-check before any dispatch

1. Does every `agent()` / Agent call in this dispatch name `model` explicitly?
2. Is anything above T1 actually justified by the task's difficulty (not its topic)?
3. Are T3 and T4 limited to ≤2 agents total, non-fan-out, with Fable only as escalation?
4. Workflow agents: is `effort` set (low/medium for mechanical, high default,
   xhigh only for T3)?
5. If this work is critical: is a T0 verifier attached?
