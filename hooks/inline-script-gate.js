#!/usr/bin/env node
/**
 * inline-script-gate.js -- PreToolUse(Bash)
 *
 * Guards two failure modes of long or escaped inline commands run through the Bash tool
 * (observed on Windows with Git Bash).
 *
 * RULE 1 -- LONG COMMAND (blocks): a Bash command whose size after the tool's own
 * quoting passes Windows' 8,191-character command-line limit is cut off, and bash
 * reports "unexpected EOF while looking for matching quote". The command itself is
 * usually valid (it passes `bash -n`); it was truncated. Size estimate = chars + 4 per
 * single quote + 1 per newline (each ' grows when the tool wraps the command).
 * Threshold calibrated on a sample of real session commands: at >= 7,900 it catches every
 * truncated command in that sample and almost no working command.
 * Windows only: the limit is a Windows command-line limit, so on macOS and Linux
 * (process.platform !== 'win32') Rule 1 is off.
 *
 * RULE 2 -- BACKSLASH PAIRS (warns, never blocks): the Bash tool (observed on Windows
 * Git Bash) can turn each \\ into \ before running, even inside a quoted heredoc (probe a\\b printed a\b).
 * Inline Python that needs \\ then dies with "unterminated string literal". The
 * helper inline-script-check.py compiles the inline Python as typed and after the
 * halving. Calibrated on the same sample, it flags most such breaks but also a few
 * working commands, so it only warns. Rule 2 uses INLINE_SCRIPT_GATE_PYTHON, or python
 * looked up on PATH when it is unset (see below); if neither is found, it is skipped.
 *
 * Both: the fix is the same -- write the script/content with the Write tool, run it by path.
 * FAILS OPEN on its own crash or hang.
 *
 * Self-test:  node inline-script-gate.js --self-test
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Rule 2's interpreter comes from INLINE_SCRIPT_GATE_PYTHON: a full path (best: a PATH change
// cannot switch Rule 2 off), or a bare name such as python3 that is looked up in the absolute
// PATH directories only. The current directory (the opened project) is never searched, so a
// python.exe planted in a cloned repo cannot run. Default: python. Not found: Rule 2 is skipped.
function resolvePython() {
  const want = process.env.INLINE_SCRIPT_GATE_PYTHON || 'python';
  const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } };
  if (!want) return null;
  if (path.isAbsolute(want)) return isFile(want) ? want : null;
  if (/[\\/]/.test(want)) return null; // a relative path would resolve against the cwd
  const exts = process.platform === 'win32' ? ['', '.exe'] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue; // a relative PATH entry is the cwd again
    for (const ext of exts) {
      const p = path.join(dir, want + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}

const IS_WINDOWS = process.platform === 'win32';
const LIMIT = 7900;
const MODE_LONG = 'block'; // 'block' or 'warn'

function sizeEstimate(cmd) {
  let q = 0, nl = 0;
  for (const ch of cmd) {
    if (ch === "'") q++;
    else if (ch === '\n') nl++;
  }
  return cmd.length + 4 * q + nl;
}

const LONG_MSG = (n) =>
  `INLINE-SCRIPT-GATE: this Bash command is about ${n} characters once the tool quotes it ` +
  `(limit about ${LIMIT}). On Windows a longer command is CUT OFF at the 8,191-character ` +
  `command-line limit and fails with "unexpected EOF while looking for matching quote". ` +
  `DO THIS INSTEAD: put the script or content in a file with the Write tool (scratchpad is fine), ` +
  `then run it by path (e.g. python <file>.py). Keep the Bash command itself short.`;

const HALVE_MSG =
  'INLINE-SCRIPT-GATE (warning, not blocking): this command has inline Python with a doubled ' +
  'backslash (\\\\). The Bash tool (observed on Windows Git Bash) can turn each \\\\ into \\ before the command runs, even ' +
  'inside a quoted heredoc, and this code then fails with "unterminated string literal" (checked: ' +
  'it compiles as typed but not after that change). If it fails, do not retry inline: write the ' +
  'script with the Write tool and run it by path.';

function halveBreaks(cmd) {
  if (!cmd.includes('\\\\') || !/\bpy(thon3?)?\b/.test(cmd)) return false;
  const exe = resolvePython();
  if (!exe) return false; // no interpreter configured: Rule 2 skipped
  const helper = path.join(__dirname, 'inline-script-check.py');
  const r = spawnSync(exe, [helper], {
    input: Buffer.from(cmd, 'utf8'),
    timeout: 2000,
    windowsHide: true,
  });
  if (r.error || r.status !== 0) return false; // fail open
  return String(r.stdout || '').trim() === 'HALVE-BREAKS';
}

function analyze(cmd) {
  if (typeof cmd !== 'string' || !cmd) return { action: 'allow' };
  const n = sizeEstimate(cmd);
  if (IS_WINDOWS && n >= LIMIT) return { action: MODE_LONG === 'block' ? 'deny' : 'warn', text: LONG_MSG(n) };
  if (halveBreaks(cmd)) return { action: 'warn', text: HALVE_MSG };
  return { action: 'allow' };
}

// ── Self-test ──────────────────────────────────────────────────────────────

function selfTest() {
  const BS2 = '\\\\';
  const longBody = 'x = 1\n'.repeat(1400); // 8,400 chars
  const FIX = [
    { want: 'deny', cmd: `python - <<'EOF'\n${longBody}EOF` },
    { want: 'deny', cmd: `cat > f.txt <<'EOF'\n${"it's ".repeat(1000)}\nEOF` }, // 5,000 chars + 4,000 for quotes
    { want: 'allow', cmd: `cat > f.txt <<'EOF'\n${'abcde'.repeat(1000)}\nEOF` }, // 5,000 chars, no quotes
    { want: 'warn', cmd: `python - <<'EOF'\nx = 'a' + '${BS2}'\nEOF` },
    { want: 'allow', cmd: `python -c 'print(1)'` },
    { want: 'allow', cmd: `python - <<'EOF'\nprint('a${BS2}nb')\nEOF` },
    { want: 'allow', cmd: `echo '${BS2}'` },
    { want: 'allow', cmd: `git status` },
    { want: 'allow', cmd: '' },
  ];
  // Rule 1 is Windows-only and Rule 2 needs a python (INLINE_SCRIPT_GATE_PYTHON, else python on PATH).
  // When a rule is off, its cases are SKIPPED: not counted as passed, but still checked to give 'allow'.
  const hasPy = !!resolvePython();
  if (!IS_WINDOWS) console.log('NOTE: not Windows, Rule 1 is off; its deny cases are SKIPPED');
  if (!hasPy) console.log('NOTE: no python found (INLINE_SCRIPT_GATE_PYTHON, else python on PATH), Rule 2 is off; its warn cases are SKIPPED');
  let bad = 0, passed = 0, skipped = 0;
  for (const f of FIX) {
    const got = analyze(f.cmd).action;
    const off = (f.want === 'deny' && !IS_WINDOWS) || (f.want === 'warn' && !hasPy);
    const want = off ? 'allow' : f.want;
    const ok = got === want;
    if (!ok) bad++;
    else if (off) skipped++;
    else passed++;
    const tag = !ok ? 'FAIL' : off ? 'SKIP' : 'PASS';
    console.log(`${tag} want=${f.want}${off ? ' (rule off, checked got=allow)' : ''} got=${got} len=${f.cmd.length} ${JSON.stringify(f.cmd.slice(0, 40))}`);
  }
  console.log(bad ? `${bad} FAILED` : `ALL ${passed} PASSED` + (skipped ? ` (${skipped} SKIPPED: rule off)` : ''));
  process.exit(bad ? 1 : 0);
}

if (require.main !== module) module.exports = { analyze, sizeEstimate, LIMIT };
else if (process.argv.includes('--self-test')) selfTest();
else {
  // ── Hook entry ───────────────────────────────────────────────────────────
  const guard = setTimeout(() => process.exit(0), 3000); // fail open on hang
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('error', () => process.exit(0)); // fail open
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    try {
      const input = JSON.parse(raw || '{}');
      const cmd = (input.tool_input || {}).command || '';
      const r = analyze(cmd);
      if (r.action === 'deny') {
        process.stdout.write(JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: r.text,
          },
        }));
      } else if (r.action === 'warn') {
        process.stdout.write(JSON.stringify({
          hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: r.text },
        }));
      }
    } catch (_) {
      // fail open
    }
    clearTimeout(guard);
    process.exit(0);
  });
}
