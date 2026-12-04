'use strict';
// machine-text.js -- which text in the user's message slot the user actually typed. Shared by the prompt gates
// (UserPromptSubmit) and the end-of-turn gates (Stop). Node stdlib only, ASCII only.
//
// WHY: helper-agent reports, task notices, Stop hook feedback, the compaction summary and a parent session's
// brief all arrive in the same slot as the user's own prompt, and a gate that reads that slot as the user's
// words misfires: a memory gate blocks because a helper's report mentioned saving to memory, and reminder hooks
// fire on helper reports. In a working transcript every one of these kinds turns up, helper messages and task
// notices most often, and background-task notices can also land in the middle of a turn.
//
// The openings, transcript fields and origin kinds below match text the Claude Code app inserts; it can change
// between versions. They are matched defensively: an unknown shape reads as the user's text or as no verdict,
// never as a crash.
//
// NOT covered on purpose: a pasted block (<pasted_content>) and a scheduled routine's prompt (<scheduled-task>)
// are things the user sent, so isMachineText does not call them machine text. Gates that already skipped every
// "<"-led prompt (improve-gate, slow-run-gate, and the Stop walk below) keep doing that themselves.

// Removes every block that opens with one of `kinds` and runs to the first closing after its opening tag, exactly as
// the global regex /<system-reminder[^>]*>[\s\S]*?<\/system-reminder>|<ide_[a-z_]+>[\s\S]*?<\/ide_[a-z_]+>/g would
// for the wrapper kinds, but in linear time: the next closing (and the next ">" or newline an opening tag needs) is
// looked up once and reused, so a run of unclosed openings never rescans the rest of the text.
//   kind.prefix   the literal start of an opening tag
//   kind.head     (s, q, memo) -> index just past the opening tag whose prefix ends at q, or -1
//   kind.close    a global regex for the closing tag
function nextIndex(memo, key, s, find, q) {
  if (memo[key] !== -2 && (memo[key] === undefined || memo[key] < q)) {
    const i = s.indexOf(find, q);
    memo[key] = i === -1 ? -2 : i;   // -2: none at or after q, so none after any later q either
  }
  return memo[key] === -2 ? -1 : memo[key];
}

function cutBlocks(text, kinds) {
  const s = String(text);
  const memos = kinds.map(() => ({}));
  let out = '';
  let from = 0;
  let p = s.indexOf('<');
  while (p !== -1) {
    let cut = -1;
    for (let k = 0; k < kinds.length && cut === -1; k++) {
      const kind = kinds[k];
      if (!s.startsWith(kind.prefix, p)) continue;
      const m = memos[k];
      const h = kind.head(s, p + kind.prefix.length, m);
      if (h === -1) continue;
      if (m.close !== -2 && (m.close === undefined || m.close < h)) {
        kind.close.lastIndex = h;
        const c = kind.close.exec(s);
        m.close = c ? c.index : -2;
        m.closeEnd = c ? c.index + c[0].length : -1;
      }
      if (m.close === -2) continue;
      cut = m.closeEnd;
    }
    if (cut === -1) { p = s.indexOf('<', p + 1); continue; }
    out += s.slice(from, p);
    from = cut;
    p = s.indexOf('<', cut);
  }
  return out + s.slice(from);
}

const IDE_HEAD = /[a-z_]+>/y;
const WRAPPER_KINDS = [
  { prefix: '<system-reminder', close: /<\/system-reminder>/g,
    head: (s, q, m) => { const gt = nextIndex(m, 'gt', s, '>', q); return gt === -1 ? -1 : gt + 1; } },  // [^>]*>
  { prefix: '<ide_', close: /<\/ide_[a-z_]+>/g,
    head: (s, q) => { IDE_HEAD.lastIndex = q; return IDE_HEAD.test(s) ? IDE_HEAD.lastIndex : -1; } },   // [a-z_]+>
];
// <side-sessions-event\b[^>\n]*>: a word boundary, then the opening tag ends at the first ">" on its line.
const SIDE_SESSIONS_KIND = [
  { prefix: '<side-sessions-event', close: /<\/side-sessions-event>/g,
    head: (s, q, m) => {
      if (q < s.length && /\w/.test(s[q])) return -1;
      const gt = nextIndex(m, 'gt', s, '>', q);
      const nl = nextIndex(m, 'nl', s, '\n', q);
      return gt !== -1 && (nl === -1 || gt < nl) ? gt + 1 : -1;
    } },
];

// Openings of text the user did not type, judged after the wrappers are removed.
// Matches text the Claude Code app inserts; it can change between versions.
const MACHINE_OPENINGS = [
  'Another Claude session sent a message', // a helper's or peer session's hand-back
  '[Subagent hand-back]',
  '<agent-message',
  '[SYSTEM NOTIFICATION', // background-task events
  '<task-notification',
  '<side-sessions-event', // notes from sessions this one started
  '<cross-session-message',
  '<ci-monitor-event',
  'Stop hook feedback', // a Stop hook's block reason, fed back to Claude
  'This session is being continued from a previous conversation', // the compaction summary
  'Caveat: The messages below',
  'Background (from the session that started this one)', // a parent session's brief to a session it started
];

