// Self-test for shell-syntax-gate.js. Run: node tests/shell-syntax-gate.run.js  (exit 0 = all pass)
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const G = require('../shell-syntax-gate.js');

const fence = (tag, body) => 'Run this:\n\n```' + tag + '\n' + body + '\n```\n\nThen tell me.';

// Wrong-shell commands of the kinds that really fail in a PowerShell 5.1 terminal.
const MUST_BLOCK = [
  ['powershell', 'rm -rf C:\\x'],
  ['bash', 'rmdir /c/work/a /c/work/b'],
  ['sh', 'export FOO=bar'],
  ['bash', 'ls -la C:\\x'],
  ['bash', 'rm -rf "C:/work/old-out"'],
  ['bash', 'cat log.txt | tail -20'],
  ['bash', 'python x.py 2>/dev/null'],
  ['bash', '"C:\\Program Files\\app\\tool.exe" C:\\work\\x.js'],
  ['cmd', 'del /f /q C:\\x\\y.txt'],
  ['bash', 'echo %USERPROFILE%'],
  ['bash', 'rm -rf /c/work/out'],
  ['bash', "cat > x.txt <<'EOF'"],
  ['bash', 'cd /c/code/demo && mkdir -p lib && cd lib'],
  ['bash', 'curl -s https://example.com'],
  ['bash', 'npm test || echo failed'],
  ['bash', '"C:\\code\\bin\\app.exe" run --dry-run'],
  ['bash', "'C:\\code\\bin\\tool.exe' --help"],
  ['bash', 'rmdir /s /q C:\\work\\scratch'],
  ['bash', 'git add a.txt && git commit -m "x"'],
  // more shapes: flag case, cmd.exe cd, kill, a second statement, indentation, quoted paths
  ['bash', 'rm -Rf x'],
  ['bash', 'cd /d C:\\x'],
  ['bash', 'kill -9 1234'],
  ['bash', 'cd x; "C:\\a.exe" b'],
  ['bash', '  rm -rf C:\\x'],
  ['bash', 'cd C:\\x && rm -rf y'],
  ['bash', 'Get-ChildItem "C:\\x\\" | Select-String "a" && echo hi'],
  ['powershell', 'Remove-Item -Force C:\\x  # ok\nrm -rf C:\\y'],
];

// Correct PowerShell 5.1 commands (including the PowerShell forms of the shapes above) and non-shell blocks.
const MUST_PASS = [
  ['powershell', 'Remove-Item -Recurse -Force C:\\work\\tmp'],
  ['bash', 'Remove-Item -LiteralPath \'C:\\c\''],
  ['powershell', 'Remove-Item -Recurse -Force "C:\\work\\old-build"'],
  ['powershell', 'Remove-Item C:\\work\\a, C:\\work\\b'],
  ['powershell', '& "C:\\code\\bin\\tool.exe" sync --dry-run'],
  ['powershell', '& "C:\\Program Files\\app\\tool.exe" C:\\x\\input.txt C:\\y\\out.txt --mode fast'],
  ['bash', 'git status'],
  ['bash', 'git commit -m "fix a && b in the docs"'],
  ['bash', 'python -m pytest tests -q'],
  ['bash', 'C:\\code\\python\\python.exe -I setup.py --help'],
  ['powershell', 'Get-ChildItem -Force C:\\x; if ($?) { Write-Output ok }'],
  ['powershell', 'ls -Force C:\\x'],
  ['powershell', '$env:FOO = "bar"'],
  ['powershell', 'Get-Content log.txt -Tail 20'],
  ['powershell', 'curl.exe -s https://example.com'],
  ['bash', 'cmd /c dir'],
  ['bash', 'claude plugin enable superpowers@claude-plugins-official'],
  ['powershell', '# rm -rf is bash; this is a comment'],
  ['bash', 'PS C:\\x> Remove-Item -Recurse -Force C:\\y'],
  ['text', 'rm -rf /c/work/tmp'],
  ['python', 'import os\nos.system("rm -rf x && y")'],
  ['', 'rm -rf /c/x   (untagged blocks are output, not commands)'],
  ['bash', 'start https://example.com/a/b'],
  // look-alikes that must not block
  ['bash', 'git status   # which files changed'],
  ['powershell', 'Remove-Item -Recurse -Force C:\\x  # same as rm -rf'],
  ['bash', 'git rm -r --cached folder'],
  ['bash', 'git rm -rf x'],
  ['bash', 'git rm -f x'],
  ['powershell', 'rm -r C:\\x'],
  ['powershell', 'rm -Path C:\\x'],
  ['bash', 'cmd /c rmdir /s /q C:\\x'],
  ['bash', 'xcopy /e /i C:\\a C:\\b'],
  ['bash', 'git log --format=%h%n%s'],
  ['powershell', 'Get-Date -UFormat %Y%m%d'],
  ['powershell', '& node `\n  "C:\\x\\app.js" `\n  --flag'],
  ['powershell', "@'\nexport FOO=1\na && b\n'@ | Set-Content x.sh"],
  ['powershell', 'Get-ChildItem "C:\\x\\" | Select-String "a && b"'],
  ['powershell', 'cd \\'],
  ['bash', 'git grep -n foo'],
];

