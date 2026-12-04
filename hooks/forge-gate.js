#!/usr/bin/env node
// forge-gate.js -- PreToolUse hook (Edit|Write|NotebookEdit): fires BEFORE an edit lands,
// at the moment the PROCESS is still choosable, to stop forge-change / forge-skill from
// being skipped.
//
// WHY PRE, NOT POST: the sibling hook review-reminder.js is PostToolUse -- structurally
// too late for THIS failure. forge-change/forge-skill are front-to-back disciplines
// (research -> plan -> work-backwards -> build -> RUN -> review -> ship). Once the edit
// has landed, the only thing left is a retroactive review, which is a wasted
// token/time cycle.
//
// THE RATIONALIZATION THIS EXISTS TO KILL: forge-change says "NOT for a trivial one-liner."
// The risk is driving through that hatch on "it's only one line" -> skip. But diff size is
// not the test; blast radius is. One line in a shared config or startup script that many
// other things depend on can be maximally non-trivial. The gate below states that explicitly
// so the escape hatch cannot be reached by measuring the wrong thing.
//
// DESIGN (mirrors review-reminder.js): advisory-only, NEVER blocks
// (no permissionDecision -- the user must not be dragged into a confirmation prompt, and if
// permission prompts are off an "ask" would not stop anything anyway). Fail-open: any error => exit 0,
// silent. Debounced per tier so a multi-edit change unit gates once, not ten times.
//
// VERIFIED: PreToolUse DOES honor hookSpecificOutput.additionalContext (a live-fire probe
// string reaches model context before the Edit executes). The design depends on it.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

// The user's OWN skills -> forge-skill.
// NOTE: plugin skills live under .claude/plugins/cache/ and are NOT the user's -- they are a
// read-only vendor cache, so this pattern deliberately does not match them.
const OWN_SKILL_RE = /[\\/]\.claude[\\/]skills[\\/]/i;

// Shipping code/config -> forge-change (when non-trivial by BLAST RADIUS).
const CODE_EXT = new Set([
  '.py', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs',
  '.bat', '.cmd', '.ps1', '.vbs', '.sh', '.bash',
  '.sql', '.yaml', '.yml', '.toml', '.json',
  '.go', '.rs', '.css', '.html', '.vue', '.svelte', '.ipynb',
]);

// Not a shipping edit: throwaway diagnostics, temp, backup copies, git internals.
const SKIP_PATH = [
  /[\\/]scratchpad[\\/]/i,
  /[\\/]AppData[\\/]Local[\\/]Temp[\\/]/i,
  /[\\/]backups?[\\/]/i,
  /[\\/]\.git[\\/]/i,
];

const DEBOUNCE_MS = 10 * 60 * 1000; // one gate per change-unit, not per file

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(raw || '{}');
    const ti = data.tool_input || {};
    const fp = ti.file_path || ti.notebook_path || '';
    if (!fp) return done();
    if (SKIP_PATH.some((re) => re.test(fp))) return done();

    // Tier 1 -- one of the user's own skills (checked BEFORE the extension filter, since
    // SKILL.md is .md and would otherwise be skipped as a doc).
    const isOwnSkill = OWN_SKILL_RE.test(fp);
    if (!isOwnSkill && !CODE_EXT.has(path.extname(fp).toLowerCase())) return done();

    const tier = isOwnSkill ? 'skill' : 'code';
    const sid = String(data.session_id || 'nosession').replace(/[^a-z0-9-]/gi, '');
    const stamp = path.join(os.tmpdir(), 'forge-gate-' + tier + '-' + sid + '.stamp');
    try {
      if (Date.now() - fs.statSync(stamp).mtimeMs < DEBOUNCE_MS) return done();
    } catch (e) { /* no stamp -> fire */ }
    try { fs.writeFileSync(stamp, String(Date.now())); } catch (e) { /* non-fatal */ }

    // THE RULE: skip the forge process only for edits that change no behavior; anything
    // complex, anything that alters functionality, payments or data, or other important
    // behavior goes through it. The trivial exemption is CORRECT and stays (burying a typo in process is
    // its own waste). The risk is MISAPPLYING it: judging by diff size instead of by what
    // the change TOUCHES. A one-line edit to a shared config or startup script touches
    // functionality => forge-change, one line or not.
    const msg = isOwnSkill
      ? ('FORGE-GATE (automated PreToolUse hook, advisory): about to edit one of the user\'s OWN skills (' + fp + '). ' +
         'Rule: use forge-skill when BUILDING or SUBSTANTIALLY REVISING a skill (new skill, changed triggers/scope, ' +
         'new workflow steps) -- it is the entry point and adds cold-testing + regression steps a bare edit skips. ' +
         'A trivial typo/wording/formatting fix does NOT need it. ' +
         'BEFORE this edit: either (a) invoke Skill(forge-skill), or (b) say plainly it is trivial and why. Do not silently proceed.')
      : ('FORGE-GATE (automated PreToolUse hook, advisory): about to edit shipping code/config (' + fp + '). ' +
         'Rule: use forge-change if the change is COMPLEX, or TOUCHES FUNCTIONALITY, or TOUCHES PAYMENTS OR DATA, ' +
         'or is otherwise IMPORTANT. Trivial/simple changes do NOT need it -- do not bury a one-liner in process. ' +
         '>>> Judge by WHAT IT TOUCHES, not by how many lines it is. <<< ' +
         '"It is only one line" is the usual way this gets skipped: a single-line edit to a shared config or ' +
         'startup script can change behavior everywhere it is used (touches functionality => forge-change required). ' +
         'Trivial = label / comment / copy / formatting: touches no behavior, correctness already obvious. ' +
         'BEFORE this edit: either (a) invoke Skill(forge-change), or (b) say plainly it is trivial and why. Do not silently proceed.');

    process.stdout.write(JSON.stringify({
      suppressOutput: true,
      hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: msg },
    }));
    return done();
  } catch (e) {
    return done(); // fail-open: never block an edit because the gate broke
  }
});

function done() {
  clearTimeout(guard);
  process.exit(0);
}
