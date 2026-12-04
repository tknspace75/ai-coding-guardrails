#!/usr/bin/env node
// composer-send-gate.js -- PreToolUse hook (matcher: browser keystroke-TYPING tools).
//
// WHY THIS EXISTS:
// A newline inside a browser "type" action is delivered as a real Enter KEYPRESS.
// In a chat composer (a web inbox, Slack, Intercom, any messenger) Enter means
// SEND, not "new line". So a multi-line message typed as ONE string fires Send at the
// first \n and sends a half-written message, and a sent message cannot be recalled.
//
// WHY A HOOK AND NOT A NOTE (this is the whole point):
// The rule itself is simple: in many chat boxes Enter sends, and Shift+Enter makes a
// line break. Knowing it is not enough. A rule explained in chat or kept
// in a note does not fire at the moment of typing. Per the enforcement ladder, a risk
// that a note cannot stop belongs at a higher layer. And this typing usually happens
// during AD HOC, chat-directed browser work with no skill loaded. A skill checklist
// structurally cannot fire when the skill was never invoked. A harness hook fires
// regardless of which skill (if any) is active.
// That is the property nothing else has.
//
// WHY THIS IS NOT A STOP HOOK:
// A Stop hook that blocks a chat response fires after the response is ALREADY SHOWN
// to the user, so blocking only produces a second visible message repeating the
// first. This is a PreToolUse hook: it fires BEFORE a single keystroke reaches the
// page, so nothing has been sent, shown, or done yet. Denying here is invisible process,
// not a second message.
//
// WHY DENY AND NOT AUTO-CORRECT (updatedInput):
// a PreToolUse hook can swap one wrong VALUE for the right one inside the same call.
// This failure cannot be fixed that way: the correct form of a three-paragraph message is
// SEVEN tool actions (type, key, key, type, key, key, type), and a PreToolUse hook can
// only rewrite one call's input -- it cannot expand one action into several. Stripping
// the newlines instead would silently destroy the formatting the user asked for, which is
// worse than stopping. So: deny, with the exact replacement spelled out in the reason
// so the retry is mechanical rather than a guess.
//
// SCOPE -- KEYSTROKE TYPING ONLY. Deliberately NOT covered: the form-fill tools
// that SET a value on an element instead of emitting keys. They do
// not synthesize Enter, and blocking them would break legitimate multi-line textarea
// fills (long form answers). Surgical scope, per forge-change step 5.
//
// Covers desktop apps too, not just the browser. Desktop Slack / Messages / Discord all
// send on Enter, and they are driven through the computer-use MCP, not the browser
// tools. A browser-only gate would leave that whole surface open, and tests written
// only against the browser tools would not show the gap, so the computer-use shapes
// have fixtures of their own.
//
// The typing tools do NOT share one input shape, which is exactly why this hook walks
// for a signature instead of hard-coding each one (see the walk() comment). The field
// names it relies on are below; they match text the Claude Code app inserts; it can
// change between versions.
//   single action        {action:"type", text:"..."}
//   batch, NESTED        {actions:[{name, input:{action, text}}]}
//   batch, FLAT          {actions:[{action, text}]}
//   *__type_text tool    {text:"..."} at the root, no action key
//   one batch tool's shape was not individually verified -- the signature walk
//   covers it regardless.
//
// NOT BLOCKED, ON PURPOSE: an explicit {"action":"key","text":"Return"}. That is a
// deliberate send/submit and must keep working -- otherwise this gate would make it
// impossible to send a message at all. Only newlines hidden inside typed TEXT are the
// accident this catches.
//
// MALFORMED BUT PARSEABLE input (no actions, wrong types, an unexpected shape, or a
// bare JSON null, which is read as {}) is ALLOWED: there is nothing to type, so nothing
// can be sent. A REAL error (unparseable
// stdin, a crash, or the 3 s watchdog) BLOCKS the call -- see FAIL-CLOSED below. Same
// pattern as secret-gate.js.
//
// REGRESSION FIXTURES: tests/composer-send-gate.cases.jsonl (24 cases).
// Re-run them after any edit to this file:
//   node ~/.claude/hooks/tests/composer-send-gate.run.js
// They cover both DENY paths (single tool + nested in browser_batch, \r as well as
// \n, offender at a non-zero index) and the ALLOW paths that keep this gate from
// becoming a tax: newline-free typing, explicit key Return/shift+Return, clicks,
// the value-setter tools, and every malformed-payload case; malformed JSON blocks.

