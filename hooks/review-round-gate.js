#!/usr/bin/env node
// review-round-gate.js -- PreToolUse hook on the Agent tool.
//
// WHY: in a review loop, the SAME kind of finding (say, a date parsed as a number)
// can come back round after round when each round patches only the reviewer's exact examples: the next round then
// finds the next wording. Two written rules cover this, the forge-change step 9 checklist ("when a finding repeats in a
// new spot, fix the whole class once") and a written rule about structural fixes for repeats,
// but a loop in progress makes it easy to keep patching. A quick check against saved real data often shows the shape
// barely happens for real, which means the loop can fix the whole kind at once or stop.
//
// WHAT: from the 3rd review dispatch in a session on (subagent_type "fresh-reviewer" (your own agent file; not in this repo),
// the agent forge-change dispatches; set REVIEW_ROUND_GATE_AGENT to use another name -- or a prompt that says "Round N" and "review"),
// the dispatch prompt must carry
//   CLASS-TALLY: <kind of finding> = rounds 2,3; <other kind> = round 3        (or "CLASS-TALLY: none")
// and, when any kind lists 2 or more rounds, also
//   REAL-DATA: <how often it really happens in real data, and the result of testing every real case>
// Otherwise the dispatch is denied with this explanation. Fails open on any error (never breaks the Agent tool).
//
// Self-test: node review-round-gate.js --self-test

const fs = require('fs');

const MESSAGE =
  'REVIEW-ROUND GATE: this is review round 3 or later in this session. Before dispatching it:\n' +
  '1. Tally the findings of every earlier round BY KIND (not by example) and put one line in the prompt:\n' +
  '   CLASS-TALLY: <kind> = rounds 2,3; <kind> = round 3   (or CLASS-TALLY: none)\n' +
  '2. Any kind seen in 2 or more rounds means example-patching has failed. Stop patching examples:\n' +
  '   (a) measure how often that shape really happens in real data (logs, saved records, rows);\n' +
  '   (b) test EVERY real case of the kind at once and fix the whole kind against that set;\n' +
  '   (c) tell the user in one line, and if it barely happens for real, say so and propose stopping.\n' +
  '   Then add a line: REAL-DATA: <frequency found and the result of the full test>\n' +
  'Why: patching one example at a time lets the same kind of finding return every round, and a\n' +
  'quick data check can show the shape barely happens for real.';

const REVIEWER_AGENT = String(process.env.REVIEW_ROUND_GATE_AGENT || '').trim() || 'fresh-reviewer';

function isReview(ti) {
  if (!ti || typeof ti !== 'object') return false;
  if (String(ti.subagent_type || '') === REVIEWER_AGENT) return true;
  const p = String(ti.prompt || '');
  return /\bround\s+\d+\b/i.test(p) && /\breview/i.test(p);
}

// Reads at most the last TAIL_BYTES of the transcript: the 4 s guard cannot interrupt a synchronous read or split,
// so the cap (16 MB) bounds that work next to the guard and the settings timeout.
// Review dispatches older than that tail are not counted, which can only let a dispatch through (fails open).
const TAIL_BYTES = 16 * 1024 * 1024;
function readTail(p) {
  const size = fs.statSync(p).size;
  if (size <= TAIL_BYTES) return fs.readFileSync(p, 'utf8');
  const buf = Buffer.alloc(TAIL_BYTES);
  const fd = fs.openSync(p, 'r');
  try { fs.readSync(fd, buf, 0, TAIL_BYTES, size - TAIL_BYTES); } finally { fs.closeSync(fd); }
  const text = buf.toString('utf8');
  return text.slice(text.indexOf('\n') + 1);  // drop the partial first line
}

function priorReviews(transcriptPath) {
  let n = 0;
  let text = '';
  try { text = readTail(transcriptPath); } catch (_) { return 0; }
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"') || !line.includes('"Agent"')) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    const content = ((row || {}).message || {}).content;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b && b.type === 'tool_use' && b.name === 'Agent' && isReview(b.input)) n++;
    }
  }
  return n;
}

// Returns null when the prompt passes, else the reason it does not.
function check(prompt) {
  const p = String(prompt || '');
  const m = p.match(/CLASS-TALLY:[ \t]*([^\n]*)/i);  // [ \t], never \s: a blank tally must not swallow the next line
  if (!m) return 'no CLASS-TALLY line';
  const tally = m[1].trim();
  if (!tally) return 'empty CLASS-TALLY line';
  if (/^none\b/i.test(tally)) return null;
  const repeated = tally.split(';').some((seg) => {
    const r = seg.match(/rounds?\s+([\d,\s and-]+)/i);
    return r && (r[1].match(/\d+/g) || []).length >= 2;
  });
  if (repeated && !/REAL-DATA:[ \t]*\S/i.test(p)) return 'a kind repeats in 2+ rounds but there is no REAL-DATA line';
  return null;
}

const FIXTURES = [
  { prior: 1, prompt: 'Round 2. Review ONLY...', block: false },
  { prior: 2, prompt: 'Round 3. Review ONLY...', block: true },
  { prior: 2, prompt: 'Round 3.\nCLASS-TALLY: none\nReview ONLY...', block: false },
  { prior: 3, prompt: 'CLASS-TALLY: date parsed as a number = round 3; name check = round 2', block: false },
  { prior: 3, prompt: 'CLASS-TALLY: date parsed as a number = rounds 3,4', block: true },
  { prior: 3, prompt: 'CLASS-TALLY: date parsed as a number = rounds 3, 4\nREAL-DATA: 2 in 500 rows; all 500 rows tested, 0 wrong', block: false },
  { prior: 5, prompt: 'CLASS-TALLY:   \nREAL-DATA: x', block: true },
];

function selfTest() {
  let fails = 0;
  for (const f of FIXTURES) {
    const got = f.prior >= 2 && check(f.prompt) !== null;
    const ok = got === f.block;
    if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  expect=${f.block ? 'BLOCK' : 'ALLOW'} prior=${f.prior}  ${f.prompt.replace(/\n/g, ' | ').slice(0, 70)}`);
  }
  const rev = [isReview({ subagent_type: REVIEWER_AGENT, prompt: 'x' }), isReview({ prompt: 'Round 4 fresh review' }),
    !isReview({ prompt: 'Explore the codebase' }), !isReview({ subagent_type: 'Explore', prompt: 'find files' })];
  rev.forEach((ok, i) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  isReview case ${i + 1}`); });
  console.log(fails === 0 ? '\nALL FIXTURES PASSED' : `\n${fails} FIXTURE(S) FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}

if (process.argv.includes('--self-test')) selfTest();

const guard = setTimeout(() => process.exit(0), 4000);  // fail open if anything hangs
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const ti = input.tool_input || {};
    if (isReview(ti)) {
      const prior = priorReviews(input.transcript_path || input.transcriptPath || '');
      const why = prior >= 2 ? check(ti.prompt) : null;
      if (why) {
        process.stdout.write(JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: `${MESSAGE}\n(This dispatch: ${prior} earlier review rounds found; ${why}.)`,
          },
        }));
      }
    }
  } catch (_) {
    // fail open
  }
  clearTimeout(guard);
  process.exit(0);
});
