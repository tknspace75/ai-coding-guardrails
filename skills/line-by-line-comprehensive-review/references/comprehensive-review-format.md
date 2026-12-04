# 7. Comprehensive review format (when user explicitly asks)

Moved from `line-by-line-comprehensive-review/SKILL.md` (Anthropic skill best practices: keep
SKILL.md under 500 lines; load detail when the step needs it). SKILL.md says when to read this.


When the user asks for "comprehensive review" / "line-for-line review"
/ "trace everything to source" or any variation, present in this exact
structure:

### Summary header

```
Files changed: [count]
Lines added/removed: [diff stat]
Scope: [what subsystem this diff touches]
```

### Per-file audit table

```
File: [path]

| Section | Lines | What changed | Naming traced? | Side effects? | Issues |
|---|---|---|---|---|---|
| [a] | [Lnn-Lnn] | [summary] | ✓ defined at X:nn, used at Y:nn | none / [list] | none / [list] |
```

### Cross-cutting findings table

```
| Check | Result | Detail |
|---|---|---|
| Double imports | ✓ none | grepped <file>, all imports unique |
| Double logging | ✓ none | no new log call duplicates an existing path |
| Orphaned code | ✓ none | all new exports have consumers (list them) |
| Unreachable branches | ✓ none | all predicates can be true given inputs |
| Naming mismatches | ✓ all match | full trace table above |
| System vocabulary | ✓ aligned | new string 'X' handled in all N consumers |
| Multi-site sync | ✓ N of N | every call site updated (list paths) |
| Build / type-check | ✓ clean | tsc/eslint/py_compile all pass |
```

### Verdict

```
Verdict: PASS — ready to commit / ship
or
Verdict: FAIL — issues found, fix before shipping: [list]
```

Don't skip the table. Don't say "looks good" without filling it in.
"Looks good" is not a line-by-line review.
