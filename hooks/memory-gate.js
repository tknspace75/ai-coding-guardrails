#!/usr/bin/env node
// memory-gate.js -- Stop hook: BLOCKS when the user explicitly asked for a memory save
// and the turn ended without one actually happening.
//
// WHY THIS EXISTS:
// If your rules say to capture durable facts in the same turn, unprompted, a rule in
// context still does not guarantee the save happens: a turn can end with nothing written even
// after an explicit "update your memory". A structural check holds where more rule text
// does not.
//
// WHY IT ENFORCES THE ASK, NOT THE FACT:
// Detecting "the user just stated a durable fact" with patterns does not work. In testing,
// regex-based fact detection had low recall and mediocre precision (it fired on ordinary
// questions). A pattern matcher reads word shapes; "is this
// worth remembering" is meaning.
//
// An explicit save request, by contrast, is mechanically checkable, and a turn that
// ends without honoring one is the costlier miss. So this hook enforces the ask rather
// than guessing at intent. Both halves are hard facts in the transcript, not judgments:
// did they ask, and did a save tool run. It fires only on an explicit ask,
// so it is not a nag.
//
// HONEST SCOPE LIMIT: this does NOT stop the user having to ask the first time. It
// guarantees that when they DO ask, it actually happens. Proactive capture remains
// unsolved and is deliberately out of scope -- see above for why a pattern-based
// approach to it is not used.
//
// SAFETY INVARIANTS (same as improve-gate.js / shell-syntax-gate.js):
//   - stop_hook_active => exit 0 immediately, NEVER block twice (infinite-loop guard).
//   - ANY error / missing field / unreadable transcript => exit 0 silently (fail OPEN). The one
//     exception: a missing utilities/machine-text.js exits 0 with a one-line stderr notice.
//   - self-kill timer well inside the settings.json timeout. It covers the stdin wait only: the
//     transcript read and regex walk after it are synchronous, so no timer could interrupt them,
//     and a hang there is left to the settings.json timeout.

'use strict';

const fs = require('fs');

const guard = setTimeout(() => process.exit(0), 4000);
process.stdout.on('error', () => process.exit(0));

let MT;
try { MT = require('./utilities/machine-text'); } catch (e) {
  // fail OPEN, but loudly: a missing dependency turns this gate off, so say so on stderr
  try { process.stderr.write('memory-gate disabled: utilities/machine-text.js missing\n'); } catch (_) { /* ignore */ }
  process.exit(0);
}

// The user explicitly instructing a save. Kept broad on purpose: this side of the test
// should over-match slightly, because the OTHER side (did a save run) is exact.
const ASK = new RegExp(
  'update (your |my |all )?memor|save (this|that|it) to memor|' +
  'remember (this|that)\\b|add (this|that) to (your )?memor|' +
  'add (this|that) to (your |the )?rules|' +
  'capture (this|that) to memor',
  'i');

// A REAL capture. Two families, and both are required -- checking only MCP calls would
// be the biggest false-positive source in the whole design: most memory saves are file
// edits, not memory-server calls.
const WRITE_TOOLS = new Set([
  'mcp__memory__memory_store',
  'mcp__memory__memory_update',
  'mcp__memory__memory_ingest',
  'mcp__memory__memory_consolidate',
  // Extension point: add any extra write tools your own memory server provides.
]);
// NOTE deliberately absent: memory_search / memory_health / memory_stats / memory_list.
// Those are READS. Counting a read as a save would let the real misses through.

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
// CLAUDE.md is included deliberately: a project's CLAUDE.md is a valid memory layer for
// that project's code and design decisions. Excluding it would make the
// gate wrongly accuse Claude of not saving when it saved to a valid layer. The cost
// is that an ordinary CLAUDE.md doc edit in the same turn also satisfies the gate --
// accepted, because a FALSE ACCUSATION is worse here than a missed catch.
// Files under a memory/ or project-notes/ folder (a shared home for per-project memory) must
// count as saves; otherwise the gate falsely accuses a correct save.
const MEM_PATH = /always-loaded|[/\\](?:project-notes|memory)[/\\]|MEMORY\.md|CLAUDE\.md/i;

