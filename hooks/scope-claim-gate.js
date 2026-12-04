#!/usr/bin/env node
// scope-claim-gate.js -- PreToolUse hook (Write|Edit): BLOCKS asserting what a CLIENT'S
// SCOPE says unless the client's own words are quoted in the same write.
//
// WHY THIS EXISTS:
// A build can satisfy every noun and number in a spec item and still fail its acceptance
// criterion. Textbook example: "export a weekly CSV of orders so that the warehouse can
// import it unedited". A summary ("weekly CSV export of orders") keeps the nouns and drops
// the purpose clause, so an export with the wrong column order passes the summary and fails
// the spec. Only the source document shows the gap. Quoting the source, not a summary of
// it, is what catches this.
//
// THE REASONING BUG THIS TARGETS:
// A spec sentence carries a WHAT and a WHY. It is easy to implement the WHAT completely
// (every name, noun and number satisfied) while silently discarding the purpose clause
// that is the actual acceptance criterion. Working
// from a SUMMARY of the scope guarantees this, because summaries keep nouns and numbers
// and drop purpose clauses. A summary Claude wrote itself reads as authoritative, which
// makes the gap easy to miss.
//
// A related risk: marking a point as an open question for the client feels safe and
// costs nothing to write, which is precisely why it slips past the check for whether
// the client already answered it in writing.
//
// WHY A BLOCKING HOOK AND NOT ANOTHER RULE:
// Written rules about tracing claims to their source are auto-loaded, but a rule sitting in context does not fire at the moment a scope claim
// is written. Per the enforcement ladder, a risk that a written rule does not reliably
// stop is enforced one layer up, by a hook.
//
// DESIGN:
//   - deny, not ask: if permission prompts are off, "ask" would not stop anything.
//   - fail-OPEN: a crash allows the write with a printed warning; the 3-second watchdog
//     allows it silently (exit 0, no output).
//   - The hatch is MECHANICAL, per the ladder: include >= MIN_QUOTE_CHARS of quoted text,
//     or a markdown blockquote, in the same write. Not "when you are confident", not
//     "when it is obvious". A measurement, not an argument.
//   - Deliberately narrow triggers. This gate DENIES, and a false positive blocks real
//     work, so it fires only on possessive/definite ASSERTION phrasing and never on the
//     ordinary words "in scope" / "out of scope" / "scope creep".
//   - never echoes written content into any log.
//
// KNOWN GAPS, stated honestly per the ladder:
//   - Only sees Write and Edit. A scope claim made in a CHAT RESPONSE to the user, or in a
//     message drafted through an MCP email tool, is invisible here. No pre-response hook
//     exists, and a Stop hook fires only after the response is already shown, so
//     blocking there would just add a second message.
//   - Cannot tell a CORRECT quote from a wrong one. It enforces that you went and got the
//     client's words, not that you read them properly.
//   - Suppressed entirely when the write is about OAuth/API scopes, to avoid a whole class
//     of false positive. A genuine client-scope claim buried inside an OAuth document
//     would slip through.

'use strict';

const guard = setTimeout(() => process.exit(0), 3000);

const MIN_QUOTE_CHARS = 25;

// ASSERTIONS about what a client's scope says. Possessive or definite article + an
// asserting verb. Narrow on purpose.
const SCOPE_CLAIM_RE = new RegExp([
  '\\b(her|his|their|the|client\'?s?)\\s+scope\\s+(says|said|states|specifies|specified|' +
    'requires|required|calls\\s+for|asks\\s+for|wants|mandates|explicitly|is\\s+explicit)',
  '\\bper\\s+(her|his|their|the|client\'?s?)\\s+scope\\b',
  '\\baccording\\s+to\\s+(her|his|their|the|client\'?s?)\\s+scope\\b',
  // \s*(?:,\s*)? rather than \s*,?\s*: two adjacent \s* runs split a long whitespace run
  // quadratically. Same matches.
  '\\b(her|his|their|the)\\s+scope\\s*(?:,\\s*)?(line|item|section|bullet)\\s*\\d+',
  '\\bscope\\s+(line|item)\\s*\\d+\\s+(says|states|reads|specifies)',
  '\\bthe\\s+scope\\s+document\\s+(says|states|specifies|requires)',
  '\\b(her|his|their)\\s+scope\\s+is\\s+silent\\b',
].join('|'), 'i');

