# 9. When names keep coming out wrong

Moved from `line-by-line-comprehensive-review/SKILL.md` (Anthropic skill best practices: keep
SKILL.md under 500 lines; load detail when the step needs it). SKILL.md says when to read this.


Repeated naming errors mean names are being guessed instead of
traced. The fix is mechanical:

1. List every name in your diff that crosses a boundary
2. For each, run a grep to find its definition
3. Read the actual line of code at that definition
4. For each, run a grep to find every consumer
5. Read each consumer line
6. Verify spelling + case + type agree across all of them

Do this BEFORE writing summary text. Tracing first, prose second.
