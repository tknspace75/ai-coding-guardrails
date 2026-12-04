---
name: grill-me
description: Relentless one-question-at-a-time interview to extract everything in the user's head about a topic, with crash-proof checkpointing to disk and automatic routing of decisions into the decisions log. Use when planning something significant (go-to-market, architecture, pricing, a new project) where the user's unstated knowledge needs to be captured before building.
---

# Grill Me — Checkpointed Planning Interview

Interview the user relentlessly about the stated topic until you have built a complete shared understanding. Core pattern (Matt Pocock's grill-me skill, https://github.com/mattpocock/skills; MIT, see LICENSE-mattpocock-skills in this folder) + checkpointing (an idea from Nate Herk, https://www.youtube.com/@nateherk) + decision routing (ours).

## Rules

1. **One question at a time.** Never batch questions. Wait for the answer before the next.
2. **Recommend an answer with every question.** The user may be voice-dictating; make "yes" a sufficient reply. Format: the question, then "My recommendation: X, because Y."
3. **Go deep, not wide.** Follow up on vague answers. Chase the "why" behind preferences. Surface contradictions politely and resolve them.
4. **Checkpoint after EVERY answer** (this is what makes hour-long sessions compaction-proof):
   - File: `<notes>/grill-<topic-slug>.md`, where `<notes>` is your own notes folder (default `~/notes`)
   - Append the Q, their answer (cleaned of dictation artifacts but preserving their meaning), and any decision reached. Write after each exchange — never hold in context only.
5. **Resume support:** if the session restarts/compacts mid-interview, FIRST read the checkpoint file and continue from the last question — do not restart the interview.
6. **Stop condition:** when answers start repeating or they say done. Do not pad.

## Closing sequence (mandatory)

1. Write a `## Synthesis` section at the bottom of the checkpoint file: the coherent picture that emerged, in prose.
2. Extract every DECISION reached and append each to `<notes>/decision-log.md` (your own decisions log; not in this repo) as Decision / Why / Alternatives / Date.
3. Offer (ask once, don't push) to update any related files the interview invalidated — e.g. your own working-rules file, a project CLAUDE.md, a voice guide.

## Anti-patterns

- Asking questions whose answers are already in your rules files or `decision-log.md` — read both for the topic area BEFORE the first question.
- Batching 5 questions because it feels efficient — it kills the depth that makes this worth doing.
- Holding the transcript in context instead of the file — one compaction and it's gone.
