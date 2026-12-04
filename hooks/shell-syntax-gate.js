#!/usr/bin/env node
// shell-syntax-gate.js -- Stop hook. BLOCKS once when the reply hands the user a shell command written for the
// wrong shell. It ASSUMES the user's terminal panel (where the app's Run button pastes) is Windows PowerShell 5.1.
// ON BY DEFAULT on Windows (process.platform === 'win32'), opt-in elsewhere (SHELL_SYNTAX_GATE=1).
// SHELL_SYNTAX_GATE=0 turns it off: do that on Windows if your terminal is bash or PowerShell 7, not 5.1.
// The Run button is a feature of the Claude Code app; how it behaves can change between versions.
//
// WHY THIS EXISTS:
// An AI agent whose own tool is bash tends to write bash, cmd.exe and Git Bash syntax into commands meant for a
// PowerShell 5.1 terminal, and each such command fails when the user runs it:
//   `export NODE_ENV=production`                  (bash-only variable syntax)
//   `grep -n TODO app.js | head -5`               (Unix tools PowerShell does not have)
//   `npm ci && npm test`                          (&& is a parser error in 5.1)
//   `"C:\Program Files\Tool\tool.exe" --help`     (a quoted program path needs &)
//   `del /f /q build\*.log`                       (cmd.exe syntax)
// A written note is weak against this: the agent's own bash tool pulls toward bash syntax. This gate is deliberately narrow. It fires only
// when a command would actually fail, and it blocks at most once per turn.
//
// WHAT IS CHECKED: only fenced blocks labelled as a shell (bash, sh, shell, zsh, console, terminal, powershell,
// ps1, pwsh, ps, posh, cmd, bat, batch, dos). Whatever the label, the Run button pastes into PowerShell, so the CONTENT must
// be PowerShell. A bash snippet shown for reference, not for the user to run, goes in a ```text block.
//
// SAFETY INVARIANTS (same as improve-gate.js / memory-gate.js): stop_hook_active => never block twice;
// any error or unreadable transcript => exit 0 silently (fail OPEN); self-kill inside the timeout.

'use strict';

const fs = require('fs');

const guard = setTimeout(() => process.exit(0), 4000);
process.stdout.on('error', () => process.exit(0));

// See ON BY DEFAULT in the header: on by default only on Windows; SHELL_SYNTAX_GATE=1/0 forces it on/off.
function enabled() {
  const v = process.env.SHELL_SYNTAX_GATE;
  if (v === '1') return true;
  if (v === '0') return false;
  return process.platform === 'win32';
}

const SHELL_TAGS = /^(bash|sh|shell|zsh|console|terminal|powershell|ps1|pwsh|ps|posh|cmd|bat|batch|dos)$/i;
// Fences are found line by line (no whole-text regex, which goes quadratic on many unclosed openers).
// An opener is a line of 3+ backticks or tildes plus an optional tag; a closer is a line holding only the SAME fence.
// The body may be empty, so an empty block closes on its own instead of running on into the next block.
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})[ \t]*([\w+-]*)/;
const FENCE_CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;

// Replace what is inside quotes with x's of the SAME length, so positions still line up with the raw line
// (used to cut a trailing # comment) and `git commit -m "a && b"` is not read as a chain. PowerShell's escape
// is the backtick; a backslash is a plain character ("C:\x\" ends at the second quote).
function stripQuoted(line) {
  return line.replace(/"(?:[^"`]|`.)*"|'[^']*'/g, (q) => q[0] + 'x'.repeat(Math.max(0, q.length - 2)) + q[q.length - 1]);
}

// Command position: start of line or after ; | ( & (so `git rm -rf x` is not read as `rm -rf`).
const CMD = '(^\\s*|[;|(&]\\s*)';
const at = (names, rest, flags) => new RegExp(CMD + '(' + names + ')' + rest, flags || '');

