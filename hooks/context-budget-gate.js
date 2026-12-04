#!/usr/bin/env node

/**
 * context-budget-gate.js -- PreToolUse (Edit|MultiEdit|Write)
 *
 * WHY THIS EXISTS
 * ---------------
 * The @-loaded rules files (your own always-loaded rules files; not in this
 * repo) load into EVERY session of EVERY project. Bytes there are a
 * recurring token cost paid before any work starts.
 *
 * These files drift upward. The easiest place to write a new lesson is straight
 * into the auto-loaded file, not into its on-demand companion, so the file creeps
 * upward one small addition at a time, and nothing notices until someone
 * measures it.
 *
 * A memory note cannot hold this line: a size rule written in the same files is
 * subject to the same drift. Per the enforcement ladder, a limit that must
 * hold on every write is enforced as a harness hook.
 *
 * WHAT IT DOES
 * ------------
 * Denies an Edit/Write that would GROW one of the budgeted files past its
 * configured budget. The budget never blocks a shrinking or neutral edit, so cleanup
 * and relocation always pass. Budgets live in context-budget.json; raising one is a
 * deliberate, visible act.
 *
 * TWO WAYS A FILE GETS MATCHED (a project's own CLAUDE.md can grow just as large
 * as a shared file, so both kinds are covered):
 *   - cfg.files  -- matched by BASENAME, but only inside a path containing
 *     "always-loaded" (the folder that holds the always-loaded rules files):
 *     many files could share that basename across projects; the directory
 *     requirement is what keeps the match scoped to the intended ones.
 *   - cfg.paths  -- matched by EXACT absolute path, no directory requirement.
 *     For a single specific file elsewhere (a project's own CLAUDE.md/
 *     AGENTS.md) where basename-matching would be too broad -- "CLAUDE.md"
 *     is the filename in many unrelated project folders.
 *     A cfg.paths entry ALSO matches the same file inside that project's git
 *     worktrees: <project root>/.claude/worktrees/<name>/<same relative path>,
 *     where Claude Code puts session and agent worktrees. Without this, the
 *     exact match never sees a worktree copy, so the file can grow there with
 *     no gate firing, and a normal merge carries that growth to master.
 *     <name> is exactly one directory name, never "." or "..". cfg.files needed no change: its
 *     basename + "always-loaded" test already matches a worktree copy.
 *     Worktrees placed anywhere else (a bare `git worktree add ../x`, or the
 *     Superpowers skill's `.worktrees/` fallback) are NOT matched.
 * An exact path match is checked first (most specific), then a worktree copy
 * of a cfg.paths file, then the basename+directory match.
 *
 * DESIGN CONSTRAINTS (deliberate, do not "simplify" these away)
 * ------------------------------------------------------------
 * - FAIL OPEN ON MISSING DATA, FAIL CLOSED ON A REAL ERROR. A missing or
 *   unparseable context-budget.json, or a target file that cannot be read, skips the
 *   budget check and allows the write (the secret check still runs). A crash,
 *   unparseable hook input, or the 3 s timer BLOCKS the write (exit 2, see
 *   failClosed below); Bash and PowerShell stay open as the repair path.
 *   The timer cannot fire while a synchronous file read is stuck (for example on
 *   a slow network path); that case is left to the settings.json timeout and
 *   onFailure setting described at failClosed.
 * - NEVER reads or echoes file CONTENT into output. It reports sizes only.
 *   (Edit deltas do read the file to count occurrences, but nothing from it is
 *   ever printed.)
 * - cfg.files matching requires BOTH the basename AND the always-loaded
 *   directory segment, so an unrelated file of the same name in some other
 *   project is not gated by it. cfg.paths matches one exact file, plus that
 *   same file in the project's own worktrees, and is scoped by construction
 *   -- see "TWO WAYS A FILE GETS MATCHED" above.
 *
 * KNOWN GAP -- SHELL WRITES ARE NOT GATED (deliberate, but know about it).
 * This hook matches Edit|MultiEdit|Write only, so a write made through the shell
 * is not checked against the budget. A script is the natural tool for a bulk relocation, and gating Bash would
 * block the very cleanup the deny message tells you to do. The matcher would
 * also have to inspect arbitrary shell text to tell a growing write from a
 * shrinking one, which is not reliably decidable. Accepted because the
 * documented growth vector is Claude editing the file via Edit/Write, which IS
 * gated. If a future audit finds these files growing with the hook wired
 * and green, a script-based writer is the first thing to suspect.
 * A git merge is a shell write too: two copies that each stay under budget can
 * merge into one that is over it, because this hook judges each copy alone.
 *
 * SINGLE SOURCE OF TRUTH: context-budget.json holds the numbers. The audit skills
 * POINT here rather than restate figures, because restated copies drift apart.
 *
 * SETUP: copy context-budget.example.json to context-budget.json next to this hook and
 * list your own always-loaded files (or point CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE at it).
 * The monthly checker (skills/infra-audit/scripts/context_budget_check.py) has its own
 * default path: set its CONTEXT_BUDGET_CONFIG to the same context-budget.json so the two
 * read one file.
 */

