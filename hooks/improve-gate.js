#!/usr/bin/env node
// improve-gate.js -- two events, one phrase list. When the user asks how something could be better
// or what else could be done:
//   UserPromptSubmit: tells the agent to load the think-beyond skill before answering.
//   Stop: BLOCKS once if the turn ends without that skill having run.
//
// WHY THIS EXISTS:
// Asked "how could this be improved?", an agent tends to answer from the one analysis it has just
// run and miss whole classes of fix. Advisory layers do not reliably catch this: standing rules and
// the skill's own triggers do not reliably fire at the moment of answering. A risk that advisory
// layers miss goes one layer up, which is why the Stop half blocks. It is deliberately narrow: it
// fires only on these questions and only when the skill was skipped.
//
// SAFETY INVARIANTS (same as memory-gate.js): stop_hook_active => never block twice; any error or
// unreadable transcript => exit 0 silently (fail OPEN; a missing utilities/machine-text.js also
// prints a one-line stderr warning); a self-kill timer inside the settings.json timeout
// covers the stdin wait only. The transcript read and regex work after it are synchronous, so no timer
// could interrupt them; a hang there is left to the settings.json timeout.

'use strict';

const fs = require('fs');

const guard = setTimeout(() => process.exit(0), 4000);
process.stdout.on('error', () => process.exit(0));

let MT;
try { MT = require('./utilities/machine-text'); } catch (e) {
  if (require.main === module) { // fail OPEN as a hook, but say so: a gate that does nothing must not look idle
    try { process.stderr.write('improve-gate.js is OFF: utilities/machine-text.js could not load.\n'); } catch (e2) { /* nothing left */ }
    process.exit(0);
  }
  throw e;
}

// Kept to questions asking for ideas. Measured on a labelled prompt set: see tests/improve-gate.run.js.
// A phrase list reads word shapes, so it will sometimes fire wrongly and sometimes miss. Build orders
// ("can you make it look better") and evidence questions ("how do we know that is more accurate") stay
// out on purpose. A wrong match costs one short extra line, because the block message gives a way out.
const IMPROVE = new RegExp([
  '\\b(can|could|should|would)\\s+we\\s+make\\s+(the\\s+)?(\\w+\\s+){0,3}(better|more accurate|accurate|more reliable|more robust)\\b',
  '\\bmake\\s+(this|it|that|these|them)\\s+(\\w+\\s+){0,2}(better|more accurate|more reliable)\\b[^.?!]{0,10}\\?',
  '\\b(are\\s+there\\s+(any\\s+)?other|is\\s+there\\s+(another|a\\s+better))\\s+ways?\\b',
  '\\bany\\s+(other\\s+)?ways?\\b(?!\\s+to\\s+(tell|know|see|check|open|find))[^.?!]{0,60}\\b(better|improv|accura|more reliable|stronger)',
  '\\bany\\s+other\\s+ways?\\b',
  '\\bis\\s+there\\s+anything\\s+(else\\s+)?(we|i|you)\\s+(can|could|should)\\b[^.?!]{0,40}\\b(better|improve|accurate|reliable)\\b',
  '\\bhow\\s+(can|could|should|would)\\s+(we|i|you)\\s+(?!know\\b|tell\\b|say\\b)[^.?!]{0,40}\\b(improve|better|more accurate|more reliable)\\b',
  '\\bhow\\s+do\\s+(we|i)\\s+(?!know\\b|tell\\b|say\\b)[^.?!]{0,40}\\b(improve|better|more accurate|more reliable)\\b',
  '\\bhow\\s+(can|could|might|should)\\s+(this|it|that|these)\\b[^.?!]{0,30}\\b(better|improved)\\b(?!\\s+if\\b)',
  '\\bwhat\\s+(could|can|should)\\s+(we|i|you)\\s+do\\s+better\\b',
  '\\bwhat\\s+else\\s+(can|could|should|might)\\s+(we|i|you)\\s+(do|add|try|improve|change)\\b',
  '\\bwhat\\s+else\\s+(can|could|should)\\s+be\\s+done\\b',
  '\\banything\\s+else\\s+(that\\s+)?(we|i|you)\\s+(can|could|should|might)\\s+(do|add|try|improve)\\b(?![^.?!]*\\b(close|wrap|finish|end)\\b)',
  '\\bwhat\\s+(else\\s+)?(am\\s+i|are\\s+we)\\s+missing\\b',
  '\\bwhat\\s+else\\s+did\\s+(i|we|you)\\s+miss\\b',
  '\\bdid\\s+(i|we|you)\\s+miss\\s+anything\\b',
].join('|'), 'i');

const MAX_PROMPT = 1500; // a long paste quotes other people's words; these questions are short

const withoutWrappers = MT.stripWrappers;