// ORDINARY USES OF THE WORD THAT MUST NEVER TRIP THIS DENY GATE. These are not coded as
// a regex because SCOPE_CLAIM_RE already cannot match them -- every one lacks the
// asserting verb it requires. They are listed here as the spec for the fixtures, which
// test each one as a near-miss control:
//     "out of scope"          "in scope"            "scope creep"
//     "outside the scope"     "within scope"        "scope and deliverables"
//     "PROJECT_SCOPE.md"
// If SCOPE_CLAIM_RE is ever widened, re-check every phrase above against it FIRST. A
// false positive here blocks real work in every project.

// OAuth / API "scope" is a different word entirely. Suppress rather than risk a false
// deny on unrelated engineering work.
const API_SCOPE_CONTEXT_RE = new RegExp([
  '\\boauth\\b',
  '\\baccess_token\\b',
  '\\brefresh_token\\b',
  '\\bscope=',
  '\\bscopes\\s*:',
  '\\bgrant_type\\b',
  '\\bbearer\\b',
].join('|'), 'i');

// THE MECHANICAL HATCH: the client's own words, present in this same write.
//
// Built from a plain string rather than by string-replacing a placeholder inside a regex
// literal's .source: a placeholder such as {MIN,} only survives as literal characters
// under Annex B web-compat. Clever parsing inside a gate that fronts every Write and Edit
// is a liability, so this stays boring and obvious.
const QUOTED_SPAN_RE = new RegExp(
  '["\u201C][^"\u201C\u201D]{' + MIN_QUOTE_CHARS + ',}["\u201D]'
);
const BLOCKQUOTE_RE = /^[ \t]*>[ \t]*\S/m;
const FENCED_BLOCK_RE = /```[\s\S]{25,}?```/;

function hasVerbatimQuote(text) {
  if (BLOCKQUOTE_RE.test(text)) return true;      // > pasted spec line
  if (QUOTED_SPAN_RE.test(text)) return true;     // "a real citation, not just a word"
  if (FENCED_BLOCK_RE.test(text)) return true;    // fenced verbatim paste
  return false;
}

const DENY_REASON =
  'scope-claim-gate: BLOCKED. This write asserts what a client\'s SCOPE says, without ' +
  'quoting the client\'s own words anywhere in the same write.\n' +
  '\n' +
  'WHY THIS IS BLOCKED: a spec sentence carries a WHAT and a WHY, and a summary keeps the ' +
  'nouns and numbers while dropping the purpose clause. Built from a summary, an item can ' +
  'have every name and number correct and still miss the purpose the source states, ' +
  'which is the actual acceptance criterion.\n' +
  '\n' +
  'THE FIX: open the actual scope file, find the line, and paste it. Either\n' +
  '  - a markdown blockquote:  > Item 4: ... so that ... (the purpose clause) ...\n' +
  '  - or a quoted span of at least ' + MIN_QUOTE_CHARS + ' characters\n' +
  '  - or a fenced code block containing the verbatim text\n' +
  '\n' +
  'Read the WHOLE sentence including its purpose clause, not just the part naming the ' +
  'numbers. The purpose clause is the acceptance criterion. If you are about to mark ' +
  'something as an open question for the client, check first whether the client already ' +
  'answered it in writing.';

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

function allow() {
  clearTimeout(guard);
  process.exit(0);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const tool = input.tool_name || '';
    const ti = input.tool_input || {};

    let text = '';
    if (tool === 'Write') text = typeof ti.content === 'string' ? ti.content : '';
    else if (tool === 'Edit') text = typeof ti.new_string === 'string' ? ti.new_string : '';
    else return allow();

    if (!text) return allow();

    // Never fire on OAuth/API scopes -- a different word with the same spelling.
    if (API_SCOPE_CONTEXT_RE.test(text)) return allow();

    if (!SCOPE_CLAIM_RE.test(text)) return allow();

    // No separate benign-phrase strip is needed here: every benign phrase ("out of scope",
    // "in scope", "scope creep") lacks the asserting verb SCOPE_CLAIM_RE requires, so
    // stripping them could never flip deny to allow or allow to deny. Those phrases live
    // only in the comment list above ("ORDINARY USES OF THE WORD..."), and the fixtures
    // exercise each one.

    if (hasVerbatimQuote(text)) return allow();

    return deny(DENY_REASON);
  } catch (e) {
    // FAIL OPEN so a bug here can never brick Write/Edit -- but LOUDLY.
    try {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          additionalContext:
            'WARNING: scope-claim-gate.js ERRORED and is NOT protecting this call ' +
            '(failing open by design so it cannot brick the session). Scope-claim ' +
            'protection is DOWN for this tool call. Tell the user, and quote the client\'s ' +
            'verbatim scope text by hand before asserting what it requires.',
        },
      }));
    } catch (e2) { /* nothing left to do */ }
    clearTimeout(guard);
    process.exit(0);
  }
});
