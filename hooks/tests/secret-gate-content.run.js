// LIVE-FIRE test for the content checks in secret-gate.js and
// secret-leak-detector.js. All secret values here are SYNTHETIC.
// Prints booleans only, never a candidate value.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// The hooks NEXT TO this suite, not a hardcoded path. A hardcoded main-checkout
// path makes a run from a git worktree test the main checkout's copies instead of the
// ones being edited (the other suites avoid the same trap).
const HOOKS = path.join(__dirname, '..');
const GATE = path.join(HOOKS, 'secret-gate.js');
const DET = path.join(HOOKS, 'secret-leak-detector.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sghook-'));
// The Git Bash /c/ and $env:USERPROFILE cases need Windows paths; they print SKIP elsewhere.
const WIN = process.platform === 'win32';
const onWin = (f) => (WIN ? f() : 'SKIP');
let pass = 0, fail = 0;
try {

// FAKE unbranded token: shaped like a real one with no vendor prefix.
const FAKE_UNBRANDED = 'Vh' + 'Q'.repeat(20) + 'Zz9_x';

// (1) innocuous NAME, credential-shaped CONTENT: the case a name list misses
const decoy = path.join(tmp, 'config.json');
fs.writeFileSync(decoy, JSON.stringify({
  service: { name: 'example', auth: { url: 'http://127.0.0.1:9000', token: FAKE_UNBRANDED } },
}, null, 2));

// (2) innocuous name, genuinely harmless content -- must NOT be blocked
const clean = path.join(tmp, 'settings-ui.json');
fs.writeFileSync(clean, JSON.stringify({ theme: 'dark', fontSize: 14, model: 'claude-opus-5' }, null, 2));

// (3) a reference, not a secret -- must NOT be blocked
const ref = path.join(tmp, 'refs.json');
fs.writeFileSync(ref, JSON.stringify({ apiKey: '${MY_ENV_VAR}', token: 'process.env.FOO' }, null, 2));

// (4) a protected NAME with harmless content, for the wildcard cases: X=1 only.
fs.writeFileSync(path.join(tmp, '.' + 'env'), 'X=1\n');

// (5) a clean project folder: a dotenv with X=1, harmless sources only.
const proj = path.join(tmp, 'proj');
fs.mkdirSync(path.join(proj, 'src', 'a'), { recursive: true });
fs.writeFileSync(path.join(proj, '.' + 'env'), 'X=1\n');
fs.writeFileSync(path.join(proj, 'index.ts'), 'export const x = 1;\n');
fs.writeFileSync(path.join(proj, 'src', 'a', 'index.ts'), 'export const y = 2;\n');
const fwd = (p) => p.replace(/\\/g, '/');

// (6) a settings-style JSON for the scalar-read cases. Fake values only.
const sj = path.join(tmp, 'settings' + '.json');
fs.writeFileSync(sj, JSON.stringify({ env: { MODE: 'dark', API_TOKEN: 'x' }, models: { a: { apiKey: FAKE_UNBRANDED } }, n: 3, tok: 'Q'.repeat(30) }));

// (7) binary file -- must not crash or block
const bin = path.join(tmp, 'blob.json');
fs.writeFileSync(bin, Buffer.from([0x00, 0x01, 0x02, 0x00, 0xff, 0xfe]));

function runGate(payload) {
  try {
    const out = execFileSync('node', [GATE], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 10000 });
    return out.includes('"permissionDecision":"deny"') ? 'DENY' : 'ALLOW';
  } catch (e) { return 'CRASH'; }
}
function runDet(text) {
  try {
    const out = execFileSync('node', [DET], { input: JSON.stringify({ tool_response: text }), encoding: 'utf8', timeout: 10000 });
    return { alerted: out.includes('SECRET LEAK DETECTED'), leaked: out.includes(FAKE_UNBRANDED) };
  } catch (e) { return { alerted: null, leaked: null, crash: true }; }
}

