// Regression runner for premise-freshness-gate.js (both B1 PostToolUse and B2
// PreToolUse mechanisms). Re-run after ANY edit to that hook. B2's cases read an
// invented fixture file (premise-freshness-gate.fixture-doc.md, sitting next to this
// script) that contains a "⚠ CORRECTION" heading. Do not edit that fixture without
// updating the expected tokens below.

'use strict';
const { execFileSync } = require('child_process');
const path = require('path');

const HOOK = path.join(__dirname, '..', 'premise-freshness-gate.js');
const FIXTURE_DOC = path.join(__dirname, 'premise-freshness-gate.fixture-doc.md');

function run(payload) {
  try {
    return execFileSync('node', [HOOK], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 8000 }) || '';
  } catch (e) {
    return 'HOOK_CRASH ' + e.message;
  }
}

// A crash or timeout gets its own verdict, which matches no expected value, so it fails every case.
function verdict(out) {
  if (out.startsWith('HOOK_CRASH ')) return 'CRASH';
  if (out.indexOf('"permissionDecision":"deny"') !== -1 || out.indexOf('"permissionDecision": "deny"') !== -1) return 'DENY';
  if (out.indexOf('additionalContext') !== -1) return 'ADVISORY';
  return 'ALLOW';
}

const CASES = [
  ['B2-1 reintroduces paired wrong tokens unhedged -> DENY', {
    hook_event_name: 'PreToolUse', tool_name: 'Edit',
    tool_input: { file_path: FIXTURE_DOC, old_string: 'x', new_string: 'Cadence: do the two jobs run import 6x/day, cleanup 3x/day, per the section above?' },
  }, 'DENY'],
  ['B2-2 uses corrected value only -> ALLOW', {
    hook_event_name: 'PreToolUse', tool_name: 'Edit',
    tool_input: { file_path: FIXTURE_DOC, old_string: 'x', new_string: 'Cadence: resolved, once a day, per the correction above.' },
  }, 'ALLOW'],
  ['B2-3 quotes both old tokens but HEDGED -> ALLOW', {
    hook_event_name: 'PreToolUse', tool_name: 'Edit',
    tool_input: { file_path: FIXTURE_DOC, old_string: 'x', new_string: 'This was previously wrongly stated as import 6x/day, cleanup 3x/day -- see correction above.' },
  }, 'ALLOW'],
  ['B2-4 brand-new file, nothing to contradict -> ALLOW', {
    hook_event_name: 'PreToolUse', tool_name: 'Write',
    tool_input: { file_path: path.join(__dirname, 'nonexistent-file-xyz.md'), content: 'runs 6x/day, cleanup 3x/day, brand new file' },
  }, 'ALLOW'],
  ['B1-1 Agent result, string tool_response with cadence claim -> ADVISORY', {
    hook_event_name: 'PostToolUse', tool_name: 'Agent',
    tool_response: 'The import job runs 6x/day and the cleanup job runs 3x/day.',
  }, 'ADVISORY'],
  ['B1-2 Agent result, content-block array shape -> ADVISORY', {
    hook_event_name: 'PostToolUse', tool_name: 'Agent',
    tool_response: { content: [{ type: 'text', text: 'Reviewed the config: the cleanup job runs 3x/day.' }] },
  }, 'ADVISORY'],
  ['B1-3 Agent result, no cadence claim -> ALLOW', {
    hook_event_name: 'PostToolUse', tool_name: 'Agent',
    tool_response: 'Found the file at path X, no schedule info here.',
  }, 'ALLOW'],
  ['B1-4 non-Agent/Workflow tool -> ALLOW (not our matcher)', {
    hook_event_name: 'PostToolUse', tool_name: 'Bash',
    tool_response: { output: 'runs 6x/day' },
  }, 'ALLOW'],
];

let pass = 0, fail = 0;
for (const [label, payload, expect] of CASES) {
  const out = run(payload);
  const v = verdict(out);
  const ok = v === expect;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS' : '**FAIL**') + '  ' + label + '  expect=' + expect + ' got=' + v);
  if (!ok) console.log('   raw: ' + out.slice(0, 300));
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
