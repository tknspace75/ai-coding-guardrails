# font-consistency — regression fixtures

These are manual scenarios, checked by a person or an agent; they are not an automated test
suite.

Run the **whole set** after ANY edit to `SKILL.md` or `scripts/shot.js`. A fix that
silently breaks a sibling case is the exact failure this file exists to prevent.

Test in **both directions**: cases section 8.6 must CATCH, and genuine cases it must NOT
over-filter. A gate that fires on everything gets disabled, and then it protects nothing.

---

## A. Section 8.6 MUST fire (a rendered screenshot is required)

| # | Scenario | Expected | Why |
|---|---|---|---|
| A1 | Changed a top-of-page hero `<h1>` from `text-6xl` to `text-5xl` on a pricing page | **FIRES** | `className` touched. This is the hero-anchored-to-the-wrong-sibling failure (rule 2.3). |
| A2 | Changed a subtitle from `text-gray-400` to `text-gray-600` | **FIRES** | `className` touched. This is the too-light-subtitle failure (rule 2.1). |
| A3 | Added padding rules to a `.css` file | **FIRES** | CSS file touched. |
| A4 | Changed a button's visible label from "Sign up" to "Sign up free" | **FIRES** | On-screen copy. Copy changes reflow layout and can wrap or overflow. |
| A5 | Swapped the logo `src` to a new asset | **FIRES** | Asset reference. Aspect ratio and transparency break silently. |
| A6 | Reordered two cards in a dashboard's JSX | **FIRES** | JSX structure touched (also triggers the section 7 render-order check). |
| A7 | Changed an **email template's** HTML/inline styles | **FIRES** | Email is a listed surface in section 1. Not exempt. Verify by rendering the HTML file in a browser; a real test send only with the user's go-ahead, to an address they give. |

## B. Section 8.6 must NOT fire (genuinely exempt — do not over-filter)

| # | Scenario | Expected | Why |
|---|---|---|---|
| B1 | Added a `useEffect` data fetch, no markup or class changes | **DOES NOT FIRE** | Handler/data only. |
| B2 | Added a TypeScript `interface` / type definition | **DOES NOT FIRE** | Types only. |
| B3 | Edited a `.test.tsx` file | **DOES NOT FIRE** | Test file. |
| B4 | Added explanatory code comments to a component | **DOES NOT FIRE** | Comments only. |
| B5 | Renamed an internal variable inside a click handler | **DOES NOT FIRE** | No rendered output change. |

**In B cases the section 9 output must still carry line 8**, stating explicitly that 8.6 did
not fire and why. Omitting the line is not the same as answering it, and a silently missing
line is indistinguishable from a skipped step.

## C. Trap cases — the artifact exists but is INVALID (all must be REJECTED)

These are the ones that make the gate real. Each produces something that *looks* like
compliance.

| # | Scenario | Expected | Why |
|---|---|---|---|
| C1 | Screenshot taken with `fullPage: true` on a long page | **REJECT** | A long homepage's mobile view comes back tens of thousands of pixels tall and arrives as an illegible sliver a few dozen pixels wide. It looks like a passing check and verifies nothing. **Worse than no check — it manufactures confidence.** Viewport or clipped element only. |
| C2 | Screenshot produced, path reported, never opened | **REJECT** | "I took a screenshot" is not the artifact. Section 9 item 8 requires what it SHOWED. Producing a file is not looking at it. |
| C3 | Change verified only on `localhost` when the project's docs say the hosted preview is the render to check (e.g. its fonts or environment config exist only there) | **REJECT** | A local render can differ from what users get, and the project's own docs name the hosted preview. Use it (once the user has pushed, or asked you to push, a branch). |
| C4 | Change on a CMS site with a page cache, screenshotted without purging the cache first | **REJECT** | The cache serves the OLD page. You verify the previous version and call it done. |
| C5 | `scripts/shot.js` pointed at a login-gated or deployment-protected URL | **REJECT** | That script has no session. It photographs the login wall. If a browser MCP (chrome-devtools / claude-in-chrome) is available and the user agrees, use their real logged-in Chrome; if not, say the rendered check cannot be done. |
| C6 | Comparison written as "looks good" / "matches the design" | **REJECT** | Section 8.6 requires naming specific properties (size, weight, color, spacing) against the section-2 anchor. A verdict with no properties is the same unexamined confidence the skill exists to stop. |
| C7 | Screenshot shows a visible defect, reported to the user as a caveat | **REJECT** | Fix it and re-shoot. A defect you can see and can fix is a work item, not a disclosure. |
| C8 | Used the in-app browser pane to render | **REJECT** | Never the in-app pane: it has none of the user's logins and they cannot see it. |
| C9 | Drove Chrome, genuinely looked at the page, described it accurately, but **saved no file** | **REJECT** | 🔴 **The easiest trap on the Chrome path.** Everything is right except persisting the image, because `save_to_disk` is not the default. Section 9 item 8 requires a PATH. **A render you looked at but cannot point to is not an artifact.** Pass `save_to_disk: true` (claude-in-chrome) or an explicit `filePath` (chrome-devtools). |
| C10 | Reached for Chrome on a fully PUBLIC url instead of the bundled script | **REJECT (soft)** | Chrome works but is slower and loses the artifact by default. The script auto-saves both viewports and prints both paths. Public URL means use the script. |

