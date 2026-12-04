// Offline tests for harness-sync-reminder.js. Uses a unique fake session id per case (temp stamps only).
// usage: node tests/harness-sync-reminder.run.js   (exit 0 = all pass)
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const HOOK = path.join(__dirname, '..', 'harness-sync-reminder.js');
const MAP = 'C:/notes/TOOL_MAP.md';
const INDEX = 'C:/notes/TOOL_REVIEWS.md';
let failed = 0;

function run(tool, file, sid) {
  const p = spawnSync('node', [HOOK], {
    input: JSON.stringify({ tool_name: tool, tool_input: { file_path: file }, session_id: sid }),
    encoding: 'utf8', timeout: 10000,
  });
  return { code: p.status, out: p.stdout || '' };
}
function check(name, cond, out) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name);
  if (!cond) { failed++; console.log('   output: ' + out); }
}
function sid(tag) { return 'test-' + tag + '-' + process.pid + '-' + Date.now(); }
function cleanup(s) {
  for (const k of ['map', 'remind']) {
    try { fs.unlinkSync(path.join(os.tmpdir(), 'harness-sync-' + k + '-' + s + '.stamp')); } catch (e) { /* none */ }
  }
}

let s = sid('a');
let r = run('Edit', INDEX, s);
check('HS1 index edited, map untouched: reminder injected, exit 0', r.code === 0 && r.out.includes('HARNESS-SYNC'), r.out);
r = run('Edit', INDEX, s);
check('HS2 second index edit within 10 min: no repeat', r.code === 0 && r.out === '', r.out);
cleanup(s);

s = sid('b');
run('Edit', MAP, s);
r = run('Edit', INDEX.replace(/\//g, '\\'), s);
check('HS3 map edited first (Windows path for the index): no reminder', r.code === 0 && r.out === '', r.out);
cleanup(s);

s = sid('c');
r = run('Edit', 'C:/work/else/notes.md', s);
check('HS4 unrelated file: silent', r.code === 0 && r.out === '', r.out);
r = run('Bash', INDEX, s);
check('HS5 non-Edit tool: silent', r.code === 0 && r.out === '', r.out);
cleanup(s);

const bad = spawnSync('node', [HOOK], { input: 'not json', encoding: 'utf8', timeout: 10000 });
check('HS6 garbage input: fail-open, exit 0, no output', bad.status === 0 && (bad.stdout || '') === '', bad.stdout);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
