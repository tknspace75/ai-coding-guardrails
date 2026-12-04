#!/usr/bin/env node
// diagnostic-gate.js -- UserPromptSubmit hook: injects diagnostic discipline at the moment
// a diagnosis STARTS, because that is the only moment the approach is still choosable.
//
// WHY THIS EXISTS:
// The start of a diagnosis is when its method is set. The rules injected below are general
// troubleshooting discipline: list every suspect, run the cheap decisive test first, vary
// one factor at a time, and hold a conclusion only as firmly as the evidence allows.
//
// WHY A HOOK AND NOT A NOTE: the escalation rule in the upgrade-yourself skill. A written
// rule in CLAUDE.md can cover this, but it must be recalled at the moment a diagnosis
// starts. A lesson that the auto-loaded-rule layer does not reliably enforce lands strictly
// above that layer.
//
// FOLDED IN: the cost-scaled-confidence gate ships inside
// THIS hook's text rather than as a separate `diagnose` skill. A skill must be invoked to
// help; a hook fires whether or not anyone remembers it exists, and recall is the weak
// point it guards.
//
// DESIGN (mirrors forge-gate.js): advisory-only, never blocks, fail-open
// (any error => exit 0, silent, except a missing utilities/machine-text.js, which prints a
// one-line stderr warning), 3s self-kill (set this hook's timeout to 5 or more in your
// settings.json), stamp-file debounce.
//
// HONEST RESIDUAL GAP (do not paper over): a UserPromptSubmit hook can only fire on a PROMPT.
// A diagnosis that drifts open mid-session -- no matching prompt, Claude simply starts
// theorizing -- is unreachable from here, and theories often form exactly that way,
// between prompts. This hook narrows the window; `references/diagnostic-discipline.md` in
// the upgrade-yourself skill remains the full text, and the P2 phase of that skill routes to it.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

// Re-inject every 20 min in a long session rather than once. Wrong turns in a long
// diagnosis tend to come late, well past any single injection and often past a context
// compaction. Discipline decays over a long session; one dose does not cover it.
const DEBOUNCE_MS = 20 * 60 * 1000;

