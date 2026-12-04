---
name: font-consistency
description: >
  Auto-triggers on any UI change (.tsx/.jsx/.vue/.css file touching className, style, or layout)
  and before any commit involving UI files; also on "readability review", "consistency check",
  or "comprehensive review of fonts/text/styling". Universal. Audits the change against existing
  sibling components for typography (size, weight, darkness), spacing, padding, and color
  hierarchy; catches render-order and multi-render-site sync bugs. Never design from memory:
  find a sibling, diff the typography, grep for danger patterns. Section 8.6 requires SEEING IT
  RENDERED before done (a real screenshot plus a written comparison against the anchor). The
  auto-triggered run only audits: it pushes a preview branch only when the user asks, and never
  promotes to production without an explicit "ship it".
---

# Font Consistency

You make UI changes. You MUST follow this checklist EVERY time, BEFORE
saying "ready to ship" or pushing code. No exceptions. This skill
exists so you do it WITHOUT being asked.

> **Sibling skill:** this audits how the text **looks**. For what the text **says** (feature-speak vs outcome-speak), run `results-driven-copy`. A marketing-surface change usually needs both.

## 1. Classify the surface FIRST

Every UI change lives on one of these surfaces. Each has a different
typography scale. Get the surface wrong → everything else is wrong.

- **Dashboard / app UI** — compact, primary body = text-sm or text-base
- **Marketing / landing page** — storytelling, primary body = text-lg
  - Sub-register: "loud" (feature showcase) vs "quiet" (narrative arc)
- **Email** — color hierarchy by font-size, no Tailwind helpers
- **Settings / forms** — between dashboard and marketing
- **Bottom sheets / modals** — same scale as their parent surface

If you can't name the surface in one word, stop and ask the user.

## 2. Find the anchor — NEVER design from memory

The single biggest mistake is inventing typography from scratch. Don't.

For every new UI element, identify a sibling on the same surface that
already exists in production. Open that file. Diff your new component
class-by-class against it. Your sizes, weights, colors, padding must
match unless there's a specific intentional reason to differ.

Examples:

- Adding a dashboard card → diff against an existing dashboard card on
  that page (settings card, notification banner, etc.)
- Adding a marketing feature card → diff against an existing feature-
  showcase card on the same homepage
- Adding a section heading → diff against the closest existing h2/h3
- Adding a button → diff against the closest existing CTA button
- **Adding a top-of-page hero → diff against the homepage HomeHero (or
  project equivalent top-of-funnel hero), NEVER against a mid-page
  section** (see rule 2.3)

If you can't find a sibling, ASK THE USER: "What's the closest existing
component I should match against?"

### 2.1 When multiple siblings conflict — pick the DARKER one

If you find two existing siblings that disagree on a color or weight
(e.g., one uses `text-gray-400` for captions, another uses
`text-gray-600` for the same kind of caption), anchor against the **darker /
more readable** one, NOT the lighter one. Reasoning:

- The lighter sibling is more likely to be a pre-existing bug that
  hasn't been caught yet.
- "Inheriting" a too-light color from a broken anchor propagates the
  bug into your new code.
- Readability beats consistency-with-a-possibly-broken-sibling. If
  the user later confirms the darker sibling was correct, you're
  already aligned. If they confirm the lighter sibling was intentional,
  you can adjust — but that's the rarer case.

The risk: a new component anchors against a too-light sibling and copies
its color, so the low-contrast text spreads to every new component built
from it, while a darker sibling on the same page was the right anchor. When the project's own design rules say a
color is wrong for body content, trust that rule over the inherited
sibling color.

### 2.2 Test: is this text the user is meant to read?

For every text element you're styling, ask: "is the user supposed to
read this?"

- **Yes** (headings, body, subtitles on tiles, dates, counts, helper
  text, hint text under inputs, status labels, badge text, empty-state
  messages) → use a readable color. Project-specific minimums apply
  (e.g. stone-700 or darker).
- **No** (decorative arrows aria-hidden, icon glyphs, true visual
  texture) → lighter colors OK.
- **Maybe (state colors)** — disabled inputs MUST look greyed
  (stone-500 is the disabled signal). Cancelled/archived badge text
  may be intentionally muted vs active siblings. These need judgment,
  not bulk rules.

