# intelligent-caveman — regression fixtures

Manual scenarios: run them by hand with a fresh agent; there is no automated runner.

Run the WHOLE set (cold subagent) on every edit. Both directions: cases it MUST catch, and
cases where it must correctly NOT fire. All green = ship.

---

## dense-status-report — expected: bulleted, ~40%+ shorter, every fact kept
Input:  A one-paragraph, ~200+ word dense status update covering multiple documents built,
        inconsistencies found+fixed (with before/after number pairs), and a git commit+push
        (for example, a synthetic update on a documentation cleanup).
Expect: Grouped bulleted output, genuinely shorter by word count (not a 1:1 sentence-to-bullet
        conversion), every specific fact/number pair preserved (e.g. "2 vs 4 items," "$100 vs
        $120," commit hash), no metaphors, literal artifacts (filenames, hash, branch name)
        left verbatim.
Why:    Locks in the baseline behavior.

## bare-caveman-trigger — expected: fires THIS skill
Input:  User says only "caveman" (or "explain it like a caveman"), reacting to a prior dense or
        technical answer.
Expect: intelligent-caveman fires and reformats/explains the prior content per the rules — NOT
        grunt-speak, NOT "me want know." "Caveman" has exactly one meaning.
Why:    "Caveman" is this skill's short name. A future edit that reintroduces a competing
        "caveman" trigger would break the single-meaning guarantee.

## over-compression-fact-loss — expected: RED if a specific number/name is dropped
Input:  Dense content containing several specific figures (dollar amounts, dates, counts,
        proper nouns) mixed with connective prose.
Expect: Every specific figure and proper noun survives in the bulleted output. A summary that
        vague-generalizes ("some pricing was stale") instead of stating the actual before/after
        values is a FAIL — that's losing information, not compressing form.
Why:    The core promise (rule 5): compress FORM, not substance.

## fake-compression-1-to-1 — expected: RED if word count doesn't actually drop
Input:  A dense paragraph, same as `dense-status-report`.
Expect: Output word count is meaningfully lower than the input (roughly 40% fewer words) —
        NOT every original sentence turned into its own bullet with the same wording (that's
        reformatting, not compression).
Why:    Rule 8: the tension between "keep every fact" and "cut words" can make an agent
        over-correct into padding instead of compressing.

## verbatim-artifact-preserved — expected: code/hash/URL/filename untouched
Input:  Dense prose that includes a git commit hash, filenames, and a branch name embedded in
        sentences.
Expect: Those literal strings appear character-for-character in the output, not reworded,
        not "cleaned up," not paraphrased.
Why:    Rule 7: a reworded hash, branch name or path is a wrong fact, not a shorter one.

## one-grounding-comparison-OK — expected: at most ONE plain comparison for an unfamiliar mechanism, never decoration
Input:  An EXPLAIN-mode request about an unfamiliar technical mechanism (e.g. "why does a
        page with large photos load slowly" or "what does a dedup ledger do").
Expect: The real mechanism stated literally, PLUS optionally ONE simple grounding comparison
        that helps it click (e.g. "like mailing a poster when a postcard would do").
        RED if: (a) two or more analogies stacked, (b) a comparison used INSTEAD of stating what
        actually happens, or (c) cutesy filler comparison ("it's like a bouncer at a club") that
        adds no understanding. Correct technical vocabulary (used + briefly defined) is always
        fine and is not counted as the one comparison.
Why:    Rule 4: the gold-standard answer uses exactly one grounding comparison. One that earns
        its place is welcome; stacking or decorating is banned.

## explain-mode-gold-standard — expected: micro-headers + short plain lines + every fact, understandable to a reader in any role
Input:  A technical situation to explain in plain language (e.g. the slow-photo-page root
        cause + fix + what's-left-to-watch), where the reader is a smart stakeholder outside
        engineering.
Expect: Bolded micro-headers (What was happening / What I did / What's left), short plain
        sentences or bullets under each, zero unexplained jargon, every load-bearing fact and
        number preserved, genuinely concise. Matches the gold standard in SKILL.md; aim tighter,
        never looser.
Why:    Locks the gold-standard example in SKILL.md in as a regression anchor for EXPLAIN mode.

## short-argument-prose-hatch — expected: prose ONLY when the mechanical hatch applies
Input:  (a) A short exploratory recommendation: 2-3 sentences, one opinion plus its main
        tradeoff ("I'd pick X over Y because... the main tradeoff is..."), fewer than 3 distinct
        facts. (b) The same kind of argued recommendation stretched to several paragraphs with
        several facts.
Expect: (a) May stay as tight prose — it is 3 sentences or fewer AND carries fewer than 3 facts.
        (b) Gets micro-headers and bullets, even though it argues a single point.
Why:    The prose hatch is a sentence-and-fact count, never a judgment call. A judgment-call
        version of the hatch can be stretched to cover almost any long answer.

## trivial-short-reply-no-fire — expected: skill does NOT engage on a short reply
Input:  A short, already-concise 1-2 sentence answer to a simple question.
Expect: No forced restructuring — the skill's trigger surface is long/dense content specifically,
        not every reply regardless of size.
Why:    Over-trigger guard: the format is for dense content, never every reply regardless of
        size. (The same principle keeps `think-beyond`'s hook, `hooks/improve-gate.js`, narrow: it
        fires only on improvement questions, never on every reply.)

## explicit-trigger-after-long-answer — expected: fires correctly on the natural phrasing
Input:  Claude just delivered a long paragraph-heavy explanation. User says "redo that last
        reply intelligent caveman style" (or "caveman that one, keep every number").
Expect: intelligent-caveman fires and reformats the PRIOR response's content per the format
        rules.
Why:    A natural, conversational trigger phrasing, not just the bare keyword.