// Notes the harness or the editor wraps around a typed message (reminders, the open file or selection) are not
// the user's words: removed before any gate judges the text.
function stripWrappers(text) {
  return cutBlocks(String(text || ''), WRAPPER_KINDS).trim();
}

function isMachineText(text) {
  const s = stripWrappers(text);
  if (!s) return true;
  if (s.indexOf('<system-reminder') !== -1) return true; // an unclosed reminder is harness text, never typed
  return MACHINE_OPENINGS.some((m) => s.startsWith(m));
}

// For a UserPromptSubmit gate: the words the user typed with the wrappers removed, or '' when the prompt is machine
// text (the gate then stays silent).
function typedPrompt(text) {
  return isMachineText(text) ? '' : stripWrappers(text);
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && typeof b === 'object' && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join(' ');
}

function isToolResult(content) {
  return Array.isArray(content) && content.some((b) => b && typeof b === 'object' && b.type === 'tool_result');
}

// Harness lines that sit inside a turn without opening one: a loaded skill's text, its re-invocation note, a
// pasted-image line. Skipped; the walk goes on to the prompt.
function isInTurnMeta(entry, text) {
  return entry.isMeta === true || text.startsWith('Base directory for this skill') || text.startsWith('(Re-invocation of');
}

// For a Stop gate: walks transcript lines backward to the prompt that opened the current turn and returns its
// typed text, or null when machine text opened the turn (or no prompt is found).
//   onAssistant(content)   sees the content array of every assistant entry after that prompt.
//   onAttachment(att)      may return a prompt typed mid-turn (a queued_command), which then counts as the prompt;
//                          returning '' lets a gate just collect queued prompts and keep walking (memory-gate.js).
// Where machine text sits decides what it means. Right after Claude's final reply (an assistant entry with no tool
// call), it opened a new turn: the walk ends with no verdict, so a gate never judges the turn before it again.
// After a tool result, it landed mid-turn: it is skipped and the walk goes on to the user's prompt. Every "<"-led
// message counts as machine text here (pastes and slash commands too), as the Stop gates always treated it.
function lastTurnPrompt(lines, onAssistant, onAttachment) {
  let afterMachine = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch (err) { continue; }
    if (!e || typeof e !== 'object' || e.isSidechain) continue;
    if (e.attachment && typeof e.attachment === 'object') {
      const typed = onAttachment ? onAttachment(e.attachment) : '';
      if (typed) return typed;
      continue;
    }
    // Lines of other types (copies of what was sent to the model) merge back-to-back user entries (a prompt plus a
    // hand-back) into one and repeat earlier tool calls. Only the real user and assistant entries count. Lines with
    // no type (the Codex journal) count.
    if (e.type && e.type !== 'user' && e.type !== 'assistant') continue;
    const msg = e.message;
    if (!msg || typeof msg !== 'object') continue;
    if (msg.role === 'assistant') {
      const content = Array.isArray(msg.content) ? msg.content : [];
      const usedTool = content.some((b) => b && typeof b === 'object' && b.type === 'tool_use');
      if (afterMachine && !usedTool) return null; // the machine text opened this turn
      afterMachine = false;
      if (onAssistant) onAssistant(content);
      continue;
    }
    if (msg.role !== 'user') continue;
    if (isToolResult(msg.content)) { afterMachine = false; continue; } // mid-turn
    const text = stripWrappers(contentText(msg.content));
    if (!text) {
      // A prompt with no words (only an image) opened the turn but asks nothing a gate can read: no verdict,
      // rather than sliding into the turn before it. A reminder-only entry has no other blocks and is skipped.
      if (!e.isMeta && Array.isArray(msg.content) && msg.content.some((b) => b && typeof b === 'object' && b.type !== 'text')) return null;
      continue;
    }
    const kind = e.origin && typeof e.origin === 'object' ? e.origin.kind : undefined;
    if (notUserKind(kind) || e.isCompactSummary === true || isMachineText(text) || text.startsWith('<')) {
      afterMachine = true;
      continue;
    }
    if (isInTurnMeta(e, text)) continue;
    return text;
  }
  return null;
}

// Origin kinds on text the user sent: typed ("human"), a button they pressed ("plugin": Wrap up, Handoff) or none
// recorded (older lines, the Codex journal). Every other kind is not theirs: "peer" (a helper or peer session),
// "task-notification" (a background task or scheduled routine), "coordinator", and any kind added later.
function notUserKind(kind) {
  return kind !== undefined && kind !== 'human' && kind !== 'plugin';
}

// For the long-term memory capture parsers (core/, codex/codex-capture.js): true when a user-slot entry (a message
// or a queued_command attachment) holds text the user did not type: by origin kind, the compaction summary, or text
// that opens like machine text. The linked-sessions ping can ride in front of a message they typed, so it is removed
// before judging.
function isNotUserEntry(entry, text) {
  if (notUserKind(entry && entry.origin && typeof entry.origin === 'object' ? entry.origin.kind : undefined)) return true;
  if (entry && entry.isCompactSummary === true) return true;
  return isMachineText(cutBlocks(String(text || ''), SIDE_SESSIONS_KIND));
}

