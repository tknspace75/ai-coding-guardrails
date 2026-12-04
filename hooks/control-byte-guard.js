#!/usr/bin/env node
// control-byte-guard.js -- PostToolUse hook (Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell).
//
// WHY THIS EXISTS: Windows paths written by a script can be silently corrupted. A script
// writes "C:\work\batch" and an escape layer
// (a non-raw Python string, re.sub's replacement, printf, echo -e) turns "\b" into byte 0x08,
// "\v" into 0x0B, "\a" into 0x07. The text then shows as "C:\work<?>atch".
// A monthly scan finds such damage only weeks after it happens.
// A scan of past transcripts found no tool INPUT carrying these bytes: they are
// born AFTER the tool call, inside the script. So this checks the FILES a call just changed, right
// after it runs, and tells Claude the file, line and fix in the same turn.
//
// WHAT IT CHECKS
//   Write/Edit/MultiEdit/NotebookEdit: the file named by the tool, always.
//   Bash/PowerShell: files changed in the last WINDOW_S seconds that are (a) named in the command,
//   (b) named inside a script file the command runs, or (c) under the memory roots below.
// WHAT COUNTS: any byte 0x00-0x1F except TAB, LF, CR and ESC (ESC is used on purpose for colors);
//   FORMFEED only inside a word (PDF text extractors put page-break form feeds after a newline).
//   Known miss (accepted): a mangled "\f" right after a space or line start, or before a digit.
//   The report shows NO file text (file, line, column and byte only): a hit can sit next to a key,
//   and masking by name or pattern is not reliable enough to show context safely. The fix needs
//   no context.
//   (NotebookEdit is matched but .ipynb is JSON, whose writers escape control bytes: nothing to scan.)
//   Files that look UTF-16 (BOM, or many NULs: PowerShell 5.1's ">" writes UTF-16) are skipped.
//   Known exclusion: UNC / network paths (\\server\share, //server/share) are never checked, from any
//   tool: the sync file reads here could stall the hook on an unreachable host.
// It never blocks the tool (PostToolUse runs after it); on a hit it returns decision "block" so the
// reason reaches Claude. Internal errors never break the tool call: they are logged and it exits 0.
// The monthly backstop is skills/infra-audit/scripts/control_byte_scan.py; it flags EVERY form feed,
// so PDF-extract text files this hook passes can still show up there.
// Tests: tests/control-byte-guard.run.js
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const WINDOW_S = 180;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SCRIPT = 256 * 1024;
const EXTS = new Set(['.md', '.py', '.js', '.txt', '.json', '.bat', '.sh', '.ps1', '.yaml', '.yml', '.cmd', '.toml', '.csv', '.html', '.ts']);
const SCRIPT_EXTS = new Set(['.py', '.js', '.ps1', '.sh', '.bat', '.cmd']);
// applies to files found through shell commands and the root walk; a file an edit tool names is
// always checked (worktree sessions live under .claude\worktrees\)
const EXCLUDE = ['\\backups\\', '\\backup\\', '\\.git\\', '\\node_modules\\', '\\__pycache__\\', '\\site-packages\\', '\\venv', '\\dist\\', '\\build\\'];
const MAX_DIR_ENTRIES = 2000;   // per folder read by freshIn
const STAT_BUDGET = 6000;       // stats per hook run by freshIn, all folders found in scripts together
                                // (named paths and the CONTROL_BYTE_ROOTS walk do not draw on it)
// Your notes and memory folders, always walked after a shell call. Set CONTROL_BYTE_ROOTS to a list of
// folders separated by the system path separator (";" on Windows, ":" elsewhere). Empty by default.
const ROOTS = (process.env.CONTROL_BYTE_ROOTS || '').split(path.delimiter).map((s) => s.trim()).filter(Boolean);
// Paths never span lines, so pathsIn matches line by line, each line cut to MAX_LINE characters. This
// bounds the backtracking of its path regex on long lines (a path past that column is not seen).
const MAX_LINE = 2048;
const NAMES = { 0: 'NUL (\\0)', 7: 'BEL (\\a)', 8: 'BACKSPACE (\\b)', 11: 'VTAB (\\v)', 12: 'FORMFEED (\\f)' };
const LETTER = { 0: '0', 7: 'a', 8: 'b', 11: 'v', 12: 'f' };

function suspect(c) { return c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 27; }
// a FORMFEED counts only in the mangled-path shape: inside a word ("C:" + 0x0C + "oo" from "C:\foo"),
// i.e. a non-space byte before it and a letter after. pdftotext/pdfminer page breaks come after a
// newline (or start the file), so they pass.
function isLetter(n) { return n !== undefined && ((n >= 65 && n <= 90) || (n >= 97 && n <= 122)); }
function isHit(b, i) {
  if (!suspect(b[i])) return false;
  if (b[i] !== 12) return true;
  const p = i > 0 ? b[i - 1] : undefined;
  return p !== undefined && p !== 10 && p !== 13 && p !== 32 && p !== 9 && p !== 12 && isLetter(b[i + 1]);
}

