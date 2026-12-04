#!/usr/bin/env node
// enumerate-gate.js -- UserPromptSubmit hook: fires at the moment the user asks whether other
// options exist, because that is the moment the "there is none" answer is still choosable.
//
// WHY THIS EXISTS:
// Asked whether other options exist in a category, Claude can check the one or two
// candidates it recalls and conclude the category is empty, while other members sit in a
// list or config it never read. Any decision built on that answer inherits the gap.
//
// The root cause is not ignorance. It is answering "does an option exist?" by checking
// one or two candidates recallable from memory, instead of ENUMERATING the defining set.
//
// WHY A HOOK AND NOT A NOTE: written rules already cover this failure (check claims against
// live sources, gather instead of recalling, enumerate fully), but a rule
// in context still depends on being recalled at the right moment. A lesson that the
// written-rule layer does not reliably enforce lands strictly above that layer.
//
// GAP THIS FILLS (tested, not assumed): the broader diagnostic-gate.js pattern does NOT
// match a plain exhaustiveness question such as "are there any others we could use
// here?". Without this hook, that question gets no reminder. A reminder
// at that moment is what turns a recalled answer into an enumerated one.
//
// DESIGN (mirrors diagnostic-gate.js): advisory-only, never blocks, fail-open (any error =>
// exit 0, silent, except a missing utilities/machine-text.js, which prints a one-line stderr
// warning), 3s self-kill (set timeout 5 for this hook in your settings.json; not in
// this repo), stamp-file debounce.
//
// WHY THE DEBOUNCE IS 2 MINUTES AND NOT 20 (deliberate divergence from diagnostic-gate):
// diagnostic-gate flags generously and needs a long debounce to avoid bloat. This one uses
// narrow, rare phrasings, so it fires seldom. More importantly, CONSECUTIVE re-asks are the
// single highest-risk moment. A user who asks a second exhaustiveness question right after
// the first is usually doubting the first answer. A 20-minute window would suppress the
// reminder exactly when it matters most. 2 minutes kills only accidental double-submits.
//
// HONEST RESIDUAL GAP (do not paper over): a UserPromptSubmit hook can only fire on a PROMPT.
// A claim Claude volunteers mid-session, between prompts, with no question preceding it,
// is unreachable from here. This hook narrows the window; it
// does not close it. The written rules and the upgrade-yourself skill remain the fuller net.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

const DEBOUNCE_MS = 2 * 60 * 1000;

// FAMILY A -- exhaustiveness / "does another option exist" questions.
// Seeded from common exhaustiveness phrasings such as "any others", "what else", "a
// substitute for it", "none left". Kept narrow on purpose -- bare "all" and bare "every" are excluded because
// they appear in ordinary build prompts and would make this fire constantly.
const ENUM_RE = new RegExp([
  'any other', 'no other', 'another one', 'other than',
  'anything else', 'nothing else', 'what else', 'anyone else', 'any others',
  'are you sure', 'you sure (there|it|we|that|about)',
  'is that all', 'that all of', 'the rest of (them|the|it)', 'all the rest',
  'replacement', 'alternative', 'substitute',
  'is there (any|another|a different|anything|something)',
  'are there (any|other|more)',
  'any (more|option|others)', 'other option', 'more option',
  'did you (check|look|search|try) (all|every|them all)',
  'check (all|everything|every one|them all)',
  'none (of them|available|left|exist)',
  'exhaust',
].join('|'), 'i');

// FAMILY B -- the user signalling a REPEAT of a mistake they already corrected.
// Deliberately narrow: bare "again" is excluded (it is overwhelmingly "run it again" /
// "try again", not a repeat-callout). Only explicit repetition language qualifies.
const REPEAT_RE = new RegExp([
  'same mistake', 'same (thing|error|problem|issue) again',
  'again\\?',
  'you (did|made|got) (it|this|that|the same)[^.?!]{0,25}again',
  'i (already|just) (told|said|asked|explained)',
  'told you (this|that|about|already)',
  'you keep (doing|making|getting|saying|forgetting|missing)',
  'how many times',
  'we(\'|)ve (been over|discussed|talked about)',
  '(second|third|2nd|3rd) time',
  'over and over',
  'twice (now|already)',
  '(wrong|missed|failed|messed)[^.?!]{0,20}(again|twice)',
  'keeps? happening',
].join('|'), 'i');

