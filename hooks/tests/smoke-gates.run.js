// Smoke tests for enumerate-gate, options-gate, forge-gate, diagnostic-gate and container-read-gate. Run: node tests/smoke-gates.run.js (exit 0 = all pass)
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = path.join(__dirname, '..');
const sid = () => 'smoke' + Date.now() + Math.random().toString(36).slice(2, 8);
// The gates keep per-session stamp files in the temp folder. Each hook here gets a private temp folder for this
// run (TEMP/TMP on Windows, TMPDIR elsewhere), removed on exit, so the run leaves nothing behind.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-gates-'));
const ENV = Object.assign({}, process.env, { TEMP: TMP, TMP: TMP, TMPDIR: TMP });
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* best effort */ } });
let bad = 0;
function run(hook, input, want, label) {
  const r = spawnSync(process.execPath, [path.join(H, hook)], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', timeout: 8000, env: ENV });
  let fired = false;
  try { fired = !!JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch (e) { fired = false; }
  const ok = fired === want && r.status === 0;
  if (!ok) bad++;
  console.log((ok ? 'PASS ' : 'FAIL ') + hook + ': ' + label + ' (fired=' + fired + ', exit=' + r.status + ')');
}
const ups = (p) => ({ hook_event_name: 'UserPromptSubmit', prompt: p, session_id: sid() });
run('enumerate-gate.js', ups('Are you sure there is no other one?'), true, 'exhaustiveness question fires');
run('enumerate-gate.js', ups('You made the same mistake again?'), true, 'repeat callout fires');
run('enumerate-gate.js', ups('Run the tests and commit.'), false, 'ordinary prompt silent');
run('enumerate-gate.js', ups('/loop 5m any other'), false, 'slash command silent');
run('enumerate-gate.js', 'not json', false, 'garbage fails open');
run('options-gate.js', { tool_name: 'AskUserQuestion', session_id: sid(), tool_input: {} }, true, 'AskUserQuestion fires');
run('options-gate.js', { tool_name: 'Bash', session_id: sid(), tool_input: {} }, false, 'other tool silent');
const s = sid();
run('options-gate.js', { tool_name: 'AskUserQuestion', session_id: s }, true, 'debounce first fires');
run('options-gate.js', { tool_name: 'AskUserQuestion', session_id: s }, false, 'debounce second silent');
run('options-gate.js', 'not json', false, 'garbage fails open');
run('forge-gate.js', { tool_name: 'Edit', session_id: sid(), tool_input: { file_path: 'C:/code/app/src/pay.ts' } }, true, 'code edit fires');
run('forge-gate.js', { tool_name: 'Edit', session_id: sid(), tool_input: { file_path: 'C:/home/me/.claude/skills/x/SKILL.md' } }, true, 'own skill .md fires');
run('forge-gate.js', { tool_name: 'Edit', session_id: sid(), tool_input: { file_path: 'C:/home/me/.claude/plugins/cache/x/skills/y/SKILL.md' } }, false, 'plugin cache skill .md silent');
run('forge-gate.js', { tool_name: 'Edit', session_id: sid(), tool_input: { file_path: 'C:/code/app/README.md' } }, false, 'doc edit silent');
run('forge-gate.js', { tool_name: 'Edit', session_id: sid(), tool_input: { file_path: 'C:/code/app/backups/old.js' } }, false, 'backup path silent');
run('forge-gate.js', 'not json', false, 'garbage fails open');
run('diagnostic-gate.js', ups('Why does the nightly build keep failing? Find the root cause.'), true, 'diagnosis prompt fires');
run('diagnostic-gate.js', ups('Add a footer to the landing page.'), false, 'build prompt silent');
run('diagnostic-gate.js', 'not json', false, 'garbage fails open');

// container-read-gate denies (permissionDecision), so it gets its own check.
function runDeny(input, want, label) {
  const r = spawnSync(process.execPath, [path.join(H, 'container-read-gate.js')], { input: JSON.stringify(input), encoding: 'utf8', timeout: 8000, env: ENV });
  let denied = false;
  try { denied = JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch (e) { denied = false; }
  const ok = denied === want && r.status === 0;
  if (!ok) bad++;
  console.log((ok ? 'PASS ' : 'FAIL ') + 'container-read-gate.js: ' + label + ' (denied=' + denied + ', exit=' + r.status + ')');
}
const partOnly = 'import zipfile\nz = zipfile.ZipFile("a.docx")\nprint(z.read("word/document.xml"))\n';
runDeny({ tool_name: 'Write', tool_input: { file_path: 'C:/code/x/read_doc.py', content: partOnly } }, true, 'one-part read with no enumeration is denied');
runDeny({ tool_name: 'Write', tool_input: { file_path: 'C:/code/x/read_doc.py', content: partOnly + 'print(z.namelist())\n' } }, false, 'same script that enumerates is allowed');
runDeny({ tool_name: 'Write', tool_input: { file_path: 'C:/code/x/notes.md', content: partOnly } }, false, 'prose that quotes the shape is allowed');
runDeny({ tool_name: 'Write', tool_input: { file_path: 'C:/code/x/app.py', content: 'print("hi")\n' } }, false, 'ordinary code is allowed');

console.log(bad ? 'FAILED ' + bad : 'ALL PASS');
process.exit(bad ? 1 : 0);