// Machine-written messages are never the user asking, even when they quote the same kind of words (the shared list in
// utilities/machine-text.js). Every "<"-led message stays out too, as it always has here.
function isMachine(t) {
  return MT.isMachineText(t) || t.startsWith('<');
}

function isImprovementAsk(text) {
  const t = withoutWrappers(text);
  if (!t || t.length > MAX_PROMPT || t.startsWith('/') || isMachine(t)) return false;
  return IMPROVE.test(t);
}

const HOW = 'Load the think-beyond skill with the Skill tool BEFORE answering, and do its improvement sweep: ' +
  'every stage of the job against every kind of fix (skill, hook or blocking control, script, tool or API, ' +
  'model or setting, instructions, human step, measurement, removing a step), plus the tool map, ' +
  'and show the check in the answer. It surfaces ideas; it does not build them.';

const ADVISE = 'IMPROVE-GATE (automated UserPromptSubmit hook): the user is asking how something could be better or ' +
  'what else could be done. ' + HOW + ' Answering from the analysis you just ran is the failure this exists to stop. ' +
  'If you skip it, the Stop hook will block your answer once.';

const BLOCK = 'IMPROVE-GATE BLOCKED THIS RESPONSE. The user asked how something could be better or what else could be ' +
  'done, and this turn ended without the think-beyond skill having run. ' + HOW + ' Then answer again in full. ' +
  'The one exception: if their message orders one specific change or asks a factual question and does not ask for ideas, ' +
  'finish that and add only this line: "improve-gate misfired on this message."';

function userText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  if (content.some((b) => b && typeof b === 'object' && b.type === 'tool_result')) return '';
  return content
    .filter((b) => b && typeof b === 'object' && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join(' ');
}

const TAIL_BYTES = 512 * 1024;
function readTail(p) {
  const size = fs.statSync(p).size;
  if (size <= TAIL_BYTES) return fs.readFileSync(p, 'utf8');
  const buf = Buffer.alloc(TAIL_BYTES);
  const fd = fs.openSync(p, 'r');
  try { fs.readSync(fd, buf, 0, TAIL_BYTES, size - TAIL_BYTES); } finally { fs.closeSync(fd); }
  const text = buf.toString('utf8');
  return text.slice(text.indexOf('\n') + 1);
}

// Walks back to the most recent real user message, noting any think-beyond load after it.
// A prompt typed mid-turn has no message of its own: it is a queued_command attachment. Real ones carry
// origin.kind "human" where recorded; older ones are commandMode "prompt" with no isMeta.
// These field names match text the Claude Code app inserts; it can change between versions.
// A later real prompt replaces the ask, so a mid-turn prompt taking the ask back cancels it (a mid-turn addition
// also hides it: accepted, it fails toward no block). isMeta user lines are not the user and do not
// end the walk. A turn started by a machine ends the walk with no verdict, so a block never lands on
// the wrong turn; machine text that lands mid-turn, after a tool result (a background-task notice),
// is skipped instead (the walk is utilities/machine-text.js lastTurnPrompt, shared with memory-gate.js).
function inspectLastTurn(raw) {
  let ran = false;
  const userMsg = MT.lastTurnPrompt(raw.split(/\r?\n/), (content) => {
    for (const b of content) {
      if (b && typeof b === 'object' && b.type === 'tool_use' && b.name === 'Skill' && b.input && /(^|:)think-beyond$/.test(String(b.input.skill || ''))) ran = true;
    }
  }, (a) => {
    if (a.type !== 'queued_command') return '';
    const kind = a.origin && a.origin.kind;
    const typed = withoutWrappers(typeof a.prompt === 'string' ? a.prompt : userText(a.prompt));
    return a.commandMode === 'prompt' && !a.isMeta && (!kind || kind === 'human') && typed && !isMachine(typed) ? typed : '';
  });
  return userMsg ? { userMsg, ran } : null;
}

function onStop(input) {
  if (input.stop_hook_active) return;
  const p = input.transcript_path || input.transcriptPath;
  if (!p || !fs.existsSync(p)) return;
  const turn = inspectLastTurn(readTail(p));
  if (!turn || !isImprovementAsk(turn.userMsg) || turn.ran) return;
  process.stdout.write(JSON.stringify({ decision: 'block', reason: BLOCK }));
}

function onPrompt(input) {
  if (!isImprovementAsk(input.prompt)) return;
  process.stdout.write(JSON.stringify({ suppressOutput: true, hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ADVISE } }));
}

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    clearTimeout(guard);
    try {
      const input = JSON.parse(raw || '{}');
      if (input.hook_event_name === 'UserPromptSubmit' || typeof input.prompt === 'string') onPrompt(input);
      else onStop(input);
    } catch (e) { /* fail OPEN, always */ }
    process.exit(0);
  });
} else {
  clearTimeout(guard);
  module.exports = { isImprovementAsk, inspectLastTurn, userText };
}
