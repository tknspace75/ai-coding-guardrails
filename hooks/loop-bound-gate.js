#!/usr/bin/env node
/**
 * loop-bound-gate.js — PreToolUse(Bash)
 *
 * BLOCKS a polling loop that has no way to stop itself.
 *
 * WHY: a background loop of the shape
 *     until <check>; do sleep 20; done
 * runs until its <check> is true. If the check can never be true, the loop
 * never stops on its own: it keeps polling after the thing it waits on has
 * finished, and its process stays behind until someone kills it by hand.
 * A check can be never-true in ordinary ways: a pattern that never appears in
 * the output, or a status word spelled differently from what the tool prints.
 *
 * THE INSIGHT THIS GATE ENCODES: a wrong condition is the trigger, but the
 * UNBOUNDED LOOP is the cost multiplier. With a bound, the same wrong check
 * costs one bounded wait instead of an open-ended one. So the gate does NOT try
 * to verify your condition is correct (that is undecidable). It enforces the
 * cheap invariant that makes a wrong condition survivable:
 * every waiting loop must be able to give up on its own.
 *
 * FAILS OPEN on its own crash or hang: a bug in this file must never brick
 * the Bash tool.
 *
 * Self-test:  node loop-bound-gate.js --self-test
 */

'use strict';

// ── Detection ──────────────────────────────────────────────────────────────

