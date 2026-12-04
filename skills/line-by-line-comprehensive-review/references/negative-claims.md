# 3.5a NEGATIVE claims: querying the rows is NOT evidence

Detail for section 3.5a of `line-by-line-comprehensive-review/SKILL.md`, kept in this file so
SKILL.md stays under 500 lines (Anthropic skill best practices: load detail when the step needs
it). SKILL.md says when to read this.


Section 3.5 of SKILL.md (trace to live production data) answers a FREQUENCY
question ("how often does X fire", "what is the real distribution"). Querying the
data is structurally incapable of answering an EXISTENCE question, because
**absence in a sample is not absence in the domain.** A transient state that
happens to be unoccupied right now looks IDENTICAL to a state that never occurs.

So if your claim has any of these shapes:

> "X never happens" / "this filter can never match" / "this is dead code" /
> "nothing reads this" / "no consumers" / "it's unused, safe to remove" /
> "that was never built" / "there is no X"

then a `SELECT`, a `grep`, or a directory listing is NOT your evidence. Two
steps are REQUIRED before the claim goes in a diff or in front of the user:

1. **Read the PRODUCER, not the sample.** For a data value: open the code that
   WRITES it (the INSERT, the assignment, the default) and see whether it can
   emit that value. For a file or a capability: read the CONTENTS of the
   candidates. **A filename never tells you what a file DOES.**
2. **Construct the case that WOULD match, and run it.** Claiming a filter can
   never match? Build the row that matches it against a throwaway copy and
   watch it come back. **If you cannot construct that case, you do not yet know.**

Also check the HARNESS before believing a zero: `rg` skips gitignored files by
default (plain `grep -r` does not), so a search can report zero where the true count is large.
A wrong pattern, path, or case-sensitivity produces the same silent
zero as a genuine absence.

**SEARCH SCOPE IS PART OF THE HARNESS. Sweep from the repo ROOT with
EXCLUDES; never from a hand-listed set of directories.** A hand-picked list of
dirs is a guess about where the answer lives, and a wrong guess still prints a
tidy zero. A missing exclude shows itself as extra output you can see; a
missing directory shows nothing at all.

```bash
# WRONG -- an allowlist. Anything outside these dirs is invisible.
grep -rn "daily_digest" src/ lib/

# RIGHT -- root, with excludes. (If you use rg instead, add --no-ignore when
# gitignored files can matter.)
grep -rn "daily_digest" . --include=*.py \
  | grep -vE "__pycache__|/node_modules/|/build/|/dist/|\.git/|\.claude/worktrees/"
```

**And in a multi-repo system, "the repo root" means EVERY repo.** A system can
span a source repo AND a deployed copy; a consumer can live in either.

**Why:** an allowlist sweep fails quietly. With the WRONG example above, a
reader in a directory the list left out (say `tools/`) is invisible, so
`daily_digest` can be reported as "unused" and recommended for removal
while a tool outside the list still calls it.
The same root error produces other false findings: **treating a grep hit (or a
grep miss) as a finding instead of opening the file around it.** Saying
you found every consumer describes what your search could see, not what the
code contains; it holds only if that search could actually reach everything.

**Why this file exists (a frequency check like section 3.5 of SKILL.md passes a
false existence claim):** a branch that handles `status = 'refunded'` can look
dead when a count over today's rows returns zero, because refunds are rare and
none exist at the moment. The refund code path is the producer: it writes that
value whenever a refund happens. Remove the "dead" branch and the next refund
breaks. A zero count describes the sample, not what the code can do; no number
of repeated counts changes that. Reading the producer (step 1) shows the value
is written, and adding one synthetic refunded row to a throwaway copy (step 2)
shows the branch is live.

For contrast, the FREQUENCY queries that section 3.5 of SKILL.md calls for look like this. They
answer "how often", never "never":

```bash
# Example shapes — adapt to project
sqlite3 path/to.db "SELECT COUNT(*) FROM tickets WHERE status='failed' AND ts > datetime('now','-30 days');"
psql -c "SELECT worker_id, AVG(duration_ms) FROM jobs WHERE created_at > NOW() - INTERVAL '30 days' GROUP BY 1;"
```
