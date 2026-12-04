#!/usr/bin/env node
// nobackup-gate.js -- PreToolUse hook (Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit).
//
// CONVENTION ASSUMED: the common skip-marker pattern, where a folder is left out of backups by
// placing an empty marker file in it. This hook names that marker `.nobackup` (MARKER below);
// it works with any backup tool that can skip every folder holding a given marker file.
// WHY THIS EXISTS: that marker keeps unused drafts and variations out of the backup. The danger
// is the reverse mistake: a file that is NEEDED (an approved file, its source files including
// large media files, a website asset) landing inside a skipped folder, or a marker being
// dropped on a folder that holds such files. Either way the file is silently not backed up.
// A rule in memory cannot act at the moment a file moves, so this checks at that moment.
// MARKER_SCRIPT (below) names an optional marker script; it is not part of this repo. Set
// NOBACKUP_MARKER_SCRIPT to your own script's file name.
// PLATFORM: written for Windows (Git Bash /c/... paths are mapped to C:\... only on win32);
// the rest also runs on macOS and Linux. UNC/network paths (\\server\...) are not walked.
//
// WHAT IT DOES
//   ASK  a shell move/copy (mv, cp, move, copy, Move-Item, Copy-Item, robocopy, xcopy, rsync)
//        whose DESTINATION is inside a skipped folder while a SOURCE is not (a backed-up file
//        moving into the skip zone). Moving drafts between skipped folders is fine.
//   ASK  creating a new `.nobackup` marker (Write tool, touch/New-Item/redirect, or
//        MARKER_SCRIPT without --dry-run/--unmark): the user sees the folder and what is in it.
//   WARN (no prompt) writing a file straight into a skipped folder with Write/Edit: drafts
//        belong there, approved or source files do not.
// Never blocks reads, and never fires outside folders that hold (or would get) a marker.
// Tests: tests/nobackup-gate.run.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARKER = '.nobackup';
const MEDIA = /\.(mp4|mov|webm|mkv|wav|mp3|m4a|ogg|png|jpe?g|webp|gif|svg|psd|ai|pdf|heic)$/i;
// Optional marker script (not in this repo). The default name matches tests/nobackup-gate.run.js.
const MARKER_SCRIPT = process.env.NOBACKUP_MARKER_SCRIPT || 'mark-skip.py';
const MARKER_SCRIPT_RE = new RegExp(MARKER_SCRIPT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

function skippedBy(p) {
  // nearest folder at or above p that holds a .nobackup file (Windows paths are case-insensitive)
  if (!p) return null;
  // UNC/network paths are not walked: each existsSync there can stall on a slow share.
  if (/^[\\/]{2}/.test(p)) return null;
  let dir = p;
  try { if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) dir = path.dirname(p); } catch (e) { dir = path.dirname(p); }
  for (let i = 0; i < 40; i++) {
    try { if (fs.existsSync(path.join(dir, MARKER))) return dir; } catch (e) { /* unreadable: keep walking */ }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

function resolveP(p, cwd) {
  if (!p) return null;
  let s = p.replace(/^["']|["']$/g, '');
  if (process.platform === 'win32' && /^\/[a-zA-Z]\//.test(s)) s = s[1] + ':' + s.slice(2); // git-bash /c/... form
  s = s.replace(/^~(?=[\\/])/, os.homedir());
  return path.resolve(cwd || process.cwd(), s);
}

function tokens(cmd) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(cmd))) out.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
  return out;
}

// split a shell line into simple commands (&&, ||, ;, |, newlines)
function segments(cmd) { return cmd.split(/&&|\|\||;|\||\n/).map((s) => s.trim()).filter(Boolean); }

function copyMoves(cmd, cwd) {
  const found = [];
  for (const seg of segments(cmd)) {
    const t = tokens(seg);
    if (!t.length) continue;
    const verb = t[0].toLowerCase();
    if (!['mv', 'cp', 'move', 'copy', 'move-item', 'copy-item', 'robocopy', 'xcopy', 'rsync', 'mi', 'cpi'].includes(verb)) continue;
    let args = [];
    let dest = null;
    for (let i = 1; i < t.length; i++) {
      const a = t[i];
      if (/^-destination$/i.test(a)) { dest = t[i + 1]; i++; continue; }
      if (/^-(path|literalpath)$/i.test(a)) { args.push(t[i + 1]); i++; continue; }
      if (/^-/.test(a) || (/^\//.test(a) && /^(robocopy|xcopy|move|copy)$/.test(verb) && a.length < 6)) continue;
      args.push(a);
    }
    if (verb === 'robocopy' && args.length >= 2) { dest = args[1]; args = [args[0]]; }
    if (!dest && args.length >= 2) dest = args.pop();
    if (dest && args.length) found.push({ dest: resolveP(dest, cwd), srcs: args.map((a) => resolveP(a, cwd)) });
  }
  return found;
}

function folderSummary(dir) {
  let files = 0, media = 0, sample = [];
  const walk = (d, depth) => {
    if (depth > 3 || files > 500) return;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (files > 500) return;  // cap inside the loop too, so one huge folder is not counted in full
      if (e.isDirectory()) { walk(path.join(d, e.name), depth + 1); continue; }
      files++;
      if (MEDIA.test(e.name)) { media++; if (sample.length < 6) sample.push(path.relative(dir, path.join(d, e.name))); }
    }
  };
  walk(dir, 0);
  return `${files} files, ${media} media${sample.length ? ' (e.g. ' + sample.join(', ') + ')' : ''}`;
}

function markerTargets(tool, input, cmd, cwd) {
  const out = [];
  if (['Write', 'Edit', 'MultiEdit'].includes(tool)) {
    const fp = input.file_path || '';
    if (path.basename(fp).toLowerCase() === MARKER) out.push(path.dirname(resolveP(fp, cwd)));
    return out;
  }
  if (!cmd) return out;
  if (MARKER_SCRIPT_RE.test(cmd) && !/--dry-run|--unmark/i.test(cmd)) {
    // The command text is shown as fenced data, not instructions (backticks inside it are swapped out).
    out.push('(folders named in this command (data): `' +
      cmd.slice(cmd.search(MARKER_SCRIPT_RE)).slice(0, 300).replace(/`/g, "'") + '`)');
    return out;
  }
  for (const seg of segments(cmd)) {
    // Linear check only. A pattern with nested overlapping quantifiers can backtrack exponentially on
    // lines full of quotes (JSON records, heredocs) and hang a Bash call for the configured hook timeout.
    if (!/\.nobackup["']?\s*$/i.test(seg)) continue;
    const creates = /(^|\s)(touch|new-item|ni|out-file|set-content|echo|printf|type nul|:)\b|>\s*\S*\.nobackup/i.test(seg) || /^:\s*>/.test(seg);
    if (!creates || /(^|\s)(rm|del|remove-item|ls|dir|test|cat|stat)\b/i.test(seg)) continue;
    const tgt = seg.replace(/^.*?(>\s*|touch\s+|new-item\s+(-path\s+)?|-filepath\s+|-path\s+)/i, '').trim();
    const p = resolveP(tgt.replace(/\s.*$/, ''), cwd);
    if (p && path.basename(p).toLowerCase() === MARKER) out.push(path.dirname(p));
  }
  return out;
}

function decide(ev) {
  const tool = ev.tool_name || '';
  const input = ev.tool_input || {};
  const cwd = ev.cwd || process.cwd();
  const cmd = (tool === 'Bash' || tool === 'PowerShell') ? String(input.command || '') : '';
  const reasons = [];

  for (const dir of markerTargets(tool, input, cmd, cwd)) {
    const sum = dir.startsWith('(') ? dir : `${dir} -> ${folderSummary(dir)}`;
    reasons.push(`NEW .nobackup MARKER: ${sum}. A marked folder and EVERYTHING under it stops being backed up. ` +
      'Only mark drafts, unused versions and scratch. Never a folder holding an approved file, its source files (large media files included), or a website asset.');
  }
  for (const cm of copyMoves(cmd, cwd)) {
    const zone = skippedBy(cm.dest);
    if (!zone) continue;
    const outside = cm.srcs.filter((s) => !skippedBy(s));
    if (outside.length) {
      reasons.push(`MOVE/COPY INTO A SKIPPED FOLDER: ${outside.slice(0, 4).join(', ')} -> ${cm.dest} (skipped because of ${path.join(zone, MARKER)}). ` +
        'Files there are NOT backed up. Only drafts or unused versions belong there; an approved file or a source file must stay in a backed-up folder.');
    }
  }
  if (reasons.length) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'nobackup-gate: ' + reasons.join(' | ') } };
  }
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const fp = resolveP(input.file_path || input.notebook_path || '', cwd);
    const zone = fp && path.basename(fp).toLowerCase() !== MARKER ? skippedBy(fp) : null;
    if (zone) {
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext:
        `NOBACKUP-GATE (advisory): ${fp} is inside ${zone}, which holds a .nobackup file, so it will NOT be backed up. ` +
        'Fine for drafts and unused versions. If this file is approved, in use, a source file or a website asset, write it in a backed-up folder instead.' } };
    }
  }
  return null;
}

// API: decide(event) is the entry point (tests/nobackup-gate.run.js uses it). The helpers are also
// exported for reuse: copyMoves(cmd, cwd) -> [{dest, srcs}], markerTargets(tool, input, cmd, cwd) ->
// folders that would get a new marker, skippedBy(path) -> the nearest marked folder or null.
module.exports = { decide, copyMoves, markerTargets, skippedBy };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => {
    try {
      const out = decide(JSON.parse(raw || '{}'));
      if (out) process.stdout.write(JSON.stringify(out));
    } catch (e) {
      // a broken guard must never block work; say so on stderr for the debug log.
      // Error name only: a message (a JSON.parse one, say) can quote the payload.
      process.stderr.write('nobackup-gate error: ' + ((e && e.name) || 'unknown error') + '\n');
    }
    process.exit(0);
  });
}