// A loop that waits. `sleep` is what makes it a POLLER rather than a data loop
// (`while read line` has no sleep and is not our business).
// PowerShell forms too: Codex's shell can be PowerShell, and the same guard
// runs for Codex through codex-adapter.js. `while (...)`,
// `do { } until/while (...)` and `Start-Sleep [-Seconds|-Milliseconds] N` / `Start-Sleep N`.
const LOOP_RE = /(^|[;&|{}]|\s)(until|while)(\s|\()/i;
const SLEEP_RE = /(^|[;&|{}]|\s)(sleep\s+[\d.]|Start-Sleep\s+(-(s|seconds|m|milliseconds)\s+)?[\d.])/i;

// Explicitly-infinite forms, flagged even without a sleep -- they never end.
const INFINITE_RE = /(while\s+true|until\s+false|for\s*\(\(\s*;\s*;\s*\)\)|while\s*\(\s*\$true\s*\)|for\s*\(\s*;\s*;\s*\))/i;

/**
 * Constructs that give a loop a way out. ANY one of these = allowed.
 *
 * Deliberately NOT here: a bare `timeout` anywhere in the command. That is
 * a trap: `until timeout 10 curl -sf ...` bounds each ITERATION while
 * leaving the LOOP infinite. `timeout` only
 * counts when it wraps the whole thing, handled separately below.
 */
const BOUND_PATTERNS = [
  /\bseq\s+\d/,              // for i in $(seq 1 40)
  /\{\s*\d+\s*\.\.\s*\d+/,   // for i in {1..40}
  // while [ $n -lt 40 ] -- the comparison must sit in the loop's own test, before its ';'/newline,
  // so an unrelated `ls -lt` in the body does not count as a bound. See loopTestBound below.
  { test: (cmd) => loopTestBound(cmd) },
  /\bSECONDS\b/,             // while [ $SECONDS -lt 600 ]
  /\bmax_?(tries|attempts|iter)/i,
  // PowerShell: while ($n -lt 40) / until (...) -- inside the condition, before the body's '{'.
  // The span is capped at 512 chars so many 'while(' heads on one long line stay cheap.
  /\b(?:while|until)\s*\([^{};\n]{0,512}?\$\w+\s*-l[te]\s/i,
  /\.Elapsed|\(Get-Date\)\s*-l[te]|AddSeconds|AddMinutes/i, // PowerShell deadline / stopwatch
];

// The loop-test bound. Matches what this single regex matches, plus one case:
//   /\b(?:while|until)\s[^;\n]*?(?:\[\[?|\btest)\s[^;\n]*?\s-(?:lt|le|gt|ge)\s/
// Run as one regex, that backtracks over every while/until and every [ on a long line (cubic on
// a crafted command). Here each run of non-';'/newline text after a while/until is searched once:
// a later while/until in the same run, or a later [ / test in it, can only reach a subset of what
// the first one reaches. The one extra case is a [ / test that ends the run with a newline as its
// whitespace, whose comparison is then looked for on the next line.
const LOOP_HEAD_G = /\b(?:while|until)\s/g;
const TEST_OPEN_Y = /[^;\n]*?(?:\[\[?|\btest)[^\S\n]/y;
const TEST_OPEN_AT_EOL = /(?:\[\[?|\btest)$/;
const COMPARE_Y = /[^;\n]*?\s-(?:lt|le|gt|ge)\s/y;

function compareFrom(cmd, at) {
  COMPARE_Y.lastIndex = at;
  return COMPARE_Y.test(cmd);
}

function loopTestBound(cmd) {
  let searchedTo = -1;
  LOOP_HEAD_G.lastIndex = 0;
  let m;
  while ((m = LOOP_HEAD_G.exec(cmd)) !== null) {
    const p = m.index + m[0].length;
    if (p <= searchedTo) continue; // inside a run already searched from an earlier while/until
    let r = p;
    while (r < cmd.length && cmd[r] !== ';' && cmd[r] !== '\n') r++;
    searchedTo = r;
    TEST_OPEN_Y.lastIndex = p;
    if (TEST_OPEN_Y.test(cmd) && compareFrom(cmd, TEST_OPEN_Y.lastIndex)) return true;
    if (cmd[r] === '\n' && TEST_OPEN_AT_EOL.test(cmd.slice(p, r)) && compareFrom(cmd, r + 1)) return true;
  }
  return false;
}

// `timeout N <the whole loop>` -- only counts at the very start of the command.
const LEADING_TIMEOUT_RE = /^\s*timeout\s+\d/;

// Writing a script to disk is not running a loop.
const HEREDOC_RE = /<<-?\s*['"]?\w+/;

function analyze(cmd) {
  if (typeof cmd !== 'string' || !cmd.trim()) return { flagged: false };

  // A heredoc means the loop text is probably being WRITTEN, not executed.
  if (HEREDOC_RE.test(cmd)) return { flagged: false, reason: 'heredoc' };

  const isInfinite = INFINITE_RE.test(cmd);
  const isWaitingLoop = LOOP_RE.test(cmd) && SLEEP_RE.test(cmd);

  if (!isInfinite && !isWaitingLoop) return { flagged: false };

  if (LEADING_TIMEOUT_RE.test(cmd)) return { flagged: false, reason: 'wrapped in leading timeout' };
  for (const p of BOUND_PATTERNS) {
    if (p.test(cmd)) return { flagged: false, reason: 'has bound' };
  }

  return { flagged: true, isInfinite };
}

const MESSAGE =
  'loop-bound-gate blocked this call.\n' +
  '\n' +
  'This is a waiting loop with no way to stop itself. If its condition is\n' +
  'wrong, it runs until a human kills it.\n' +
  '\n' +
  'A common cause: the check looks for text that never appears in the output.\n' +
  'If the check can never succeed, the loop never exits and keeps running\n' +
  'after the thing it waits on has finished.\n' +
  '\n' +
  'Add a bound. Any one of these is accepted:\n' +
  '\n' +
  '  # bounded iterations (preferred, self-terminates in 10 min)\n' +
  '  for i in $(seq 1 40); do <check> && break; sleep 15; done\n' +
  '\n' +
  '  # or wrap the WHOLE loop (leading timeout only)\n' +
  '  timeout 600 bash -c \'until <check>; do sleep 15; done\'\n' +
  '\n' +
  '  # or a counter\n' +
  '  n=0; while [ $n -lt 40 ]; do <check> && break; sleep 15; n=$((n+1)); done\n' +
  '\n' +
  'NOTE: `timeout` INSIDE the loop does not count. `until timeout 10 curl ...`\n' +
  'bounds each attempt and leaves the loop infinite.\n' +
  '\n' +
  'Two things the bound does not fix; do them yourself:\n' +
  '  1. Run the check once in the foreground first and confirm it can return\n' +
  '     true. A condition that can never match will not, however long it waits.\n' +
  '     Match on content you have seen in the real output (a URL, an id).\n' +
  '  2. If you get the answer another way, KILL the background task (TaskStop).\n' +
  '     Otherwise it stays behind as an orphan process.';

// ── Self-test ──────────────────────────────────────────────────────────────

const FIXTURES = [
  // MUST BLOCK — unbounded waiting loops (the second has a timeout INSIDE the loop, which bounds only one attempt;
  // the third and fourth have a -lt in the body, not in the loop's test)
  { block: true, cmd: `until grep -q READY status.txt; do sleep 5; done` },
  { block: true, cmd: `until timeout 10 curl -sf localhost:3000/health; do sleep 5; done` },
  { block: true, cmd: `until check; do sleep 5; ls -lt /tmp; done` },
  { block: true, cmd: `until check; do sleep 5; [ $x -lt 3 ]; done` },
  { block: true, cmd: `until curl -sf localhost:3000; do sleep 2; done` },
  { block: true, cmd: `while ! test -f /tmp/done; do sleep 5; done` },
  { block: true, cmd: `while true; do echo tick; done` },
  { block: true, cmd: `for ((;;)); do sleep 1; done` },

  // MUST ALLOW — bounded
  { block: false, cmd: `for i in $(seq 1 40); do curl -sf localhost:3000 && break; sleep 15; done` },
  { block: false, cmd: `for i in {1..20}; do check && break; sleep 10; done` },
  { block: false, cmd: `n=0; while [ $n -lt 40 ]; do check && break; sleep 5; n=$((n+1)); done` },
  // the counter test does not have to come first in the condition
  { block: false, cmd: `n=0; until curl -sf localhost:3000 || [ $n -ge 40 ]; do sleep 5; n=$((n+1)); done` },
  { block: false, cmd: `timeout 600 bash -c 'until check; do sleep 15; done'` },
  { block: false, cmd: `while [ $SECONDS -lt 300 ]; do check && break; sleep 5; done` },

  // MUST ALLOW — not a waiting loop at all
  { block: false, cmd: `git status --short` },
  { block: false, cmd: `while read line; do echo "$line"; done < file.txt` },
  { block: false, cmd: `sleep 5` },
  { block: false, cmd: `for f in *.ts; do npx eslint "$f"; done` },
  // MUST ALLOW — writing a script, not running the loop
  { block: false, cmd: `cat > w.sh << 'EOF'\nuntil check; do sleep 5; done\nEOF` },

  // PowerShell (Codex's shell). MUST BLOCK
  { block: true, cmd: `while (-not (Test-Path done.txt)) { Start-Sleep -Seconds 5 }` },
  { block: true, cmd: `do { Start-Sleep 10 } until (Test-Path done.txt)` },
  { block: true, cmd: `while ($true) { Write-Host tick }` },
  { block: true, cmd: `do { $r = Invoke-WebRequest http://localhost:3000; Start-Sleep -s 2 } while ($r.StatusCode -ne 200)` },
  // a -lt in the body, not in the loop's condition
  { block: true, cmd: `while (-not (Test-Path x)) { Start-Sleep 5; if ($n -lt 3) { $n++ } }` },
  // PowerShell. MUST ALLOW
  { block: false, cmd: `$n=0; while ($n -lt 40) { if (Test-Path x) { break }; Start-Sleep 5; $n++ }` },
  { block: false, cmd: `$n=0; while (-not (Test-Path x) -and $n -lt 40) { Start-Sleep 5; $n++ }` },
  { block: false, cmd: `$sw=[Diagnostics.Stopwatch]::StartNew(); while ($sw.Elapsed.TotalSeconds -lt 300) { Start-Sleep 5 }` },
  { block: false, cmd: `Start-Sleep -Seconds 5` },
  { block: false, cmd: `Get-ChildItem *.ts | ForEach-Object { npx eslint $_ }` },
  { block: false, cmd: `Get-Content x.txt | Where-Object { $_ -match 'while' }` },
];

function selfTest() {
  let fails = 0;
  for (const f of FIXTURES) {
    const got = analyze(f.cmd).flagged;
    const ok = got === f.block;
    if (!ok) fails++;
    const label = f.cmd.length > 62 ? f.cmd.slice(0, 62) + '...' : f.cmd;
    console.log(`${ok ? 'PASS' : 'FAIL'}  expect=${f.block ? 'BLOCK' : 'ALLOW'} got=${got ? 'BLOCK' : 'ALLOW'}  ${label.replace(/\n/g, ' ')}`);
  }
  console.log(fails === 0 ? `\nALL ${FIXTURES.length} FIXTURES PASSED` : `\n${fails} FIXTURE(S) FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}

if (process.argv.includes('--self-test')) selfTest();

// ── Hook entry ─────────────────────────────────────────────────────────────

// Fail open if anything hangs.
const guard = setTimeout(() => process.exit(0), 3000);

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const cmd = (input.tool_input || {}).command || '';
    if (analyze(cmd).flagged) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: MESSAGE,
        },
      }));
    }
  } catch (_) {
    // Fail open: never break Bash because this gate has a bug.
  }
  clearTimeout(guard);
  process.exit(0);
});
