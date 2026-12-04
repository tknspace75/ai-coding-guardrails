#!/usr/bin/env node
// premise-freshness-gate.js -- TWO mechanisms in one file, wired to two different
// hook events, both guarding the same failure class: a numeric cadence/frequency
// claim about a system ("Nx/day", "N times a week") treated as settled fact when
// it has not been re-verified (or is already known to be wrong).
//
// WHY THIS EXISTS: a cadence number written down once can later be trusted at face value
// after the live setting has changed. Textbook example: a wiki page says the summary report
// is emailed "2 times a week"; the scheduler was later changed and the page never was, so
// anyone quoting the page repeats a number that is no longer true. Only a live check of the
// scheduler itself settles it.
// This is the failure class both mechanisms below target.
//
// WHY A HOOK, NOT ANOTHER NOTE: an existing written rule says claims, not just changes, must
// be checked live. A rule at the auto-loaded layer can still be skipped in the
// moment, so per the enforcement ladder this check lands above layer 3 (rule).
//
// TWO MECHANISMS, deliberately different strength, and the difference is honest, not
// hand-wavy -- see each function's own header for why.

'use strict';

const fs = require('fs');

const guard = setTimeout(() => process.exit(0), 4000);
process.stdout.on('error', () => process.exit(0));

// A schedule/frequency claim: "24x/day", "24 x / day", "2 times a week".
const CADENCE_RE = /\b(\d+)\s*x\s*\/\s*(day|week)\b|\b(\d+)\s*times?\s*(?:a|per)\s*(day|week)\b/gi;

function findCadenceTokens(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  CADENCE_RE.lastIndex = 0;
  let m;
  while ((m = CADENCE_RE.exec(text)) !== null) out.push(m[0]);
  return out;
}

// ===========================================================================
// MECHANISM 1 -- PostToolUse (matcher: Agent|Workflow). ADVISORY ONLY.
//
// WHY ADVISORY, NOT BLOCKING: this fires at the moment a subagent's claim FIRST
// enters context -- the earliest, cleanest intervention point (before it has a
// chance to sit unquestioned for days). But "was this specific number actually
// re-verified" is a judgment call a regex cannot make with the precision a DENY
// requires -- see the design rule in skills/upgrade-yourself/references/enforcement-ladder.md,
// "exceptions must be checkable without judgment": a hedge-word allowlist here would be exactly the kind of fragile,
// gameable exception that rule warns against (a "verified" label LOOKS like a safe
// hedge and is precisely the false-confidence phrase this gate targets).
// Honest tradeoff: this mechanism buys TIMING (fires the instant the claim appears,
// same session, not days later) at the cost of being advisory. Mechanism 2 below
// is the blocking half, covering the narrower case where precision IS achievable.
//
// RESPONSE SHAPE: Anthropic's public hooks reference does not document the
// `tool_response` shape for the Agent/Workflow tools. The Agent shape was measured live
// (see absence-gate.js, "THE tool_response SHAPE, AS OBSERVED"): it carries
// content: [{type:'text', text}], which the content[] branch below reads, so this
// mechanism is live for Agent. The Workflow shape was not measured separately. The
// extractor also accepts a plain string, `text`, `output` and `result`. A shape outside
// all of those makes this mechanism silently no-op. That is the same blast radius as if it
// were not installed, which is the correct fail-open behavior for an advisory-only check.
// These shapes match what the Claude Code app sends; they can change between versions.
// ===========================================================================

