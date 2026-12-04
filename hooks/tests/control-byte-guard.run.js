// Run: node tests/control-byte-guard.run.js   (from hooks/; exit 0 = all pass)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
// The hook reads CONTROL_BYTE_ROOTS at load and walks those folders after shell calls; clear it so the
// cases see only this suite's temp files, never the runner's own notes folders.
delete process.env.CONTROL_BYTE_ROOTS;
const { decide, pathsIn } = require('../control-byte-guard.js');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'cbguard-'));
const BS = String.fromCharCode(92);
const w = (name, buf) => { const p = path.join(T, name); fs.writeFileSync(p, buf); return p; };
const old = (p) => { const t = new Date(Date.now() - 3600 * 1000); fs.utimesSync(p, t, t); return p; };

const bad = w('note.md', Buffer.from('- path `C:' + BS + 'work' + '\x08udgets' + BS + 'X.md`\nok\n', 'utf8'));
const clean = w('clean.md', Buffer.from('C:' + BS + 'work' + BS + 'budgets' + BS + 'X.md\n', 'utf8'));
const vtab = w('pa.md', Buffer.from('line1\nline2 C:' + BS + 'work' + BS + 'notes-app\x0bault-src\n', 'utf8'));
const stale = old(w('stale.md', Buffer.from('old \x07rchive-tmp\n', 'utf8')));
const esc = w('log.txt', Buffer.from('\x1b[31mred\x1b[0m tab\there\r\n', 'utf8'));
const utf16 = w('ps.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hello world', 'utf16le')]));
const utf16nobom = w('ps2.txt', Buffer.from('hello world again', 'utf16le'));
const secret = w('config.json', Buffer.from('{"a": "x\x08y"}', 'utf8'));
const target = w('target.md', Buffer.from('made by script \x07rchive-tmp\n', 'utf8'));
const script = w('fixer.py', 'open(r"' + target.replace(/\\/g, '\\\\') + '", "w").write("x")\n');
const binary = w('img.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x08, 0x00]));
const settings = w('settings.json', Buffer.from('{"env": {"K": "abc\x08defghijklmnop12345"}}', 'utf8'));
const keyNote = w('keynote.md', Buffer.from('token ' + 'sk-' + 'ant-' + 'abcdef1234567890XYZ near\x08udgets', 'utf8'));
const pdfText = w('pdf.txt', Buffer.from('page one text\n\fChapter 2 text\n\f\npage three\n', 'utf8'));
const ffPath = w('ff.md', Buffer.from('path C:' + '\x0coo' + BS + 'bar\n', 'utf8'));
fs.mkdirSync(path.join(T, 'proj'));
const pf = path.join(T, 'proj', 'pf.md');
fs.writeFileSync(pf, 'joined path made \x08udgets\n');
const joinScript = w('joiner.py', 'import os\nROOT = r"' + path.join(T, 'proj') + '"\nopen(os.path.join(ROOT, "pf.md"), "w")\n');
fs.mkdirSync(path.join(T, '.claude', 'worktrees', 'feat'), { recursive: true });
const wt = path.join(T, '.claude', 'worktrees', 'feat', 'notes.md');
fs.writeFileSync(wt, 'x \x08udgets\n');
fs.mkdirSync(path.join(T, '.codex'));
fs.writeFileSync(path.join(T, '.codex', 'dot.md'), 'y \x08udgets\n');
const dotScript = w('dotter.py', 'import os\nROOT = r"' + path.join(T, '.codex') + '"\nopen(os.path.join(ROOT, "dot.md"))\n');

const kind = (o) => (o ? 'flag' : 'none');
const cases = [
  ['Write of a note with 0x08', { tool_name: 'Write', tool_input: { file_path: bad } }, 'flag', /line 1, byte column 16: BACKSPACE \(\\b\) -- probably meant backslash \+ "b"/],
  ['Edit of a clean note', { tool_name: 'Edit', tool_input: { file_path: clean } }, 'none'],
  ['Bash names a fresh file with 0x0B', { tool_name: 'Bash', tool_input: { command: `python x.py > "${vtab}"` } }, 'flag', /line 2, byte column 24: VTAB/],
  // Git Bash /c/... form: built from a drive-letter temp path, so it runs on Windows only (SKIP elsewhere).
  ...(process.platform === 'win32'
    ? [['git-bash path form', { tool_name: 'Bash', tool_input: { command: 'cat /' + vtab[0].toLowerCase() + vtab.slice(2).replace(/\\/g, '/') } }, 'flag']]
    : []),
  ['Bash names an OLD file (only read)', { tool_name: 'Bash', tool_input: { command: `cat "${stale}"` } }, 'none'],
  ['Write tool on old file with a bad byte still flags', { tool_name: 'Write', tool_input: { file_path: stale } }, 'flag'],
  ['ESC, tab, CRLF are fine', { tool_name: 'Write', tool_input: { file_path: esc } }, 'none'],
  ['UTF-16 with BOM skipped', { tool_name: 'Write', tool_input: { file_path: utf16 } }, 'none'],
  ['UTF-16 without BOM skipped', { tool_name: 'PowerShell', tool_input: { command: `"x" > "${utf16nobom}"` } }, 'none'],
  ['credential-like file flags', { tool_name: 'Write', tool_input: { file_path: secret } }, 'flag'],
  ['script run by path: file named inside it', { tool_name: 'Bash', tool_input: { command: `python "${script}"`, }, cwd: os.tmpdir() }, 'flag', /target\.md/],
  ['binary extension ignored', { tool_name: 'Write', tool_input: { file_path: binary } }, 'none'],
  ['missing file is silent', { tool_name: 'Edit', tool_input: { file_path: path.join(T, 'nope.md') } }, 'none'],
  ['other tool ignored', { tool_name: 'Read', tool_input: { file_path: bad } }, 'none'],
  ['settings.json flags', { tool_name: 'Edit', tool_input: { file_path: settings } }, 'flag'],
  ['note with a key flags', { tool_name: 'Write', tool_input: { file_path: keyNote } }, 'flag'],
  ['script folder constant with a dotted name', { tool_name: 'Bash', tool_input: { command: `python "${dotScript}"` } }, 'flag', /dot\.md/],
  ['PDF page-break form feeds are fine', { tool_name: 'Write', tool_input: { file_path: pdfText } }, 'none'],
  ['form feed inside a path flags', { tool_name: 'Write', tool_input: { file_path: ffPath } }, 'flag', /FORMFEED/],
  ['script builds path from a folder constant', { tool_name: 'Bash', tool_input: { command: `python "${joinScript}"` } }, 'flag', /pf\.md/],
  ['Write inside a worktree still checked', { tool_name: 'Write', tool_input: { file_path: wt } }, 'flag'],
];
let fails = 0;
const pathCases = [
  ['spaced path stops at its own extension', 'python C:' + BS + 'work' + BS + 'y z' + BS + 'run.py --out=out.json', 'C:' + BS + 'work' + BS + 'y z' + BS + 'run.py'],
  ['dotted file name kept whole', 'cat "C:/work/site/a.b.md"', 'C:/work/site/a.b.md'],
  ['folder then && does not merge', 'cd C:' + BS + 'work' + BS + 'My Docs' + BS + 'Archive && cat C:/work/k/x.md', 'C:/work/k/x.md'],
  ['unquoted folder then file splits', 'cp -r C:/work/a/dir C:/work/b/note.md', 'C:/work/b/note.md'],
  ['home-relative script path', 'python ~/.claude/skills/x/fix.py', '~/.claude/skills/x/fix.py'],
  ['--flag=C: path splits', 'python C:/work/t/gen.py --root=C:/work/data/in --out=C:/work/notes/x.md', 'C:/work/notes/x.md'],
];
if (process.platform !== 'win32') console.log('SKIP  git-bash path form: needs a Windows drive-letter temp path');
try {
for (const [name, cmd, want] of pathCases) {
  const got = pathsIn(cmd);
  const ok = got.includes(want) && !got.some((g) => /&&|--out|dir C:|--root/.test(g));
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(got)}`);
}
for (const [name, ev, want, re] of cases) {
  const out = decide(ev);
  let ok = kind(out) === want;
  if (ok && re && !re.test(out.reason)) ok = false;
  // the report must never carry file text (keys can sit next to a hit)
  if (ok && out && /udgets|defghijk|sk-ant|rchive-tmp|ault-src|oo\\bar|"x/.test(out.reason.replace(/"\\budgets" became BACKSPACE \+ "udgets"/, ''))) ok = false;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: want ${want}, got ${kind(out)}${!ok && out ? '\n' + out.reason : ''}`);
}
} finally {
  fs.rmSync(T, { recursive: true, force: true });  // removed even if a case throws
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