// Harness-generated text that QUOTES earlier conversation, including old "update your
// memory" lines. Unfiltered these fake an ask.
// These strings match text the Claude Code app inserts; it can change between versions.
function isSynthetic(t) {
  const head = t.slice(0, 400);
  return head.indexOf('This session is being continued from a previous conversation') !== -1 ||
         t.startsWith('Caveat: The messages below') ||
         head.indexOf('SYSTEM INSTRUCTIONS:') !== -1 ||
         head.indexOf('Base directory for this skill') !== -1;
}

// Read the tail; the turn we care about is always at the end of the file.
const TAIL_BYTES = 512 * 1024;
function readTail(p) {
  const size = fs.statSync(p).size;
  if (size <= TAIL_BYTES) return fs.readFileSync(p, 'utf8');
  const buf = Buffer.alloc(TAIL_BYTES);
  const fd = fs.openSync(p, 'r');
  try { fs.readSync(fd, buf, 0, TAIL_BYTES, size - TAIL_BYTES); } finally { fs.closeSync(fd); }
  const text = buf.toString('utf8');
  return text.slice(text.indexOf('\n') + 1); // drop the partial first line
}

// Walk backward to the START of the current turn (the prompt the user typed), collecting every
// tool the assistant used after it. Subagent (sidechain) traffic is not this turn.
// A helper agent's report ("Another Claude session sent a message: ... update your memory")
// is not the user's ask and must never block a turn. The walk lives in utilities/machine-text.js:
// wrappers are stripped before judging (so an ask with a reminder in the same message still counts),
// a turn opened by machine text gets no verdict (so the turn before it is not judged again), and a
// notice or loaded skill text mid-turn does not hide the ask.
// A message the user types while a turn runs is a queued_command attachment. A walk that passed over
// those would never judge a save ask typed mid-turn, so each one is kept
// with the number of tool calls seen so far: the walk goes backward, so those are the calls made AFTER it, and
// only a save among them answers it. Queued helper and background-task messages are not the user's (queuedPrompt).
function inspectLastTurn(raw) {
  const tools = [];
  const queued = [];
  const userMsg = MT.lastTurnPrompt(raw.split(/\r?\n/), (content) => {
    for (const b of content) {
      if (b && typeof b === 'object' && b.type === 'tool_use') {
        tools.push({
          name: b.name || '',
          path: (b.input && b.input.file_path) ? String(b.input.file_path) : '',
          cmd: (b.input && b.input.command) ? String(b.input.command) : '',
        });
      }
    }
  }, (a) => {
    const typed = MT.queuedPrompt(a);
    if (typed) queued.push({ text: typed, after: tools.length });
    return ''; // keep walking to the prompt that opened the turn
  });
  return userMsg || queued.length ? { userMsg, tools, queued } : null;
}

// A mid-turn message is judged by the same ASK as a prompt, with no negation check: "don't forget to update your
// memory" is an ask, and a negation check would read it as a refusal and miss it silently. A rare
// "no need to update your memory" blocks once, and the block's own escape clause lets Claude say why.

// The part of a message to quote: up to 160 characters around the ask, cut on whole characters (never half an
// emoji, which would leave a lone surrogate in the text the model reads).
function quoteAround(text) {
  const flat = String(text).replace(/\s+/g, ' ');
  const m = ASK.exec(flat);
  const chars = Array.from(flat);
  if (chars.length <= 160) return flat;
  const at = m ? Array.from(flat.slice(0, m.index)).length : 0;
  const from = Math.max(0, Math.min(at - 60, chars.length - 160));
  return (from > 0 ? '...' : '') + chars.slice(from, from + 160).join('') + (from + 160 < chars.length ? '...' : '');
}

// The ask the user made this turn that got no save, or null. The opening prompt's ask is answered by a save anywhere
// in the turn; a mid-turn ask only by a save made after it. Returns { queued: text } for a mid-turn ask, so the
// block can name it (a save made before it is real, and "you saved nothing" would be false).
function unansweredAsk(turn) {
  if (turn.userMsg && !isSynthetic(turn.userMsg) && ASK.test(turn.userMsg) && !didCapture(turn.tools)) return {};
  const q = turn.queued.find((x) => !isSynthetic(x.text) && ASK.test(x.text) && !didCapture(turn.tools.slice(0, x.after)));
  return q ? { queued: q.text } : null;
}

