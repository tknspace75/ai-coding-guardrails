#!/usr/bin/env node
/**
 * test-exit-gate.js -- PreToolUse(Bash)
 *
 * BLOCKS a shell command that runs tests but hides the tests' pass/fail behind a later command, so the exit code
 * the tool (or a background task's "completed (exit N)") reports is NOT the tests' result.
 *
 * WHY:
 *   `pytest ... | tail -1 && git commit` commits even when tests fail, because tail's exit code is 0.
 *   `pytest > results.log 2>&1; tail -n 5 results.log` run in the background finishes "exit code 0"
 *     (tail's), so the task's completion notice reads as a pass while the log lists failures.
 * Instructions alone do not reliably prevent either shape, so this is enforced at the hook layer.
 *
 * A test runner counts only at the START of a command segment (so `grep pytest`, `git commit -m "pytest"` and quoted
 * text never count). Its result is hidden when a later top-level command decides the overall exit code: `;`, a
 * newline, `|` (without `set -o pipefail`), `||` (unless the next command is an `exit`). `&&` keeps a failure.
 * Allowed: the tests' status captured right after (`rc=$?` or `rc=${PIPESTATUS[0]}`) AND the command ending with
 * `exit $rc` (or testing `$rc -eq 0` before a commit); or the tests being the last thing that runs. `TEST-EXIT-OK`
 * anywhere allows a deliberate exception.
 * BLOCKS ONLY WHERE IT DOES HARM: a background run, or a git commit / push in the same command. A foreground
 * look (`pytest | tail`) shows the summary line on screen, so it passes. The safe
 * `rc=$?; if [ $rc -eq 0 ]; then git add <files> && git commit` shape passes too. One fixture per edge case.
 *
 * FAILS OPEN on its own crash or hang. Self-test: node test-exit-gate.js --self-test
 */
'use strict';

// A test FILE: its own name starts with "test" or has "test"/"tests" after a _ . or - (test_x.py, x_test.py,
// run_tests.py, widget_test.py), or it sits in a tests/ or test/ folder. Never "contest" or "latest".
const TFILE = '(?:\\S*[\\\\/])?(?:tests?[\\w.-]*|[\\w.-]*[_.-]tests?(?:[_.-][\\w.-]*)?)';
const TDIR = '(?:\\S*[\\\\/])?tests?[\\\\/]\\S+';
const RUNNER_RE = new RegExp(
  '^\\s*[({]?\\s*(?:cd\\s+\\S+\\s*&&\\s*)?(?:[A-Za-z_]\\w*=\\S*\\s+)*(?:(?:time|env|nice)\\s+)*' +
  '(?:timeout\\s+\\d+\\w?\\s+)?(?:' +
  '\\S*?\\b(?:python[\\w.]*|py)(?:\\.exe)?\\s+(?:-[\\w.]+\\s+)*(?:-m\\s+pytest\\b|(?:' + TFILE + '|' + TDIR +
  ')\\.py\\b)' +
  '|\\S*?\\bpytest(?:\\.exe)?(?:\\s|$|\\))' +
  '|npm\\s+(?:run\\s+)?test\\b' +
  '|npx\\s+(?:vitest|jest|playwright\\s+test)\\b|vitest\\b|jest\\b' +
  '|node\\s+(?:--\\S+\\s+)*(?:' + TFILE + '|' + TDIR + ')\\.[cm]?js\\b' +
  '|go\\s+test\\b|cargo\\s+test\\b)', 'i');
