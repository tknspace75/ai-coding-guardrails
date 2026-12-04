#!/usr/bin/env node
// slow-run-gate.run.js -- regression set for slow-run-gate.js.
//   node tests/slow-run-gate.run.js            fixtures, plus the real hook process on each event
//   node tests/slow-run-gate.run.js --corpus   also every message you typed in your own transcripts (~/.claude/projects): fire rate
//                                              and a sample. WARNING: it prints excerpts of your own messages to the console.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { isSlowAsk, longestWait, addedWait, jobName, serialRuns } = require('../slow-run-gate.js');

const HOOK = path.join(__dirname, '..', 'slow-run-gate.js');
let bad = 0;
function t(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' -> ' + JSON.stringify(got)));
  if (!ok) bad += 1;
}

const MUST = [
  'Quick status check: why is the build taking so long?', // phrasings the gate must catch
  'The export stayed stuck for a really really long time', // two "really" in a row
  'The sample batch ends up running for like 40 minutes.', // the filler word "like" before a number of minutes
  'The data import has been running for 30 minutes.',
  'the nightly suite takes a very long time',
  'This loop is really slow.',
  'Each pass of the suite takes so long, what gives?',
  'why is this so slow',
  'this is taking too long',
  'how long will this test run for',
  'can we make it faster',
  'Rebuilding the setup on every run seems to waste time.',
  'why is it taking this long',
  'why is this taking a long time',
  'why does this take this long',
  'why is this slow',
];
const MUST_NOT = [
  'Go as recommended',
  'yes add items 1 and 2 after the test finishes',
  'keep 3 runs',
  'How long is the plan?',
  'what is the long term plan',
  'as long as it works',
  'why not, so long as it works',
  'Why is the README intro so long winded?', // "why ... so long" followed by "winded" must stay quiet
  'Is this paragraph too long?',
  'Why is the changelog entry so wordy?',
  'It\'s been a long day',
  'the document takes a long list of fields',
  'run the test',
  '/loop 5m check it',
  '<task-notification>taking so long</task-notification>',
  'Another Claude session sent a message: why is this taking so long',
];
for (const m of MUST) t('fires: ' + m.slice(0, 60), isSlowAsk(m), true);
for (const m of MUST_NOT) t('quiet: ' + m.slice(0, 60), isSlowAsk(m), false);

t('python wait', longestWait('time.sleep(18)\ntime.sleep(2)'), 18);
t('python short', longestWait('time.sleep(0.5)'), 0.5);
t('js wait', longestWait('setTimeout(() => go(), 15000)'), 15);
t('js short wait reads as short', longestWait('setTimeout(() => go(), 3000);'), 3);
t('powershell wait', longestWait('Start-Sleep -Seconds 12'), 12);
t('powershell ms', longestWait('Start-Sleep -Milliseconds 500'), 0.5);
t('shell wait', longestWait('foo\nsleep 30\nbar'), 30);
t('no wait', longestWait('print("sleep 30 winks")'), 0);
t('asyncio wait', longestWait('await asyncio.sleep(15)'), 15);
t('bare python sleep', longestWait('from time import sleep\nsleep(15)'), 15);
t('browser wait', longestWait('page.wait_for_timeout(15000)'), 15);
t('wait as a default', longestWait('def f(url, wait=18):'), 18);
t('js wait with a block', longestWait('setTimeout(() => { go(); }, 15000)'), 15);
t('js wait as a sum', longestWait('setTimeout(f, 15 * 1000)'), 15);
t('shell seconds', longestWait('sleep 30s\n'), 30);
t('powershell ms short form', longestWait('Start-Sleep -ms 6000'), 6);
t('windows timeout', longestWait('timeout /t 30'), 30);
t('a watchdog is a time limit, not a wait', longestWait('setTimeout(() => finish("x"), 5000)'), 0);
t('a guard is a time limit, not a wait', longestWait('const g = setTimeout(() => process.exit(0), 9000);'), 0);
t('js does not reach across lines', longestWait('setTimeout(f, 100)\nfoo(x, 20000)'), 0);
t('unchanged wait is not new', addedWait('time.sleep(18)\nx=1', 'time.sleep(18)\nx=2'), 0);
t('a second copy is new', addedWait('time.sleep(18)', 'time.sleep(18)\ntime.sleep(18)'), 18);
t('a changed wait is new', addedWait('time.sleep(30)', 'time.sleep(10)'), 10);

