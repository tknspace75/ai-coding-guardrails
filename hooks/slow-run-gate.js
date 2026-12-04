#!/usr/bin/env node
// slow-run-gate.js -- ADVISORY ONLY. Never blocks a tool or a reply. Three moments when the user's waiting time is about to be wasted:
//   UserPromptSubmit: the user asks why something takes so long.
//   PreToolUse Write|Edit|MultiEdit: new code adds a fixed wait of 5 seconds or more.
//   PreToolUse Bash|PowerShell: the same background job is launched a second time in a session; or one command runs several
//     scripts one after another that could run side by side.
//
// WHY THIS EXISTS:
// Setup and checks can quietly take most of a test run: seeding test data, fixed sleeps, rebuilding state an earlier
// run already built. Every repeat of the run pays that cost again. When the user asks why tests take so long,
// a duration alone does not help. Splitting the clock shows where the time goes; a common cure is to keep the
// setup between runs, or put it back in place, rather than build it from scratch each time.
//
// WHY ADVISORY: a long test that is worth running must never be blocked.
//
// SAFETY: fail OPEN (any error exits 0 silently), self-kill inside the settings timeout, no permissionDecision anywhere,
// state kept per session in a file in temp: the fixed-wait reminder fires once per file and the serial reminder at most
// once per 20 minutes; the repeat-job notice fires on every counted background relaunch from the second one on (a
// launch that gets the serial reminder instead is neither counted nor reported).

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const guard = setTimeout(() => process.exit(0), 3000);
process.stdout.on('error', () => process.exit(0));

let MT;
try { MT = require('./utilities/machine-text'); } catch (e) { if (require.main === module) process.exit(0); throw e; } // fail OPEN as a hook

const MAX_PROMPT = 1500; // a long paste quotes other people's words
const MIN_WAIT_SECONDS = 5;
const CODE_EXT = new Set(['.py', '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.ps1', '.sh', '.bash', '.bat', '.cmd']);
const SKIP_PATH = [/[\\/]\.git[\\/]/i, /[\\/]hooks[\\/]tests[\\/]/i, /slow-run-gate/i];

const SLOW = new RegExp([
  '\\b(taking|takes?|took)\\s+(\\w+\\s+){0,3}(so|too|really|very)\\s+(\\w+\\s+){0,1}(long|much\\s+time)\\b',
  '\\b(taking|takes?|took)\\s+(so\\s+)?forever\\b',
  '\\b(taking|takes?|took)\\s+(this|that)\\s+long\\b',
  '\\b(taking|takes?|took)\\s+(such\\s+)?a\\s+long\\s+time\\b',
  '\\bwhy\\b[^.?!]{0,70}\\bslow\\b',
  '\\bwhy\\b[^.?!]{0,70}\\b(so\\s+long(?!\\s+(as|winded)\\b)|too\\s+long|taking\\s+long|take\\s+long|takes\\s+long)\\b',
  '\\b(too|so|really|very)\\s+slow\\b',
  '\\b(a\\s+)?(really\\s+){1,3}long\\s+time\\b',
  '\\bwast(e|es|ed|ing)\\b[^.?!]{0,30}\\b(so\\s+much\\s+)?time\\b',
  '\\bhow\\s+long\\b[^.?!]{0,50}\\b(test|tests|run|runs|running|run\\s+for)\\b',
  '\\b(been\\s+)?running\\s+for\\s+(like\\s+)?\\d+[^.?!]{0,20}\\b(minutes?|hours?)\\b',
  '\\bmake\\s+(it|this|that|these|them|the\\s+\\w+)\\s+(\\w+\\s+){0,2}faster\\b',
  '\\bspeed\\s+(it|this|that|these|them|the\\s+\\w+\\s+)\\s*up\\b',
].join('|'), 'i');

const ON_SLOW = 'SLOW-RUN-GATE (automated, advisory): the user is asking about how long something takes. Do not answer with only a duration, ' +
  'and do not lead with running fewer tests. (1) Split the clock from real numbers: setup, the work itself, the checks or scoring. ' +
  '(2) For every part that is not the work, say how to cut it: keep the setup between runs or put it back in place rather than build it again, cache it, or wait for the ' +
  'thing itself instead of a fixed wait. Give the number before and the estimate after. ' +
  'Setup can be most of a run, and every repeat of the run pays that cost again.';

const ON_WAIT = (n) => 'SLOW-RUN-GATE (automated, advisory): this code adds a fixed wait of ' + n + ' seconds. If it can run many times, wait for the thing itself ' +
  'instead (check until it is ready, with a time limit). A fixed wait is either too long or too short. It is fine to keep it if nothing can be checked; say why in a comment. ' +
  'A fixed wait repeated on every step adds up fast and can make setup most of a test run.';

