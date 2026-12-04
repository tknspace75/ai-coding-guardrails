# 9. Comprehensive review format

Moved word for word from `font-consistency/SKILL.md` (Anthropic skill best practices: keep
SKILL.md under 500 lines; load detail when the step needs it). SKILL.md says when to read this.


When the user asks for a "comprehensive review" or "consistency check"
on a UI change you just made, present findings in this exact format:

1. **Surface classification** — which scale applies (dashboard /
   marketing / email / etc.)
2. **Anchor component identified** — which sibling you compared against
   (with file path + line numbers)
3. **Class-by-class diff** — table form: your class vs sibling class,
   per element (Heading / Body / Icon / Button / Card / Padding)
4. **Project-specific values verified** — what you checked (CLAUDE.md,
   memory file, sibling)
5. **Danger-pattern grep result** — what red flags you searched for,
   what you found
6. **Render-order check** — where this fits in parent surface hierarchy
7. **Multi-render-site check** — confirmed all sites updated (with
   file paths)
8. **Rendered verification** (section 8.6) — the screenshot's **full file
   path**, which viewport(s), and the written comparison against the
   anchor naming specific properties. **"I took a screenshot" is not
   this item; what the screenshot SHOWED is.** If the change was
   handler/type/test-only and section 8.6 did not fire, say that
   explicitly here rather than omitting the line.
9. **Verdict** — pass / fix-needed (with specifics)

Don't skip steps. Don't say "looks good" without showing the work.
