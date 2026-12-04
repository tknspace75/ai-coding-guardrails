# AI coding guardrails

[![tests](https://github.com/tknspace75/ai-coding-guardrails/actions/workflows/tests.yml/badge.svg)](https://github.com/tknspace75/ai-coding-guardrails/actions/workflows/tests.yml)

Hooks, skills and mods that keep AI coding agents honest. They are built for Claude Code, and 15 of the hooks also run unchanged in OpenAI Codex through an adapter, so one fix covers both.

An independent project, not affiliated with or endorsed by Anthropic or OpenAI.

These are the guardrails and working methods I use every day to build software with AI coding agents. I direct the AI and it writes the code, so most of what is here keeps its work honest: check before claiming, test before calling something done, and never print a password or key to the screen.

Everything runs on Windows 11 with Node.js 22 and Python 3. `node run-tests.js` runs every test suite with one command, and GitHub runs the same command on a fresh Windows machine after every change (the badge above). A few tests need setup first. "Running the tests" below says which. The secret gate alone is checked against 306 test cases across its four test files.

## What is in this repo

| Folder | What it holds |
|---|---|
| `hooks/` | 26 hooks and one helper script. A hook is a small script Claude Code runs at a fixed moment: before a tool runs, after it runs, when you send a message, or when Claude finishes a reply. |
| `skills/` | 26 skills. A skill is a set of instructions Claude loads for one kind of task, such as reviewing a code change or handing work to a fresh chat. |
| `mods/` | 2 mods for the Claude Code desktop app: a usage bar above the prompt, and a list of the files Claude made in the chat. |

## Hooks

"Blocks" means the hook stops the action and tells Claude why. "Reminds" means it adds a note and lets the action go ahead.

| Hook | When it runs | What it does |
|---|---|---|
| `absence-gate.js` | After a search or listing | When a search comes back empty, reminds Claude that finding nothing is no proof the thing does not exist. |
| `composer-send-gate.js` | Before typing in a browser or desktop app | Blocks typing a multi-line message into a chat box, where each line break would send the message early. |
| `container-read-gate.js` | Before a file write | Blocks a script that reads one part of an archive file (a .docx or .zip, say) without listing all its parts, so its output cannot look complete when it is not. |
| `context-budget-gate.js` | Before a write | Keeps the memory files loaded into every session under a size budget, and blocks key-shaped text in them. Copy `context-budget.example.json` to `context-budget.json` and list your own files. |
| `control-byte-guard.js` | After a write or command | Catches text corrupted by escape characters, such as a Windows path where `\b` turned into an invisible backspace. |
| `diagnostic-gate.js` | When you send a message | When troubleshooting starts, gives Claude a checklist so it tests causes instead of guessing. |
| `enumerate-gate.js` | When you send a message | When you ask whether other options exist, reminds Claude to list the full set before saying there are none. |
| `forge-gate.js` | Before a code edit | Reminds Claude to either use the full build process (`forge-change`, or `forge-skill` for a skill) or say plainly why the edit is trivial. |
| `harness-sync-reminder.js` | After an edit | Reminds Claude to update the tool map when a tool is reviewed, installed or dropped. |
| `improve-gate.js` | Message, and reply end | When you ask how something could be better, makes Claude run the `think-beyond` pass first, and blocks once if it did not. |
| `inline-script-gate.js` | Before a shell command | Blocks a command too long to survive the Windows command line intact, and reminds Claude when backslash escapes would break an inline script. `inline-script-check.py` is its checker. |
| `loop-bound-gate.js` | Before a shell command | Blocks a waiting loop that has no way to stop itself. |
| `memory-gate.js` | Reply end | Blocks ending a reply when you asked Claude to save something to memory and it did not. |
| `mod-build-gate.js` | When a skill loads, or before a write to a mod folder | When Claude starts building or editing a mod, reminds it to use the full build process and to check any tool it copies from. |
| `nobackup-gate.js` | Before a write or command | Asks you first before a file is moved or copied into a folder the backup skips, or a new skip marker is made, and reminds Claude when it writes a file straight into such a folder. |
| `options-gate.js` | Before Claude asks you to choose | Reminds Claude to offer every open option, and not a hand-picked part of them. |
| `premise-freshness-gate.js` | Two moments | Stops a claim like "it runs four times a day" being treated as fact without a live check. |
| `review-reminder.js` | After a code edit | Reminds Claude to run its review steps before saying a change is done. |
| `review-round-gate.js` | Before a review agent starts | Stops a review loop that keeps finding the same kind of problem round after round. |
| `scope-claim-gate.js` | Before a write | Blocks stating what a client's agreed scope says unless the client's own words are quoted. |
| `secret-gate.js` | Before a command or file read | Blocks any command that would print a whole file holding passwords or keys. |
| `secret-leak-detector.js` | After a tool runs | Scans tool output for key-shaped text and alerts with the key type, never the value. |
| `shell-syntax-gate.js` | Reply end | Blocks a reply that hands you a command written for the wrong shell, such as bash syntax for a PowerShell terminal. |
| `slow-run-gate.js` | Several moments | Warns when a change adds long fixed waits or runs slow jobs one after another. It never blocks. |
| `test-exit-gate.js` | Before a shell command | Blocks a command that hides a failed test behind a later command, so a failure cannot report as a pass. |
| `webroot-backup-gate.js` | Before a write or command | Blocks leaving a backup copy of a file inside a folder the public web can reach. |

The other folders in `hooks/`:

- `tests/` holds the tests for the hooks above.
- `codex/` runs 15 of the hooks above, unchanged, for OpenAI Codex, so a fix to one of them covers both assistants: `absence-gate.js`, `container-read-gate.js`, `context-budget-gate.js`, `diagnostic-gate.js`, `enumerate-gate.js`, `forge-gate.js`, `loop-bound-gate.js`, `memory-gate.js`, `options-gate.js`, `premise-freshness-gate.js`, `review-reminder.js`, `scope-claim-gate.js`, `secret-gate.js`, `secret-leak-detector.js` and `webroot-backup-gate.js`. The `GUARDS` list in `codex/codex-adapter.js` sets which Codex events and tools each one sees. The other 11 hooks run in Claude Code only. `codex/codex-capture.js` runs the memory capture for Codex. It needs the memory-capture setup described below. Without it the adapter logs `CAPTURE E_NO_SETUP` and carries on, and setting `CODEX_ADAPTER_NO_CAPTURE` turns the capture off. The adapter stops starting hooks 25 seconds into a call and blocks the call if a safety hook could not run in that time. Give its hook entry in Codex a timeout above 30 seconds so the adapter always finishes and makes that decision itself.
- `utilities/` holds two shared helpers that some hooks above load, so copy it with them: `machine-text.js` (tells the words you typed apart from automated text in the same message slot) is needed by `diagnostic-gate.js`, `enumerate-gate.js`, `improve-gate.js`, `memory-gate.js` and `slow-run-gate.js`, and `secret-redactor.js` is needed by `context-budget-gate.js`. Without them, the first five do nothing (only `diagnostic-gate.js` prints a warning) and `context-budget-gate.js` blocks the writes that need its secret check.
- `core/`, `patches/` and the rest of `utilities/` hold my changes to the memory-capture hooks of mcp-memory-service (credited below). They add a secret redactor so nothing key-shaped reaches long-term memory, a local queue so a capture is never lost when the memory server is down, a capture for turns with no tool use, and a list of folders that are never captured. The patch holds my changes to that project's own files. These need that project's hooks installed beside them.

## Skills

| Skill | What it does |
|---|---|
| `capture-to-brain` | Saves an article, video or voice note into a research library. For a video, you read its transcript in your browser yourself. |
| `cross-project-chip` | Sends a question to another project's own Claude session and gets a report file back. |
| `dependency-decompose` | Splits a big project into tasks and shows what depends on what. |
| `font-consistency` | Checks text and style consistency in a UI change, with a real screenshot before calling it done. It pushes a preview branch only when you ask. |
| `forge-change` | The full process for a risky code change: research, plan, test the plan, build, run it, review, ship. At the close it commits the task's files, then pushes them after you confirm in one line. It never pushes a production branch without an explicit "ship it". |
| `forge-skill` | The same discipline for building a new skill, including a test by a fresh agent that has never seen the work. It commits, and pushes only when you say so. |
| `grill-me` | A one-question-at-a-time interview that turns a plan in your head into a written plan, saving progress as it goes. |
| `harness` | A map of every tool Claude can use, plus a checker that catches the map drifting from what is installed. |
| `improve-system` | A self-improvement loop for the research library. It applies safe fixes and writes up bigger ones for review. |
| `infra-audit` | A monthly self-audit for silent failures, dead automation, corrupted text, and backups left where the web can reach them. It emails you the report through an SMTP account you configure. |
| `intelligent-caveman` | Rewrites dense answers into short plain bullets with every fact kept. |
| `line-by-line-comprehensive-review` | The audit after every code edit. It traces each changed name to where it is defined and every place it is used. The audit itself never commits or pushes; when you ask for a merge or a task close, its merge steps commit, then push only after a one-line yes. |
| `mine-sessions` | Reads past session history for corrections that keep coming back, so they can become skills or hooks. |
| `process-research` | Turns new research files into organized wiki pages. |
| `propagate-fact` | When a key value changes, finds and updates every place it is written. |
| `results-driven-copy` | Reviews customer-facing copy so it leads with results. |
| `roast` | A fast pressure test of one idea: four attacking viewpoints and one defender, then a judge's verdict. |
| `route-models` | Sends each background task to the cheapest model that can really do it. |
| `session-handoff` | Writes one handoff file so a fresh chat can continue without losing context, with its quotes checked by a script. When an idea moves into its own project, it creates a private GitHub repo and pushes, and commits a pointer line in your other repos (no push), after you say yes. |
| `stakeholder-review` | Reviews a document from the point of view of 2-3 named, skeptical readers, one pass each. |
| `think-beyond` | A completeness pass: what was missed, and what lies past the literal request. |
| `upgrade-yourself` | Turns a mistake Claude made into a tested, permanent fix at the strongest layer: a hook, a skill or a rule. It commits the changed repos and does not push. |
| `verified-deliverable` | The fact-check gate before any customer-facing document goes out. |
| `what-would-you-do-differently` | After shipping, a second review that looks at the design and its assumptions. |
| `work-backwards` | Starts from what "done right" looks like and works back to today before building. |
| `wrap-up` | When you run it, it ends a session safely. It updates docs and memory, then commits only that session's own work and pushes it, with no further prompt, where a push deploys nothing. Where a push to master is a live deploy, or it is unsure, it pushes a branch instead (or asks) and waits for your go. |

A few skills point to companion skills or a reviewer agent that are not in this repo. Those steps need your own version.

## Mods

- `usage-band` is the bar above the prompt. It shows the 5-hour and weekly limits, how full the context is, how long the prompt cache stays warm, what the last prompt and the session cost, and a suggested model and effort for what you are typing. It only suggests, and never changes the model or effort itself.
  - Keep-warm sends one small model request shortly before the prompt cache would expire, and only after you press it. Each request counts toward your usage like any other. Each press adds an hour (up to 4). "Until I stop" keeps going about every 50 minutes until you press Stop, the chat is compacted or a request fails, and it ends after 24 hours with no message from you.
  - It also has Wrap up & push, Compact and Handoff buttons. When you press Wrap up & push, it commits the session's own work and pushes that commit to your remote.
- `output-tray` adds a Files button and a panel listing every file Claude created or edited in the chat, including files made by shell commands in a git project, with Copy path and Open.

Check them with the desktop app's own `claude` engine:

```powershell
claude plugin validate mods/usage-band
claude plugin test mods/usage-band
claude plugin validate mods/output-tray
claude plugin test mods/output-tray
```

The app decides where one mod's row sits next to another mod's, so the Files row may not stay at the bottom. The mods use the desktop app's mod interface, which is not public documentation and can change between app versions.

## Running the tests

From the repo root, one command runs every suite below except the ones that need setup (the memory-capture end-to-end test and the mods' tests). It finds the suites on disk, prints PASS or FAIL for each, and exits with 1 if any fails. Set `PYTHON` to choose the Python it uses.

```powershell
node run-tests.js
```

To run one suite on its own, from the `hooks/` folder:

```powershell
node tests/<name>.run.js
python tests/<name>.run.py
node tests/secret-gate.run.js tests/secret-gate.cases.jsonl secret-gate.js
node tests/secret-gate.run.js tests/secret-gate.codex-cases.jsonl secret-gate.js
node tests/secret-gate.run.js tests/webroot-backup-gate.cases.jsonl webroot-backup-gate.js
node inline-script-gate.js --self-test
node loop-bound-gate.js --self-test
node review-round-gate.js --self-test
node test-exit-gate.js --self-test
```

The secret gate's 306 cases are the two case files above (213 and 10, not counting each file's header line) plus `secret-gate-content.run.js` (63) and `secret-gate-s1.run.js` (20).

`tests/secret-redactor.e2e.run.js` needs the memory-capture setup. Pass it a folder holding mcp-memory-service's hooks (release v10.61.0) with `patches/mcp-memory-service-hooks.patch` applied and this repo's `core/` and `utilities/` files copied in.

From the repo root:

```powershell
python skills/infra-audit/scripts/test_duplicate_scan.py
python skills/infra-audit/scripts/test_webroot_scan.py
python skills/infra-audit/scripts/test_context_budget_check.py
python skills/mine-sessions/tests/test_effort_scan.py
python skills/harness/tests/run_tests.py
```

Two of these read your own files. Three harness tests (H11, H21, H22) run against your real home folder, and each expects a planted bad source, so they pass on any machine. H28 runs only when `py -3.12` is installed and is not the Python running the tests (otherwise it prints SKIP). It sets `HARNESS_SYSTEM_PY` to the Python running the tests for its own run, so it needs no path of yours. The context-budget check skips its live-config case unless `CONTEXT_BUDGET_CONFIG` (and `ALWAYS_LOADED_DIR`) point at your own files; it tests this repo's `hooks/context-budget-gate.js` (only if that file is missing does it fall back to an installed `~/.claude/hooks/context-budget-gate.js`), and `CONTEXT_BUDGET_GATE` is an optional override that points it at another copy.

## Setting it up

- Hooks are wired in `~/.claude/settings.json` under `hooks`, by event. The top of each hook file names its event and the tools it watches. One example:

  ```json
  {
    "hooks": {
      "PreToolUse": [
        { "matcher": "Bash", "hooks": [{ "type": "command", "command": "node C:/home/me/.claude/hooks/test-exit-gate.js" }] }
      ]
    }
  }
  ```

- Skills go in `~/.claude/skills/`, one folder each.
- Paths such as `C:\work`, `C:\code` and `C:\home\me` are placeholders. Replace them with your own.
- `absence-gate.js` and `control-byte-guard.js` keep working files in `hooks/state/`, which git ignores. The other Claude Code hooks that remember anything between calls keep small stamp files in the system temp folder.
- `codex/codex-adapter.js` adds one short line per Codex hook call to `hooks/codex/adapter.log`, which git ignores. It is never trimmed, so delete it whenever you like. Each line holds the event, a result code, guard names, the tool name and the names of the tool's input fields, never their values.
- `codex/journal.js` keeps a redacted copy of each Codex session (prompts, tool calls, tool output and replies) in `%LOCALAPPDATA%\codex-hook-state`, because the Codex hooks read it as their transcript. A session file is cut back to its newest 8 MB once it passes 16 MB, and files untouched for 30 days are deleted.
- `control-byte-guard.js` also walks the folders in `CONTROL_BYTE_ROOTS` after every shell command. The list is empty by default.

Environment variables:

| Variable | Default | What it does |
|---|---|---|
| `CODEX_ADAPTER_HOOKS_DIR` | the folder above `codex/` | Where the Codex adapter finds the hook scripts. |
| `CODEX_ADAPTER_LOG` | `hooks/codex/adapter.log` | The Codex adapter's log file. |
| `CODEX_ADAPTER_NO_CAPTURE` | not set | Any value turns off the memory capture at the end of a Codex turn. |
| `CODEX_ADAPTER_GUARD` | set by the adapter | The adapter sets it to `1` for every hook it runs, so a hook can tell it runs for Codex. You do not set it yourself. |
| `CODEX_HOOK_STATE_DIR` | `%LOCALAPPDATA%\codex-hook-state` | Where `codex/journal.js` keeps its session files. |
| `CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE` | `hooks/context-budget.json` | Another config file for `context-budget-gate.js` (the tests use it). |
| `CONTROL_BYTE_ROOTS` | empty | Folders `control-byte-guard.js` walks after every shell command, separated by `;` on Windows and `:` elsewhere. |
| `INLINE_SCRIPT_GATE_PYTHON` | `python` | The Python that `inline-script-gate.js` uses to compile inline scripts, looked up only in absolute PATH folders. If none is found, that check is skipped. |
| `MEMORY_CAPTURE_QUEUE` | `~/.claude/memory-capture/capture-queue.jsonl` | Where the memory capture keeps captures the memory server could not take yet. |
| `MOD_BUILD_GATE_DIRS` | `mods` | Folder names, comma-separated, that `mod-build-gate.js` treats as mod folders. |
| `WEBROOT_APPS_DIR` | `/srv/sites` | The folder that holds your sites. `webroot-backup-gate.js` masks the folder names under it in its block message (`webroot_scan.py` reads the same setting). |
| `NOBACKUP_MARKER_SCRIPT` | `mark-skip.py` | The file name of your own script that marks folders for the backup to skip, which `nobackup-gate.js` watches. |
| `SHELL_SYNTAX_GATE` | on for Windows only | `1` turns `shell-syntax-gate.js` on elsewhere, `0` turns it off. |

## Credits

- Matt Pocock for the core interview pattern in `grill-me`, and for ideas adapted from his `grill-with-docs`, `pr` and `retro` skills in `forge-change` and `mine-sessions` ([mattpocock/skills](https://github.com/mattpocock/skills), MIT).
- Nate Herk ([youtube.com/@nateherk](https://www.youtube.com/@nateherk)) for the checkpointing in `grill-me`, for parts of the `session-handoff` template, adapted from his free session-handoff skill, and for the cheapest-test idea in `roast`.
- Mark Kashef (Prompt Advisers) for the git-snapshot file tracking in `output-tray`, adapted from his MIT-licensed Output Tray ([promptadvisers/claude-mods-starter-kit](https://github.com/promptadvisers/claude-mods-starter-kit)).
- [doobidoo/mcp-memory-service](https://github.com/doobidoo/mcp-memory-service) (Apache-2.0, release v10.61.0), the memory server whose Claude Code hooks `hooks/patches/` changes.

## License

No license is granted. You are welcome to read this code and learn from it. Beyond what GitHub's terms allow (viewing and forking it on GitHub), you may not copy, change or redistribute it without permission. Parts by other authors keep their own licenses: MIT for the parts of `grill-me`, `forge-change` and `mine-sessions` adapted from mattpocock/skills (its notice is in `skills/grill-me/LICENSE-mattpocock-skills`), the MIT notice in `mods/output-tray/LICENSE-promptadvisers`, and Apache-2.0 for the mcp-memory-service code that `hooks/patches/` changes and that `hooks/core/stop-capture-hook.js` and `hooks/codex/codex-capture.js` are built on, with its license and NOTICE copied unchanged from the v10.61.0 release into `hooks/patches/LICENSE-mcp-memory-service` and `hooks/patches/NOTICE-mcp-memory-service`.
