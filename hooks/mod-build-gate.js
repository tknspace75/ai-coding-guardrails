#!/usr/bin/env node
// mod-build-gate.js -- PreToolUse advisory (Skill, Write, Edit, MultiEdit). Fires when the
// plugin-authoring (mod-building) skill is loaded, or when a file under a mods folder
// (default mods/; see MOD_BUILD_GATE_DIRS below) is written or edited.
//
// WHAT IT GUARDS: a protective mod (one that hides, filters or blocks something) sized
// by line count and built without forge-change. A guard written only against the cases
// its author thought of tends to cover those and leave other routes open (a blocklist that
// catches one spelling of a word but not its other spellings, say). A protection that looks
// complete but is not is worse than none, because the user relies on it. The same holds
// for a mod that copies another tool: a feature list written from memory misses what the
// original really does.
//
// WHY A HOOK: the FORGE-GATE hook ("judge by what it touches, not by how many lines") and
// the rules to verify claims against live sources and to enumerate fully are all in
// context at this point and can still be talked past. Per the enforcement ladder, the reminder fires at the
// exact moment the risk starts: loading the mod-building skill.
//
// DESIGN (mirrors options-gate.js): advisory-only, NEVER blocks, fail-open (any error =>
// exit 0, silent), 3s self-kill, 10-minute per-session debounce.
//
// TWO TRIGGERS: (a) the Skill tool loading plugin-authoring; (b) a Write/Edit/MultiEdit to any
// file under a mods folder. (b) exists because an upgrade to a mod can edit the mods folder
// directly without loading the skill, and trigger (a) alone would miss that path.
// HONEST RESIDUAL GAP: a mod written somewhere else (not in those folders, not via the skill)
// is unreachable from here. forge-change step 1 (prior-art parity + coverage enumeration)
// is the fuller net.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

const DEBOUNCE_MS = 10 * 60 * 1000;
// plugin-authoring: the mod-building skill name in the Claude Code desktop app (not in public docs).
// Matches text the Claude Code app inserts; it can change between versions.
const TARGET = /(^|:)plugin-authoring$/i;
// Folder names that hold mods: default "mods" (this repo's layout). Set MOD_BUILD_GATE_DIRS to a
// comma-separated list of folder names to use your own.
const MOD_DIRS = String(process.env.MOD_BUILD_GATE_DIRS || '').split(',').map((s) => s.trim()).filter(Boolean);
const MOD_PATH = new RegExp('[\\\\/](?:' +
  (MOD_DIRS.length ? MOD_DIRS : ['mods']).map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') +
  ')[\\\\/]', 'i'); // both slash styles: Windows paths use backslashes

const MSG = [
  'MOD-BUILD-GATE (automated PreToolUse hook, advisory): you are loading the mod-building skill or editing a mod. ',
  'Before writing any mod file, state in one line WHAT THIS MOD PROTECTS OR TOUCHES.\n',
  '1. If it touches privacy, secrets, money, clients, files, or what Claude may do, OR it copies a tool ',
  'someone else built: it is NOT small. Load forge-change and run it. Size by what it protects, never by line count.\n',
  '2. COPYING SOMEONE ELSE\'S TOOL: get their real version or feature list FIRST (open the link and check the original\'s ',
  'actual feature list; do not write it from memory or from a summary of it, or guess at any detail you have ',
  'not checked, such as which file formats or platforms it supports), then write a ',
  'parity table: every feature theirs has, ours has or the gap named.\n',
  '3. PROTECTIVE MODS (masking, blocking, guarding): list EVERY channel the protected thing can reach the screen or ',
  'leave the machine by, and every data type, BEFORE coding. One test per row. Tests built only from your own list ',
  'cannot reveal what is missing from it.\n',
  'WHY: a protective mod sized by line count and built from its own feature list can cover a few cases and miss ',
  'whole routes the protected thing can take. ',
  'A protection that looks complete but is not is worse than none, because the user relies on it.',
].join('');

// The stamp lives in a per-user folder, not the shared temp folder: on Linux os.tmpdir() is the
// shared /tmp, where another local user could create this folder first and plant symlinks.
function stampPath(sid) {
  const base = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || os.homedir())
    : (process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'));
  const dir = path.join(base, 'claude-mod-build-gate');
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* ignore */ }
  return path.join(dir, `${sid}.stamp`);
}

function fresh(sid) {
  try {
    const p = stampPath(sid);
    const now = Date.now();
    if (fs.existsSync(p)) {
      const last = Number(fs.readFileSync(p, 'utf8')) || 0;
      if (now - last < DEBOUNCE_MS) return false;
    }
    fs.writeFileSync(p, String(now));
    return true;
  } catch (e) {
    return true; // stamp unavailable -> prefer firing over silence
  }
}

function done() {
  clearTimeout(guard);
  process.exit(0);
}

process.stdout.on('error', () => process.exit(0));

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const tool = String(input.tool_name || '');
    const ti = input.tool_input || {};
    let hit = false;
    if (tool === 'Skill' || !tool) {
      hit = TARGET.test(String(ti.skill || ti.name || '').trim());
    } else if (/^(Write|Edit|MultiEdit)$/.test(tool)) {
      hit = MOD_PATH.test(String(ti.file_path || ''));
    }
    if (!hit) return done();

    const sid = String(input.session_id || 'nosession').replace(/[^a-z0-9-]/gi, '');
    if (!fresh(sid)) return done();

    process.stdout.write(JSON.stringify({
      suppressOutput: true,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: MSG,
      },
    }));
    return done();
  } catch (e) {
    return done(); // fail-open
  }
});
