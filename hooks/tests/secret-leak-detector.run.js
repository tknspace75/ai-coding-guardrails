// Regression runner for secret-leak-detector.js.
// All key values below are SYNTHETIC / FAKE -- they match the shape but are not live.
// The runner prints only booleans and type names, never a candidate value.
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');
// Defaults to the hook beside this folder, so "node hooks/tests/secret-leak-detector.run.js" just works.
const hook = process.argv[2] || path.join(__dirname, '..', 'secret-leak-detector.js');

const FAKE_GOOGLE = 'AIzaSy' + 'F'.repeat(12) + 'aKe0000000';
const FAKE_GROQ = 'gsk_' + 'F'.repeat(44);
const FAKE_STRIPE = 'sk_live_' + 'F'.repeat(24);
const FAKE_ANTHROPIC = 'sk-ant-' + 'F'.repeat(28);
// Assembled from parts, same as the fakes above, so this file does not itself
// carry a credential-shaped literal that secret-gate would content-match on.
const ENV_VAR_NAME = 'EXAMPLE_' + 'WEBHOOK_' + 'SECRET';
const FAKE_UNBRANDED = 'aB3dEf9hIjK2' + 'mNoPqRs5tUvWxYz1';

const cases = [
  ['single fake Google key', { tool_response: 'apiKey: ' + FAKE_GOOGLE }, true, [FAKE_GOOGLE]],
  ['fake Groq + fake Stripe LIVE together',
    { tool_response: 'a=' + FAKE_GROQ + ' b=' + FAKE_STRIPE }, true, [FAKE_GROQ, FAKE_STRIPE]],
  ['fake key nested in an object response',
    { tool_response: { stdout: 'key=' + FAKE_ANTHROPIC, code: 0 } }, true, [FAKE_ANTHROPIC]],
  ['clean output, no keys', { tool_response: 'model: claude-opus-5\nfallback: claude-opus-5' }, false, []],
  ['empty response', { tool_response: '' }, false, []],
  ['null response', { tool_response: null }, false, []],
  // A detector that cannot scan says so loudly (exit 2, "NOT checked"), never silently.
  ['malformed input -> loud "output NOT checked" notice', null, false, [], true],
  // The notice must never echo the input, even when the broken input holds a key.
  ['malformed input holding a fake key -> notice, value never echoed',
    'NOT-JSON{{{ k=' + FAKE_ANTHROPIC, false, [FAKE_ANTHROPIC], true],
  ['PowerShell tool output with a fake key',
    { tool_name: 'PowerShell', tool_input: { command: 'x' }, tool_response: { stdout: 'k=' + FAKE_ANTHROPIC } },
    true, [FAKE_ANTHROPIC]],
  // False-positive fix: an ALL-CAPS env-var NAME after a key-like field is a
  // NAME, not a secret VALUE. Seen on a webhook route's doc comment of the form
  // "// Signing secret: <ENV_VAR_NAME>".
  ['env-var NAME after "secret:", not a value (false-positive fix)',
    { tool_response: '// Signing secret: ' + ENV_VAR_NAME }, false, []],
  // The fix must not blind the rule to a REAL unbranded secret (mixed case + digits).
  ['genuine mixed-case unbranded secret must still alert',
    { tool_response: 'token: ' + FAKE_UNBRANDED }, true, [FAKE_UNBRANDED]],
];

let pass = 0, fail = 0;
for (const [desc, payload, shouldAlert, secrets, shouldWarn = false] of cases) {
  let out = '';
  let warned = false; // exit 2 + "NOT checked" = the detector could not scan and said so
  try {
    out = execFileSync('node', [hook], {
      input: payload === null ? 'NOT-JSON{{{' : (typeof payload === 'string' ? payload : JSON.stringify(payload)),
      encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000, // a hang is a crash, not a stall
    });
  } catch (e) {
    warned = e.status === 2 && /NOT checked/.test(String(e.stderr));
    out = warned ? String(e.stderr) : 'HOOK_CRASH';
  }
  const crashed = out.includes('HOOK_CRASH');
  const alerted = out.includes('SECRET LEAK DETECTED');
  // The critical safety assertion: the alert must NEVER echo the value itself.
  const leaked = secrets.some((s) => out.includes(s));
  const ok = !crashed && alerted === shouldAlert && warned === shouldWarn && !leaked;
  if (ok) pass++; else fail++;
  console.log(
    `${ok ? 'PASS' : '**FAIL**'}  alert=${String(alerted).padEnd(5)} ` +
    `expected=${String(shouldAlert).padEnd(5)} value-leaked-into-alert=${leaked} ` +
    `crashed=${crashed} not-checked-notice=${warned}  ${desc}`
  );
}
// Show the alert text once so we can eyeball that it names TYPES only.
const sample = execFileSync('node', [hook], {
  input: JSON.stringify({ tool_response: 'x=' + FAKE_GOOGLE + ' y=' + FAKE_STRIPE }),
  encoding: 'utf8', timeout: 10000,
});
const parsed = JSON.parse(sample);
console.log('\n--- sample alert (types named, values absent) ---');
console.log(parsed.hookSpecificOutput.additionalContext.split('\n').slice(0, 3).join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