When in doubt: ASK. Don't decide unilaterally.

### 2.3 Hero anchoring rule — never anchor a hero against a section

Any top-of-page block with an eyebrow / H1 / sub-paragraph / CTAs is a
HERO. Hero scale ≠ section scale. They are different typography tiers.

**The hero anchor is ALWAYS the project's homepage hero component**
(e.g. a `HomeHero` component in the marketing folder), NEVER
a mid-page section component (FeatureGrid, Testimonials, PricingTable,
etc.). Section H2s are smaller than hero H1s on purpose.

**Do not under-scale a hero just because the page feels "secondary."**
Standalone marketing pages (about, contact, a blog index, a
feature page) have visitors who land DIRECTLY there from a footer
link, an SEO result, or a shared URL. To them, that page IS the front
door — they have no comparison to the homepage hero. They deserve the
same first-impression scale.

If you find yourself thinking "this page is less important, the hero
can be smaller," STOP. The page either deserves the hero scale or it
shouldn't be a standalone page at all.

The risk: a page's importance gets encoded in its type size. A hero
sized by how important the page seems breaks the type scale, and
visitors who land there directly get a weaker front door than the
homepage gives. Fix: match the homepage hero exactly. **When the anchor and your code differ, the anchor wins unless
the user explicitly approved the divergence.**

## 3. Check project-specific values

Universal principles ≠ universal values. Stone-700 might be the right
body color for one project and wrong for another. py-3 might be the
button standard in one project and py-2 in another. Always check the
project's specific rules before applying typography decisions.

Look in this order:

1. Project CLAUDE.md / AGENTS.md / contributor docs
2. Project memory files (especially anything named `feedback_*design*`,
   `*design-system*`, `*style-guide*`)
3. The sibling component you identified in step 2

## 4. Font hierarchy by size — universal rule

Larger text MUST be darker. Smaller text MAY be lighter.

The exact darkness values are project-specific (look them up), but the
RULE is universal:

- Primary body (lg/base) → darkest body color in the palette
- Secondary body / sub-line → one step lighter
- Hint / helper text (sm) → two steps lighter
- Footer / timestamp (xs) → three steps lighter

Never invert this. Never use the lightest body color on primary body.

**Verify actual contrast, not just "darker feels right."** The readable target is WCAG AA — **4.5:1** for body text, **3:1** for large text (>= 24px, or >= 18.66px bold) — against its *real* background. "Darker = better" is the heuristic; the ratio is the test. A color that passes the vibe check can still fail AA on a tinted card or a colored section.

## 5. Loud vs quiet register (marketing surfaces only)

Marketing pages have two modes — pick the right one for your content:

- **Loud register** — feature wins, "look what you get", showcases of
  product value
  - Title: bigger (e.g. xl + serif if the project uses one)
  - Body: text-lg + darkest body color
  - Use when: this card is making the SALE
- **Quiet register** — narrative storytelling, "here's how your life
  changes", step-by-step transformation
  - Title: smaller (e.g. lg)
  - Body: text-base + medium darkness
  - Use when: this card is part of the STORY arc

Showcase content gets loud. Narrative gets quiet. Don't mix. Don't put
a feature-win card in the quiet register — it disappears.

## 6. Pre-push danger-pattern grep

Before saying "ready to ship", grep your edited UI files for these
patterns. Project-specific bans go in the project's memory; UNIVERSAL
red flags:

- `text-xs` on body content (only OK for footers, timestamps, badges)
- Lightest palette color on primary body text
- Smaller-than-standard CTA button padding
- `font-semibold` where the project's anchor uses `font-bold`
- Hardcoded font sizes (CSS px) instead of the project's Tailwind tokens
- Generic gray (`#ccc`, `gray-500`) instead of the project's named scale
- **Hardcoded $ price values in marketing copy** — pricing must come
  from a shared constants module / pricing config. Hardcoded prices
  drift when pricing changes and stale prices ship to production. If
  you see a literal price such as 19.99 or 49 with a dollar sign in front of it in JSX/HTML, grep the codebase
  for a `PRICES` / `PRICING` constant and use that instead.

**Non-Tailwind projects:** the px-vs-token rule is about consistency with the project's OWN system, not Tailwind specifically. On a plain-CSS / WordPress surface, `px` against the theme's variables IS the standard — match whatever token system the project uses (Tailwind, CSS custom properties, theme tokens), not Tailwind by default.