// Seeded from common diagnosis phrasings ("figure out what's breaking the build", "what
// is going on?") plus the general diagnosis class. Stance:
// the hook FLAGS generously and Claude FILTERS precisely. Asymmetric costs justify it:
// a false positive costs one paragraph of context; a false negative can cost a whole
// misdirected diagnosis.
const DIAG_RE = new RegExp([
  'root ?cause',
  'diagnos', 'debug', 'troubleshoot', 'investigat',
  'figure out (what|why|how)',
  'what(\'|)s (causing|wrong|going on|happening|breaking)',
  // No word boundary here, so prefixes subsume their negations: "is" also catches
  // "isn't"/"is not", "do" catches "does"/"doesn't"/"don't", "can" catches
  // "can't"/"cannot", "won" catches "won't". Listing those separately would be dead
  // alternation, not extra coverage.
  'why (is|are|was|were|did|do|would|can|won)',
  'keeps? (failing|crashing|breaking|dying|hanging|corrupt)',
  'corrupt', 'flaky', 'intermittent', 'randomly (fails|crashes|breaks)',
  'not sure why', 'no idea why', 'makes no sense',
  'trace (it|this|the) (back|down)',
].join('|'), 'i');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => process.exit(0));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    // Only the words the user typed: a helper's report, a task notice, Stop hook feedback, the
    // compaction summary or a parent session's brief reads as '' (silent), and the reminder / editor
    // wrappers around a typed prompt are removed before the regex sees it. If the helper cannot load,
    // warn on stderr (one line) so a gate that does nothing does not look like a gate with nothing to say.
    let MT;
    try { MT = require('./utilities/machine-text'); } catch (e) {
      try { process.stderr.write('diagnostic-gate.js is OFF: utilities/machine-text.js could not load.\n'); } catch (e2) { /* nothing left */ }
      return done();
    }
    const p = MT.typedPrompt(input.prompt);
    const t = p.trim();

    // Slash commands (UI) and empty input -> never a diagnosis; silent.
    if (!t || t.startsWith('/')) return done();
    if (!DIAG_RE.test(p)) return done();

    const sid = String(input.session_id || 'nosession').replace(/[^a-z0-9-]/gi, '');
    const stamp = path.join(os.tmpdir(), 'diagnostic-gate-' + sid + '.stamp');
    try {
      if (Date.now() - fs.statSync(stamp).mtimeMs < DEBOUNCE_MS) return done();
    } catch (e) { /* no stamp -> fire */ }
    try { fs.writeFileSync(stamp, String(Date.now())); } catch (e) { /* non-fatal */ }

    const msg = [
      'DIAGNOSTIC-GATE (automated UserPromptSubmit hook, advisory): this prompt looks like a ',
      'DIAGNOSIS. These rules guard against confident wrong root causes while a cheap, hands-off ',
      'decisive test sits un-run. Apply them; do not merely acknowledge them.\n',
      '0. No blind retries. Re-running a failed operation is a test only the FIRST time. A second ',
      'identical failure is INFORMATION (the failure is deterministic) -- stop, capture the full ',
      'un-suppressed error output, and start the differential. Never tune peripheral settings ',
      '(buffers, timeouts, protocol versions) before reading what the operation actually reported.\n',
      '1. Differential first. Enumerate ALL suspects before concluding, ordered by base rate: the ',
      'failing PROGRAM ITSELF first (software bugs are astronomically more common than hardware ',
      'faults), then its libraries, config, runtime, drivers, OS -- and ',
      'hardware last. Hardware is never reached by elimination ("I ruled out everything I thought ',
      'of" always hides unknown-unknowns) -- only by POSITIVE evidence: a failed hardware diagnostic, ',
      'or failures that are content-independent AND non-deterministic AND span multiple unrelated ',
      'programs on that machine, and that disappear when the same work runs on other hardware.\n',
      '2. Common-factor test. If every failure shares one component, that component is suspect #1. ',
      'The decisive experiment is a DIFFERENT IMPLEMENTATION of the same operation: if one parser ',
      "rejects a file that another parser reads correctly, the fault is the first parser, not ",
      'the file. One step settles it, so run it early.\n',
      '3. Suspect the test before the system when a result is extreme. A near-total failure rate ',
      'on a system that otherwise works is almost never real -- a fault that severe would stop the ',
      'system working at all. Re-derive with an independent method and re-read your own test for ',
      'confounds BEFORE reporting it. (An extreme result like that usually comes from a broken test setup.)\n',
      '4. One variable per test. Never change the input, the environment and the version in the same test. A test that varies ',
      'a single factor can settle a question on its own.\n',
      '5. Confidence must scale with the cost of the recommendation. Before advising the user to take ',
      'a costly or disruptive step, the ',
      'hypothesis must have survived a FALSIFICATION test (one that would have FAILED if the ',
      'hypothesis were wrong). In the same breath, name: (a) the cheap hands-off tests still un-run ',
      '-- run those FIRST; (b) which falsification test this hypothesis actually survived. A ',
      'disconfirming result must LOWER confidence, never spawn a bigger test. The bar rises with the ',
      'cost of the step: a cheap, easily undone step needs plausibility; a costly step needs a passed ',
      'differential; a step that spends money or cannot be undone needs positive proof.\n',
      '6. Anchoring check. Before adding "supporting evidence" to a theory, ask: is this already ',
      'explained by something else -- ESPECIALLY by my own earlier finding? Citing a symptom that ',
      'an earlier finding already explained is motivated reasoning, and it manufactures false confidence.\n',
      "7. Applied diagnoses, not just hardware or code. When the \"why isn't X working\" is ",
      "about a workflow or an outcome (why is a page slow to load, why does a nightly job finish late), ",
      "the SAME differential-first discipline applies: before building around the newest hypothesis, ",
      "list every known lever (fix or setting) for this symptom, including alternatives rejected before and levers ",
      "already documented in a skill or doc. An alternative rejected once did not fit what was known ",
      "at the time; that does not rule it out for good. If a previously rejected alternative fits ",
      "now, bring it up unprompted.\n",
      'The language rule that binds them: "found it" / "the cause is X" is earned ONLY by a passed ',
      'falsification test. Until then every diagnosis ships with its confidence and its untested ',
      'alternatives: "leading hypothesis: X; untested: Y, Z; the test that would settle it: T." A ',
      'string of confident wrong announcements costs more trust than one honest "here are three ',
      'candidates and the cheapest decisive test."',
    ].join('');

    process.stdout.write(JSON.stringify({
      suppressOutput: true,
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: msg },
    }));
    return done();
  } catch (e) {
    return done(); // fail-open: a broken gate must never stall the user's prompt
  }
});

function done() {
  clearTimeout(guard);
  process.exit(0);
}