const fs = require('fs');
const path = require('path');

// FAIL-CLOSED: when this gate errors or runs past its 3 s timer it BLOCKS the write.
// Exit 2 blocks on PreToolUse even if the message is lost. For crashes or hangs this code cannot
// catch (the timer cannot fire while a synchronous file read is stuck), set timeout 5 and
// onFailure "block" on this hook in your settings.json (onFailure, "Command hook fields" in the Claude Code hooks docs, v2.1.295+).
// Repair path: Bash and PowerShell are not matched by this gate.
function failClosed(why) {
  try {
    process.stderr.write(
      'context-budget-gate.js BLOCKED this write because the gate itself failed (' + why + '), not ' +
      'because the write looked wrong. Tell the user, fix the gate (Bash and PowerShell still work), ' +
      'then re-run the fixtures: python -I ' + path.join(__dirname, 'tests', 'context-budget-gate.run.py'));
  } catch (_) { /* exit 2 still blocks */ }
  process.exit(2);
}

const guard = setTimeout(() => failClosed('it ran past its 3 s limit'), 3000);

// SECRET CHECK. Budgeted files and every .md in the always-loaded folder
// load into every session, Codex sessions included, so a credential written
// there is the widest leak possible. An Edit/Write whose NEW text contains a
// key-shaped string is denied, whatever its size. The rules are the capture hooks'
// (utilities/secret-redactor.js): if masking would change the new text, it holds a
// key. Only the key TYPE is ever reported, never the value. Blocks rather than
// masks, because these files are hand-written: the writer must fix the text.
// If the redactor cannot load, a write that needs the secret check is BLOCKED.
// Writes to other files are not affected. Same KNOWN GAP as
// the budget: shell writes are not checked.
let redactSecrets = null;
try {
  ({ redactSecrets } = require('./utilities/secret-redactor'));
} catch (e) {
  redactSecrets = null;
}

// Labels of secrets the new text would introduce (empty = clean). Existing
// [REDACTED:...] tags are unchanged by masking, so they never count.
function secretLabels(texts) {
  if (!redactSecrets) failClosed('its secret checker utilities/secret-redactor.js did not load');
  const labels = new Set();
  for (const t of texts) {
    if (typeof t !== 'string' || !t) continue;
    const masked = redactSecrets(t);
    if (masked === t) continue;
    const before = new Set([...t.matchAll(/\[REDACTED:([^\]]+)\]/g)].map((m) => m[1]));
    for (const m of masked.matchAll(/\[REDACTED:([^\]]+)\]/g)) {
      if (!before.has(m[1])) labels.add(m[1]);
    }
    if (!labels.size) labels.add('credential');
  }
  return [...labels];
}

function secretReason(name, labels) {
  return [
    'CONTEXT-BUDGET-GATE blocked this write: secret-shaped text.',
    '',
    'The new text for ' + name + ' contains: ' + labels.join(', ') + '.',
    '(Types only -- this hook never prints the value.)',
    '',
    'This file is auto-loaded into every session (or sits beside the files that are),',
    'so a key written here reaches every project and Codex. Remove the value and',
    'name the file and variable that hold it instead, e.g. "stored in web-app/.env.local as MAIL_API_KEY".',
    'If this is a real key that was pasted anywhere, tell the user so they can rotate it.',
  ].join('\n');
}

