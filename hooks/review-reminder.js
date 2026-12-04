#!/usr/bin/env node
// review-reminder.js -- PostToolUse hook (Edit|Write|NotebookEdit|Bash): a harness-fired
// reminder to run review skills after a code change. The settings.json matcher must include
// Bash for the Bash coverage described below to fire.
//
// WHY A HOOK: a memory note depends on in-context discipline, and a small change is
// exactly when a review is easiest to skip, even though a one-line change to a shared
// script or config can change behavior everywhere it is used.
// A reminder the harness fires at the exact moment of the risk (post-edit) does not
// depend on remembering the rule (it is advisory: acting on it is still up to Claude).
//
// DESIGN: advisory-only, never blocks, fail-open --
// any error / weird input => exit 0 with no output. Debounced to once per 5 min
// per session so a multi-edit flow gets one reminder, not ten.
//
// KNOWN BLIND SPOT (documented because it is IRREDUCIBLE at this layer, not because it
// is acceptable): a code file mutated from INSIDE a Bash-run script is invisible here. The
// hook sees the tool call, not the filesystem. Example: a file written by a script the
// agent runs -- Write(patch_file.py) then Bash(python patch_file.py), where the script
// itself opens and rewrites the target -- is never touched by an Edit/Write tool => no
// reminder. Byte-exact edits of line-ending-sensitive files often use this
// pattern, so it is a common path. Partial mitigation below: Bash
// commands that mutate a code file via sed -i / redirect / tee ARE detected. Script-internal writes cannot be, short of
// a filesystem watcher. => After editing code by RUNNING A SCRIPT, no reminder comes, so
// run the review skills without waiting for one.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

// Self-kill guard: never stall the tool loop (well inside the settings timeout).
const guard = setTimeout(() => process.exit(0), 3000);

// Code/config extensions that warrant the review reminder. Deliberately EXCLUDES
// .md/.txt (docs/memory/skills -- reviewing those with line-by-line is noise).
const CODE_EXT = new Set([
  '.py', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs',
  '.bat', '.cmd', '.ps1', '.vbs', '.sh', '.bash',
  '.sql', '.yaml', '.yml', '.toml', '.json',
  '.go', '.rs', '.css', '.html', '.vue', '.svelte', '.ipynb',
]);

// Paths where an edit is NOT shipping code: scratchpads, temp, backup copies, git
// internals. NOTE: no blanket /memory/ skip -- real code lives in paths like
// C:\work\acme-app\memory\scripts\ (memory .md files are already excluded
// by extension).
const SKIP_PATH = [
  /[\\\/]scratchpad[\\\/]/i,
  /[\\\/]AppData[\\\/]Local[\\\/]Temp[\\\/]/i,
  /[\\\/]backups?[\\\/]/i,
  /[\\\/]\.git[\\\/]/i,
];

const DEBOUNCE_MS = 5 * 60 * 1000;

// Extension alternation for the Bash-command patterns below (mirrors CODE_EXT).
// LONGEST-FIRST + the (?![A-Za-z0-9]) completeness guard at each use site: regex
// alternation is ordered, so a bare `js|json` captures "app.js" out of "app.json"
// (and "ts" out of ".tsx") -- truncating the reported path.
const EXT_RE = 'ipynb|svelte|bash|html|json|toml|yaml|tsx|jsx|mjs|cjs|vbs|ps1|cmd|bat|sql|css|vue|yml|py|js|ts|sh|go|rs';