const ENUM_MSG = [
  'ENUMERATE-GATE (automated UserPromptSubmit hook, advisory): this prompt asks whether other ',
  'options exist. Before writing "there is no X" / "none available" / "nothing found" / "no ',
  'replacement" / "that is all of them" -- ENUMERATE THE SET FIRST, from primary sources, and ',
  'SHOW what you enumerated.\n',
  'WHY: an answer built from the one or two candidates you recall can miss members of the set ',
  'that a full read of its source would show. ',
  'Any decision built on that answer inherits the gap.\n',
  'REQUIRED STEPS: (1) state which set you are about to declare empty (a category, a list, a ',
  'directory, a space of options); (2) read the source that defines it, all of it (the real ',
  'array, table or config that lists the members), not what you remember of it; (3) search the ',
  'notes or research files for any member ever recorded under it; (4) answer only after that, ',
  'and include the list you built. Naming one or two candidates from memory does NOT count as enumerating.\n',
  'CORRECTIONS TOO: when you fix a wrong claim, go back over EVERY item it affects, not only ',
  'the one the user pointed at. Fixing just that one can leave the rest still wrong.\n',
  'This is a hook and not a note because a written rule only helps if it is recalled at this ',
  'exact moment.',
].join('');

const REPEAT_MSG = [
  'REPEAT-ESCALATION (automated UserPromptSubmit hook, advisory): the user\'s wording suggests you are ',
  'repeating a mistake they have already corrected. Two things fire.\n',
  '(1) Verify from source before replying. Do not defend, re-explain, or re-derive from memory. ',
  'Re-read the actual file / data / live state first, then answer with what it actually says. ',
  'Your recollection is the thing under suspicion.\n',
  '(2) If this is genuinely a repeat, the fix must be structural. Per the enforcement ladder, a ',
  'lesson that one layer already failed to hold must not be filed again at that same layer. Another memory note, or ',
  'another line in a doc, at a layer that did not hold does not change recurring behavior. Run ',
  'the upgrade-yourself skill and land the fix STRICTLY ABOVE the layer that failed (skill ',
  'checklist, or a harness hook). The user should not have to ask twice for the same thing.',
].join('');

process.stdout.on('error', () => process.exit(0)); // EPIPE etc. -> silent

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    // Only the words the user typed: a helper's report, a task notice, Stop hook feedback, the
    // compaction summary or a parent session's brief reads as '' (silent), and the reminder / editor
    // wrappers around a typed prompt are removed before the regexes see it. If the helper cannot load,
    // warn on stderr (one line) so a gate that does nothing does not look like a gate with nothing to say.
    let MT;
    try { MT = require('./utilities/machine-text'); } catch (e) {
      try { process.stderr.write('enumerate-gate.js is OFF: utilities/machine-text.js could not load.\n'); } catch (e2) { /* nothing left */ }
      return done();
    }
    const p = MT.typedPrompt(input.prompt);
    const t = p.trim();

    // Slash commands (UI) and empty input -> never one of these questions; silent.
    if (!t || t.startsWith('/')) return done();

    const hitEnum = ENUM_RE.test(p);
    const hitRepeat = REPEAT_RE.test(p);
    if (!hitEnum && !hitRepeat) return done();

    const sid = String(input.session_id || 'nosession').replace(/[^a-z0-9-]/gi, '');
    const parts = [];

    // Per-family stamps: a repeat-callout must not be swallowed just because an
    // exhaustiveness question fired a minute earlier. They are different lessons.
    if (hitEnum && fresh(sid, 'enum')) parts.push(ENUM_MSG);
    if (hitRepeat && fresh(sid, 'repeat')) parts.push(REPEAT_MSG);
    if (!parts.length) return done();

    process.stdout.write(JSON.stringify({
      suppressOutput: true,
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: parts.join('\n\n'),
      },
    }));
    return done();
  } catch (e) {
    return done(); // fail-open: a broken gate must never stall the user's prompt
  }
});

// Returns true if this family has not fired recently in this session, and stamps it.
// Any filesystem problem returns true (fire anyway) -- the reminder is the safe default.
function fresh(sid, family) {
  const stamp = path.join(os.tmpdir(), 'enumerate-gate-' + family + '-' + sid + '.stamp');
  try {
    if (Date.now() - fs.statSync(stamp).mtimeMs < DEBOUNCE_MS) return false;
  } catch (e) { /* no stamp -> fire */ }
  try { fs.writeFileSync(stamp, String(Date.now())); } catch (e) { /* non-fatal */ }
  return true;
}

function done() {
  clearTimeout(guard);
  process.exit(0);
}
