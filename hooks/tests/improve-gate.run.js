#!/usr/bin/env node
// improve-gate.run.js -- regression set for improve-gate.js, and a measure over real history.
//   node tests/improve-gate.run.js            fixtures only
//   node tests/improve-gate.run.js --corpus   also scans every transcript: fire rate plus a sample of matches
//     (prints up to 40 of your own prompt snippets; do not paste the output publicly)
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { isImprovementAsk, inspectLastTurn, userText } = require('../improve-gate.js');

// Invented prompts: the shapes the phrase list must match (MUST) and must not match (MUST_NOT).
const MUST = [
  'Can we make this more accurate?',
  'With the benchmark finished, are there other ways we could get the scores closer?',
  'How can we improve the review step?',
  'what else can we do to make it better',
  'anything else we should do here?',
  'What am I missing?',
  'did we miss anything',
  'Is there a better way? how could we make this more reliable',
  'How could this be better?',
  'what else could be done?',
  'Is there a better way?',
  'how can this be improved?',
  'any other ways?',
  'how do we make this more accurate',
  'can we make it better?',
  'How would you improve this?',
  'What could we do better?',
  'Is there anything we can do to make it better?',
  'Can we make the review step more accurate?',
  'Are there other ways to do this?',
  'How can we improve the close-out step?',
  'Finish up the test, then what else can we do to make it more accurate?',
  'how can we improve the system-reminder hook?',
  'Another Claude session found this, what else could we do?',
  'did I miss anything?',
];
const MUST_NOT = [
  'What else changed in the config file after the update?',
  'keep 3 runs',
  'Rename the output folder to results and make it the default.',
  'add the first two items after the tests finish',
  'How do we sort the table by name?',
  'improve the header on the homepage',
  'what else did you change',
  'is there any way to open this file?',
  'make it blue',
  'are you sure there is no other one?',
  '/think-beyond',
  'Anything else we need to do to close out the session?',
  'I sent the message What else is there to do',
  'make it look better',
  'fix the labels and make them accurate',
  'what do you think is better, Haiku or Sonnet?',
  'how do you know that is more accurate?',
  'Anything else we should do to close out the session?',
  'what did I miss?',
  'can you make it look better',
  'is there any way to export this as a PDF?',
  'Is there any way we can speed the build up?',
  'do it the other way, that looks better',
  'I like the other way better',
  'how do we know that is more accurate?',
  'how can you tell which one is better?',
  'how can it be better if it costs more?',
  'is there any way to tell which is more accurate?',
  'what else could it be?',
  'what else should I know?',
  'Anything else we should do before we close this out?',
  'Another Claude session sent a message: did we miss anything',
  '<agent-message from="x">did we miss anything</agent-message>',
];

let bad = 0;
function check(name, got, want) {
  if (got !== want) bad++;
  console.log((got === want ? 'ok   ' : 'FAIL ') + name.slice(0, 90) + ' -> ' + got);
}
for (const p of MUST) check(p, isImprovementAsk(p), true);
for (const p of MUST_NOT) check(p, isImprovementAsk(p), false);
check('a long paste is not an ask from the user', isImprovementAsk('x '.repeat(900) + 'how can we improve this'), false);
check('a background notice is not the user', isImprovementAsk('[SYSTEM NOTIFICATION - NOT USER INPUT] how can we improve this'), false);

