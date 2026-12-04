#!/usr/bin/env node
// secret-leak-detector.js -- PostToolUse hook: scans tool OUTPUT for credential-shaped
// strings and raises a loud, immediate alert naming the key TYPE (never the value).
//
// WHY THIS EXISTS:
// When an AI coding agent reads a config file or runs a command, a credential can land in
// the tool output. Without a detector that leak is SILENT: the key sits in the transcript
// and is never rotated, because nobody knows it is there.
//
// WHAT THIS DOES AND DOES NOT DO:
//   - It CANNOT unring the bell. By the time PostToolUse fires, the output exists.
//     Prevention is secret-gate.js (PreToolUse, blocking). This is the SECOND layer.
//   - What it DOES do is convert a silent leak into an instant, unmissable alert, so
//     rotation can happen the same session instead of never. That is the entire gap it closes:
//     detection moves from "only if a person happens to notice" to "same turn".
//
// SAFETY PROPERTIES (non-negotiable -- this hook must never become the leak):
//   - Never prints, echoes, or logs the matched VALUE. Only the key TYPE and a count.
//   - Never writes to disk at all.
//   - Never blocks anything (PostToolUse runs after the tool). On its own error, on its 3 s timer,
//     or on input over 16 MB, it exits 2 with an "output NOT checked" notice instead of staying silent (fails loud;
//     it cannot block, since the tool has already run).
//     The notice never carries the output.
//
// SELF-TRIGGER CHECK: the patterns below need a real key-shaped run of characters
// (e.g. AIzaSy + 20+ of [A-Za-z0-9_-]). The literal regex SOURCE in this file does not
// contain such a run, so reading this file does not trip the detector.

'use strict';

// On PostToolUse, exit 2 shows this stderr text to Claude next to the tool result.
function failLoud(why) {
  try {
    process.stderr.write(
      'secret-leak-detector.js could NOT scan this tool output (' + why + '). The output is NOT checked: ' +
      'a leaked key in it would not have been flagged. Tell the user, check the output by eye for keys, ' +
      'and re-run: node hooks/tests/secret-leak-detector.run.js');
  } catch (_) { /* exit 2 still reports a hook error */ }
  process.exit(2);
}

const guard = setTimeout(() => failLoud('it ran past its 3 s limit'), 3000);

