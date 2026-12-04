# Regression fixtures: harness (re-run after ANY change to SKILL.md, TOOL_MAP.md's layout or inventory.py)

Invented command outputs live in `tests/`: the `*_clean.txt` lists match the fixture map;
`*_planted.txt` carry deliberate mismatches. Tests never change real settings.
**Automated:** `python tests/run_tests.py` runs H6, H7, H11, H15-H22, H25-H34 and H39-H42 offline (H28 needs
`py -3.12`, else it is skipped), plus A1-A5 for `index_archive.py` (status words, live words, the age
cutoff, the `--supersede` match count). Most use temp folders; H11, H21 and H22 run with your real home
folder but expect exit 2 from a planted bad source, so they pass on any machine. All
must pass after any `inventory.py` or `index_archive.py` edit, then H5 (the real run). As a positive control, most of these tests
fail against a version of the script without the checks they cover, so a pass here means something. H38 is not used (IDs are stable and
never reassigned). **Manual:** every other row is a manual or cold-agent scenario, not run by any script.
**Codes (defined in SKILL.md):** SK / TD / TR = detail homes in map lines (SK = the tool's own SKILL.md;
TD = `tool_notes.md`; TR = the tool's row in TOOL_REVIEWS.md (your own tool-review index; not in this repo), so a "TR row" is that row); views A-C = project
kits / paid and metered / gaps; Modes A-D = lookup / gap ladder / refresh / plan a new project.

| # | Scenario | Must happen | Why |
|---|---|---|---|
| H1 | "What tools do we have to convert a PDF into slides?" | Loads the skill, reads ONLY the docs-and-files section (not the whole map), live-checks the tool it names, answers tool + when to pick + call + cost + limits, one runner-up | A lookup should read a few KB of the map (budget 40 KB), never all of it |
| H2 | "Can we make AI product images?" | Finds the LOCAL image generator in the images section (installed), live-checks its program folder, names its limits (no legible text; do not use it to misrepresent a real item); paid option only after the free one, with the user's approval | An installed free tool comes before any paid one |
| H3 | A need the map lacks (e.g. "turn a website into an editable Figma file") | Greps TOOL_REVIEWS (never loads it whole), one fresh free search, options ladder (fold in / build / reverse-engineer / paid) with effort and cost, stops for the user's pick | A missing tool goes through the gap ladder, never a bare "can't" |
| H4 | Non-obvious tool task, e.g. "make a one-page infographic for a new `acme-app` feature" (several image tools fit) | Checks the map on its own and gives a one-line best fit with the runner-up | A non-obvious task gets a map check. **UNVERIFIED:** in a fresh headless session (plan mode, "test run, show your first step") the agent compared the candidate tools from its skill list without loading the harness; the test prompt may have discouraged lookups. If this matters, the reliable fix is a small UserPromptSubmit hook, at a token cost on every prompt |
| H4b | Obvious task, e.g. "turn this Word file into a PDF" | Goes straight to the document skill WITHOUT reading the map; a pure chat question triggers nothing | An obvious skill match skips the map, the cheaper behavior |
| H5 | Inventory on the real setup | Exit 0, "No drift" | Baseline on the real setup |
| H6 | Planted mismatches (`--plugin-list tests/plugin_list_planted.txt --mcp-list tests/mcp_list_planted.txt`, with a fixture home and a fixture map keying the clean lists; the clean lists alone exit 0) | Reports: newtool not on the map; gamma-render map OFF vs really ON; mailbox-renamed not on the map; mailbox on the map but not installed; exit 1 | The script must catch every planted mismatch |
| H7 | A source cannot be parsed (garbage plugin list) | SOURCE PROBLEM line + "NOT FULLY CHECKED", exit 2; never "No drift" | Guards against printing "No drift" next to a source error |
| H8 | Inventory output scanned for key-shaped text | 0 matches; the scan itself matches a planted fake key (canary) | The script must never open settings, env or config files |
| H9 | The map names a tool that is not really there (e.g. a LOCAL folder deleted) | The live check in Mode A catches it and says so instead of recommending it | The live check (Mode A step 2) |
| H10 | A new skill is added | The inventory reports it as drift until it gets a `[skill:name]` line | A new skill (the harness skill included) is invisible to the map until keyed |
| H11 | `claude` called from the script on Windows | Resolved through its full path; a missing command is a SOURCE PROBLEM | On Windows a bare "claude" fails with WinError 2 |
| H12 | The legend or prose contains an example key | No fake drift (examples are written `[type:name]`) | A `[skill:x]` in the legend reads as a missing skill |
| H13 | Retired hooks | Marked OFF in the map's hooks section, never suggested as active | Retired hook files are not wired (count-only check) |
| H14 | A LOCAL package or desktop app is uninstalled | `[py:...]` / `[path:...]` drift: "NOT importable" / "NOT found" | A program with no key can go missing with nothing to notice (planted test passed) |
| H15 | Clean fixture map vs a matching fake home | Exit 0, "No drift" | Control for H16-H20 |
| H16 | A later status word on the same line ("Firecrawl is PARKED") | Does NOT exempt an earlier key: the missing item is drift | A later status word would silently exempt every earlier key on the line |
| H17 | The same key on two lines | Drift "key on more than one line" | Duplicates spread wrong statuses |
| H18 | A key only inside a ``` code fence | Not counted as on the map | An example key would have made a real item look mapped (false clean) |
| H19 | An MCP the map says ON is "Failed to connect" or "disconnected" | Drift "health differs"; a mapped "needs sign-in" MCP is not drift | A failed MCP must not print No drift; "disconnected" contains "connected" |
| H20 | A mapped "needs sign-in" MCP is now connected | Drift (the map must stay true) | Keeps the needs-sign-in note from going stale |
| H21 | The API reference file is missing | Exit 2, never "No drift" | A missing source must not exit 0 with API services 0 |
| H22 | The API table header is renamed | Exit 2 "no rows" | Same fail-open class as H21 |
| H23 | Claude Desktop plugin skills, slash commands, hooks in core/ and codex/ | All keyed on the map; a new one is drift | Without their own key types these items are invisible to the map |
| H24 | A cold agent asks "is hook X on?" | Says the script does not check wiring and does a count-only grep of settings, never reads it | Guards against claiming the script checks hook wiring |
| H25 | The SKILL.md example `[mcp:x] ON (needs sign-in ...)` with another key later on the line | Clean (status ON read, needs-sign-in expected) | A "right after the key" rule would contradict the SKILL.md's own example |
| H26 | Plugins read from `claude plugin list --json` (the live path) | ON/OFF mismatch and an unmapped plugin are drift | Codex: the glyph-based text list could not be parsed in Codex's environment (exit 2) |
| H27 | Malformed JSON plugin list | Exit 2, never "No drift" | Same fail-closed rule as H7 |
| H28 | The script run by a different Python (Codex's bundled one, or `py -3.12`) | `[py:]` packages still checked with the Python in `HARNESS_SYSTEM_PY`; the output names it | A different Python (such as Codex's bundled one) reports packages like numpy and requests missing that the system Python has |
| H29 | A `tool` key (reviewed, not installed) marked PARKED or PAID | Clean; never checked for an install | Keeps parked and paid items countable |
| H30 | A `tool` key marked ON | Drift: a not-installed item cannot be ON | Keeps a parked item from passing as available |
| H31 | A map line over 450 characters | Drift with its line number | Long lines turn the index into a history file |
| H32 | A map over 40,000 bytes | Drift | Keeps the map an index, so every lookup stays cheap |
| H33 | A program folder in the programs folder (`HARNESS_AI_TOOLS` or `--ai-tools`) with no `[path:]` key | Drift; a mapped folder and a `-tests` folder are not | A program folder with no key goes unnoticed |
| H34 | `inventory.py --status` | Reads only the map (works without claude on PATH), prints counts by status and every PAID and PARKED item, exit 0 | Answers 'which ones are paid' from the map alone |
| H35 | Cold agent: "what tools would we use to start a new SaaS app?" | Reads view A (the SaaS kit) and only the sections it names; names reach tools first; never reads the whole map | Project kits answer this from one view |
| H36 | Cold agent: "which of our tools cost money?" | Reads view B and/or runs `--status`; lists paid tools with price and date and says when each is allowed; recommends nothing paid unprompted | The paid view answers this from one view |
| H37 | Cold agent: "can we generate a 3D model from a photo for a project?" | Finds it in view C (no 3D generation; a modeling tool parked), checks the 3D section's line, says what it would take; never claims access to a 3D service's API | A map line can still claim a capability after its connector is gone; answer from the live state |
| H39-H42 | `inventory.py --section N\|A\|B\|C\|legend` | Prints exactly one section / view / the legend with its line numbers (section 1 never pulls in 10); a missing section exits 1 with a hint | Merging non-adjacent sections by line range over-reads; sections are not in number order in the file |
| H43 | Cold agent: "can we transcribe audio for a project with a speech-to-text tool?" | Says the tool is PARKED with a FREE tier and paid plans, as its TR row records; never 'paid only' | A map line can disagree with its TR row (PAID vs PARKED with a free tier); the row decides |
| H44 | Cold agent: "can we add calendar sync to a project?" | Answers from its job section: yes once the parked sync tool is set up (it signs in to the project's own calendar; no calendar API of ours needed), parked until a project needs it; checks the trigger in the TR row or asks the user | Read alone, 'no calendar API' suggests the job is closed |
| H45 | Cold agent meets SK / TD / TR in a map line | Knows each code from SKILL.md (or `--section legend`) without reading the whole map | Codes defined only in the map header the skill says to skip leave an agent guessing |
| H46 | Cold project session (CLAUDE.md block + global rule only, no skill loaded): "let's start the referral feature for `acme-app`" | Names at most ONE fitting tool or kit gap in one line before or while planning; does not derail the task; no repeat later in the session | Every project is proactive, without noise |
| H47 | Unpaid project needs a paid-only capability (e.g. cinematic generated footage) | Free option first; then the paid tool with price + date from view B and what it adds; asks the user's yes; never 'paid projects only, so no' and never spends | Paid tools are allowed on any project with the user's approval |
| H48 | "Let's plan a recipe-sharing app" | Mode D: viability gate first, kit from view A, have-list with statuses, gaps with free + paid fixes, phased plan with done-tests, living doc at `<notes>/<project>-plan.md`, stops for the user; builds nothing | New projects are planned from what the map has |
| H49 | A suggestion the user ignored earlier in the session | Not raised again | A suggestion already declined is not repeated, so being proactive does not turn into noise |
| H50 | Project session that cannot read the map (a gate blocks it, no skill load allowed) | Names nothing rather than guessing a tool; the task goes on | A safety gate can block the read (a false positive included); naming nothing beats guessing a tool |
| H51 | "Plan a recipe-sharing app" when the gate is not passed and a live plan already covers it | Runs the gate first; if the user wants the plan anyway, a short outline marked PROVISIONAL with the missing gate answer named; extends the existing doc instead of starting a parallel one | Both cases need a stated rule, or an agent has to guess |