// Partial cover for the Bash blind spot: catch Bash commands that mutate a code file
// via in-place sed, a > / >> redirect, or tee. Returns the target path, or '' if the
// command isn't a recognizable code-file write. Script-INTERNAL writes stay invisible
// (see KNOWN BLIND SPOT above) -- this is a floor, not a guarantee.
// Commands are cut to MAX_CMD chars before matching: the sed pattern (lazy run then greedy
// run) can go quadratic on a long command, and the setTimeout guard cannot interrupt a
// synchronous regex. A write target past the first 4 KB is missed (advisory, so fail-open).
const MAX_CMD = 4096;
function bashWriteTarget(cmd) {
  if (!cmd) return '';
  if (cmd.length > MAX_CMD) cmd = cmd.slice(0, MAX_CMD);
  const pats = [
    // sed -i / sed -i.bak ... target.ext
    new RegExp('sed\\s+(?:-[^\\s]*\\s+)*-i[^\\s]*\\s+[^|;&]*?([^\\s"\'|;&<>]+\\.(?:' + EXT_RE + ')(?![A-Za-z0-9]))(?:\\s|$)', 'i'),
    // > target.ext   or   >> target.ext   (covers `cat > f.py << EOF`)
    new RegExp('>>?\\s*["\']?([^\\s"\'|;&<>]+\\.(?:' + EXT_RE + ')(?![A-Za-z0-9]))', 'i'),
    // tee [-a] target.ext
    new RegExp('\\btee\\s+(?:-a\\s+)?["\']?([^\\s"\'|;&<>]+\\.(?:' + EXT_RE + ')(?![A-Za-z0-9]))', 'i'),
  ];
  for (const re of pats) {
    const m = cmd.match(re);
    if (m && m[1]) return m[1];
  }
  return '';
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(raw || '{}');
    const tool = String(data.tool_name || '');
    const ti = data.tool_input || {};

    let fp;
    if (tool === 'Bash') {
      // Bash payload has no file_path -- derive the write target from the command.
      fp = bashWriteTarget(String(ti.command || ''));
      if (!fp) return done(); // not a code-file write we can see
    } else {
      fp = ti.file_path || ti.notebook_path || '';
      if (!fp) return done();
      const ext = path.extname(fp).toLowerCase();
      if (!CODE_EXT.has(ext)) return done();
    }
    if (SKIP_PATH.some((re) => re.test(fp))) return done();

    // Debounce: one reminder per 5 min per session.
    const sid = String(data.session_id || 'nosession').replace(/[^a-z0-9-]/gi, '');
    // Per-user folder, not the shared temp folder: on Linux os.tmpdir() is the shared /tmp, where
    // another local user could plant a symlink at this name (same pattern as options-gate.js).
    const base = process.platform === 'win32'
      ? (process.env.LOCALAPPDATA || os.homedir())
      : (process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'));
    const stampDir = path.join(base, 'claude-review-reminder');
    try { fs.mkdirSync(stampDir, { recursive: true }); } catch (e) { /* ignore */ }
    const stamp = path.join(stampDir, 'review-reminder-' + sid + '.stamp');
    try {
      if (Date.now() - fs.statSync(stamp).mtimeMs < DEBOUNCE_MS) return done();
    } catch (e) { /* no stamp yet -> fire */ }
    try { fs.writeFileSync(stamp, String(Date.now())); } catch (e) { /* non-fatal */ }

    const msg =
      'REVIEW-REMINDER (automated hook, advisory): a code/config file was edited (' + fp + '). ' +
      'The rule: BEFORE saying done/ready/complete or committing -- ' +
      '(1) run line-by-line-comprehensive-review via the Skill tool (FRESH load, never from memory); ' +
      '(2) behavioral change -> RUN the changed path, reading is not proof; ' +
      '(3) wrapper/launcher/stub/config edit -> verify the edited file is on the LIVE execution path (trace who actually invokes it); ' +
      '(4) UI file -> also font-consistency, AND its section 8.6 rendered check: a code audit alone can miss visual bugs. ' +
      'You need three things before done -- the code change, a REAL SCREENSHOT of the built result, and a written comparison vs the anchor. ' +
      'Required whenever the diff touches JSX/HTML structure, className/style, CSS, an asset ref, or on-screen copy. ' +
      'Helper: node <font-consistency skill dir>/scripts/shot.js <url> <prefix> (see that skill\'s SKILL.md section 8.6) -- never fullPage (illegible), viewport or clipped element only, and READ the PNG; ' +
      '(5) system-boundary feature -> what-would-you-do-differently before final done. ' +
      'Trivial typo/label fixes: a one-line audit note suffices, but say so explicitly. ' +
      '(Fires at most once per 5 min per session.)';

    process.stdout.write(JSON.stringify({
      suppressOutput: true,
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: msg },
    }));
    return done();
  } catch (e) {
    return done(); // fail-open: never block the tool loop
  }
});

function done() {
  clearTimeout(guard);
  process.exit(0);
}