function norm(p, cwd) {
  if (!p) return null;
  let s = String(p).trim().replace(/^["']|["']$/g, '');
  if (/^[\\/]{2}/.test(s)) return null;                                // UNC / network path: skipped (see header)
  if (/^\/[a-zA-Z]\//.test(s)) s = s[1] + ':' + s.slice(2);           // git-bash /c/...
  s = s.replace(/(?<!^)\\\\/g, '\\');                                  // doubled escapes in scripts
  s = s.replace(/^\$(?:HOME|env:USERPROFILE)(?=[\\/])/i, '~');
  s = s.replace(/^~(?=[\\/])/, os.homedir());
  let r;
  try { r = path.resolve(cwd || process.cwd(), s); } catch (e) { return null; }
  return /^[\\/]{2}/.test(r) ? null : r;                               // a relative path under a UNC cwd too
}

function excluded(p) {
  const low = p.toLowerCase().replace(/\//g, '\\');
  return EXCLUDE.some((f) => low.includes(f));
}

// absolute Windows / git-bash paths, plus relative tokens with a known extension
function pathsIn(text) {
  const out = new Set();
  // segments may hold spaces ("My Project") but never shell separators; the extension
  // must be followed by an argument boundary, so "run.py --out=x.json" stops at run.py
  // a segment also ends where a new drive path starts after a space ("cp -r C:/a/dir C:/b/x.md")
  const abs = /(?:[A-Za-z]:|\/[a-zA-Z](?=\/))(?:[\\/]{1,2}(?:(?!(?:\s+(?:\S*=)?|=)(?:[A-Za-z]:[\\/]|https?:))[^\\/"'`<>|;&\r\n*?])+?)+?\.[A-Za-z0-9]{1,5}(?=$|[\s"'`<>|;&),])/g;
  const rel = /(?:^|[\s"'=(])((?:~|\$HOME|\$env:USERPROFILE)?(?:\.{0,2}[\\/])?[\w.\-]+(?:[\\/][\w.\-]+)*\.[A-Za-z0-9]{1,5})(?=$|[\s"');|&>])/gi;
  for (const whole of String(text).split('\n')) {
    const line = whole.length > MAX_LINE ? whole.slice(0, MAX_LINE) : whole;
    let m;
    while ((m = abs.exec(line))) out.add(m[0]);
    while ((m = rel.exec(line))) out.add(m[1]);
  }
  return [...out];
}

// quoted absolute FOLDER paths in script text (ROOT = r"C:\x\y"; then ROOT / "a.md" or os.path.join)
function foldersIn(text) {
  const out = new Set();
  const re = /["']((?:[A-Za-z]:|\/[a-zA-Z](?=\/))(?:[\\/]{1,2}[^\\/"'`<>|;&\r\n*?]+)*[\\/]?)["']/g;
  let m;
  while ((m = re.exec(text))) out.add(m[1]);           // files among them fail opendir in freshIn
  return [...out];
}

// fresh files directly in dir; stops after MAX_DIR_ENTRIES entries and when the run's stat budget is spent
function freshIn(dir, nowMs, out, budget) {
  let d;
  try { d = fs.opendirSync(dir); } catch (e) { return; }
  try {
    for (let n = 0; n < MAX_DIR_ENTRIES && budget.left > 0; n++) {
      const e = d.readSync();
      if (!e) break;
      if (!e.isFile() || !EXTS.has(path.extname(e.name).toLowerCase())) continue;
      budget.left--;
      const p = path.join(dir, e.name);
      if (fresh(p, nowMs)) out.add(p);
    }
  } catch (e) { /* unreadable entry: stop this folder */ } finally { try { d.closeSync(); } catch (x) { /* already closed */ } }
}

function fresh(p, nowMs) {
  try { const st = fs.statSync(p); return st.isFile() && nowMs - st.mtimeMs <= WINDOW_S * 1000; } catch (e) { return false; }
}

function walkFresh(root, nowMs, out, depth) {
  if (depth > 6) return;
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) { if (!excluded(p + '\\')) walkFresh(p, nowMs, out, depth + 1); }
    else if (EXTS.has(path.extname(e.name).toLowerCase()) && fresh(p, nowMs)) out.add(p);
  }
}

function candidates(ev, nowMs) {
  const tool = ev.tool_name || '';
  const inp = ev.tool_input || {};
  const cwd = ev.cwd || process.cwd();
  const out = new Set();
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
    const p = norm(inp.file_path || inp.notebook_path, cwd);
    if (p) out.add(p);
    return out;
  }
  if (tool !== 'Bash' && tool !== 'PowerShell') return out;
  const cmd = String(inp.command || '');
  const budget = { left: STAT_BUDGET };
  const named = pathsIn(cmd).map((x) => norm(x, cwd)).filter(Boolean);
  for (const p of named) {
    if (fresh(p, nowMs)) out.add(p);
    if (SCRIPT_EXTS.has(path.extname(p).toLowerCase())) {
      try {
        const st = fs.statSync(p);
        if (st.isFile() && st.size <= MAX_SCRIPT) {
          const sdir = path.dirname(p);
          const src = fs.readFileSync(p, 'utf8');
          for (const x of pathsIn(src)) {
            const q = norm(x, /^[A-Za-z]:|^\//.test(x) ? cwd : sdir);
            if (q && fresh(q, nowMs)) out.add(q);
          }
          for (const d of foldersIn(src).slice(0, 20)) {
            const q = norm(d, cwd);
            if (q && !excluded(q + '\\')) freshIn(q, nowMs, out, budget);
          }
        }
      } catch (e) { /* unreadable script: skip */ }
    }
  }
  for (const r of ROOTS) walkFresh(r, nowMs, out, 0);
  return out;
}

function scanFile(p, applyExclude) {
  if ((applyExclude && excluded(p)) || !EXTS.has(path.extname(p).toLowerCase())) return null;
  let b;
  try { const st = fs.statSync(p); if (!st.isFile() || st.size > MAX_BYTES) return null; b = fs.readFileSync(p); } catch (e) { return null; }
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) return null;
  let nul = 0;
  for (let i = 0; i < b.length; i++) if (b[i] === 0) nul++;
  if (nul > 3 && nul * 20 > b.length) return null;                      // UTF-16 or binary
  const hits = [];
  let line = 1, lineStart = 0;
  for (let i = 0; i < b.length && hits.length < 5; i++) {
    if (b[i] === 10) { line++; lineStart = i + 1; continue; }
    if (isHit(b, i)) hits.push({ line, col: i - lineStart + 1, byte: b[i] });   // col counts bytes
  }
  if (!hits.length) return null;
  let total = 0;
  for (let i = 0; i < b.length; i++) if (isHit(b, i)) total++;
  return { p, hits, total };
}

function decide(ev, nowMs) {
  const now = nowMs || Date.now();
  const found = [];
  const viaEdit = /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(ev.tool_name || '');
  for (const p of candidates(ev, now)) {
    const r = scanFile(p, !viaEdit);
    if (r) found.push(r);
    if (found.length >= 5) break;
  }
  if (!found.length) return null;
  const lines = ['CONTROL-BYTE GUARD: invisible control bytes in ' + found.length + ' file(s) changed in the last ' + (WINDOW_S / 60) + ' minutes (most likely by the call that just ran). These are almost always a mangled backslash escape in a Windows path (e.g. "\\batch" became BACKSPACE + "atch").'];
  for (const r of found) {
    lines.push('- ' + r.p + ' (' + r.total + ' byte(s))');
    for (const h of r.hits) {
      const nm = NAMES[h.byte] || ('0x' + h.byte.toString(16).toUpperCase().padStart(2, '0'));
      const meant = LETTER[h.byte] !== undefined ? ' -- probably meant backslash + "' + LETTER[h.byte] + '"' : '';
      lines.push('    line ' + h.line + ', byte column ' + h.col + ': ' + nm + meant);
    }
  }
  lines.push('FIX NOW, before anything else: rewrite the file with a script FILE that reads bytes, replaces each control byte with bytes([92, ord(letter)]) (backslash + letter), asserts the byte count changed by exactly the number of hits, and writes bytes back. Do not use sed -i (CRLF) or a non-raw string. Then fix the code that produced it (raw strings r"...", forward slashes, or a lambda replacement in re.sub). If a byte is intentional, say so to the user in one line.');
  return { decision: 'block', reason: lines.join('\n') };
}

function logErr(e) {
  try {
    const d = path.join(__dirname, 'state');
    fs.mkdirSync(d, { recursive: true });
    fs.appendFileSync(path.join(d, 'control-byte-guard.err.log'), new Date().toISOString() + ' ' + String(e && e.stack || e).slice(0, 500) + '\n');
  } catch (x) { /* nothing else to do */ }
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => {
    let ev;
    // a parse error message can quote the input (which may hold a key): log only its name
    try { ev = JSON.parse(raw || '{}'); } catch (e) { logErr(((e && e.name) || 'Error') + ': hook input was not valid JSON (input not logged)'); process.exit(0); }
    try {
      const out = decide(ev);
      if (out) process.stdout.write(JSON.stringify(out));
    } catch (e) { logErr(e); }
    process.exit(0);
  });
}

module.exports = { decide, pathsIn, foldersIn, scanFile, candidates };
