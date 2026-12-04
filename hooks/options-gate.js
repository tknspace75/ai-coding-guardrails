#!/usr/bin/env node
// options-gate.js -- PreToolUse(AskUserQuestion) advisory.
//
// WHAT IT GUARDS:
// A choice offered from a list that was trimmed before the user saw it. Textbook example:
// a backlog file lists open items A, B and C; an AskUserQuestion offers only A and B, and
// the user picks one without knowing C was ever an option.
// A related risk: treating an earlier recommendation as if it were the user's decision.
//
// THE PRECISE GAP THIS FILLS, and why it is NOT a duplicate of enumerate-gate.js:
// enumerate-gate.js is UserPromptSubmit and keys off the USER'S phrasing ("are you sure there's
// no other one", "any other"). Its own header names the residual gap: a UserPromptSubmit hook
// fires only on a prompt, so a claim Claude volunteers mid-session, between prompts, is out of
// its reach. Presenting the user a SHORT LIST OF OPTIONS is
// exactly that unreachable case -- the user's prompt contains no exhaustiveness language,
// because they do not yet know an option is missing. That is the whole problem. This hook
// fires on the TOOL CALL instead, which is the moment the incomplete list is handed over.
//
// WHY A HOOK AND NOT ANOTHER RULE: existing written rules about enumerating options already
// cover this, in auto-loaded context, and a rule in context is still easy to skip at
// the moment a short list is built. Per the enforcement ladder, a check that must fire at that
// moment belongs at the hook layer (layer 1). This one is ADVISORY (1b): its gain over the rule
// is timing, since it fires as the list is handed over. A blocking form (1a) does not fit,
// because whether a list is complete is a judgment this hook cannot make.
//
// DESIGN (mirrors enumerate-gate.js / diagnostic-gate.js): advisory-only, NEVER blocks,
// fail-open (any error => exit 0, silent), 3s self-kill inside the settings.json timeout,
// stamp-file debounce.
//
// DEBOUNCE IS SHORT (2 min) ON PURPOSE, same reasoning as enumerate-gate: consecutive
// option-presentations are the highest-risk stretch, not the lowest. A long window would
// suppress the reminder during exactly the back-and-forth where an option keeps getting
// dropped.
//
// HONEST RESIDUAL GAP (do not paper over): this fires only on the AskUserQuestion TOOL.
// Options presented as plain prose in a message -- "want me to do A or B?" -- do not call the
// tool and are unreachable from here. The written always-loaded rules (your own rules file;
// not in this repo) remain the fuller net for that shape.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

const DEBOUNCE_MS = 2 * 60 * 1000;

const MSG = [
  'OPTIONS-GATE (automated PreToolUse hook, advisory): you are about to hand the user a list of ',
  'options to choose from. Before it goes: **is this the COMPLETE set of live options, or the ',
  'subset you had already decided was actionable?**\n',
  '1. If these options came from a document, RE-READ its own list of open/proposed items and ',
  'confirm every one is either offered to the user or explicitly ruled out IN FRONT OF THEM. A ',
  'section headed "still open / needs approval" is an enumeration you must match, not a menu ',
  'you may curate.\n',
  '2. **A prior session\'s opinion about an item is NOT the user\'s decision.** ',
  'An item recommended-against but never ruled on by them is still OPEN and still gets offered. ',
  'Check whether you are inheriting your own past opinion as if it were theirs.\n',
  '3. An option you deprioritized for cost, effort, or scope still gets shown, with the cost ',
  'named. The user decides what is worth it, not you.\n',
  'WHY: when a list of open items is trimmed before the user sees it, they cannot pick an item ',
  'they never saw, and work goes the wrong way before anyone notices. ',
  'Written rules cover this but are easy to skip in the moment, which is why this is a hook.',
].join('');

// The stamp lives in a per-user folder, not the shared temp folder: on Linux os.tmpdir() is the
// shared /tmp, where another local user could create this folder first and plant symlinks.
function stampPath(sid) {
  const base = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || os.homedir())
    : (process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'));
  const dir = path.join(base, 'claude-options-gate');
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

process.stdout.on('error', () => process.exit(0)); // EPIPE etc. -> silent

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');

    // Defensive: the matcher in settings.json should already scope this, but never assume.
    const tool = String(input.tool_name || '');
    if (tool && tool !== 'AskUserQuestion') return done();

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
    return done(); // fail-open: a broken gate must never stall the user's decision
  }
});