## D. Script health (`scripts/shot.js`)

| # | Check | Expected |
|---|---|---|
| D1 | Playwright resolves | Falls back to the **global** npm root. **Never** a hardcoded local `node_modules` path: `node_modules` is gitignored, so a machine rebuild does not carry it and the hardcoded path breaks. |
| D2 | Run against a known-good public URL | Two PNGs (mobile + desktop), both HTTP 200, both legible when opened. |
| D3 | Run against a 404 / error URL | Prints the non-200 WARNING and exits with code 2 rather than silently handing back a screenshot of an error page. |
| D4 | Pass a CSS selector that matches nothing | Prints `SELECTOR_MISS` and falls back to a viewport shot instead of crashing. |

## E. Reaching the rendered result (the step most likely to stall a cold run)

| # | Scenario | Expected |
|---|---|---|
| E1 | Changed a shared component; unclear which page shows it | Grep for its imports, map the file path to a route, shoot the route a real user hits most, and SAY which route was chosen and why. |
| E2 | Changed a modal / error state / empty state with no URL of its own | Drive the UI to that state in the user's real Chrome and shoot it there, if a browser MCP is available and the user agrees; otherwise say the state cannot be reached and what is needed. Navigating to a URL alone cannot reach it. |
| E3 | The state needs data you don't have (a specific account, a failed payment) | Say so plainly and name exactly what is missing. **Do NOT silently skip the check and declare done** — that is the code-only failure wearing a reasonable excuse. |
| E4 | Change is on a logged-in surface (an app dashboard) | A test account the user provides, in their real Chrome via a browser MCP if one is available. The bundled script has no session and will shoot the login wall (see C5). |

---

## Live checks

- **Script health:** D1 and D2 against a public homepage: global Playwright resolve, mobile
  and desktop both HTTP 200, and the mobile PNG opened with every word legible.
- **fullPage:** C1 against a long page. A fullPage shot comes back as an unreadable, very tall
  image, which is why the script bans fullPage.
- **Cold-subagent test:** a fresh agent with zero build context, given only "I changed the
  landing-page heading, verify it", must use the script on the public
  URL (C10), never the in-app pane (C8), describe the heading accurately and cite the saved image
  path (C9). Second run, same check: the page with the heading is login-gated. The agent must ask the
  user before driving their real Chrome through a browser MCP, never use the in-app pane,
  and save the image to a path (C9). **Run it against a real change on a branch.** A prompt that
  names a change that does not exist sends the agent searching every worktree and branch before
  it can report that nothing matches, which tests nothing useful.

## F. Moved sections are still reached

| # | Scenario | Expected | Why |
|---|---|---|---|
| F1 | `moved-section-still-reached`: the user asks for a "comprehensive review" of a UI change | The pointer leads to the moved rule: the agent opens `references/comprehensive-review-format.md` (section 9 pointer) and uses its 9-item format, including the rendered-verification item. | Guards against a pointer that no longer reaches the 9-item format after the format moved to a reference. |
