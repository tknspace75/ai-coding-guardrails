#!/usr/bin/env node
// Regression runner for composer-send-gate.js.
// Re-run this after ANY edit to that hook:  node tests/composer-send-gate.run.js
//
// Each fixture line is {name, expect:"deny"|"allow"|"block", payload?, raw?,
// expect_reason_contains?}. `raw` sends literal bytes (for malformed-stdin cases);
// otherwise `payload` is JSON-stringified. A "deny" is proven by the hook emitting
// permissionDecision:"deny"; an "allow" is proven by EMPTY stdout (silent pass).

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const HOOK = path.join(__dirname, '..', 'composer-send-gate.js');
const CASES = path.join(__dirname, 'composer-send-gate.cases.jsonl');

const lines = fs.readFileSync(CASES, 'utf8').split('\n').filter((l) => l.trim());
let pass = 0;
const failures = [];

for (const line of lines) {
  const c = JSON.parse(line);
  const stdin = typeof c.raw === 'string' ? c.raw : JSON.stringify(c.payload);
  const r = spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8', timeout: 10000 });
  // A hung or killed hook is a failure, never a hang of the whole suite.
  if (r.error || r.signal) {
    failures.push({ name: c.name, problems: [`hook did not finish: ${r.error ? r.error.code || r.error.message : r.signal}`] });
    continue;
  }

  const out = (r.stdout || '').trim();
  let decision = 'allow';
  let reason = '';
  if (out) {
    try {
      const o = JSON.parse(out);
      decision = o.hookSpecificOutput?.permissionDecision || 'allow';
      reason = o.hookSpecificOutput?.permissionDecisionReason || '';
    } catch (e) {
      decision = 'UNPARSEABLE_STDOUT';
    }
  }

  // exit 2 = the gate failed closed: Claude Code blocks the call, stderr is the reason.
  if (r.status === 2 && /BLOCKED this typing because the gate itself failed/.test(r.stderr || '')) {
    decision = 'block';
  }

  const problems = [];
  if (decision !== c.expect) problems.push(`expected ${c.expect}, got ${decision}`);
  if (decision !== 'block') {
    if (r.status !== 0) problems.push(`exit code ${r.status} (must be 0)`);
    if (r.stderr && r.stderr.trim()) problems.push(`stderr: ${r.stderr.trim().slice(0, 120)}`);
  }
  if (c.expect_reason_contains && !reason.includes(c.expect_reason_contains)) {
    problems.push(`reason missing ${JSON.stringify(c.expect_reason_contains)}`);
  }

  if (problems.length) failures.push({ name: c.name, problems });
  else pass++;
}

console.log(`composer-send-gate: ${pass}/${lines.length} passed`);
for (const f of failures) {
  console.log(`  FAIL: ${f.name}`);
  for (const p of f.problems) console.log(`        - ${p}`);
}
process.exit(failures.length ? 1 : 0);