const PATTERNS = [
  ['Google/Gemini API key', /AIzaSy[A-Za-z0-9_\-]{20,}/g],
  ['Groq API key',          /gsk_[A-Za-z0-9]{40,}/g],
  ['Anthropic API key',     /sk-ant-[A-Za-z0-9_\-]{20,}/g],
  ['OpenAI/DeepSeek-style key', /sk-[a-f0-9]{32,}/g],
  ['AWS access key id',     /AKIA[A-Z0-9]{16}/g],
  ['Stripe LIVE secret key', /sk_live_[A-Za-z0-9]{20,}/g],
  ['Stripe live publishable', /pk_live_[A-Za-z0-9]{20,}/g],
  ['Slack token',           /xox[bpsa]-[0-9A-Za-z\-]{10,}/g],
  ['GitHub token',          /ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/g],
  ['SendGrid API key',      /SG\.[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{20,}/g],
  ['Notion integration token', /ntn_[A-Za-z0-9]{30,}/g],
  ['Twilio API key SID',    /SK[a-f0-9]{32}/g],
  ['private key block',     /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  // UNBRANDED SECRET.
  // Every pattern above keys off a VENDOR PREFIX. A token issued by a local or
  // self-hosted service has no vendor prefix at all: it looks like nothing but a
  // random string, so all 13 branded patterns miss it.
  // Prefix-matching can only ever catch vendors someone already listed.
  // This catches the STRUCTURE instead: a key-like field name, then a long
  // opaque value.
  // Charset excludes '.' '$' '{' on purpose so references are not flagged --
  // `apiKey: process.env.FOO` and `token: "${VAR}"` are not secrets.
  // Threshold is 24 (higher than the gate's 20) because this runs on EVERY tool
  // result and a looser bar here means alert fatigue, which is how a detector
  // gets ignored and stops working socially even while working technically.
  //
  // FALSE POSITIVE FIX: this rule also matched an env-var NAME used as
  // documentation -- e.g. a doc comment of the form "secret: <ENV_VAR_NAME>" in
  // a webhook route. An ALL-CAPS identifier is a NAME, never a
  // secret VALUE (real secrets are mixed-case or carry digits). The value is now captured
  // in group 1; the third array element is a reject-filter applied per-match in the
  // scan loop below, excluding any capture that is purely
  // [A-Z][A-Z0-9_]*.
  ['unbranded secret (key-like field + long opaque value)',
    /["'`]?(?:api[_-]?key|apikey|secret|secret[_-]?key|token|auth[_-]?token|access[_-]?key|client[_-]?secret|password|passwd|private[_-]?key)["'`]?\s*[:=]\s*["'`]?([A-Za-z0-9_\-+/]{24,})/gi,
    (m) => /^[A-Z][A-Z0-9_]*$/.test(m[1])],
];

// Input cap: stdin past this is not buffered, parsed or stringified; the gap is reported via failLoud.
// Well above the 2 MB scan cap below, so JSON escaping of a normal-size output still fits.
const MAX_STDIN = 16 * 1024 * 1024;
let raw = '';
process.stdin.on('error', (e) => failLoud('stdin failed: ' + ((e && e.name) || 'error')));
process.stdin.on('data', (c) => {
  raw += c;
  if (raw.length > MAX_STDIN) { raw = ''; failLoud('its input is over 16 MB, so it was not read'); }
});
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');

    // Scan the tool RESPONSE only. Scanning tool_input too would fire on the gate's own
    // deny message and on commands that merely mention a path.
    const resp = input.tool_response;
    if (resp === undefined || resp === null) { clearTimeout(guard); process.exit(0); }
    let text = typeof resp === 'string' ? resp : JSON.stringify(resp);
    if (!text) { clearTimeout(guard); process.exit(0); }

    // OPERATIONAL FOOTPRINT: when wired with matcher Bash|Read|Grep|Glob|PowerShell in your
    // settings.json (not in this repo), this runs on EVERY one of those calls. Stringifying + running 14 regexes over an unbounded response (a large file
    // read, a huge log dump) adds latency to every single tool call. Cap the scan.
    // 2 MB is far above any realistic key-bearing config yet bounds worst-case cost.
    const MAX_SCAN = 2 * 1024 * 1024;
    if (text.length > MAX_SCAN) text = text.slice(0, MAX_SCAN);

    const found = [];
    for (const [label, re, rejectMatch] of PATTERNS) {
      re.lastIndex = 0;
      let matches = [...text.matchAll(re)];
      if (rejectMatch) matches = matches.filter((m) => !rejectMatch(m));
      if (matches.length) {
        // Count DISTINCT occurrences without retaining or emitting any value.
        const distinct = new Set(matches.map((m) => m[0])).size;
        found.push(label + ' x' + distinct);
      }
    }

    if (found.length) {
      const msg =
        'SECRET LEAK DETECTED in tool output.\n' +
        'Credential-shaped strings just entered this transcript: ' + found.join('; ') + '\n' +
        '(Types and counts only -- this hook never prints the values.)\n\n' +
        'STOP the current task and do this NOW, in this order:\n' +
        '  1. Tell the user immediately, naming the key TYPES above. Do not bury it in a summary.\n' +
        '  2. Tell them to ROTATE those credentials -- they are in the transcript permanently.\n' +
        '  3. Do NOT re-run, re-print, or "verify" the command that produced this. Re-running ' +
        'it leaks again.\n' +
        '  4. Report the count HONESTLY from this alert -- read the number above, do not estimate.\n\n' +
        'If these are FAKE/synthetic test values, say so explicitly and continue.';
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          additionalContext: msg,
        },
      }));
    }
  } catch (e) {
    // Loud, not silent. Error name only: a message could quote the output.
    failLoud('it errored: ' + ((e && e.name) || 'unknown error'));
  }
  clearTimeout(guard);
  process.exit(0);
});
