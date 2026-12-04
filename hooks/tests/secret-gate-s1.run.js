// Regression test: code/doc shapes that look secret-like must pass; real credential
// shapes must still block. All secret values here are SYNTHETIC. Prints verdicts only.
// "s1" in the file name is only a suite label: this is the first shape suite for secret-gate,
// kept apart from the JSONL case files that tests/secret-gate.run.js reads.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const GATE = path.join(__dirname, '..', 'secret-gate.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sgs1-'));
const FAKE = 'Vh' + 'Q'.repeat(20) + 'Zz9_x';            // unbranded, has an underscore
const B64 = 'MIIE' + 'A'.repeat(60);                     // PEM body line
const PEM = '-----BEGIN ' + 'PRIVATE KEY-----';          // split so this file never matches

const files = {
  'route.ts': 'export async function GET(req) {\n  const token = verifyCronTokenFromHeader(req);\n}\n',
  'notes.md': 'Webhook: `secret: EXAMPLE_WEBHOOK_SECRET` is set in the host environment.\n',
  'log.md': 'Dependabot flagged a test fixture containing ' + PEM + ' in a sample.\n',
  'key-doc.md': 'Rotated.\n' + PEM + '\n' + B64 + '\n',
  'sa.json': '{"type": "service_account", "private_key": "' + PEM + '\\n' + B64 + '\\n"}\n',
  'cfg.js': "module.exports = { apiKey: '" + FAKE + "' };\n",
  'pw.py': 'password = "correcthorsebatterystaplex"\n',
  'caps.txt': 'token = ABCDEFGHIJKLMNOPQRSTUVWX\n',
  'check_secrets.py':'import re\nPATTERNS = [r"AIzaSy[A-Za-z0-9]{20,}"]\n',
  'my_secrets.py': "API_KEY_VALUE = 1\napi_key = '" + FAKE + "'\n",
  'enc-key.yaml': 'tls:\n  key: |\n    ' + PEM + '\n    Proc-Type: 4,ENCRYPTED\n    DEK-Info: AES-128-CBC,00112233\n\n    ' + B64 + '\n',
};
for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(tmp, n), c);
const P = (n) => path.join(tmp, n);

const cases = [
  ['ALLOW', 'Read code: function-call value', { tool_name: 'Read', tool_input: { file_path: P('route.ts') } }],
  ['ALLOW', 'Grep content on code: function-call value', { tool_name: 'Grep', tool_input: { pattern: 'x', path: P('route.ts'), output_mode: 'content' } }],
  ['ALLOW', 'Read doc: env-var NAME as value', { tool_name: 'Read', tool_input: { file_path: P('notes.md') } }],
  ['ALLOW', 'Read log: bare PEM header, no key body', { tool_name: 'Read', tool_input: { file_path: P('log.md') } }],
  ['DENY', 'Read: PEM header WITH key body', { tool_name: 'Read', tool_input: { file_path: P('key-doc.md') } }],
  ['DENY', 'Read: service-account JSON (escaped \\n body)', { tool_name: 'Read', tool_input: { file_path: P('sa.json') } }],
  ['DENY', 'Read: indented encrypted PEM with headers (YAML block)', { tool_name: 'Read', tool_input: { file_path: P('enc-key.yaml') } }],
  ['DENY', 'Read: unbranded token with underscore', { tool_name: 'Read', tool_input: { file_path: P('cfg.js') } }],
  ['DENY', 'Read: letters-only password', { tool_name: 'Read', tool_input: { file_path: P('pw.py') } }],
  ['DENY', 'Read: all-caps token without underscores', { tool_name: 'Read', tool_input: { file_path: P('caps.txt') } }],
  ['ALLOW', 'Bash head of a scanner script named *_secrets.py', { tool_name: 'Bash', tool_input: { command: 'head -20 check_secrets.py' }, cwd: tmp }],
  ['DENY', 'Bash cat of a *_secrets.py that holds a key (content check)', { tool_name: 'Bash', tool_input: { command: 'cat my_secrets.py' }, cwd: tmp }],
  ['ALLOW', 'Bash head of a test file with "secret" in its name', { tool_name: 'Bash', tool_input: { command: 'head -5 tests/secret-gate-s1.run.js' }, cwd: tmp }],
  ['ALLOW', 'Bash grep for a .key_id attribute', { tool_name: 'Bash', tool_input: { command: 'grep -n self.key_id app.py | head' }, cwd: tmp }],
  ['ALLOW', 'Bash grep for localStorage.key(', { tool_name: 'Bash', tool_input: { command: 'grep -n "localStorage.key(" app.js | head' }, cwd: tmp }],
  ['DENY', 'Bash cat of an extensionless secret file', { tool_name: 'Bash', tool_input: { command: 'cat stripe_live_secret_new' }, cwd: tmp }],
  ['DENY', 'Bash cat inside a -secrets folder', { tool_name: 'Bash', tool_input: { command: 'cat .app-secrets/config' }, cwd: tmp }],
  ['DENY', 'Bash cat of client_secret.json', { tool_name: 'Bash', tool_input: { command: 'cat client_secret.json' }, cwd: tmp }],
  ['DENY', 'Bash cat of a .secret file', { tool_name: 'Bash', tool_input: { command: 'cat app.secret' }, cwd: tmp }],
  ['DENY', 'Bash cat of a .key file', { tool_name: 'Bash', tool_input: { command: 'cat server.key' }, cwd: tmp }],
];

let pass = 0, fail = 0;
try {
  for (const [expect, desc, payload] of cases) {
    let out = '';
    try {
      // A hang past 10 s is killed and counts as CRASH.
      out = execFileSync('node', [GATE], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 10000 });
    } catch (e) {
      out = 'HOOK_CRASH';
    }
    const actual = out === 'HOOK_CRASH' ? 'CRASH' : (out.includes('"permissionDecision":"deny"') ? 'DENY' : 'ALLOW');
    const ok = actual === expect;
    if (ok) pass++; else fail++;
    console.log(`${ok ? 'PASS' : '**FAIL**'}  expect=${expect.padEnd(5)} got=${actual.padEnd(5)}  ${desc}`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