Fix BEFORE pushing, not after.

## 7. Render-order awareness

When adding a new card/banner/section to a dashboard or page:

- Identify the OTHER cards on the same parent surface
- Decide: is your new card MORE important (one-time celebration,
  urgent action) or LESS important (persistent ongoing nudge)?
- General priority order from top to bottom:
  - One-time celebrations (rare, emotional)
  - Urgent blocker actions
  - Ongoing prompts (notification permission, connect an integration)
  - Setup / onboarding flow
  - Content lists / project list
- Place your card accordingly. Don't just append to the bottom.

If there's already a hierarchy of cards on the parent surface, you must
EXPLICITLY decide where yours fits and justify it in a code comment.

## 8. Multi-render-site sync

Some components render in MULTIPLE places (e.g., a sheet that appears
in both an "incomplete" branch and a "complete" branch of the same
parent component). When you change the props or shape of such a
component, ALL render sites must be updated.

Before completing a UI change involving a component used in multiple
places:

- Grep the codebase for ALL places the component is imported
- Open EVERY render site
- Confirm all are passing the same updated prop shape
- NEVER use `replace_all: true` for prop additions without verifying
  each match location handles the new prop correctly

If you miss a render site, the bug WILL ship. Components rendered in
several places are a common source of production bugs.

## 8.5 Tier-gated feature awareness

Before proposing a new dashboard widget, onboarding step, marketing
callout, or any new UI element: check whether the feature you're
exposing is **tier-gated** in the product.

Look in this order:
1. Project memory for tier/plan rules (e.g. a tier-gating note)
2. The feature-flag / entitlements module, or equivalent
3. The pricing page / tier marketing copy

Then verify:
- Free-tier users see only features they actually have access to
- Don't tease premium features to the free tier without an explicit
  upgrade CTA in the same component
- Don't promote a feature in marketing that isn't actually shipped on
  any tier yet

The risk: a feature that only a paid plan includes shows up as a
highlight on every user's dashboard, so users on the free plan are
shown something they cannot use, with no way to get it.

## 8.6 🔴 See it rendered — three artifacts, or it is not done

**Every check above this line reads SOURCE CODE. None of them look at what got built.**
That is the hole this section exists to close. A hero a full tier too small (rule 2.3)
and a feature card set in the quiet register when it should be loud (common mistake #2) can
**both pass a code audit.** A class-by-class
diff cannot tell you the page looks wrong. Only looking can.

**A model that cannot see its output has to imagine it — and "my smaller hero is probably
fine for a sub-page" is exactly what imagination produces.**

### The requirement

A visual change is NOT done, and you do NOT say "ready to ship", until all three exist:

1. **The code change** itself.
2. **A real rendered screenshot** of the actual built result.
3. **A written comparison** of what the screenshot shows against the anchor sibling you
   already identified in section 2 — naming specific properties (size, weight, color,
   spacing), not "looks good."

If you cannot produce all three, the task is not finished. Say so plainly rather than
declaring done.

### When this fires (MECHANICAL — not a judgment call)

**Required** when the diff touches any of: JSX/TSX/HTML markup structure · a `className`
or `style` attribute · a CSS/SCSS file · an image or asset reference · copy text that
renders on screen.

**Not required** when the diff touches ONLY: event handlers, data fetching, types,
tests, comments, or config.

Written as a test someone else could run on your diff and get your same answer. **If you
find yourself composing an argument for why THIS change doesn't need a screenshot, that
argument IS the violation** (per the enforcement ladder in upgrade-yourself: an exception only counts if a
test could check it).

### How to get the screenshot

**Public URL** (production, unprotected preview) → the bundled script, which tries a normal
`require` of Playwright first, then falls back to the global npm install:

```bash
node <skill-dir>/scripts/shot.js <url> <prefix> [outDir] [cssSelector]
```

`<skill-dir>` is the folder this skill is installed in (for example
`~/.claude/skills/font-consistency` in bash; spell the path out in full on cmd.exe or
Windows PowerShell, which do not expand `~` for `node`).

By default, PNGs go to `font-consistency-shots` under the operating system's temp folder.
The optional third command-line argument overrides that output directory; the script prints
the absolute paths it writes.

It shoots mobile (430x932) AND desktop (1440x900), because typography breaks differently
per breakpoint and the failures this section targets are scale problems. Pass a CSS selector as the
4th arg to clip to one component, which is the sharpest option when auditing a single card
or hero.

**Behind a login or deployment protection** → do NOT use that script, it has no
session and will only photograph the login wall. Optionally, if you have a browser MCP that
drives the user's real Chrome (e.g. `chrome-devtools` or `claude-in-chrome`), you may use it,
but only with the user's explicit consent for this run (ask each run; an earlier yes does not
carry over): the logged-in browser has the sessions. Never type a password or other
credential yourself; if the page asks for one, stop and let the user sign in. (Not the in-app browser pane: it has no logins
and the user cannot see it.) If no browser MCP is available, say plainly that the rendered
check cannot be done for this page and stop; do not declare the change done.