function extractResponseText(tr) {
  if (!tr) return '';
  if (typeof tr === 'string') return tr;
  if (typeof tr.text === 'string') return tr.text;
  if (Array.isArray(tr.content)) {
    return tr.content
      .filter((b) => b && typeof b === 'object' && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n');
  }
  if (typeof tr.output === 'string') return tr.output;
  if (typeof tr.result === 'string') return tr.result;
  return '';
}

function runMechanism1(input) {
  const tool = input.tool_name || '';
  if (!/^Agent$|^Workflow$/.test(tool)) return false; // not our matcher; let caller try mechanism 2 or allow

  const text = extractResponseText(input.tool_response);
  const tokens = findCadenceTokens(text);
  if (tokens.length === 0) return true; // handled, nothing to flag

  const msg =
    'PREMISE-FRESHNESS-GATE (advisory): the agent you just dispatched reported a ' +
    'schedule/frequency claim (' + tokens.join(', ') + '). A dispatched agent\'s report ' +
    'is a SNAPSHOT, not a live check by you -- it can be labeled "verified" and ' +
    'still be stale or wrong, for example a value that has since changed. Before this number ' +
    'is used as a premise for ANY recommendation, ' +
    'design decision, or written into a persistent doc: re-verify it yourself against the ' +
    'live source (the actual config/env file, the actual scheduler, the actual running ' +
    'code) in THIS turn. A label saying "verified" is not the same as verified by you, now.';

  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: msg },
  }));
  return true;
}

// ===========================================================================
// MECHANISM 2 -- PreToolUse (matcher: Write|Edit). BLOCKING (deny).
//
// WHY THIS ONE CAN BE BLOCKING: unlike mechanism 1 (is-this-actually-verified, a judgment
// call), this checks something purely mechanical -- does the NEW text reintroduce a
// cadence phrase that a "CORRECTION"-marked heading ELSEWHERE IN THIS SAME FILE
// already declared wrong? That is a textual fact, not a judgment call, which is
// exactly the "mechanically testable" bar the enforcement ladder requires before a
// hard exception-free rule is safe to ship. It targets an incomplete self-correction:
// a correction block is written into a doc, but another section of the SAME file (a
// summary table, say) still asserts the corrected number as if still live. A
// correction made in one place often misses other copies of the same claim in the file.
//
// PRECISION DESIGN: requires the reintroduced text to match cadence TOKENS actually
// extracted from a quoted "was wrong" phrase near a real correction heading in the
// file -- not just any number. If the correction quoted 2+ distinct cadence tokens
// (for example "5x/day" AND "3 times a week"), ALL must reappear near each
// other (within ~300 chars) in the new text before this blocks -- a coincidental,
// unrelated single mention of a genuinely-different-and-still-true "5x/day" elsewhere
// in a large doc will not trip a paired-token requirement. A single-token correction
// still requires the token to appear un-hedged (no "not"/"was"/"wrong"/"stale"/
// "corrected"/"⚠" within ~40 chars), so text that is ITSELF discussing the correction
// passes through untouched.
// ===========================================================================