let fail = 0;
const check = (name, cond, extra) => { if (!cond) { fail++; console.log('FAIL', name, extra || ''); } };

for (const [tag, body] of MUST_BLOCK) {
  const p = G.findProblems(fence(tag, body));
  check('block: ' + body, p.length > 0);
}
for (const [tag, body] of MUST_PASS) {
  const p = G.findProblems(fence(tag, body));
  check('pass: ' + body, p.length === 0, JSON.stringify(p));
}

// Inline code and prose are never checked.
check('inline code ignored', G.findProblems('Run `rm -rf /c/x` never; use the block.').length === 0);
// CRLF text is still checked; an empty shell block does not swallow the next (python) block.
check('crlf checked', G.findProblems('x\r\n```bash\r\nrm -rf /c/x\r\n```\r\n').length === 1);
check('empty block closes', G.findProblems('```bash\n```\ntext\n```python\nos.system("rm -rf x && y")\n```\n').length === 0);
// Several blocks: the bad one is found among good ones.
check('mixed blocks', G.findProblems(fence('powershell', 'Get-Date') + fence('bash', 'rm -rf /c/x')).length === 1);

// End to end through the real hook process: block, stop_hook_active, transcript fallback, junk input.
const hook = path.join(__dirname, '..', 'shell-syntax-gate.js');
const run = (input) => execFileSync(process.execPath, [hook], { input: typeof input === 'string' ? input : JSON.stringify(input), timeout: 8000 }).toString();
const bad = fence('bash', 'rm -rf /c/work/tmp');
const out1 = run({ hook_event_name: 'Stop', last_assistant_message: bad });
check('e2e blocks', /"decision":"block"/.test(out1) && /SHELL-SYNTAX-GATE/.test(out1), out1);
check('e2e stop_hook_active never blocks twice', run({ stop_hook_active: true, last_assistant_message: bad }) === '');
check('e2e good reply passes', run({ last_assistant_message: fence('powershell', 'Remove-Item -Recurse -Force C:\\x') }) === '');
check('e2e junk input fails open', run('not json') === '');
const tmp = path.join(os.tmpdir(), 'ssg-' + process.pid + '.jsonl');
try {
fs.writeFileSync(tmp, [
  JSON.stringify({ type: 'user', message: { role: 'user', content: 'delete it' } }),
  JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: bad }] } }),
].join('\n') + '\n');
check('e2e transcript fallback blocks', /"decision":"block"/.test(run({ transcript_path: tmp })));
fs.writeFileSync(tmp, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'All done.' }] } }) + '\n');
check('e2e transcript clean passes', run({ transcript_path: tmp }) === '');
// A turn that ends with no text must not re-check an older turn's bad reply.
fs.writeFileSync(tmp, [
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: bad }] } }),
  JSON.stringify({ type: 'user', message: { content: 'ok next' } }),
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }),
  JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }] } }),
].join('\n') + '\n');
check('e2e older turn not re-checked', run({ transcript_path: tmp }) === '');
} finally {
  try { fs.unlinkSync(tmp); } catch (e) { /* already gone */ }
}
check('e2e missing transcript fails open', run({ transcript_path: 'C:\\work\\missing\\none.jsonl' }) === '');

const total = MUST_BLOCK.length + MUST_PASS.length + 12;   // the 12 checks after the two lists
console.log(fail ? fail + ' of ' + total + ' FAILED' : 'all ' + total + ' passed');
process.exit(fail ? 1 : 0);