// Optional: points the gate at another config (tests use it for fixtures).
const CONFIG_PATH = process.env.CONTEXT_BUDGET_GATE_CONFIG_OVERRIDE
  || path.join(__dirname, 'context-budget.json');

// A cfg.files entry only matches if the path ALSO contains this segment.
// cfg.paths entries match the exact path and ignore this entirely.
const REQUIRED_DIR_SEGMENT = 'always-loaded';

// A git worktree sits at <project root>/.claude/worktrees/<name>/ and holds the
// same files at the same relative paths as the main checkout.
const WORKTREE_SEGMENT = '/.claude/worktrees/';

function allow() {
  clearTimeout(guard);
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  clearTimeout(guard);
  process.exit(0);
}

function norm(p) {
  return String(p || '').replace(/\\/g, '/').toLowerCase();
}

function bytes(s) {
  return Buffer.byteLength(String(s == null ? '' : s), 'utf8');
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let n = 0;
  let i = haystack.indexOf(needle);
  while (i !== -1) {
    n += 1;
    i = haystack.indexOf(needle, i + needle.length);
  }
  return n;
}

// For each "/.claude/worktrees/<name>/" in a normalized path, the main-checkout
// path that file is a copy of: the same path with that segment removed. <name>
// is exactly one directory name, never "." or "..", and something must follow it.
function worktreeOriginals(filePathNorm) {
  const originals = [];
  let i = filePathNorm.indexOf(WORKTREE_SEGMENT);
  while (i !== -1) {
    const rest = filePathNorm.slice(i + WORKTREE_SEGMENT.length);
    const slash = rest.indexOf('/');
    const name = slash === -1 ? '' : rest.slice(0, slash);
    if (name && name !== '.' && name !== '..' && slash < rest.length - 1) {
      originals.push(filePathNorm.slice(0, i) + '/' + rest.slice(slash + 1));
    }
    i = filePathNorm.indexOf(WORKTREE_SEGMENT, i + 1);
  }
  return originals;
}

function findEntry(cfg, filePathNorm, basename) {
  // Exact-path match first (more specific, no directory requirement).
  const paths = (cfg && cfg.paths) || {};
  for (const key of Object.keys(paths)) {
    if (norm(key) === filePathNorm) {
      return { entry: paths[key], label: paths[key].label || basename };
    }
  }
  // Then the same file inside one of that project's git worktrees.
  const originals = worktreeOriginals(filePathNorm);
  for (const key of Object.keys(paths)) {
    if (originals.indexOf(norm(key)) !== -1) {
      return { entry: paths[key], label: paths[key].label || basename, worktreeOf: key };
    }
  }
  // Fall back to basename+directory match (the always-loaded folder case).
  if (filePathNorm.indexOf(REQUIRED_DIR_SEGMENT) !== -1) {
    const files = (cfg && cfg.files) || {};
    for (const key of Object.keys(files)) {
      if (key.toLowerCase() === basename) {
        return { entry: files[key], label: key };
      }
    }
  }
  return null;
}