// Each rule: [label, test(line, rawLine) => bool, fix hint]. Lines are one command line of the block.
const RULES = [
  ['&& or || chains commands (a parser error in Windows PowerShell 5.1)',
    (l) => /(^|[^&|])(&&|\|\|)([^&|]|$)/.test(l),
    'run the commands on separate lines, or join with ; (use `if ($?) { B }` when B must only run after A succeeds)'],
  ['a quoted program path with no & in front (PowerShell prints the string or fails on the next word)',
    (l, raw) => /(^|;)\s*["'][^"']*\.(exe|cmd|bat|com|ps1|py|js)["'](\s|$)/i.test(raw),
    'put the call operator first: & "C:\\path\\program.exe" args'],
  ['a Git Bash path like /c/... (PowerShell has no /c drive)',
    (l, raw) => /(^|[\s"'=(])\/[a-z]\/[\w.-]/i.test(raw),
    'write the Windows path: C:\\folder\\file'],
  ['bash-style bundled flags on rm/cp/ls/mv (for example rm -rf; PowerShell aliases reject them)',
    // 2-4 letter bundles (-rf, -Rf, -la), but not PowerShell's own -Path; rm -f is ambiguous (-Filter/-Force)
    (l) => at('rm|cp|ls|mv', '\\s+-(?!path\\b)[a-z]{2,4}(\\s|$)', 'i').test(l) || at('rm', '\\s+-f(\\s|$)', 'i').test(l),
    'Remove-Item -Recurse -Force <path> / Copy-Item -Recurse / Get-ChildItem -Force'],
  ['a cmd.exe command with slash switches (rmdir /s, rd /s, del /f, dir /b, copy /y, move /y, cd /d)',
    (l) => !/^\s*cmd(\.exe)?\s+\/[ck]\b/i.test(l) &&
      (at('rmdir|rd|del|erase|dir|copy|move', '\\s+(\\/[a-z](\\s|$))+', 'i').test(l) || at('cd', '\\s+\\/d\\s', 'i').test(l)),
    'Remove-Item -Recurse -Force <path> / Get-ChildItem / Copy-Item -Force / Set-Location (or wrap in cmd /c "...")'],
  ['cmd.exe %VAR% or set VAR= syntax',
    // 3+ character names only, so format strings like %h%n or %Y%m%d pass
    (l) => /%[A-Za-z_][A-Za-z0-9_]{2,}%/.test(l) || /^\s*set\s+[A-Za-z_]\w*=/i.test(l),
    'use $env:NAME (read) or $env:NAME = "value" (set)'],
  ['bash-only syntax (export VAR=, VAR=value cmd, source, kill -9, a heredoc, /dev/null, or a trailing \\ line continuation)',
    (l, raw) => /^\s*export\s+[A-Za-z_]\w*=/.test(l) || /^\s*[A-Z_][A-Z0-9_]*=\S*\s+\S/.test(l) ||
      /^\s*source\s/.test(l) || at('kill', '\\s+-\\d').test(l) || /<<-?\s*['"]?[A-Za-z_]+/.test(raw) ||
      /\/dev\/null/.test(l) || (/[^`\s]\s+\\\s*$/.test(raw) && !/^\s*(cd|Set-Location|sl)\s+\\\s*$/i.test(raw)),
    'PowerShell: $env:VAR = "x"; Stop-Process -Id N -Force; $null for output; a backtick ` for line continuation'],
  ['a Unix tool PowerShell does not have (grep, head, tail, sed, awk, xargs, wc, touch, which, chmod), or curl with ' +
    'Unix flags (curl is an alias for Invoke-WebRequest in 5.1)',
    (l) => at('grep|head|tail|sed|awk|xargs|wc|touch|which|chmod|chown', '\\s').test(l) || at('curl', '\\s+-').test(l),
    'Select-String / Select-Object -First N / -Last N / Get-Command / New-Item; curl.exe (with .exe) for real curl'],
];

function shellBlocks(text) {
  const out = [];
  if (typeof text !== 'string' || text.indexOf('```') < 0 && text.indexOf('~~~') < 0) return out;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const closers = new Map();  // fence string -> ascending indexes of the lines that can close it
  lines.forEach((ln, i) => {
    const c = FENCE_CLOSE.exec(ln);
    if (c) { if (!closers.has(c[1])) closers.set(c[1], []); closers.get(c[1]).push(i); }
  });
  const nextAt = new Map();   // fence string -> position in its closers list (only moves forward, so linear overall)
  const firstCloserAfter = (fence, i) => {
    const list = closers.get(fence) || [];
    let k = nextAt.get(fence) || 0;
    while (k < list.length && list[k] <= i) k++;
    nextAt.set(fence, k);
    return k < list.length ? list[k] : -1;
  };
  for (let i = 0; i < lines.length - 1; i++) {   // an opener needs a line after it
    const m = FENCE_OPEN.exec(lines[i]);
    if (!m) continue;
    // Longest fence first. A shorter run of the same character can still close it (``` closing ````bash), and
    // then the tag is empty because the next character is another fence character: same as a backtracking regex.
    let j = -1, tag = '';
    for (let len = m[1].length; len >= 3 && j < 0; len--) {
      j = firstCloserAfter(m[1][0].repeat(len), i);
      tag = len === m[1].length ? m[2] : '';
    }
    if (j < 0) continue;                          // never closed: not a block; later lines may still open one
    if (SHELL_TAGS.test(tag)) out.push({ tag, body: lines.slice(i + 1, j).join('\n') });
    i = j;                                        // resume after the closing line
  }
  return out;
}

// Returns a list of {line, why, fix} for every PowerShell-breaking line in the shell blocks of `text`.
function findProblems(text) {
  const problems = [];
  for (const b of shellBlocks(text)) {
    let hereEnd = null;     // inside a PowerShell here-string: its lines are data, not commands
    let continued = false;  // the previous line ended with a backtick: this line is its argument list
    for (const rawLine of b.body.split('\n')) {
      if (hereEnd) { if (rawLine.startsWith(hereEnd)) hereEnd = null; continue; }
      const wasContinued = continued;
      continued = /`\s*$/.test(rawLine);
      let raw = rawLine.replace(/^\s*(PS [^>]*>|\$|>)\s+/, ''); // a pasted prompt is not part of the command
      let l = stripQuoted(raw);
      const hash = l.search(/(^|\s)#/);                         // a # comment is prose, not command
      if (hash >= 0) { raw = raw.slice(0, hash); l = l.slice(0, hash); }
      const here = l.match(/@(['"])\s*$/);
      if (here) hereEnd = here[1] + '@';
      if (!raw.trim() || wasContinued) continue;
      for (const [why, test, fix] of RULES) {
        let hit = false;
        try { hit = test(l, raw); } catch (e) { hit = false; }
        if (hit) { problems.push({ line: raw.trim().slice(0, 160), why, fix }); break; }
      }
    }
  }
  return problems;
}

function blockReason(problems) {
  const lines = problems.slice(0, 6).map((p) => '  - `' + p.line + '`: ' + p.why + '. Fix: ' + p.fix + '.');
  return 'SHELL-SYNTAX-GATE BLOCKED THIS RESPONSE. It gives the user a command that will fail if, as this gate ' +
    'assumes, their terminal panel (where the Run button pastes) is Windows PowerShell 5.1, whatever the code block ' +
    'is labelled. (If their terminal is bash or PowerShell 7, the user can turn this gate off with SHELL_SYNTAX_GATE=0.)\n' +
    lines.join('\n') + '\n' +
    'Rewrite every command block in PowerShell 5.1 syntax and send the reply again in full (say in one line that ' +
    'the earlier command was wrong, so the user does not run it). If they already ran it, read their terminal ' +
    'first. If a block is a bash snippet for reference only, not for the user to run, ' +
    'label it ```text instead.';
}

const TAIL_BYTES = 512 * 1024;
function readTail(p) {
  const size = fs.statSync(p).size;
  if (size <= TAIL_BYTES) return fs.readFileSync(p, 'utf8');
  const buf = Buffer.alloc(TAIL_BYTES);
  const fd = fs.openSync(p, 'r');
  try { fs.readSync(fd, buf, 0, TAIL_BYTES, size - TAIL_BYTES); } finally { fs.closeSync(fd); }
  const text = buf.toString('utf8');
  return text.slice(text.indexOf('\n') + 1);
}

// The text of the LAST assistant message of THIS turn (what the user reads and acts on). Stops at the turn's
// user prompt, so a turn that ends with no text never re-checks an older turn's reply.
// The transcript fields read here (type, isMeta, message.content, tool_result / text blocks) match text the
// Claude Code app inserts; it can change between versions.
function lastAssistantText(raw) {
  const lines = raw.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i];
    if (!s) continue;
    let e;
    try { e = JSON.parse(s); } catch (err) { continue; }
    if (!e || !e.message) continue;
    if (e.type === 'user') {
      const uc = e.message.content;
      const toolResult = Array.isArray(uc) && uc.some((b) => b && b.type === 'tool_result');
      if (!toolResult && !e.isMeta) return '';
      continue;
    }
    if (e.type !== 'assistant') continue;
    const c = e.message.content;
    const text = typeof c === 'string' ? c : Array.isArray(c)
      ? c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '';
    if (text.trim()) return text;
  }
  return '';
}

function onStop(input) {
  if (input.stop_hook_active) return;
  let text = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : '';
  if (!text) {
    const p = input.transcript_path || input.transcriptPath;
    if (!p || !fs.existsSync(p)) return;
    text = lastAssistantText(readTail(p));
  }
  const problems = findProblems(text);
  if (!problems.length) return;
  process.stdout.write(JSON.stringify({ decision: 'block', reason: blockReason(problems) }));
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    try { if (enabled()) onStop(JSON.parse(raw || '{}')); } catch (e) { /* fail OPEN, always */ }
    clearTimeout(guard);  // cleared only after onStop returns (a timer cannot cut into synchronous work, so the
                          // fence scan is linear and the transcript read is capped to keep that work short)
    process.exit(0);
  });
} else {
  clearTimeout(guard);
  module.exports = { findProblems, shellBlocks, lastAssistantText, blockReason };
}