t('job from a full path', jobName('py -3.12 "C:\\x y\\run_suite.py" --runs 3'), 'run_suite.py');
t('job from a bare name', jobName('node tests/a.run.js'), 'a.run.js');
t('no job', jobName('git status'), '');
t('job before a semicolon', jobName('py job.py; echo done'), 'job.py');
t('job before a pipe', jobName('py job.py|tee log'), 'job.py');
t('job in brackets', jobName('(py job.py)'), 'job.py');

function run(input) {
  const r = cp.spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), encoding: 'utf8', timeout: 8000 });
  return { code: r.status, out: r.stdout };
}
const session = 'testrun' + process.pid;
const said = (o) => { try { return JSON.parse(o.out).hookSpecificOutput.additionalContext; } catch (e) { return ''; } };
const sp = path.join(os.tmpdir(), 'slow-run-gate-' + session + '.json');
try { fs.unlinkSync(sp); } catch (e) { /* none yet */ }
// The state file is removed on every exit, including a throw part way through the real-process checks.
process.on('exit', () => { try { fs.unlinkSync(sp); } catch (e) { /* gone */ } });

t('real process: slow question warns', /Split the clock/.test(said(run({ hook_event_name: 'UserPromptSubmit', prompt: 'why is the build so slow today?', session_id: session }))), true);
t('real process: normal message silent', run({ hook_event_name: 'UserPromptSubmit', prompt: 'go', session_id: session }).out, '');

const bg = (cmd) => ({ hook_event_name: 'PreToolUse', tool_name: 'PowerShell', session_id: session, tool_input: { command: cmd, run_in_background: true } });
t('real process: first launch silent', run(bg('py -3.12 C:\\t\\job_a.py')).out, '');
t('real process: second launch warns', /time number 2/.test(said(run(bg('py -3.12 C:\\t\\job_a.py --again')))), true);
t('real process: another job silent', run(bg('py -3.12 C:\\t\\job_b.py')).out, '');
t('real process: foreground job silent', run({ hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: session, tool_input: { command: 'py job_a.py' } }).out, '');