🔴 **On the Chrome path, you must save the image to disk — it does not happen by default.**
A screenshot taken through a browser tool is often only shown in context, so a check can look
at the page and describe it correctly while leaving **no file at all**.
Section 9 item 8 requires the saved path. A render you looked at but cannot point to is
not an artifact.

These tool and parameter names match what each browser MCP exposes; they can change between
versions, so check the tool's own description if a call is refused.

- `claude-in-chrome` → `computer` with `action: "screenshot"` **and `save_to_disk: true`**.
  The result carries the saved path; quote it.
- `chrome-devtools` → `take_screenshot` with an explicit `filePath`.
- The bundled script saves automatically and prints both paths, which is exactly why it is
  the default for any public URL. **Prefer it whenever the page does not need a login.**
  On a fully public page, the Chrome path only adds the risk of an unsaved image.

🔴 **NEVER shoot `fullPage` for verification.** A fullPage shot of a long page
can be **many thousands of pixels tall**, and once scaled down to view, its text is
illegible. It looks like a successful check and verifies nothing. **An unreadable screenshot is worse than no screenshot, because
it manufactures confidence.** Viewport or clipped element only.

**Producing the PNG is not the check. READ it** (the Read tool renders it) and confirm you
can actually make out the text. If you can't read it, the check did not happen.

### Where the rendered result lives (example setups)

Pick the row that matches your project; its own docs override this table.

| Setup | Render path |
|---|---|
| **Local dev server** | Run it, screenshot the local URL, compare. |
| **Static site build** | Build it, serve the output folder locally, screenshot the local URL, compare. |
| **Component workshop** (for example Storybook) | Open the story for the changed component, screenshot it, compare. A story alone does not replace a check of the page it sits on when the change affects layout. |
| **Hosted previews only** (a project with no local dev server) | Once the user has pushed, or asked you to push, a feature branch: screenshot the **preview URL** → compare. Promote to production only after the user's explicit "ship it". |
| **CMS site with a page cache** | Screenshot the live URL **after the user purges the page cache (or with their OK to purge it)**, or the stale cache shows you the old page and you will verify the wrong thing. |
| **Email templates** | No URL to shoot. Render the HTML file directly in a browser. A real test send needs the user's go-ahead first, and only to an address they give you. Email is a listed surface in section 1, so it is in scope, not exempt. |

### "I don't know what URL shows my change"

This is the step most likely to stall you, so solve it the same way section 2 finds an
anchor: **from the code, not from memory.**

1. **Grep for where the component is imported/used.** The page that imports it is the
   route you need. (Section 8 already makes you enumerate every render site, so do this
   once and reuse the list.)
2. **Map the file path to the route.** Next.js App Router: `src/app/<route>/page.tsx`
   renders at `/<route>`. If the component appears in several routes, shoot the one a
   real user hits most, and say which you chose.
3. **A state with no URL** (a modal, an error state, an empty state, a loading skeleton)
   cannot be reached by navigating alone. With the user's agreement, drive the UI to that
   state in the user's real Chrome, through a browser MCP if one is available, and
   screenshot it there. If reaching it genuinely requires data you do not have
   (a specific account, a failed payment), say so plainly and name what is missing rather
   than silently skipping the check and declaring done.
4. **Logged-in surfaces** (an app dashboard) need a test account; ask the user for one.
   With the user's agreement, drive their real Chrome through a browser MCP if one is
   available; the bundled script
   has no session.

