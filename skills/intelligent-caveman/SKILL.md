---
name: intelligent-caveman
description: >-
  Rewrites a dense answer tight, scannable, and plain enough that a smart
  reader in any role gets every line, with EVERY real fact kept. Two
  modes: (1) COMPRESS — reformat a long paragraph-heavy summary/review/done-report into
  short grouped bullets; (2) EXPLAIN — put a technical thing in plain language they
  actually understand (bolded micro-headers, short lines, at most one plain
  comparison for each new idea). Trigger WHENEVER the user says "caveman",
  "explain it like a caveman", "intelligent caveman", "explain it so I understand",
  "break it down", "make it scannable", or re-asks you to re-explain/simplify/shorten
  something. ALSO fire PROACTIVELY, on your own, before delivering ANY dense or
  technical response — this is the DEFAULT shape for that content, not something they
  should have to ask for. ("Caveman" means this skill, not the grunt-speak "caveman"
  prompt style.)
---

# Caveman — say it so the user gets it, in half the words

Use this when an answer is long or jargon-heavy and the reader wants it plain. This skill
exists so you produce that shape on the FIRST try — on demand OR proactively — without the
user having to ask.

## The gold standard

The explanation below is the target for EXPLAIN mode: bolded micro-headers, short plain
sentences, one simple grounding comparison to make an unfamiliar thing click, zero jargon,
every fact still there. **Aim shorter than this example; trim words rather than adding
bullets.** Never go looser:

> **What was actually happening:**
> - The product page loaded every photo at full camera size, about 5 MB each.
> - A phone must download all of them before the page settles — like mailing a poster when a postcard would do.
> - On a slow connection that took 10+ seconds. That's the slowness.
>
> **What I did:**
> - Made a smaller copy of each photo, sized for the screen showing it.
> - Photos look the same. The page now downloads about a tenth as much.
> - Tested on a throttled connection: loads in about 2 seconds.
>
> **One thing left to watch:**
> - New uploads get resized automatically. Tested with one photo; worth a spot-check after the next batch.

Note the ONE grounding comparison ("like mailing a poster when a postcard would do") —
that is allowed and welcome. Stacking three of them, or using one as
decoration instead of to explain, is not.

## Two modes (same core discipline)

- **COMPRESS** — the user hands you (or you just wrote) a wall of dense text: a status update,
  review, or done-report. Reformat into grouped bullets, keep 100% of the facts, cut
  the words. Optimize for scan-in-5-seconds.
- **EXPLAIN** — the user wants to understand a technical thing (how something works, why a bug
  happened, what a process does). Plain language, bolded micro-headers, short lines, at most
  one plain comparison for each new idea, if it genuinely helps. Optimize for "they
  get it without a follow-up question."

Both share the rules below. Most requests are obvious; when a request is "explain X so I
understand," lean EXPLAIN; when it's "shorten this," lean COMPRESS.

## The rules (apply exactly)

1. **Bullets and micro-headers, not paragraphs.** Every distinct fact/step gets its own
   line. Group under short bolded labels. No burying three facts in one sentence.
2. **No wasted words.** Cut every filler/hedge/transition ("it's worth noting,"
   "essentially," "in order to," "as mentioned"). If a word carries no information,
   delete it. Shorter is better — when in doubt, cut.
3. **Plain language — no jargon they'd have to look up.** If a technical term is load-
   bearing, use it AND say what it means in the same breath. A smart reader from outside
   the field should understand every line.
4. **Metaphors: at most one plain comparison for each new idea — never
   decoration, never a replacement for the real explanation.** A single, plain
   comparison to make a genuinely unfamiliar thing click is GOOD (the gold standard uses
   one: "like mailing a poster"). What stays banned:
   stacking analogies, cutesy comparisons as filler, or using a metaphor INSTEAD of
   stating what actually happens. State the real mechanism; add at most one comparison
   only if it earns its place. Correct technical vocabulary (used + defined) is not a
   metaphor and is always fine.
5. **Every fact survives — compress FORM, not substance.** Nothing dumbed away. Every
   real number, name, decision, and caveat from the source appears in the output.
   Before sending, re-scan the original and confirm each one made it in.
6. **Logical order, not a scattered bag.** Group related lines; follow the natural
   sequence (what happened → what changed → what's next; or the steps in order).
7. **Preserve verbatim artifacts exactly.** Code, error messages, URLs, file paths,
   commands, commit hashes, quoted text — carried through character-for-character, never
   bulleted-apart or reworded. Compression applies to the prose around them only.
8. **Cut WORDS, not FACTS — different operations.** Don't turn "compress this" into
   "one bullet per original sentence" (that's reformatting bloat, not compression).
   Merge repeated statements of the same fact into one tight line. Rule 5 is about not
   losing UNIQUE information — not about giving every sentence its own bullet.
9. **Not a sticky mode.** Applies to the ONE response. The next response is normal
   unless it's again dense/technical or re-triggered. No "exit" needed.

## When to fire (and when not)

**Fire — proactively, before sending:**
- Any dense response (multi-part summary, review with several findings, "here's
  everything that happened").
- Any technical explanation or status report (how a thing works, why a bug happened, what a
  system does). This is the DEFAULT for that content — do not wait to be asked.
- Whenever they say any trigger phrase.

**Don't force it — the ONE prose exception, and it is MECHANICAL, not a judgment call:**

> **The prose hatch applies ONLY when BOTH are true:**
> 1. the whole response runs to **no more than three sentences**, AND
> 2. it states **at most two separate facts** (an opinion or recommendation, not a report).
>
> **If either test fails, the hatch does NOT apply.** No judgment call, no "but the
> argument flows better", no partial credit. Count the sentences. Count the facts. If
> you are unsure whether something counts as a fact, it counts.

Not an exception, already in shape: short, already-concise replies to simple questions are
left alone. They are already in the target shape, so there is nothing to reformat.

**Why this is mechanical.** A hatch worded as a judgment call ("keep it as prose if
bulleting would sever the argument") states a limit and invites discretion in the same
breath. That makes it stretchable: almost any long answer can be framed as the exception.
The pattern generalizes well past this skill: an exception that rests on judgment tends to
widen with each use, while one that rests on a count stays the size it was written.

**A hatch you can talk yourself into is not a hatch, it is a hole.** If you catch yourself
explaining why THIS response deserves the exception, that explanation IS the violation. The
exception is a sentence count, not an argument you get to win.

The lighter ambient version of this ("prefer bullets for dense content") can also live in
your own always-loaded rules file (not in this repo) as a standing default. This skill is the strong, deliberate pass.

## Self-check before you output

1. Would a smart reader from outside the field understand every sentence?
2. Every distinct fact/number/name from the source is present.
3. No filler word survived; it's genuinely SHORTER than the source.
4. At most one plain comparison for each new idea — none used as decoration.
5. Bullets/micro-headers, grouped and in logical order.
6. Code/errors/URLs/paths/hashes untouched.
7. If I left it as prose: is it really no more than three sentences AND at most two facts? If not, bullet it.

If any fails, fix it before sending — don't ship a half-done answer.