const write = (fp, code) => ({ hook_event_name: 'PreToolUse', tool_name: 'Write', session_id: session, tool_input: { file_path: fp, content: code } });
t('real process: long wait warns', /fixed wait of 18/.test(said(run(write('C:\\t\\a.py', 'time.sleep(18)')))), true);
t('real process: same file warns once', run(write('C:\\t\\a.py', 'time.sleep(20)')).out, '');
t('real process: short wait silent', run(write('C:\\t\\b.py', 'time.sleep(2)')).out, '');
t('real process: not code silent', run(write('C:\\t\\notes.md', 'time.sleep(18)')).out, '');
t('real process: edit is read too', /fixed wait of 9/.test(said(run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', session_id: session, tool_input: { file_path: 'C:\\t\\c.py', old_string: 'x', new_string: 'time.sleep(9)' } }))), true);
t('real process: unchanged wait in an edit is silent', run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', session_id: session, tool_input: { file_path: 'C:\\t\\e.py', old_string: 'time.sleep(18)\nx=1', new_string: 'time.sleep(18)\nx=2' } }).out, '');
t('real process: multi-edit is read too', /fixed wait of 7/.test(said(run({ hook_event_name: 'PreToolUse', tool_name: 'MultiEdit', session_id: session, tool_input: { file_path: 'C:\\t\\f.py', edits: [{ old_string: 'a', new_string: 'time.sleep(7)' }] } }))), true);
t('real process: same file by another spelling warns once', run(write('c:/t/a.py', 'time.sleep(40)')).out, '');

// Serial runs: several independent test files run one after another instead of side by side.
t('serial: a loop over three test files', serialRuns('for t in a b c; do python tests/$t.py; done'), 3);
t('serial: a loop after cd, with output redirected', serialRuns('cd repo && for s in x y z; do python checks/$s.py > "logs/$s.log" 2>&1; done; exit $rc'), 3);
t('serial: three chained scripts', serialRuns('python a.py && python b.py; python c.py'), 3);
t('serial: one script is not serial', serialRuns('python tests/test_a.py > out.txt 2>&1; rc=$?; tail -1 out.txt; exit $rc'), 0);
t('serial: a loop over files with no runner', serialRuns('for f in a b c; do echo $f; done'), 0);
t('serial: two chained scripts are fine', serialRuns('python a.py; python b.py'), 0);
t('serial: a list of file names is not a run', serialRuns('python -m py_compile a.py b.py c.py && grep -n x d.py e.py && python tests/run_all.py x y'), 0);
t('real process: serial loop warns', /ONE AFTER ANOTHER/.test(said(run({ hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: session, tool_input: { command: 'for t in a b; do python tests/$t.py; done' } }))), true);
t('real process: serial warns once per 20 min', run({ hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: session, tool_input: { command: 'for t in a b; do python tests/$t.py; done' } }).out, '');

// Fail open, and never a block.
t('real process: garbage input is silent and exit 0', (() => { const r = cp.spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8', timeout: 8000 }); return [r.status, r.stdout]; })(), [0, '']);
const everything = [run(bg('py job_a.py')), run(write('C:\\t\\d.py', 'time.sleep(30)')), run({ hook_event_name: 'UserPromptSubmit', prompt: 'why so slow', session_id: session })];
t('never blocks: no deny or block anywhere', everything.some((o) => /permissionDecision|"decision"/.test(o.out)), false);

if (process.argv.includes('--corpus')) {
  const root = path.join(os.homedir(), '.claude', 'projects');
  let total = 0;
  const hits = [];
  for (const dir of fs.readdirSync(root)) {
    const d = path.join(root, dir);
    let files = [];
    try { files = fs.readdirSync(d).filter((f) => f.endsWith('.jsonl')); } catch (e) { continue; }
    for (const f of files) {
      let raw = '';
      try { raw = fs.readFileSync(path.join(d, f), 'utf8'); } catch (e) { continue; }
      for (const line of raw.split('\n')) {
        if (!line.includes('"type":"user"')) continue;
        let e;
        try { e = JSON.parse(line); } catch (err) { continue; }
        // Matches text the Claude Code app inserts; it can change between versions.
        if (e.isMeta || e.isSidechain || e.isCompactSummary) continue;
        const c = e.message && e.message.content;
        const text = typeof c === 'string' ? c : Array.isArray(c) && !c.some((b) => b && b.type === 'tool_result') ? c.filter((b) => b && b.type === 'text').map((b) => b.text).join(' ') : '';
        const w = String(text).trim();
        // Skips a loaded skill, the compaction summary, a skill re-invocation note and a caveat line by their openings.
        // Matches text the Claude Code app inserts; it can change between versions.
        if (!w || w.startsWith('Base directory') || w.startsWith('This session is being continued') || w.startsWith('(Re-invocation') || w.startsWith('Caveat:')) continue;
        total += 1;
        if (isSlowAsk(w)) hits.push(w.replace(/\s+/g, ' ').slice(0, 130));
      }
    }
  }
  const step = Math.max(1, Math.floor(hits.length / 28));
  console.log('\nCORPUS: ' + total + ' messages, ' + hits.length + ' matched (' + (100 * hits.length / Math.max(total, 1)).toFixed(2) + '%)');
  hits.filter((_, i) => i % step === 0).slice(0, 28).forEach((h) => console.log('  - ' + h));
}
console.log(bad ? 'FAILED ' + bad : 'ALL PASS');
process.exit(bad ? 1 : 0);
