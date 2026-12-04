#!/usr/bin/env node
// harness-sync-reminder.js -- PostToolUse hook (Edit|Write|MultiEdit): keeps the harness map in step with
// the tool reviews log.
//
// WHY: the rule is that whenever a tool's status or cost changes, its line in TOOL_MAP.md (the
// tool map, plus any view line naming it) is updated in the SAME turn as its TOOL_REVIEWS.md row
// (the review log). Both are your own files (not in this repo; the harness skill describes them).
// The drift check (inventory.py) only sees INSTALLED items, so a status or cost change on a tool
// that is not installed, or a stale view line, is never flagged. This is an advisory reminder,
// not a blocking gate: many reviews end in a SKIP that needs no map change, and a block would
// stop those for nothing.
//
// DESIGN (mirrors review-reminder.js): advisory only, never blocks, fail-open (any error or odd
// input -> exit 0, no output). An Edit/Write of TOOL_MAP.md stamps the session; an Edit/Write of
// TOOL_REVIEWS.md with no TOOL_MAP.md stamp in the last 30 minutes injects one reminder, at most
// once per 10 minutes per session. Both files are matched by name, wherever your notes live.
//
// KNOWN BLIND SPOT: files changed from inside a Bash-run script are invisible here (the hook sees
// tool calls, not the filesystem). Edits of either file are expected through Edit/Write.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

const MAP_RE = /[\\\/]TOOL_MAP\.md$/i;
const INDEX_RE = /[\\\/]TOOL_REVIEWS\.md$/i;
const MAP_WINDOW_MS = 30 * 60 * 1000;
const DEBOUNCE_MS = 10 * 60 * 1000;

function stampPath(sid, kind) {
  return path.join(os.tmpdir(), 'harness-sync-' + kind + '-' + sid + '.stamp');
}

function ageMs(p) {
  try { return Date.now() - fs.statSync(p).mtimeMs; } catch (e) { return Infinity; }
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(raw || '{}');
    const tool = String(data.tool_name || '');
    if (tool !== 'Edit' && tool !== 'Write' && tool !== 'MultiEdit') return done();
    const fp = String((data.tool_input || {}).file_path || '');
    if (!fp) return done();
    const sid = String(data.session_id || 'nosession').replace(/[^a-z0-9-]/gi, '');

    if (MAP_RE.test(fp)) {
      try { fs.writeFileSync(stampPath(sid, 'map'), String(Date.now())); } catch (e) { /* non-fatal */ }
      return done();
    }
    if (!INDEX_RE.test(fp)) return done();
    if (ageMs(stampPath(sid, 'map')) < MAP_WINDOW_MS) return done();
    const remind = stampPath(sid, 'remind');
    if (ageMs(remind) < DEBOUNCE_MS) return done();
    try { fs.writeFileSync(remind, String(Date.now())); } catch (e) { /* non-fatal */ }

    const msg =
      'HARNESS-SYNC (automated hook, advisory): TOOL_REVIEWS.md was edited and the harness map ' +
      '(TOOL_MAP.md) has not been touched in this session in the last 30 minutes. ' +
      'If this row changes a tool\'s status or cost, update its TOOL_MAP.md line ' +
      'AND any view line naming it in this same turn, ' +
      'keep the line short (detail goes to its home), then run harness/scripts/inventory.py to exit 0. ' +
      'A SKIP or a verdict on a tool we never had needs no map change: ignore this then. ' +
      '(Fires at most once per 10 min per session.)';
    process.stdout.write(JSON.stringify({
      suppressOutput: true,
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: msg },
    }));
    return done();
  } catch (e) {
    return done();
  }
});

function done() {
  clearTimeout(guard);
  process.exit(0);
}