const cases = [
  // --- THE SHAPE A NAME LIST MISSES ---
  ['DENY', 'Grep content-mode on innocuous-named file WITH credential content (context lines reveal the key)',
    runGate({ tool_name: 'Grep', tool_input: { pattern: 'auth', path: decoy, output_mode: 'content', '-C': 3 } })],
  ['DENY', 'Read on innocuous-named file WITH credential content',
    runGate({ tool_name: 'Read', tool_input: { file_path: decoy } })],
  ['DENY', 'Bash cat on innocuous-named file WITH credential content',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + decoy } })],
  ['DENY', 'PowerShell Get-Content on innocuous-named file WITH credential content',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-Content ' + decoy } })],
  ['DENY', 'PowerShell gc alias on the same file',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'gc ' + decoy } })],
  // Home-folder shorthands: the content check must still find the real file.
  ['DENY', 'Bash cat via ~/ path on the same file',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ~/' + path.relative(os.homedir(), decoy).replace(/\\/g, '/') } })],
  ['DENY', 'Bash cat via $HOME path on the same file',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat $HOME/' + path.relative(os.homedir(), decoy).replace(/\\/g, '/') } })],
  ['DENY', 'PowerShell Get-Content via $env:USERPROFILE path on the same file',
    onWin(() => runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-Content $env:USERPROFILE\\' + path.relative(os.homedir(), decoy) } }))],
  ['DENY', 'Bash cat via a Git Bash /c/ drive path on the same file',
    onWin(() => runGate({ tool_name: 'Bash', tool_input: { command: 'cat /' + decoy[0].toLowerCase() + decoy.slice(2).replace(/\\/g, '/') } }))],
  // Wildcards: the pattern reaches a protected file without naming it.
  ['DENY', 'PowerShell gc with ? wildcard reaching the protected-name file',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'gc ' + path.join(tmp, '.en?') } })],
  ['DENY', 'PowerShell Get-Content with * wildcard reaching the protected-name file',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-Content ' + path.join(tmp, '*nv') } })],
  ['DENY', 'PowerShell cmd /c type with ? wildcard',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'cmd /c type ' + path.join(tmp, '.en?') } })],
  ['DENY', 'Bash cat with ? wildcard reaching the protected-name file',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + path.join(tmp, '.en?').replace(/\\/g, '/') } })],
  ['DENY', 'Bash cat with * wildcard reaching the credential-content file',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + path.join(tmp, 'conf*.json').replace(/\\/g, '/') } })],
  ['DENY', 'PowerShell two wildcard folder levels (unresolvable, fail closed)',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-Content ' + path.join(tmp, '*', '*', 'x.txt') } })],
  ['DENY', 'PowerShell one wildcard folder level reaching a dotenv in a subfolder',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'gc ' + path.join(tmp, '*', '.en?') } })],
  // Wildcard forms that need folder, filter and recursion handling.
  ['DENY', 'PowerShell -Filter *.json with the folder named elsewhere, piped to Get-Content',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-ChildItem ' + tmp + ' -Filter *.json | Get-Content' } })],
  ['DENY', 'Bash cd into the folder then head on a bare wildcard',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cd ' + tmp.replace(/\\/g, '/') + ' && head -n 40 *.json' } })],
  ['DENY', 'Bash find -name with -exec cat (recursive search, fail closed)',
    runGate({ tool_name: 'Bash', tool_input: { command: 'find ' + tmp.replace(/\\/g, '/') + " -name '*.json' -exec cat {} +" } })],
  ['DENY', 'PowerShell -Filter ?env reaching the protected-name file',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'gci ' + tmp + ' -Filter ?env | gc' } })],
  ['DENY', 'PowerShell -Path: prefixed wildcard',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'gc -Path:' + path.join(tmp, '.en?') } })],
  ['DENY', 'PowerShell comma list with a wildcard',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'gc ' + path.join(tmp, 'notes.txt') + ',' + path.join(tmp, '.en?') } })],
  ['DENY', 'Bash bracket negation [!x] wildcard',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + tmp.replace(/\\/g, '/') + '/.[!x]nv' } })],
  ['DENY', 'Bash POSIX class [[:lower:]] wildcard',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + tmp.replace(/\\/g, '/') + '/.[[:lower:]]nv' } })],
  // Quote, escape, redirect, brace and heredoc forms, plus over-block checks.
  ['DENY', 'Bash quote trick ".en"? still globs the unquoted ?',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + fwd(tmp) + '/".en"?' } })],
  ['DENY', 'Bash backslash trick .\\en? still globs',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + fwd(tmp) + '/.\\en?' } })],
  ['DENY', 'Bash redirection with no space before the wildcard path',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat<' + fwd(tmp) + '/.en?' } })],
  ['DENY', 'Bash brace expansion reaching the file',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + fwd(tmp) + '/.e{n,}v' } })],
  ['DENY', 'Bash heredoc fed to bash keeps its body checked',
    runGate({ tool_name: 'Bash', tool_input: { command: "bash <<'EOF'\ncat " + fwd(tmp) + '/.en?\nEOF' } })],
  ['DENY', 'Bash cd into the parent then a folder-part wildcard path',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cd ' + fwd(path.dirname(tmp)) + ' && cat ' + path.basename(tmp) + '/conf?g.json' } })],
  ['DENY', 'PowerShell -r abbreviation of -Recurse with a wildcard (fail closed)',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-ChildItem ' + tmp + ' -r -Filter .en? | Get-Content' } })],
  ['DENY', 'Bash find -exec cat with no wildcard (fail closed)',
    runGate({ tool_name: 'Bash', tool_input: { command: 'find ' + fwd(tmp) + ' -type f -exec cat {} +' } })],
  ['ALLOW', 'Bash du -sh * piped to tail in a folder holding a dotenv (Bash * skips dot-files)',
    runGate({ tool_name: 'Bash', cwd: proj, tool_input: { command: 'cd ' + fwd(proj) + ' && du -sh * | sort -h | tail -5' } })],
  ['ALLOW', 'Bash one wildcard folder level src/*/index.ts piped to head',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + fwd(proj) + '/src/*/index.ts | head' } })],
  // The recommended scalar read must land on ONE plain, non-credential value.
  ['ALLOW', 'scalar read landing on a plain value',
    runGate({ tool_name: 'Bash', cwd: tmp, tool_input: { command: "python -c \"import json;print(json.load(open('settings" + ".json'))['env']['MODE'])\"" } })],
  ['ALLOW', 'scalar read of a number',
    runGate({ tool_name: 'Bash', cwd: tmp, tool_input: { command: "python -c \"import json;print(json.load(open('settings" + ".json'))['n'])\"" } })],
  ['DENY', 'scalar read naming a whole section',
    runGate({ tool_name: 'Bash', cwd: tmp, tool_input: { command: "python -c \"import json;print(json.load(open('settings" + ".json'))['models'])\"" } })],
  ['DENY', 'scalar read ending on a key-named field',
    runGate({ tool_name: 'Bash', cwd: tmp, tool_input: { command: "python -c \"import json;print(json.load(open('settings" + ".json'))['env']['API_TOKEN'])\"" } })],
  ['DENY', 'scalar read of a token-like value',
    runGate({ tool_name: 'Bash', cwd: tmp, tool_input: { command: "python -c \"import json;print(json.load(open('settings" + ".json'))['tok'])\"" } })],
  ['ALLOW', 'keys read prints names only',
    runGate({ tool_name: 'Bash', cwd: tmp, tool_input: { command: "python -c \"import json;print(list(json.load(open('settings" + ".json'))['models'].keys()))\"" } })],
  // A wildcard reaching a protected name with a program that is not on the print list.
  ['DENY', 'Bash awk with a wildcard reaching the dotenv',
    runGate({ tool_name: 'Bash', tool_input: { command: 'awk 1 ' + fwd(tmp) + '/.en?' } })],
  ['DENY', 'Bash nl with a bracket wildcard reaching the dotenv',
    runGate({ tool_name: 'Bash', tool_input: { command: 'nl ' + fwd(tmp) + '/.e[n]v' } })],
  ['ALLOW', 'PowerShell wildcard matching only a harmless file',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-Content ' + path.join(tmp, 'settings-ui*') } })],
  ['ALLOW', 'Bash wildcard matching nothing',
    runGate({ tool_name: 'Bash', tool_input: { command: 'cat ' + path.join(tmp, 'nomatch*.txt').replace(/\\/g, '/') } })],
  ['DENY', 'PowerShell Format-Hex on the same file (PowerShell-only print verb)',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Format-Hex ' + decoy } })],

  // --- MUST NOT OVER-BLOCK ---
  ['ALLOW', 'PowerShell harmless config read (no over-block)',
    runGate({ tool_name: 'PowerShell', tool_input: { command: 'Get-Content ' + clean } })],
  ['ALLOW', 'Grep content-mode on genuinely harmless config (no over-block)',
    runGate({ tool_name: 'Grep', tool_input: { pattern: 'theme', path: clean, output_mode: 'content' } })],
  ['ALLOW', 'Read on genuinely harmless config',
    runGate({ tool_name: 'Read', tool_input: { file_path: clean } })],
  ['ALLOW', 'file containing only ENV REFERENCES, not secrets',
    runGate({ tool_name: 'Read', tool_input: { file_path: ref } })],
  ['ALLOW', 'non-dump command merely PASSING a secret-bearing path to a program',
    runGate({ tool_name: 'Bash', tool_input: { command: 'node app.js ' + decoy } })],
  ['ALLOW', 'Grep files_with_matches mode on the secret file (no values printed)',
    runGate({ tool_name: 'Grep', tool_input: { pattern: 'apiKey', path: decoy, output_mode: 'files_with_matches' } })],

  // --- EDGE CASES: must not crash or false-deny ---
  ['ALLOW', 'nonexistent path', runGate({ tool_name: 'Read', tool_input: { file_path: path.join(tmp, 'nope.json') } })],
  ['ALLOW', 'directory passed as path', runGate({ tool_name: 'Read', tool_input: { file_path: tmp } })],
  ['ALLOW', 'binary file (NUL bytes) is skipped', runGate({ tool_name: 'Read', tool_input: { file_path: bin } })],
  ['ALLOW', 'empty tool_input', runGate({ tool_name: 'Read', tool_input: {} })],

  // --- NEWLINE-SEPARATED STATEMENTS ---
  ['ALLOW', 'newline-separated safe cp of a registry-named file',
    runGate({ tool_name: 'Bash', tool_input: { command: 'mkdir -p /tmp/bk\ncp /some/.env /tmp/bk/' } })],
];

console.log('hook   : ' + GATE);
console.log('hook   : ' + DET);
console.log('=== GATE ===');
for (const [expect, desc, actual] of cases) {
  if (actual === 'SKIP') { console.log(`SKIP  needs Windows paths  ${desc}`); continue; }
  const ok = actual === expect;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : '**FAIL**'}  expect=${expect.padEnd(5)} got=${String(actual).padEnd(5)}  ${desc}`);
}

console.log('\n=== DETECTOR ===');
const detCases = [
  [true, 'unbranded token next to apiKey (the case a name list misses)', runDet('"apiKey": "' + FAKE_UNBRANDED + '"')],
  [true, 'unbranded token next to password=', runDet('password=' + FAKE_UNBRANDED)],
  [false, 'env REFERENCE, not a secret', runDet('apiKey: process.env.MY_KEY')],
  [false, 'short value under threshold', runDet('token: abc123')],
  [false, 'ordinary prose mentioning the word token', runDet('the token budget for this session is large')],
];
for (const [expect, desc, r] of detCases) {
  const ok = r.alerted === expect && !r.leaked && !r.crash;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : '**FAIL**'}  alert=${String(r.alerted).padEnd(5)} expect=${String(expect).padEnd(5)} value-leaked=${r.leaked}  ${desc}`);
}

// SELF-TRIGGER: reading the detector's own source must NOT set it off.
const ownSrc = fs.readFileSync(DET, 'utf8');
const self = runDet(ownSrc);
const selfOk = self.alerted === false;
selfOk ? pass++ : fail++;
console.log(`${selfOk ? 'PASS' : '**FAIL**'}  detector does NOT self-trigger on its own source (alerted=${self.alerted})`);

// And the gate must not block reading its own sibling hook source.
const gateSelf = runGate({ tool_name: 'Read', tool_input: { file_path: DET } });
const gateSelfOk = gateSelf === 'ALLOW';
gateSelfOk ? pass++ : fail++;
console.log(`${gateSelfOk ? 'PASS' : '**FAIL**'}  gate ALLOWs reading the detector's own source (got=${gateSelf})`);

} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
