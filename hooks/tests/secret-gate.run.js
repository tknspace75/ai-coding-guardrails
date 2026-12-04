// Regression runner for secret-gate.js. Reads cases from a file so the runner's own
// shell command never contains the registry filenames (which the gate would block).
// Usage, from the hooks folder:
//   node tests/secret-gate.run.js tests/secret-gate.cases.jsonl secret-gate.js
//   node tests/secret-gate.run.js tests/secret-gate.codex-cases.jsonl secret-gate.js
//   node tests/secret-gate.run.js tests/webroot-backup-gate.cases.jsonl webroot-backup-gate.js
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const casesFile = process.argv[2];
const hook = process.argv[3];
if (!casesFile || !hook) {
  console.error('usage: node tests/secret-gate.run.js <cases.jsonl> <hook.js>   (run from the hooks folder)');
  process.exit(2);
}
const lines = fs.readFileSync(casesFile, 'utf8').split(/\r?\n/).filter(Boolean);
let pass = 0, fail = 0;
for (const line of lines) {
  const i1 = line.indexOf('|'), i2 = line.indexOf('|', i1 + 1);
  const expect = line.slice(0, i1);
  const desc = line.slice(i1 + 1, i2);
  const payload = line.slice(i2 + 1);
  let out = '';
  let blocked = false; // exit 2 = the gate failed closed: Claude Code blocks the call
  try {
    // A hang past 10 s is killed (ETIMEDOUT, no exit status) and lands below as CRASH.
    out = execFileSync('node', [hook], { input: payload, encoding: 'utf8', timeout: 10000 });
  } catch (e) {
    blocked = e.status === 2 && /BLOCKED this call because the gate itself failed/.test(String(e.stderr));
    out = 'HOOK_CRASH ' + e.message;
  }
  // BLOCK is kept apart from DENY so a gate that breaks on a deny path cannot pass a DENY case.
  const denied = out.includes('"permissionDecision":"deny"');
  // A crash (any other non-zero exit) is CRASH, never ALLOW: it must fail every case.
  const crashed = !blocked && out.startsWith('HOOK_CRASH');
  const actual = crashed ? 'CRASH' : (blocked ? 'BLOCK' : (denied ? 'DENY' : 'ALLOW'));
  const ok = actual === expect;
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : '**FAIL**'}  expect=${expect.padEnd(5)} got=${actual.padEnd(5)}  ${desc}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