const ON_REPEAT = (name, n) => 'SLOW-RUN-GATE (automated, advisory): ' + name + ' is about to run in the background for time number ' + n + ' this session. The user\'s waiting is a cost. ' +
  'How long did the last run take, split into setup, the work and the checks or scoring? If the parts that are not the work are over half, can they be reused, reset, or waited on less? ' +
  'A long job that is worth running stays worth running: this is a question, not a stop.';

// Text the user did not type (helper reports, notices, hook feedback, the compaction summary, a parent session's brief)
// is the shared list in utilities/machine-text.js; every "<"-led prompt stays out too, as it always has here.
function isMachine(t) {
  return MT.isMachineText(t) || t.startsWith('<');
}

function isSlowAsk(text) {
  const t = MT.stripWrappers(text);
  if (!t || t.length > MAX_PROMPT || t.startsWith('/') || isMachine(t)) return false;
  return SLOW.test(t);
}

// Every fixed wait in the code, in seconds. Comments are not read specially: a commented wait is rare and a wrong match costs one line.
// A setTimeout that exits, kills or rejects is a time limit, which is what the warning recommends, so it does not count.
function allWaits(code) {
  const src = String(code || '');
  const out = [];
  const take = (re, scale) => { for (const m of src.matchAll(re)) out.push(parseFloat(m[1]) * scale); };
  take(/\b(?:time|asyncio)\.sleep\(\s*(\d+(?:\.\d+)?)\s*\)/g, 1);
  take(/(?:^|[^.\w])sleep\(\s*(\d{1,3}(?:\.\d+)?)\s*\)/gm, 1);
  take(/(?:^|[^.\w])sleep\(\s*(\d{4,})\s*\)/gm, 0.001);
  take(/\b(?:wait_for_timeout|waitForTimeout)\(\s*(\d+)\s*\)/g, 0.001);
  take(/\b(?:wait|delay|pause)\s*=\s*(\d{1,3})\b/g, 1);
  // The setTimeout scans are bounded to 300 characters after "setTimeout(": unbounded, a long minified line with many
  // setTimeout( calls goes quadratic, and the guard cannot interrupt a synchronous regex. A wait whose arguments run
  // past 300 characters is missed (advisory, so that is fine).
  take(/\bsetTimeout\((?![^\n]{0,300}\b(?:exit|kill|abort|reject|finish)\b)[^\n]{0,300}?,\s*(\d{4,})\s*\)/g, 0.001);
  take(/\bsetTimeout\((?![^\n]{0,300}\b(?:exit|kill|abort|reject|finish)\b)[^\n]{0,300}?,\s*(\d+)\s*\*\s*1000\s*\)/g, 1);
  take(/\bStart-Sleep\s+(?:-Seconds\s+|-s\s+)?(\d+)\b/gi, 1);
  take(/\bStart-Sleep\s+-(?:Milliseconds|ms|m)\s+(\d+)\b/gi, 0.001);
  take(/(?:^|[\s;&|])sleep\s+(\d+(?:\.\d+)?)s?\s*(?:$|[;&|\n])/gm, 1);
  take(/\bawait\s+delay\(\s*(\d{4,})\s*\)/g, 0.001);
  take(/\btimeout\s+\/t\s+(\d+)\b/gi, 1);
  return out;
}

function longestWait(code) {
  return allWaits(code).reduce((a, b) => Math.max(a, b), 0);
}

// The longest wait this change really adds: an unchanged wait in the text around an edit, or in a file being rewritten, is not new.
function addedWait(oldCode, newCode) {
  const left = allWaits(oldCode);
  let most = 0;
  for (const v of allWaits(newCode)) {
    const i = left.indexOf(v);
    if (i !== -1) left.splice(i, 1);
    else if (v > most) most = v;
  }
  return most;
}

const MAX_BEFORE_BYTES = 2 * 1024 * 1024; // a file bigger than this is not read on every Write (advisory: skip it)

function waitFromTool(t) {
  if (typeof t.content === 'string') {
    let before = '';
    try {
      if (fs.statSync(String(t.file_path)).size > MAX_BEFORE_BYTES) return 0;
      before = fs.readFileSync(String(t.file_path), 'utf8');
    } catch (e) { before = ''; }
    return addedWait(before, t.content);
  }
  if (typeof t.new_string === 'string') return addedWait(t.old_string, t.new_string);
  if (Array.isArray(t.edits)) return t.edits.reduce((a, e) => Math.max(a, addedWait(e && e.old_string, e && e.new_string)), 0);
  return 0;
}