const CAPTURE_RE = /^\s*[A-Za-z_]\w*=\s*["']?\$(?:\?|\{PIPESTATUS\[\d+\]\})/;
const EXIT_VAR_RE = /^\s*\(?\s*exit\s+["']?\$(?:\{?[A-Za-z_]\w*\}?|\(\(.*\)\))["']?\s*\)?\s*$/;
const FAIL_EXIT_RE = /(^|[\s;({])exit\s+(?:[1-9]|["']?\$)/;  // `|| exit 1` keeps a failure; `|| exit 0` hides it

/** Heredoc bodies are file text being written, not commands: cut them. */
function dropHeredocs(cmd) {
  const lines = cmd.split('\n');
  const out = [];
  let delim = null;
  for (const line of lines) {
    if (delim !== null) {
      if (line.trim() === delim) delim = null;
      continue;
    }
    out.push(line);
    // a heredoc opener, never a <<< here-string or a $(( a << b )) shift
    const m = line.replace(/\$\(\([^)]*\)\)/g, ' ').match(/(?:^|[^<])<<-?\s*(['"]?)([\w.-]+)\1(?!<)/);
    if (m && !/<<</.test(line.slice(m.index, m.index + 4))) delim = m[2];
  }
  return out.join('\n');
}

/** Top-level segments with the separator that FOLLOWS each one. Quotes and $( ) / ( ) groups are kept whole. */
function split(cmd) {
  const segs = [];
  let cur = '';
  let q = null;
  let depth = 0;
  const push = (sep) => { segs.push({ text: cur, sep }); cur = ''; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    const n = cmd[i + 1];
    if (q) {
      if (c === '\\' && q === '"') { cur += c + (n || ''); i++; continue; }
      if (c === q) q = null;
      cur += q ? c : ' ';  // quoted text stays in its segment: a | or ; inside quotes never splits
      continue;
    }
    if (c === "'" || c === '"') { q = c; cur += ' '; continue; }
    if (c === '\\') { cur += c + (n || ''); i++; continue; }
    if (c === '(') depth++;
    if (c === ')' && depth > 0) depth--;
    if (depth > 0) { cur += c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(cmd[i - 1]))) {  // a comment runs to the end of the line
      while (i < cmd.length && cmd[i] !== '\n') i++;
      i--;
      continue;
    }
    if (c === '\n' || c === ';') { push(';'); continue; }
    if (c === '&' && n === '&') { push('&&'); i++; continue; }
    if (c === '|' && n === '|') { push('||'); i++; continue; }
    if (c === '|' && cmd[i - 1] === '>') { cur += c; continue; }  // `>|` is a redirect, not a pipe
    if (c === '|') { push('|'); continue; }
    if (c === '&' && cmd[i - 1] !== '>' && n !== '>') { push(';'); continue; }  // background: not 2>&1 or &>
    cur += c;
  }
  push(null);
  const kept = segs.filter((s) => s.text.trim() !== '');  // a trailing newline, ; or comment leaves no empty end
  if (!kept.length) return [{ text: '', sep: null }];
  kept[kept.length - 1].sep = null;
  return kept;
}

const COMMIT_RE = /(^|[\s;&|(])git\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*(commit|push)\b/;

/** Blocks only where a hidden test result does harm: a background run (its "completed (exit N)" gets trusted) or a
 * git commit / push in the same command. A foreground look (`pytest | tail`) shows the summary line and passes. */
function analyze(cmd, background) {
  const r = masked(cmd, background);
  if (!r.flagged) return r;
  if (background) return { flagged: true, why: r.why + ' (background run: its reported exit code would be trusted)' };
  if (COMMIT_RE.test(cmd)) return { flagged: true, why: r.why + ' (and a git commit or push rides on it)' };
  return { flagged: false, masked: true };
}

function masked(cmd, background) {
  if (typeof cmd !== 'string' || !cmd.trim() || cmd.includes('TEST-EXIT-OK')) return { flagged: false };
  const segs = split(dropHeredocs(cmd));
  const last = segs.length - 1;
  const endsWithExitVar = EXIT_VAR_RE.test(segs[last].text);
  const PIPEFAIL = /^\s*set\s+-\w*o\s+pipefail\b/;
  for (let i = 0; i < segs.length; i++) {
    if (!RUNNER_RE.test(segs[i].text)) continue;
    const pipefail = segs.slice(0, i).some((s) => PIPEFAIL.test(s.text));  // set BEFORE the tests, as a command
    let pos = 0;  // the runner's place in its own pipeline (its PIPESTATUS index)
    for (let k = i - 1; k >= 0 && segs[k].sep === '|'; k--) pos++;
    // the runner's status travels through a pipeline (only with pipefail) and a chain of && commands
    let j = i;
    let hidden = false;
    while (segs[j].sep === '|' || segs[j].sep === '&&') {
      if (segs[j].sep === '|' && !pipefail) hidden = true;
      j++;
    }
    if (segs[j].sep === '||') {
      let after = segs[j + 1] ? segs[j + 1].text : '';
      if (/^\s*\{/.test(after)) {  // `|| { echo F; exit 1; }`: the group runs to its closing brace
        for (let k = j + 2; k < segs.length; k++) {
          after += ' ; ' + segs[k].text;
          if (/^\s*\}/.test(segs[k].text)) break;
        }
      }
      if (!FAIL_EXIT_RE.test(after)) return { flagged: true, why: 'a later command after || replaces the test result' };
    }
    if (j === last || (segs[j].sep === '||')) {
      if (hidden) return { flagged: true, why: 'the pipe hands back the last command\'s exit code, not the tests\'' };
      continue;
    }
    const next = segs[j + 1] ? segs[j + 1].text : '';
    const pipeCapture = new RegExp('\\$\\{PIPESTATUS\\[' + pos + '\\]\\}').test(next);
    if (hidden && !pipeCapture) {
      return { flagged: true, why: 'the pipe hands back the last command\'s exit code, not the tests\'' };
    }
    if (!CAPTURE_RE.test(next)) return { flagged: true, why: 'a later command decides the exit code' };
    const v = next.match(/^\s*([A-Za-z_]\w*)=/)[1];
    // `if [ $rc -eq 0 ]; then git commit` / `[ "$rc" -eq 0 ] && git push`: the result decides the commit. Never
    // for a background run, whose own exit code is what gets reported.
    const guard = '(?:\\[\\[?\\s*["\']?\\$\\{?' + v + '\\}?["\']?\\s*(?:-eq|==|=)\\s*["\']?0["\']?\\s*\\]\\]?' +
      '|\\(\\(\\s*' + v + '\\s*==\\s*0\\s*\\)\\))\\s*(?:&&|;\\s*then)\\s*' +
      // each link ends at its own `&&` and never starts with a space, so a long `&&` chain cannot backtrack
      // exponentially
      '(?:\\s*(?:(?:[^;\\s&]|&(?!&))(?:[^;\\n&]|&(?!&))*)?&&)*?' +
      '\\s*git\\s+(?:-\\S+\\s+(?:[^-\\s]\\S*\\s+)?)*(?:commit|push)\\b';  // `then git add x && git commit` too
    const tested = !background && new RegExp(guard).test(cmd);
    if (!endsWithExitVar && !tested) {
      return { flagged: true, why: 'the status is captured but the command does not end with exit $rc' };
    }
  }
  return { flagged: false };
}

const MESSAGE = (why) =>
  'TEST-EXIT-GATE BLOCKED THIS CALL: this command runs tests, but ' + why + '.\n' +
  'The exit code you (or a background task\'s "completed (exit N)") would see is NOT the tests\' result.\n' +
  'A run like this can finish "exit 0" with tests failing and be reported as a pass,\n' +
  'and `pytest | tail && git commit` commits failing tests.\n\n' +
  'USE THIS SHAPE (the command then exits with the tests\' own code):\n' +
  '  <test command> > out.txt 2>&1; rc=$?; tail -3 out.txt; exit $rc\n' +
  'or make the test command the last thing that runs, or `set -o pipefail;` before a pipe that ends the command.\n' +
  'Then report pass/fail from that exit code and the summary line, never from a later command.\n' +
  'A deliberate exception (looking at output only, not reporting a result): add the text TEST-EXIT-OK.';

const PY = 'C:/work/acme-app/.venv/Scripts/python.exe';
// bg: the call runs in the background. Hidden results BLOCK only in the background or with a git commit / push.
const FIXTURES = [
  // MUST BLOCK: the two harmful shapes (background; commit)
  { block: true, bg: true, cmd: `${PY} -m pytest tests -q --deselect tests/test_a.py > o 2>&1; echo $?; tail o` },
  { block: true, cmd: `${PY} -m pytest tests -q | tail -1 && git commit -m x` },
  { block: true, bg: true, cmd: `${PY} -m pytest tests/test_b.py -q > /dev/null 2>&1; echo $?; ${PY} -m pytest tests -q > f.txt 2>&1; rc=$?; tail -1 f.txt` },
  { block: true, bg: true, cmd: `pytest -q | tail -5` },
  { block: true, bg: true, cmd: `pytest -q; rc=$?; echo $rc` },
  { block: true, bg: true, cmd: `timeout 600 pytest -q | tail -20` },
  { block: true, bg: true, cmd: `npx vitest run; echo done` },
  { block: true, cmd: `pytest -q || true; git commit -am x` },
  { block: true, cmd: `npm test 2>&1 | tail -20 && git push` },
  { block: true, cmd: `py -u src\\widget_test.py | tail -n 4; git -C src commit -m x` },
  { block: true, cmd: `py -3.11 -B lib\\test_parser.py | tail -n 2; git -C lib commit -m wip` },
  { block: true, cmd: `node tests/slow-run-gate.run.js | tail -2 && git add x && git commit -m y` },
  { block: true, cmd: `pytest -q && echo ok; tail out.txt; git commit -m x` },
  // edge cases, one fixture each
  { block: true, bg: true, cmd: `pytest > o 2>&1; rc=$?; [ $rc -eq 0 ] && echo PASS; tail o` },  // background
  { block: true, cmd: `pytest > o; rc=$?; [ $rc -ne 0 ] && echo bad; git commit -m x` },  // not a commit guard
  { block: true, cmd: `pytest > o; rc=$?; [ $rc -eq 0 ] && ${'a && '.repeat(30)}echo; git commit -m x` },  // long && chain, timed
  { block: true, cmd: `(cd repo && pytest -q) 2>&1 | tail -1 && git commit -m x` },  // subshell group
  { block: true, cmd: `{ pytest; } | tail -1; git push` },  // brace group
  { block: true, bg: true, cmd: `pytest -q || exit 0` },  // exit 0 hides it
  { block: true, bg: true, cmd: `cat <<< foo\npytest | tail` },  // here-string is not a heredoc
  { block: true, bg: true, cmd: `pytest | tail; rc=\${PIPESTATUS[1]}; exit $rc` },  // tail's slot
  { block: true, bg: true, cmd: `pytest -q | tail -3; git commit -m "set -o pipefail"` },  // pipefail only in quoted text
  { block: false, bg: true, cmd: `pytest -q > o 2>&1; rc=$?; tail -3 o; exit $rc\n` },  // trailing newline
  { block: false, bg: true, cmd: `pytest -q\n` },  // trailing newline
  { block: false, cmd: `pytest -q && git commit -m x\n# done` },  // trailing comment
  { block: false, bg: true, cmd: `python contest_entries.py > log.txt 2>&1; tail log.txt` },  // not a test file
  { block: false, bg: true, cmd: `python latest_build.py | tail -3` },  // not a test file
  { block: false, bg: true, cmd: `pytest || { echo F; exit 1; }` },  // fail-safe group
  { block: false, bg: true, cmd: `pytest || (echo F; exit 1)` },  // fail-safe subshell
  { block: false, bg: true, cmd: `pytest -q >| out.txt` },  // >| is a redirect
  { block: false, cmd: `git ${'-c a=b '.repeat(60)}status; pytest | tail` },  // long input, no commit
  // MUST ALLOW: a foreground look (the summary line is on screen)
  { block: false, cmd: `pytest -q | tail -5` },
  { block: false, cmd: `npm test 2>&1 | tail -20` },
  { block: false, cmd: `pytest -q; rc=$?; echo $rc` },
  // MUST ALLOW: the safe shapes, in the background and with a commit
  { block: false, bg: true, cmd: `${PY} -I -m pytest tests/unit -q > out.txt 2>&1; rc=$?; tail -n 5 out.txt; exit $rc` },
  { block: false, cmd: `pytest -q > out.txt 2>&1; rc=$?; tail -1 out.txt; if [ $rc -eq 0 ]; then git commit -qm x; fi` },
  { block: false, cmd: `pytest -q > o 2>&1; rc=$?; [ "$rc" -eq 0 ] && git commit -m x` },
  { block: false, cmd: `pytest -q > o 2>&1; rc=$?; tail -1 o; if [ $rc -eq 0 ]; then git add -- a.py b.py && git commit -q -m "x" && git log -1; else echo "NOT committed"; fi` },
  { block: false, cmd: `pytest -q && git commit -m x` },
  { block: false, bg: true, cmd: `set -o pipefail; pytest -q | tail -5` },
  { block: false, bg: true, cmd: `pytest -q | tail -5; rc=\${PIPESTATUS[0]}; exit $rc` },
  { block: false, cmd: `npm test && git push` },
  { block: false, bg: true, cmd: `pytest -q || exit 1` },
  { block: false, bg: true, cmd: `pytest a > a.txt 2>&1; ra=$?; pytest b > b.txt 2>&1; rb=$?; tail -1 a.txt b.txt; exit $((ra|rb))` },
  { block: false, bg: true, cmd: `cd repo && ${PY} -I -m pytest tests/unit -q -x` },
  // MUST ALLOW: a bare background test run (its own exit code is reported)
  { block: false, bg: true, cmd: `pytest -q` },
  // MUST ALLOW: not running tests
  { block: false, bg: true, cmd: `grep -n pytest tests/app/conftest.py | head` },
  { block: false, cmd: `git commit -m "fix: run pytest | tail properly"; git log -1` },
  { block: false, bg: true, cmd: `cat > run.sh <<'EOF'\npytest -q | tail\nEOF\nls` },
  { block: false, bg: true, cmd: `echo "use pytest -q | tail"` },
  { block: false, bg: true, cmd: `ls tests | grep test_ | head` },
  { block: false, bg: true, cmd: `pytest -q | tail -5  # TEST-EXIT-OK just looking` },
  { block: false, cmd: `git status --short; git log --oneline -3` },
];

function selfTest() {
  let fails = 0;
  for (const f of FIXTURES) {
    const t0 = Date.now();
    const r = analyze(f.cmd, !!f.bg);
    const ms = Date.now() - t0;
    if (ms > 200) r.why = (r.why ? r.why + '; ' : '') + 'too slow: ' + ms + ' ms';  // a slow regex would fail open
    const ok = r.flagged === f.block && ms <= 200;
    if (!ok) fails++;
    const label = f.cmd.replace(/\n/g, ' ');
    console.log(`${ok ? 'PASS' : 'FAIL'}  expect=${f.block ? 'BLOCK' : 'ALLOW'} got=${r.flagged ? 'BLOCK' : 'ALLOW'}  ` +
      (label.length > 80 ? label.slice(0, 80) + '...' : label) + (r.why && !ok ? '  [' + r.why + ']' : ''));
  }
  console.log(fails === 0 ? `\nALL ${FIXTURES.length} FIXTURES PASSED` : `\n${fails} FIXTURE(S) FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}

module.exports = { analyze, split, dropHeredocs, RUNNER_RE };

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const guard = setTimeout(() => process.exit(0), 3000);  // fail open on a hang
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { raw += d; });
    process.stdin.on('end', () => {
      try {
        const input = JSON.parse(raw || '{}');
        const ti = input.tool_input || {};
        const r = analyze(ti.command || '', ti.run_in_background === true);
        if (r.flagged) {
          process.stdout.write(JSON.stringify({
            hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
              permissionDecisionReason: MESSAGE(r.why) },
          }));
        }
      } catch (_) {
        // fail open: a bug here must never break the Bash tool
      }
      clearTimeout(guard);
      process.exit(0);
    });
  }
}