// The Stop half, through the real script on made-up transcripts.
function runStop(lines, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'improve-gate-'));
  const t = path.join(dir, 't.jsonl');
  fs.writeFileSync(t, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'improve-gate.js')], { input: JSON.stringify(Object.assign({ hook_event_name: 'Stop', transcript_path: t }, extra || {})), encoding: 'utf8', timeout: 10000 });
  fs.rmSync(dir, { recursive: true, force: true });
  // a hang (timeout) or a crash to spawn matches neither true nor false, so the case fails
  if (r.error || r.status === null) return 'HOOK_ERROR';
  return r.stdout.indexOf('"decision":"block"') !== -1;
}
const ask = { message: { role: 'user', content: 'Can we make this more accurate?' } };
const say = { message: { role: 'assistant', content: [{ type: 'text', text: 'Here are five ideas.' }] } };
const skill = (name) => ({ message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Skill', input: { skill: name } }] } });
const toolResult = { message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } };
check('asked, skill skipped: blocks', runStop([ask, say]), true);
check('asked, skill ran: passes', runStop([ask, skill('think-beyond'), toolResult, say]), false);
check('asked, another skill ran: blocks', runStop([ask, skill('roast'), toolResult, say]), true);
check('already blocked once: never twice', runStop([ask, say], { stop_hook_active: true }), false);
check('skill ran in an EARLIER turn only: blocks', runStop([{ message: { role: 'user', content: 'what am I missing' } }, skill('think-beyond'), say, ask, say]), true);
check('ordinary question: passes', runStop([{ message: { role: 'user', content: 'keep 3 runs' } }, say]), false);
// The transcript shapes below (queued_command attachments, isMeta, "Stop hook feedback:", <task-notification>,
// <system-reminder>, <ide_opened_file>) and the --corpus filters are observed transcript formats, not documented
// APIs: they match text the Claude Code app inserts; it can change between versions.
const queued = (prompt, extra) => ({ attachment: Object.assign({ type: 'queued_command', commandMode: 'prompt', prompt }, extra || {}) });
const feedback = { isMeta: true, message: { role: 'user', content: 'Stop hook feedback:\nIMPROVE-GATE BLOCKED THIS RESPONSE.' } };
const notice = { message: { role: 'user', content: '<task-notification>\n<task-id>x</task-id>\n</task-notification>' } };
const reminderAsk = { message: { role: 'user', content: '<system-reminder>\nsome context\n</system-reminder>\nCan we make this more accurate?' } };
check('a real prompt typed mid-turn, skill skipped: blocks', runStop([{ message: { role: 'user', content: 'keep 3 runs' } }, say, queued('how can we improve this?'), say]), true);
check('asked, then a mid-turn never mind: passes', runStop([ask, say, queued('never mind, just commit'), say]), false);
check('a peer message quoting the words: passes', runStop([{ message: { role: 'user', content: 'keep 3 runs' } }, say, { isMeta: true, message: { role: 'user', content: 'Another Claude session sent a message: did we miss anything' } }, say]), false);
check('a queued peer message does not count as the user', runStop([{ message: { role: 'user', content: 'keep 3 runs' } }, say, queued('did we miss anything', { isMeta: true }), say]), false);
check('after a block the feedback line ends the walk: passes', runStop([ask, say, feedback, say]), false);
check('a machine-started turn never blocks on the turn before it', runStop([ask, say, notice, say]), false);
check('a reminder wrapped around the real ask: blocks', runStop([reminderAsk, say]), true);
const imageMeta = { isMeta: true, message: { role: 'user', content: '[Image: source: C:/x.png]' } };
check('a pasted image line does not hide the ask: blocks', runStop([ask, imageMeta, say]), true);
check('a bundled skill body does not hide the ask: blocks', runStop([ask, { isMeta: true, message: { role: 'user', content: '# Update Config Skill' } }, say]), true);
check('a human-origin mid-turn ask: blocks', runStop([{ message: { role: 'user', content: 'keep 3 runs' } }, say, queued('how can we improve this?', { origin: { kind: 'human' } }), say]), true);
check('a peer-origin mid-turn line is not the user', runStop([{ message: { role: 'user', content: 'keep 3 runs' } }, say, queued('how can we improve this?', { origin: { kind: 'peer' } }), say]), false);
check('an IDE wrapper around the real ask: blocks', runStop([{ message: { role: 'user', content: '<ide_opened_file>x.py</ide_opened_file>how can we improve this?' } }, say]), true);
const prompt = cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'improve-gate.js')], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: ask.message.content }), encoding: 'utf8', timeout: 10000 });
check('prompt half tells Claude to load the skill', !prompt.error && prompt.status !== null && prompt.stdout.indexOf('think-beyond') !== -1, true);
const unreadable = cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'improve-gate.js')], { input: 'not json', encoding: 'utf8', timeout: 10000 });
check('bad input fails open', !unreadable.error && unreadable.status === 0 && unreadable.stdout === '', true);

if (process.argv.includes('--corpus')) {
  const root = path.join(os.homedir(), '.claude', 'projects');
  let prompts = 0, hits = 0, withSkill = 0;
  const sample = [];
  for (const dir of fs.readdirSync(root)) {
    const d = path.join(root, dir);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith('.jsonl')) continue;
      let lines;
      try { lines = fs.readFileSync(path.join(d, f), 'utf8').split(/\r?\n/); } catch (e) { continue; }
      for (let i = 0; i < lines.length; i++) {
        let e;
        try { e = JSON.parse(lines[i]); } catch (err) { continue; }
        if (!e.message || e.message.role !== 'user' || e.isSidechain) continue;
        const txt = userText(e.message.content).trim();
        if (!txt || txt.startsWith('<') || txt.startsWith('Base directory') || txt.startsWith('This session is being continued') || txt.startsWith('Caveat:')) continue;
        prompts++;
        if (!isImprovementAsk(txt)) continue;
        hits++;
        const ran = lines.slice(i + 1, i + 40).some((l) => l.indexOf('"think-beyond"') !== -1);
        if (ran) withSkill++;
        sample.push(txt.replace(/\s+/g, ' ').slice(0, 110));
      }
    }
  }
  console.log('\nprompts ' + prompts + ' | matched ' + hits + ' (' + (100 * hits / Math.max(prompts, 1)).toFixed(2) + '%) | skill already ran soon after ' + withSkill);
  const step = Math.max(1, Math.floor(sample.length / 40));
  sample.filter((_, i) => i % step === 0).slice(0, 40).forEach((s) => console.log(' - ' + s.replace(/[^\x20-\x7e]/g, '?')));
}
console.log(bad ? 'FAILED ' + bad : 'ALL PASS');
process.exit(bad ? 1 : 0);