const ON_SERIAL = (n) => 'SLOW-RUN-GATE (automated, advisory): this command runs ' + n + ' scripts or test files ONE AFTER ANOTHER. If they do not ' +
  'depend on each other, run them side by side instead (separate background commands, slowest first, or the project\'s parallel runner, ' +
  'e.g. pytest -n auto): the wait becomes the slowest one, not the sum. Keep it serial only when they share ' +
  'something (one port, one window, one database) and say so.';
const SERIAL_GAP_MS = 20 * 60 * 1000; // at most one reminder per 20 minutes per session

// How many scripts a command runs one after another: a shell for-loop over 2+ items whose body runs a script runner,
// or 3+ script runs chained in one line. 0 when neither.
function serialRuns(command) {
  const c = String(command || '');
  const loop = /\bfor\s+\w+\s+in\s+([^;\n]+?)\s*;\s*do\b([\s\S]*?)\bdone\b/i.exec(c);
  if (loop && /\b(?:python3?|py|node|pytest|npm|npx)\b/i.test(loop[2])) {
    const items = loop[1].trim().split(/\s+/).filter(Boolean);
    if (items.length >= 2) return items.length;
  }
  // a runner word at a command's start (never the "py" of "a.py": a file list is not a run)
  const runs = c.match(/(?:^|[\s;&|(])(?:python3?|py|node)(?:\.exe)?(?:\s+-\S+)*\s+[^\s;&|]+\.(?:py|js|mjs|cjs)\b/gi) || [];
  return runs.length >= 3 ? runs.length : 0;
}

// The script a command runs, as its plain file name, or '' when it names none.
function jobName(command) {
  const m = String(command || '').match(/([^\s"'\\/()]+\.(?:py|js|ts|mjs|cjs|ps1|sh|bash|bat|cmd))(?=["'\s;|&>)]|$)/i);
  return m ? m[1].toLowerCase() : '';
}

function statePath(session) {
  return path.join(os.tmpdir(), 'slow-run-gate-' + String(session || 'none').replace(/[^\w-]/g, '').slice(0, 80) + '.json');
}

function readState(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return { jobs: {}, waits: {} }; }
}

function say(event, text) {
  process.stdout.write(JSON.stringify({ suppressOutput: true, hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
}

function onTool(input) {
  const tool = input.tool_name;
  const ti = input.tool_input || {};
  const sp = statePath(input.session_id);
  const state = readState(sp);
  state.jobs = state.jobs || {};
  state.waits = state.waits || {};
  if (tool === 'Bash' || tool === 'PowerShell') {
    const serial = serialRuns(ti.command);
    if (serial && Date.now() - (state.serialAt || 0) > SERIAL_GAP_MS) {
      state.serialAt = Date.now();
      fs.writeFileSync(sp, JSON.stringify(state));
      say('PreToolUse', ON_SERIAL(serial));
      return;
    }
    const name = ti.run_in_background ? jobName(ti.command) : '';
    if (name) {
      state.jobs[name] = (state.jobs[name] || 0) + 1;
      fs.writeFileSync(sp, JSON.stringify(state));
      if (state.jobs[name] >= 2) say('PreToolUse', ON_REPEAT(name, state.jobs[name]));
    }
    // A command can also add a wait, but only code that will be kept matters here, so commands are not read for waits.
    return;
  }
  const fp = String(ti.file_path || '');
  if (!fp || !CODE_EXT.has(path.extname(fp).toLowerCase()) || SKIP_PATH.some((re) => re.test(fp))) return;
  const wait = waitFromTool(ti);
  const key = fp.replace(/\\/g, '/').toLowerCase();
  if (wait >= MIN_WAIT_SECONDS && !state.waits[key]) {
    state.waits[key] = 1;
    fs.writeFileSync(sp, JSON.stringify(state));
    say('PreToolUse', ON_WAIT(wait));
  }
}

function onPrompt(input) {
  if (isSlowAsk(input.prompt)) say('UserPromptSubmit', ON_SLOW);
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    try {
      const input = JSON.parse(raw || '{}');
      if (input.hook_event_name === 'UserPromptSubmit' || typeof input.prompt === 'string') onPrompt(input);
      else onTool(input);
    } catch (e) { /* fail OPEN, always */ }
    clearTimeout(guard);  // cleared only after processing; the file read above is size-capped to keep that work short
    process.exit(0);
  });
} else {
  clearTimeout(guard);
  module.exports = { isSlowAsk, longestWait, addedWait, jobName, serialRuns };
}