// FAIL-CLOSED: when this gate errors or runs past its 3 s timer it BLOCKS the typing,
// because a half-written message cannot be unsent.
// Exit 2 blocks on PreToolUse even if writing the reason to stderr fails. For crashes this
// code cannot catch, set onFailure "block" on this hook in your settings.json
// (onFailure, "Command hook fields" in the Claude Code hooks docs, v2.1.295+). Malformed-but-parseable payloads (no
// actions, wrong types) are still handled as ALLOW by collectOffenders; only a real error blocks.
function failClosed(why) {
  try {
    process.stderr.write(
      'composer-send-gate.js BLOCKED this typing because the gate itself failed (' + why + '), ' +
      'not because the text looked unsafe. Nothing was typed or sent. Tell the user, fix the gate, ' +
      'then re-run the fixtures: node ~/.claude/hooks/tests/composer-send-gate.run.js');
  } catch (_) { /* exit 2 still blocks */ }
  process.exit(2);
}

const guard = setTimeout(() => failClosed('it ran past its 3 s limit'), 3000);

const NEWLINE_RE = /[\r\n]/;
const MAX_DEPTH = 6;
const MAX_NODES = 2000;

function isTypeText(n) { return n === 'type_text' || /__type_text$/.test(n); }

// Detection is a bounded recursive walk, not a per-tool shape match -- deliberately.
// The multi-action tools do NOT share a payload shape, and hard-coding each one risks
// a silently broken half when one shape is guessed wrong:
//   actions[i] = {name, input:{action, text}}  (NESTED)
//   actions[i] = {action, text}                (FLAT)
//   (one tool's shape not individually verified)
// A walk that looks for the SIGNATURE of a keystroke-type action -- an object with
// action === 'type' and a string `text` -- catches all of them, including any shape
// added later, without guessing a single schema. Depth and node counts are capped
// so a pathological payload cannot spin the hook.
function walk(node, path, depth, state, out) {
  if (!node || typeof node !== 'object') return;
  if (depth > MAX_DEPTH || state.n++ > MAX_NODES) return;

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      walk(node[i], path + '[' + i + ']', depth + 1, state, out);
    }
    return;
  }

  if (node.action === 'type' && typeof node.text === 'string' && NEWLINE_RE.test(node.text)) {
    out.push(path || '(this call)');
  }

  for (const k of Object.keys(node)) {
    const v = node[k];
    if (v && typeof v === 'object') {
      walk(v, path ? path + '.' + k : k, depth + 1, state, out);
    }
  }
}

function collectOffenders(tool, ti) {
  const out = [];

  // type_text carries `text` at the ROOT with no `action` key, so the walk's
  // signature test cannot see it. Gate that one by tool name.
  if (isTypeText(tool) && typeof ti.text === 'string' && NEWLINE_RE.test(ti.text)) {
    out.push(tool);
  }

  walk(ti, '', 0, { n: 0 }, out);
  return out.map((p) => (p === '(this call)' ? tool : p));
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  clearTimeout(guard);
  process.exit(0);
}

function buildReason(offenders) {
  return [
    'COMPOSER-SEND-GATE blocked this call.',
    '',
    'A newline inside a "type" action is delivered as a real Enter KEYPRESS.',
    'In a chat composer -- web (a site\'s message inbox) OR desktop (Slack, Messages,',
    'Discord) -- Enter means SEND, not "new line". So the first \\n fires Send and',
    'sends a half-written message, which cannot be recalled.',
    '',
    'Offending action(s): ' + offenders.join(', '),
    '',
    'DO THIS INSTEAD -- one browser_batch, newline-free type calls + explicit keys:',
    '  {"name":"computer","input":{"action":"type","text":"First paragraph.","tabId":N}}',
    '  {"name":"computer","input":{"action":"key","text":"shift+Return","tabId":N}}',
    '  {"name":"computer","input":{"action":"key","text":"shift+Return","tabId":N}}',
    '  {"name":"computer","input":{"action":"type","text":"Next paragraph.","tabId":N}}',
    'shift+Return inserts a line break WITHOUT sending. In a plain <textarea> it behaves',
    'identically to Return, so this pattern is safe everywhere -- you never have to',
    'guess whether the field sends on Enter.',
    '',
    'A FIELD THAT ALREADY HOLDS TEXT: typing adds to that text, it does not replace',
    'it. Clear the field, take a screenshot to confirm it is really empty, and only then type.',
    '',
    'Sending is still allowed: an explicit {"action":"key","text":"Return"} is NOT',
    'touched by this gate. Only newlines hidden inside typed TEXT are blocked.',
  ].join('\n');
}

let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}') || {};
    const tool = typeof input.tool_name === 'string' ? input.tool_name : '';
    const ti = (input.tool_input && typeof input.tool_input === 'object')
      ? input.tool_input : {};

    const offenders = collectOffenders(tool, ti);
    if (offenders.length) deny(buildReason(offenders));
  } catch (e) {
    // Fail CLOSED: a half-written message cannot be unsent.
    failClosed('it errored: ' + ((e && e.name) || 'unknown error'));
  }
  clearTimeout(guard);
  process.exit(0);
});