// A prompt typed mid-turn has no message of its own: it is a queued_command attachment. Returns its typed text,
// '' when it is not the user's, or null when it is theirs but has no words (only an image).
function queuedPrompt(att) {
  if (!att || typeof att !== 'object' || att.type !== 'queued_command') return '';
  if (att.commandMode !== 'prompt' || att.isMeta) return '';
  if (notUserKind(att.origin && typeof att.origin === 'object' ? att.origin.kind : undefined)) return '';
  const text = stripWrappers(typeof att.prompt === 'string' ? att.prompt : contentText(att.prompt));
  if (!text) return Array.isArray(att.prompt) && att.prompt.some((b) => b && typeof b === 'object' && b.type !== 'text') ? null : '';
  return !isMachineText(text) && !text.startsWith('<') ? text : '';
}

// The user's answer through AskUserQuestion comes back as a tool result, not a message, opening with
// ANSWER_OPENING and listing "question"="answer" pairs. Only the answers they picked or typed are returned
// (joined with "; "), so an answer of "continue" typed through Other reads as "continue".
// The opening line alone is trusted only when the question's own call fell outside the lines read: output of any
// other known tool (a grep of a transcript) never counts.
// A rejected tool call is an error result. A plain decline is passed over; a rejection with their feedback
// (FEEDBACK_MARK, then their words) returns those words.
// These three strings match text the Claude Code app inserts; it can change between versions. If it does, an
// answer is still found by its tool's name when the call is in the lines read, and rejection feedback is passed
// over like a plain decline; nothing throws.
const ANSWER_OPENING = 'Your questions have been answered';
const DECLINE_OPENING = "The user doesn't want to proceed";
const FEEDBACK_MARK = 'To tell you how to proceed, the user said:';
function questionAnswer(content, toolNames) {
  for (const b of content) {
    if (!b || typeof b !== 'object' || b.type !== 'tool_result') continue;
    const t = contentText(b.content).trim();
    if (!t) continue;
    if (b.is_error) {
      const at = t.startsWith(DECLINE_OPENING) ? t.indexOf(FEEDBACK_MARK) : -1;
      const said = at === -1 ? '' : stripWrappers(t.slice(at + FEEDBACK_MARK.length));
      if (said) return said;
      continue;
    }
    const name = toolNames[b.tool_use_id];
    if (name === 'AskUserQuestion' || (name === undefined && t.startsWith(ANSWER_OPENING))) {
      const picked = [];
      const re = /"=\s*"((?:[^"\\]|\\.)*)"/g;
      let m;
      while ((m = re.exec(t)) !== null) picked.push(m[1].trim());
      return picked.length ? picked.join('; ') : t;
    }
  }
  return '';
}

// Extension point for a gate that asks "what did the user last say" mid-turn (for example a PreToolUse check that
// a risky step was approved; no gate in this repo calls it yet): walks lines backward to the newest thing the user
// said and returns it with the wrappers removed, or null when none is found or the newest is a prompt with no words
// (only an image). Their words are a typed message, a prompt typed mid-turn, an AskUserQuestion answer, or the
// feedback they typed when rejecting a tool call. Unlike lastTurnPrompt it walks PAST machine text, wherever it
// sits: a helper report that arrived after their bare "continue" is not their answer, so the gate must still judge
// the "continue".
// skip(text) lets a gate pass over extra harness shapes of its own.
function lastTypedMessage(lines, skip) {
  const entries = [];
  const toolNames = Object.create(null);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch (err) { continue; }
    if (!e || typeof e !== 'object' || e.isSidechain) continue;
    entries.push(e);
    const c = e.message && e.message.role === 'assistant' && e.message.content;
    if (Array.isArray(c)) for (const b of c) if (b && b.type === 'tool_use' && b.id) toolNames[b.id] = String(b.name || '');
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.attachment && typeof e.attachment === 'object') {
      const typed = queuedPrompt(e.attachment);
      if (typed !== '') return typed; // their words, or null for a prompt with no words
      continue;
    }
    if (e.type && e.type !== 'user' && e.type !== 'assistant') continue; // request copies (see lastTurnPrompt)
    const msg = e.message;
    if (!msg || typeof msg !== 'object' || msg.role !== 'user') continue;
    if (isToolResult(msg.content)) {
      const answer = questionAnswer(msg.content, toolNames);
      if (answer) return answer;
      continue;
    }
    if (notUserKind(e.origin && typeof e.origin === 'object' ? e.origin.kind : undefined)) continue;
    const text = stripWrappers(contentText(msg.content));
    if (!text) {
      if (!e.isMeta && Array.isArray(msg.content) && msg.content.some((b) => b && typeof b === 'object' && b.type !== 'text')) return null;
      continue;
    }
    if (e.isCompactSummary === true || isMachineText(text) || text.startsWith('<')) continue;
    if (isInTurnMeta(e, text) || (skip && skip(text))) continue;
    return text;
  }
  return null;
}

module.exports = { stripWrappers, isMachineText, typedPrompt, lastTurnPrompt, lastTypedMessage, notUserKind, isNotUserEntry, queuedPrompt };