// A save can be done by a SHELL command (a Python script that rewrites MEMORY.md byte-safe, a
// heredoc into a project memory dir). If the gate could not see it, it would block a turn
// that HAD saved, and its block message could push Claude into a shared memory-server
// store just to satisfy it, which puts project-only notes into the shared layer.
// A shell call counts only when it BOTH names a memory location AND carries a write
// shape; a bare `cat MEMORY.md` or `grep ... 2>/dev/null` stays a read.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const SHELL_MEM = /[/\\](?:project-notes|memory)(?:[/\\"' ]|$)|MEMORY\.md|always-loaded|CLAUDE\.md/i;
// python open(p,'w'/'wb'/'a'): a write mode inside the call, before its first ')'. Checked by pyOpenWrite
// below rather than as /open\([^)]*,\s*['"](?:w|...)['"]/ in SHELL_WRITE: that regex retries from every
// "open(" and rescans to the next ')', which is quadratic on a long command. Same matches.
const PY_OPEN_G = /open\(/gi;
const PY_WRITE_MODE = /,\s*['"](?:w|wb|a|ab|w\+|a\+|r\+)['"]/i;
function pyOpenWrite(cmd) {
  PY_OPEN_G.lastIndex = 0;
  let m;
  while ((m = PY_OPEN_G.exec(cmd)) !== null) {
    const start = m.index + m[0].length;
    let end = cmd.indexOf(')', start);
    if (end === -1) end = cmd.length;
    if (PY_WRITE_MODE.test(cmd.slice(start, end))) return true;
    // A later "open(" before `end` would search a suffix of this same span: skip past it.
    PY_OPEN_G.lastIndex = end;
  }
  return false;
}
const SHELL_WRITE = new RegExp(
  "\\.write_(?:text|bytes)\\(|" +                                  // pathlib writes
  "(?<![0-9&>])>>?\\s*[\"']?[A-Za-z~$/.\\\\]|" +                   // > / >> redirect (not 2>, &>)
  "\\b(?:Set-Content|Add-Content|Out-File|Copy-Item|tee|cp|mv)\\b", 'i');

function didCapture(tools) {
  for (const t of tools) {
    if (WRITE_TOOLS.has(t.name)) return true;
    if (FILE_TOOLS.has(t.name) && MEM_PATH.test(t.path)) return true;
    if (SHELL_TOOLS.has(t.name) && SHELL_MEM.test(t.cmd) && (pyOpenWrite(t.cmd) || SHELL_WRITE.test(t.cmd))) return true;
  }
  return false;
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  clearTimeout(guard);
  try {
    const input = JSON.parse(raw || '{}');

    // Already continuing from a block -- never block twice.
    if (input.stop_hook_active) return process.exit(0);

    const p = input.transcript_path || input.transcriptPath;
    if (!p || !fs.existsSync(p)) return process.exit(0);

    const turn = inspectLastTurn(readTail(p));
    if (!turn) return process.exit(0);
    const missed = unansweredAsk(turn);
    if (!missed) return process.exit(0);   // no ask, or they asked and it was done

    const reason =
      'MEMORY-GATE BLOCKED THIS RESPONSE. ' +
      (missed.queued
        ? 'The user typed this while you were working: "' + quoteAround(missed.queued) +
          '". It asks you to save something to memory, and nothing was saved after it (a save made earlier in ' +
          'the turn does not answer it). '
        : 'The user explicitly asked you to save something to memory this turn, and you ended the turn without ' +
          'saving anything. ') +
      'DO IT NOW, before replying: save the fact to this project\'s memory (for example a note ' +
      'plus an index line in its MEMORY.md), using the Write/Edit tool so this gate can see it. ' +
      'If a memory MCP server is installed and the fact is durable knowledge worth finding later ' +
      '(not a summary of the session), you may also store it there; if none is installed, skip that. ' +
      'Save to a file every project loads only if the fact changes how other projects work, ' +
      'or the user asked for a cross-project save. ' +
      'A read does NOT count -- a search is not a save. ' +
      'Then confirm in one line WHERE you wrote and WHAT you wrote. ' +
      'If you genuinely believe no save is warranted, say so explicitly and say why -- ' +
      'but do not silently end the turn again.';

    process.stdout.write(JSON.stringify({ decision: 'block', reason }));
    return process.exit(0);
  } catch (e) {
    return process.exit(0); // fail OPEN, always
  }
});