function buildReason(basename, entry, current, projected, budget, worktreeOf) {
  const over = projected - budget;
  const companion = entry.companion;
  const lines = [];
  lines.push('CONTEXT-BUDGET-GATE BLOCKED THIS WRITE.');
  lines.push('');
  lines.push(
    basename + ' is auto-loaded into EVERY session that opens it, so bytes here ' +
    'are a recurring token cost paid before any work begins.'
  );
  if (worktreeOf) {
    lines.push('');
    lines.push(
      'This file is the git worktree copy of ' + worktreeOf + '. A normal merge ' +
      'carries it to master, so the same budget applies here.'
    );
  }
  lines.push('');
  lines.push('  current:    ' + current.toLocaleString() + ' B');
  lines.push('  after edit: ' + projected.toLocaleString() + ' B');
  lines.push('  budget:     ' + budget.toLocaleString() + ' B   (OVER by ' +
             over.toLocaleString() + ')');
  lines.push('');
  if (companion) {
    lines.push('DO THIS INSTEAD -- split the content:');
    lines.push('  1. Keep the RULE inline here. One or two sentences, the directive itself.');
    lines.push('  2. Move the backstory, the worked example, the full procedure');
    lines.push('     and the evidence to:  ' + companion);
    lines.push('  3. Leave a pointer at the rule so it stays findable.');
    lines.push('');
    lines.push(
      'Splitting this way loses no facts, because nothing is deleted, only ' +
      'relocated. Move blocks VERBATIM and then assert every fragment ' +
      'of the moved text still exists in the union of both files -- that turns ' +
      '"nothing was lost" into a checkable claim instead of a promise.'
    );
  } else {
    lines.push('This file has no companion -- it is a dense fact sheet with no narrative');
    lines.push('to relocate. If the new content is a genuine fact that must auto-load,');
    lines.push('raise the budget deliberately in context-budget.json.');
  }
  lines.push('');
  lines.push(
    'If this content genuinely MUST auto-load in every session, raise the budget ' +
    'in context-budget.json and say so. Never delete a real rule just ' +
    'to fit a number.'
  );
  lines.push('');
  lines.push('The budget never blocks a shrinking or size-neutral edit.');
  return lines.join('\n');
}

let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const tool = input.tool_name || '';
    if (tool !== 'Edit' && tool !== 'Write' && tool !== 'MultiEdit') allow();

    const ti = input.tool_input || {};
    const filePath = ti.file_path || '';
    if (!filePath) allow();

    const np = norm(filePath);
    const basename = np.split('/').pop();

    let cfg;
    try {
      cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch (e) {
      cfg = null; // no/unparseable config: the secret check still runs, the budget check fails open
    }

    const match = cfg ? findEntry(cfg, np, basename) : null;

    // Secret check first: size never matters for a key.
    const inAlwaysLoaded = np.indexOf(REQUIRED_DIR_SEGMENT) !== -1 && basename.endsWith('.md');
    if (match || inAlwaysLoaded) {
      const newTexts = tool === 'Write'
        ? [ti.content]
        : (tool === 'MultiEdit' ? (Array.isArray(ti.edits) ? ti.edits : []) : [ti]).map((ed) => ed && ed.new_string);
      const labels = secretLabels(newTexts);
      if (labels.length) deny(secretReason(match ? match.label : basename, labels));
    }
    if (!match || typeof match.entry.budget !== 'number') allow();
    const { entry, label: matchedName, worktreeOf } = match;

    let current = 0;
    try {
      current = fs.statSync(filePath).size;
    } catch (e) {
      current = 0; // new file
    }

    let projected;
    if (tool === 'Write') {
      projected = bytes(ti.content);
    } else {
      // Edit / MultiEdit: apply byte deltas against the file on disk.
      let content = '';
      try {
        content = fs.readFileSync(filePath, 'utf8');
      } catch (e) {
        allow(); // cannot read -> cannot judge -> fail open
      }

      const edits = tool === 'MultiEdit'
        ? (Array.isArray(ti.edits) ? ti.edits : [])
        : [{ old_string: ti.old_string, new_string: ti.new_string, replace_all: ti.replace_all }];

      let delta = 0;
      for (const ed of edits) {
        const oldS = ed.old_string == null ? '' : String(ed.old_string);
        const newS = ed.new_string == null ? '' : String(ed.new_string);
        const occ = ed.replace_all ? countOccurrences(content, oldS) : 1;
        delta += (bytes(newS) - bytes(oldS)) * occ;
      }
      projected = current + delta;
    }

    // A shrinking or size-neutral edit is ALWAYS fine, even on an over-budget
    // file. This is what keeps cleanup and relocation from being blocked.
    if (projected <= current) allow();

    if (projected <= entry.budget) allow();

    deny(buildReason(matchedName, entry, current, projected, entry.budget, worktreeOf));
  } catch (e) {
    // Fail CLOSED on anything unexpected. Error name only: a message can quote input.
    failClosed('it errored: ' + ((e && e.name) || 'unknown error'));
  }
  allow();
});