### If the screenshot shows a problem

Fix it and re-shoot. **Do not ship a render you have already seen is wrong**, and do not
report it as a caveat for the user to absorb. A defect you can see and can fix is a work item,
not a disclosure. Only an issue you genuinely cannot fix gets
surfaced, with the closest alternative named.

## 9. Comprehensive review format

When the user explicitly asks for a comprehensive review, read
[references/comprehensive-review-format.md](references/comprehensive-review-format.md) for the format.

## 10. Trigger this audit PROACTIVELY

After every UI change you make, run the
full audit BEFORE saying "ready to ship." Never wait to be asked for
the consistency check — DO IT FIRST as part of your normal completion
workflow.

Specifically: after a UI change but BEFORE the type-check/lint/build
step, run the code-level audit (sections 1-8.5). After the audit passes, run
type-check/lint/build, then follow steps 5-7 below.

Order of operations on every UI change:

1. Make the change
2. **Run full consistency audit (this skill, sections 1 through 8.5 — the
   code-level checks)**
3. Type-check + lint
4. Build (if navigation hooks / dynamic imports / Suspense touched)
5. Get a render to look at: the local dev server if the project has one;
   otherwise a push to a preview / feature branch, made only when the user
   asks for it (the auto-triggered audit never pushes on its own)
6. **🔴 RENDERED VERIFICATION (section 8.6) — screenshot the rendered
   result, READ it, write the comparison**
7. Hand the user the screenshot path and the comparison, and wait for an
   explicit "ship it" before promoting to production or saying "done"

Never skip step 2. Never skip step 6. Never reorder. If no render is reachable
without a push the user has not asked for, say so and stop short of done.

**Why 6 can sit after a preview push:** when a project has no local dev
server, the only rendered artifact that exists is the deployed preview.
Putting the visual check before that push would make it impossible to
perform, and an impossible step is one that quietly gets skipped. The
check sits between the preview push and the production promotion, so it
fits a preview-first workflow instead of fighting it.

## 11. When in doubt

Ask. "Should this card use the dashboard scale (text-base) or the
marketing scale (text-lg)?" is a BETTER question than guessing and
having to ship a fix later.

Never invent. Never assume. Always verify against a real sibling.

---

# Common mistakes to catch BEFORE shipping

These are the patterns this audit most often catches:

1. **Dashboard-undersized cards** — a smaller size and tighter padding
   (e.g. text-xs + py-1.5) than the project's CTA standard (e.g.
   text-sm + py-2)
2. **Wrong register on marketing** — the quiet narrative scale
   (text-base + a medium body color) on a card that is a feature
   showcase and should be loud (text-lg + the darkest body color)
3. **font-semibold where font-bold needed** — important headings need
   the full bold weight, not the medium-bold one
4. **text-stone-500 on body content** — this is a hint/timestamp color,
   not a body color. Body should be at least one step darker.
5. **Missed multi-render-site sync** — `replace_all` updates only one
   of two render sites, and the second branch ships broken
6. **Render order at bottom** — a new card appended to the bottom of
   the dashboard when the importance/rarity of the moment puts it at
   the top
7. **Hero anchored against a section, not against HomeHero** — a
   standalone marketing page (e.g. `/about`) whose hero is anchored
   against a mid-page section component (FeatureGrid /
   Testimonials / PricingTable) instead of against the homepage HomeHero.
   Result: the hero H1 ships one tier smaller than the homepage hero
   and breaks the type scale. Fix: hero anchor is ALWAYS the
   homepage hero component (rule 2.3). Don't downscale a hero just
   because the page feels "secondary."

8. **A visual change shipped without ever looking at it** — the full
   code audit runs (anchor diff, danger-pattern grep, render-order),
   every check passes, it is declared ready, and the page is never
   rendered. **#7 (hero) and #2 (register) can both ship this way
   even with the anchor read first:** a code-level anchor comparison
   does not catch them, and #1 and #4 are the same visual-only class.
   That is the signature of a code-only audit, and section 8.6 is the
   fix. **The tell: you are about to write "ready to ship" and you
   cannot name a screenshot file path.**

If you catch yourself making any of these, STOP and re-check the
anchor before continuing.
