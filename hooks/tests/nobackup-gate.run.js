// Run: node tests/nobackup-gate.run.js   (exit 0 = all pass)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { decide } = require(process.env.NBG || '../nobackup-gate.js');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'nbgate-'));
let fails = 0;
try {
const keep = path.join(T, 'keep');
const drafts = path.join(T, 'drafts');
fs.mkdirSync(keep); fs.mkdirSync(path.join(drafts, 'sub'), { recursive: true });
fs.writeFileSync(path.join(keep, 'cover.png'), 'x');
fs.writeFileSync(path.join(drafts, 'build.bin'), 'x');
fs.writeFileSync(path.join(drafts, '.nobackup'), '');
// Git Bash path form (/c/...) needs a Windows drive-letter temp path, so those cases run on Windows only.
const WIN = process.platform === 'win32';
const gb = (p) => '/' + p[0].toLowerCase() + p.slice(2).replace(/\\/g, '/');   // git-bash form

const kind = (o) => !o ? 'none' : o.hookSpecificOutput.permissionDecision === 'ask' ? 'ask' : 'warn';
const cases = [
  ['mv a kept file INTO a skipped folder', { tool_name: 'Bash', tool_input: { command: `mv "${keep}/cover.png" "${drafts}/"` } }, 'ask'],
  ['copy between two skipped folders', { tool_name: 'Bash', tool_input: { command: `cp "${drafts}/build.bin" "${drafts}/sub/"` } }, 'none'],
  ['move a draft OUT of the skipped folder', { tool_name: 'Bash', tool_input: { command: `mv "${drafts}/build.bin" "${keep}/"` } }, 'none'],
  ['Write a new file inside a skipped folder', { tool_name: 'Write', tool_input: { file_path: path.join(drafts, 'notes.md') } }, 'warn'],
  ['Write a .nobackup into a folder with a kept artifact', { tool_name: 'Write', tool_input: { file_path: path.join(keep, '.nobackup') } }, 'ask'],
  ['shell redirect creates a marker', { tool_name: 'Bash', tool_input: { command: `: > "${keep}/.nobackup"` } }, 'ask'],
  ['touch creates a marker (git-bash path form)', { tool_name: 'Bash', tool_input: { command: `touch ${gb(keep)}/.nobackup` } }, 'ask', 'win32'],
  ['mark-skip.py marks folders', { tool_name: 'Bash', tool_input: { command: `python tools/mark-skip.py "${T}" --keep keep` } }, 'ask'],
  ['mark-skip.py --unmark is free', { tool_name: 'Bash', tool_input: { command: `python tools/mark-skip.py --unmark "${drafts}"` } }, 'none'],
  ['mark-skip.py --dry-run is free', { tool_name: 'Bash', tool_input: { command: `python tools/mark-skip.py "${T}" --keep keep --dry-run` } }, 'none'],
  ['listing a marker is free', { tool_name: 'Bash', tool_input: { command: `ls "${drafts}/.nobackup"` } }, 'none'],
  ['PowerShell Move-Item into a skipped folder', { tool_name: 'PowerShell', tool_input: { command: `Move-Item -Path "${keep}\\cover.png" -Destination "${drafts}"` } }, 'ask'],
  ['git-bash path form mv into a skipped folder', { tool_name: 'Bash', tool_input: { command: `cd /tmp && mv ${gb(keep)}/cover.png ${gb(drafts)}/sub/` } }, 'ask', 'win32'],
  ['Write a normal file in a backed-up folder', { tool_name: 'Write', tool_input: { file_path: path.join(keep, 'notes.md') } }, 'none'],
];
for (const [name, ev, want, only] of cases) {
  if (only === 'win32' && !WIN) { console.log(`SKIP  ${name}: needs Windows drive-letter paths`); continue; }
  const got = kind(decide(ev));
  const ok = got === want;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: want ${want}, got ${got}`);
}
const shown = decide(cases[4][1]).hookSpecificOutput.permissionDecisionReason;
console.log('marker prompt shows the folder contents:', /cover.png/.test(shown) ? 'PASS' : 'FAIL');
if (!/cover.png/.test(shown)) fails++;
// What it guards against: a JSON record line inside a heredoc is the input that makes a backtracking regex
// hang (a nested-quantifier pattern takes 0.5 s at 110 chars and grows exponentially per quoted field). It must
// finish fast. Kept short enough that a backtracking version fails here in seconds, not minutes (NBG=<file> tests another copy).
const heavy = `cat > rec.json <<'EOF'\n[{"aa":"0000000000","bbbbb":"lorem ipsum dolor sit amet consectetur","ccccc":"placeholder value text","dddddddddd":"zzzzzzzzzz"\nEOF`;
const t0 = Date.now();
decide({ tool_name: 'Bash', tool_input: { command: heavy }, cwd: T });
const ms = Date.now() - t0;
console.log(`quote-heavy command finishes fast (${ms} ms):`, ms < 1000 ? 'PASS' : 'FAIL');
if (ms >= 1000) fails++;
} finally {
  fs.rmSync(T, { recursive: true, force: true });
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
