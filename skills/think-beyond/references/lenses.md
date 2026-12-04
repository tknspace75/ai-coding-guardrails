# think-beyond — lens detail + worked example

Load this when you want the deeper method for a lens or the worked example. The SKILL.md flow
is the operational version; this is the depth.

## Defining "the domain" for Lens 1 (so the search is exhaustive, not lazy)

Before searching, write down the domain as a concrete list — then search every item:
- **Keywords + variants**: the topic's name, its abbreviations, its old names, its
  synonyms. (e.g. for a project: "acme-app", "AcmeApp", "AA", "acme
  app", its phase or version names, and any older name it went by.)
- **Path patterns**: every folder/repo the thing could live in, including sibling/parent
  folders and cross-project locations. (`Glob` `**/*<keyword>*` across the relevant roots.)
- **Systems**: databases, APIs, dashboards, external services it touches.
- **People / stakeholders**: who is involved or affected.
- **Dependencies + consumers**: what it relies on, and what relies on it.

The lazy version is `Grep "acme-app"` once and stopping. The real version is searching
**every variant across every plausible path**, because the thing you'll miss is exactly the
one named differently from what's in your head. In the worked example below, some settings
are read through a helper (`getConfig("API_URL")`) instead of `process.env`, and one is read
only by the CI config. They are invisible unless you actually search for those patterns too.

## Lens 3 — the full pre-mortem checklist (the user's reviewer seat)

Run each against the work, concretely:
- **Coverage**: did I read/include EVERY relevant file, source, and consumer — or just the
  ones already open? (This overlaps Lens 1 by design; if Lens 1 was lazy, this catches it.)
- **Completeness**: "comprehensive" / "all" / "every" in their ask — did I honor the literal
  word, or quietly narrow it to what was convenient?
- **Half-finished**: anything started and left dangling (a file created but not wired in, a
  list with a "…", a TODO I left)?
- **Stale/superseded**: am I carrying forward a number/fact/plan that has since changed?
  (e.g. old pricing, a reversed decision, a renamed file.)
- **Consistency across surfaces**: does a label / number / name match across UI, email, doc,
  config, and code — or did I update one and not the others?
- **Math**: did I verify load-bearing numbers with the actual figures, or eyeball them?
- **Naming/reference accuracy**: did I trace every name to its real source, or assume it?
- **Call-sites**: for anything I changed, did I find EVERY downstream consumer?

Each of these is a common, concrete miss, not a hypothetical one. A surface-level
grep-and-done is exactly what a careful reviewer pushes back on.

## Worked example (so a cold agent sees the pattern)

**Task as stated:** "Document every environment variable acme-app reads."

**The lazy pass:** lists the variables in the `.env.example` file that is already open and
declares done. It feels complete because it covers everything *in the context window*.

**What think-beyond catches:**

- **Lens 1 (domain — SEARCH):** `Grep` for `process.env`, `getConfig(` and `${{ env.` across
  `src/`, `scripts/` and `.github/workflows/` surfaces three variables read only by a
  migration script, the config helper and the CI config, **none of which are in context.**
  That delta is the finding.
  → `[WITHIN-SCOPE GAP]`: "every variable" literally includes these; documenting them
  completes the approved ask.

- **Lens 2 (intent):** literal = "list the variables." Intent = "a new developer can run and
  deploy the app without asking anyone." That obviously includes the variables the deploy
  needs. The intent makes the missed ones unambiguously in-scope.

- **Lens 3 (pre-mortem):** the user will check whether the app starts with only the
  documented variables set, because a missing one fails at deploy time, the costliest place
  to find it. Also catches a default value that differs between the docs and the code (a
  consistency/stale finding).

- **Lens 4 (downstream):** `.env.example` itself is now out of date, and the README's setup
  steps point to it, a second-order thing nobody named.

- **Lens 5 (unknown-unknowns):** the *category* missed is "variables the hosting platform
  sets" (such as `PORT`), distinct from "variables the developer sets." Naming the category
  surfaces it.

- **Lens 6 (what's next):** with the list truly complete, a startup check that fails fast on
  a missing variable becomes possible → `[NEW — FOR REVIEW]`.

**The point:** every one of those was discoverable by SEARCHING the domain and checking
intent — not by thinking harder about what was already loaded. That is the whole skill.

## The classification call (WITHIN-SCOPE vs NEW) — more examples

- "The user said document every variable; I missed the CI-only variables" → `[WITHIN-SCOPE GAP]`
  (completing the approved ask).
- "While documenting, I noticed the feature-flag configs could be refactored for less duplication"
  → `[NEW — FOR REVIEW]` (a refactor they never asked for).
- "A default in the README is stale and contradicts the code" → `[WITHIN-SCOPE GAP]` if
  fixing factual consistency is plainly part of accurate variable docs; if it shades into
  "and I redesigned how the setup docs are written," the redesign part is `[NEW]`.
- "We should also build a metrics dashboard" → `[NEW — FOR REVIEW]`, always.

When the call is genuinely unclear, it's `[NEW — FOR REVIEW]`. The skill never loses the user's
trust by surfacing a borderline item; it can lose it by acting on one.