const CORRECTION_HEADING_RE = /⚠[^\n]{0,80}?(?:CORRECTION|WAS WRONG|INCORRECT)[^\n]*/gi;
const QUOTED_RE = /["“]([^"”]{4,160})["”]/g;
const HEDGE_NEAR_RE = /\b(not|never|was|wrong|stale|corrected|outdated|superseded)\b[^.]{0,40}$|⚠[^.]{0,40}$/i;

function extractDeclaredWrongGroups(fileText) {
  const groups = [];
  CORRECTION_HEADING_RE.lastIndex = 0;
  let hm;
  while ((hm = CORRECTION_HEADING_RE.exec(fileText)) !== null) {
    const windowText = fileText.slice(hm.index, hm.index + 400);
    QUOTED_RE.lastIndex = 0;
    let qm;
    while ((qm = QUOTED_RE.exec(windowText)) !== null) {
      const tokens = findCadenceTokens(qm[1]);
      if (tokens.length > 0) groups.push(tokens);
    }
  }
  return groups; // array of token-groups, each group = tokens quoted together in one correction
}

function reintroducesDeclaredWrong(newText, groups) {
  for (const tokens of groups) {
    if (tokens.length >= 2) {
      // Paired requirement: all tokens must reappear within a 300-char window, AND
      // the text before the EARLIEST one must not already be hedging it (the same
      // check the single-token branch below applies) -- otherwise a legitimate
      // corrective edit that quotes both old numbers together ("previously wrongly
      // stated as X, Y") would itself get denied.
      const positions = tokens.map((t) => newText.toLowerCase().indexOf(t.toLowerCase()));
      if (positions.every((p) => p !== -1)) {
        const span = Math.max(...positions) - Math.min(...positions);
        const earliest = Math.min(...positions);
        const before = newText.slice(Math.max(0, earliest - 40), earliest);
        if (span <= 300 && !HEDGE_NEAR_RE.test(before)) return tokens;
      }
    } else if (tokens.length === 1) {
      const t = tokens[0];
      const idx = newText.toLowerCase().indexOf(t.toLowerCase());
      if (idx !== -1) {
        const before = newText.slice(Math.max(0, idx - 40), idx);
        if (!HEDGE_NEAR_RE.test(before)) return tokens;
      }
    }
  }
  return null;
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
}

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB: larger target files are not scanned

function runMechanism2(input) {
  const tool = input.tool_name || '';
  if (tool !== 'Write' && tool !== 'Edit') return false;
  const ti = input.tool_input || {};
  const filePath = ti.file_path || '';
  if (!filePath || !fs.existsSync(filePath)) return true; // new file, nothing to contradict

  // Size cap: the 4 s guard cannot interrupt a synchronous read or regex scan, so a file over
  // MAX_FILE_BYTES is skipped unchecked (fails open) rather than stalling until the settings timeout.
  let oldContent;
  try {
    if (fs.statSync(filePath).size > MAX_FILE_BYTES) return true;
    oldContent = fs.readFileSync(filePath, 'utf8');
  } catch (_) { return true; }

  const groups = extractDeclaredWrongGroups(oldContent);
  if (groups.length === 0) return true; // no correction marker in this file at all

  const newText = tool === 'Write' ? (ti.content || '') : (ti.new_string || '');
  if (typeof newText !== 'string' || !newText) return true;

  const hit = reintroducesDeclaredWrong(newText, groups);
  if (!hit) return true;

  deny(
    'PREMISE-FRESHNESS-GATE BLOCKED THIS WRITE.\n' +
    'This file already contains a "⚠ CORRECTION" heading declaring "' + hit.join(', ') +
    '" wrong, and the text you are about to write reintroduces it un-hedged elsewhere ' +
    'in the same file.\n\n' +
    'This is a common failure shape: a correction is written once, but a second ' +
    'restatement of the same wrong number further down the same file is never ' +
    'updated. A correction made in one place often misses other copies of the same claim.\n\n' +
    'DO THIS INSTEAD: either use the corrected value, or if you are deliberately ' +
    'discussing the old (wrong) number for context, say so explicitly nearby ("was ' +
    'wrongly stated as...", "the now-corrected..."), matching how the correction block ' +
    'itself is worded.'
  );
  return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

let raw = '';
let evt = ''; // kept outside the try so the crash notice below names the right event
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    evt = input.hook_event_name || '';

    if (evt === 'PostToolUse') { runMechanism1(input); }
    else if (evt === 'PreToolUse') { runMechanism2(input); }
    // Unknown event: fall through to allow (no output).

    clearTimeout(guard);
    process.exit(0);
  } catch (e) {
    try {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: evt === 'PostToolUse' ? 'PostToolUse' : 'PreToolUse',
          additionalContext:
            'WARNING: premise-freshness-gate.js ERRORED and is NOT protecting this call ' +
            '(failing open by design). Tell the user, and re-run: ' +
            'node hooks/tests/premise-freshness-gate.run.js (path relative to the repo root)',
        },
      }));
    } catch (_) { /* stay silent rather than crash the crash-handler */ }
    clearTimeout(guard);
    process.exit(0);
  }
});
