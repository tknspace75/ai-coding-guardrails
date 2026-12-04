// Regression cases for mod-build-gate.js. Run: node tests/mod-build-gate.run.js
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const HOOK = path.join(__dirname, '..', 'mod-build-gate.js');
let pass = 0;
let fail = 0;

function run(input, label, expectFire) {
  const r = spawnSync(process.execPath, [HOOK], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', timeout: 10000 });
  // a hang is killed at the timeout and leaves status null, which fails the case below
  const fired = (r.stdout || '').includes('MOD-BUILD-GATE');
  const ok = fired === expectFire && r.status === 0;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  (fired=${fired}, exit=${r.status})`);
}

// Each firing case makes the hook write a debounce stamp to <per-user cache>/claude-mod-build-gate/<sid>.stamp
// (LOCALAPPDATA on Windows, XDG_CACHE_HOME or ~/.cache elsewhere: the same rule as stampPath in the hook).
// Every session ID used here is recorded, and those stamps are deleted at the end, even if a case throws.
const SIDS = [];
const sid = () => { const s = 'test-' + Date.now() + '-' + Math.random().toString(36).slice(2); SIDS.push(s); return s; };

try {
run({ tool_name: 'Skill', session_id: sid(), tool_input: { skill: 'plugin-authoring' } }, 'plugin-authoring fires', true);
// The namespaced skill id matches text the Claude Code app inserts; it can change between versions.
run({ tool_name: 'Skill', session_id: sid(), tool_input: { skill: 'anthropic-skills:plugin-authoring' } }, 'namespaced plugin-authoring fires', true);
run({ tool_name: 'Skill', session_id: sid(), tool_input: { skill: 'forge-change' } }, 'other skill stays silent', false);
run({ tool_name: 'Bash', session_id: sid(), tool_input: { command: 'plugin-authoring' } }, 'other tool stays silent', false);
run('{not json', 'bad JSON fails open, silent', false);
run({ tool_name: 'Write', session_id: sid(), tool_input: { file_path: 'C:/home/me/tools-src/mods/example-mod/hooks/register.mjs' } }, 'Write to mods fires', true);
run({ tool_name: 'Edit', session_id: sid(), tool_input: { file_path: String.raw`C:\home\me\.claude\mods\abc\x\hooks\register.tsx` } }, 'Edit in mods (backslashes) fires', true);
run({ tool_name: 'Write', session_id: sid(), tool_input: { file_path: 'C:/code/web-app/src/app/page.tsx' } }, 'Write elsewhere stays silent', false);
const same = sid();
run({ tool_name: 'Skill', session_id: same, tool_input: { skill: 'plugin-authoring' } }, 'debounce: first fires', true);
run({ tool_name: 'Skill', session_id: same, tool_input: { skill: 'plugin-authoring' } }, 'debounce: second within 10 min silent', false);
} finally {
  const STAMP_BASE = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || os.homedir())
    : (process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'));
  for (const s of SIDS) {
    try { fs.rmSync(path.join(STAMP_BASE, 'claude-mod-build-gate', s + '.stamp'), { force: true }); } catch (e) { /* ignore */ }
  }
}

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
