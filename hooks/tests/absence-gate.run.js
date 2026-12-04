#!/usr/bin/env node
// Regression fixtures for absence-gate.js. Re-run after ANY edit to that hook.
//   node tests/absence-gate.run.js   (from hooks/)
//
// Each case pipes a synthetic PostToolUse payload to the hook and asserts whether
// the advisory fires. Every case uses a DISTINCT session_id on purpose: the hook
// debounces per session, so sharing one id would make case 11 onward silently pass
// for the WRONG reason (debounced, not correctly-skipped) -- a false green.
//
// The response SHAPES below are deliberately varied (bare string, {stdout},
// {output}, {content:[{text}]}) because the real runtime shape of tool_response is
// not documented. Passing these proves the EXTRACTOR handles every plausible shape;
// it does NOT prove which one the runtime actually sends. Only a live capture of the
// payload proves that.

'use strict';
const { execFileSync } = require('child_process');
const path = require('path');

const HOOK = path.join(__dirname, '..', 'absence-gate.js');
let pass = 0;
let fail = 0;

// IDEMPOTENCY: the hook debounces per session via a stamp file in hooks/state/
// (gitignored). Those stamps would SURVIVE the suite, so a second run inside the
// 3-minute window would suppress every fire-expected case (s01-s10 plus sdbnc) and
// report false failures while the code is correct. The stamps of THIS suite's own
// session ids (s01, s03a, sdbnc, ...) are cleared before the run and again after it;
// stamps of real sessions in the same folder are never touched.
//
// PLATFORM: written for Windows + Git Bash. Case 31 needs C:\Program Files (x86), and
// case 30 needs /tmp to be the temp dir; off that platform they print SKIP.
const fsx = require('fs');
const osx = require('os');
const STAMPS = path.join(__dirname, '..', 'state');
const OWN_STAMP = /^absence-gate-(?:s\d+[a-z]?|sdbnc)\.stamp$/;
function clearOwnStamps() {
  try {
    for (const f of (fsx.existsSync(STAMPS) ? fsx.readdirSync(STAMPS) : [])) {
      if (OWN_STAMP.test(f)) {
        try { fsx.unlinkSync(path.join(STAMPS, f)); } catch (e) { /* ignore */ }
      }
    }
  } catch (e) { /* ignore */ }
}
clearOwnStamps();
const IS_WIN = process.platform === 'win32';
let skip = 0;
function skipCase(name, why) { skip++; console.log('  SKIP  ' + name + '  (' + why + ')'); }

function run(name, payload, expectFire) {
  let out = '';
  try {
    out = execFileSync('node', [HOOK], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      timeout: 10000,
    });
  } catch (e) {
    out = 'HOOK_CRASHED: ' + (e && e.message);
  }
  const fired = out.indexOf('ABSENCE-GATE') !== -1;
  const crashed = out.indexOf('HOOK_CRASHED') !== -1;
  const ok = !crashed && fired === expectFire;
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else {
    fail++;
    console.log('  FAIL  ' + name + '  (expected fire=' + expectFire + ', got fire=' + fired +
      (crashed ? ', CRASHED' : '') + ')');
  }
}

function bash(sid, cmd, resp) {
  return { session_id: sid, tool_name: 'Bash', tool_input: { command: cmd }, tool_response: resp };
}

console.log('absence-gate.js fixtures\n');
const TMP_FIXTURE = 'absence-gate-fixture-' + process.pid + '.txt';
try {

// ---- MUST FIRE: enumerative + empty-ish -------------------------------------
run('1  pipe to grep, empty stdout (empty filtered listing)',
  bash('s01', 'ls some/dir | grep -i "nosuchname"', { stdout: '', stderr: '' }), true);

run('2  grep -c returns literal 0 (a literal 0 count)',
  bash('s02', 'grep -c "status" records_writer.py', { stdout: '0\n', stderr: '' }), true);

run('3  git log empty',
  bash('s03', 'git log --oneline -- some/path', { stdout: '   \n ', stderr: '' }), true);

// git GLOBAL FLAGS between `git` and the subcommand. A regex that requires them
// adjacent never matches `git -C <path> log`. These lock in the tolerant form.
run('3a git -C <path> log empty (the common form)',
  bash('s03a', 'git -C "C:/work/repo" log --oneline -- no/such/path', { stdout: '', stderr: '' }), true);
run('3b git --no-pager log empty',
  bash('s03b', 'git --no-pager log --oneline -- nope', { stdout: '', stderr: '' }), true);
run('3c git -c key=val branch empty',
  bash('s03c', 'git -c core.pager=cat branch --list zzz', { stdout: '', stderr: '' }), true);
run('3d git -C <path> status --porcelain empty (clean tree)',
  bash('s03d', 'git -C "C:/work/repo" status --porcelain', { stdout: '', stderr: '' }), true);
run('3e git -C <path> COMMIT must still NOT fire',
  bash('s03e', 'git -C "C:/work/repo" commit -m "msg"', { stdout: '', stderr: '' }), false);
run('3f git -C <path> push must still NOT fire',
  bash('s03f', 'git -C "C:/work/repo" push origin HEAD', { stdout: '', stderr: '' }), false);

run('4  sqlite3 SELECT empty',
  bash('s04', 'sqlite3 records.db "SELECT DISTINCT status FROM records"', { stdout: '', stderr: '' }), true);

run('5  Grep tool, no matches',
  { session_id: 's05', tool_name: 'Grep', tool_input: { pattern: 'nonexistent' },
    tool_response: 'No matches found' }, true);

run('6  Glob tool, no files',
  { session_id: 's06', tool_name: 'Glob', tool_input: { pattern: '**/*.nope' },
    tool_response: { output: 'No files found' } }, true);

run('7  rg empty, bare-string response shape',
  bash('s07', 'rg "nonexistent_symbol" .', ''), true);

run('8  find empty, content[] response shape',
  bash('s08', 'find . -name "*.absent"', { content: [{ type: 'text', text: '' }] }), true);

run('9  PowerShell Get-ScheduledTask empty',
  bash('s09', 'Get-ScheduledTask -TaskPath "\\MyJobs\\*"', { stdout: '', stderr: '' }), true);

run('10 which returns nothing',
  bash('s10', 'which somemissingbinary', { stdout: '', stderr: '' }), true);

// ---- MUST NOT FIRE: not enumerative (the NOISE guard) ------------------------
run('11 mkdir -p, empty output (benign action)',
  bash('s11', 'mkdir -p /tmp/x', { stdout: '', stderr: '' }), false);

run('12 cp, empty output',
  bash('s12', 'cp a.txt b.txt', { stdout: '', stderr: '' }), false);

run('13 git commit, empty output',
  bash('s13', 'git commit -m "msg"', { stdout: '', stderr: '' }), false);

run('14 python script whose PATH contains the word find',
  bash('s14', 'python C:/work/findings/run_report.py', { stdout: '', stderr: '' }), false);

run('15 sqlite3 INSERT (a write, not a read)',
  bash('s15', 'sqlite3 t.db "INSERT INTO x VALUES (1)"', { stdout: '', stderr: '' }), false);

run('16 echo of a path containing ls',
  bash('s16', 'echo "tools/lsblk_notes.txt"', { stdout: '', stderr: '' }), false);

// ---- MUST NOT FIRE: enumerative but NOT empty --------------------------------
run('17 grep -c returns 12',
  bash('s17', 'grep -c foo bar.py', { stdout: '12\n', stderr: '' }), false);

run('18 ls with real results',
  bash('s18', 'ls -1 *.js', { stdout: 'a.js\nb.js\n', stderr: '' }), false);

run('19 grep -c returns 10 (not the bare 0)',
  bash('s19', 'grep -c foo bar.py', { stdout: '10', stderr: '' }), false);

// ---- MUST NOT FIRE: broken command, not an absence finding -------------------
run('20 ls of a missing dir (hard error)',
  bash('s20', 'ls /no/such/dir', { stdout: '', stderr: 'ls: /no/such/dir: No such file or directory' }), false);

run('21 sqlite3 no such table',
  bash('s21', 'sqlite3 t.db "SELECT * FROM nope"', { stdout: 'Error: no such table: nope', stderr: '' }), false);

run('22 command not found',
  bash('s22', 'grep foo bar', { stdout: 'bash: grep: command not found', stderr: '' }), false);

// ---- MUST NOT FIRE: interrupted command (an observed field, not a documented one) ----
// The `interrupted` field matches what the Claude Code app sends; it can change between versions.
run('20b interrupted command, empty stdout means nothing',
  bash('s20b', 'grep -r "x" .', { stdout: '', stderr: '', interrupted: true }), false);

// ---- interrupted: false, empty result: MUST still fire -----------------------
run('20c Bash shape with interrupted: false, no match',
  bash('s20c', 'ls | grep -i nope',
    { stdout: '', stderr: '', interrupted: false }), true);

// ---- MUST NOT FIRE: fail-open on junk ---------------------------------------
run('23 unknown response shape (fail open, silent)',
  bash('s23', 'grep foo bar', { weird: { nested: 1 } }), false);

run('24 null response',
  bash('s24', 'grep foo bar', null), false);

run('25 empty payload',
  {}, false);

run('26 unrelated tool',
  { session_id: 's26', tool_name: 'Edit', tool_input: { file_path: 'x.py' }, tool_response: { stdout: '' } }, false);

// ---- debounce: same session twice, second must be suppressed ----------------
run('27 debounce first fire (same session)',
  bash('sdbnc', 'grep -r "zzz" .', { stdout: '', stderr: '' }), true);
run('28 debounce second fire within 3min MUST be suppressed',
  bash('sdbnc', 'grep -r "yyy" .', { stdout: '', stderr: '' }), false);

// ---- false positives: an EXISTING path read in these shapes -------
// End-to-end guards for the tokenizer's two main false-positive classes, so this suite
// catches a regression on its own. The path-by-path assertions (WHICH path fired) live in
// absence-gate-batching.run.js.
const HOOK_MSYS = HOOK.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, d) => '/' + d.toLowerCase());
try { fsx.writeFileSync(path.join(osx.tmpdir(), TMP_FIXTURE), 'fixture\n'); } catch (e) { /* case 30 fails loudly */ }
run('29 process substitution around an existing file (the glued ")" case)',
  bash('s29', "diff <(sed 's/^/x/' " + HOOK_MSYS + ") <(sed 's/^/x/' old.py)",
    { stdout: '1c1\n< xa\n---\n> xb', stderr: '' }), false);
if (IS_WIN || osx.tmpdir() === '/tmp') {
  run('30 /tmp file that exists (Git Bash /tmp is the Windows temp dir)',
    bash('s30', 'cat /tmp/' + TMP_FIXTURE, { stdout: 'fixture', stderr: '' }), false);
} else skipCase('30 /tmp file that exists', 'the temp dir is not /tmp here');
if (IS_WIN) {
  run('31 quoted path with spaces and parentheses that exists',
    bash('s31', 'ls -d "C:\\Program Files (x86)"', { stdout: 'C:\\Program Files (x86)', stderr: '' }), false);
} else skipCase('31 quoted path with spaces and parentheses that exists', 'Windows only');
run('32 negative control: a missing /tmp file still fires',
  bash('s32', 'tail -n 5 /tmp/absence-gate-ghost-' + process.pid + '.txt', { stdout: '', stderr: '' }), true);
run('33 negative control: a missing /c/ path inside a process substitution still fires',
  bash('s33', "diff <(sed 's/^/x/' /c/home/me/absence-gate-ghost-" + process.pid + ".py) <(sed 's/^/x/' b.py)",
    { stdout: '0a1\n> xb', stderr: '' }), true);
// The two loudest classes the transcript replay found beyond those two.
run('34 grep pattern that looks like a root path ("/backups/") must not fire',
  bash('s34', 'grep -rn "/backups/" "' + HOOK + '"', { stdout: 'x:1:/backups/', stderr: '' }), false);
run('35 a URL is not a drive path ("https://x" is not "s://x")',
  bash('s35', 'grep -c "https://example.com" "' + HOOK + '"', { stdout: '3', stderr: '' }), false);
// The common shape: the read is a $( ) inside the guarded branch.
run('36 read guarded by [ -e X ] is not flagged when X is missing',
  bash('s36', 'if [ -e /tmp/absence-gate-ghost-' + process.pid + '.lock ]; then echo "lock: $(cat /tmp/absence-gate-ghost-' +
    process.pid + '.lock)"; else echo "no lock"; fi', { stdout: 'no lock', stderr: '' }), false);
run('37 sudo read and a backtick read of a missing path both fire',
  bash('s37', 'sudo cat /c/home/me/absence-gate-ghost-' + process.pid + '.txt; echo "n=`wc -l < /tmp/absence-gate-ghost-' +
    process.pid + '.txt`"', { stdout: 'n=', stderr: '' }), true);
run('38 apostrophe in a quoted path, and sudo -u alex, are both checked',
  bash('s38', 'cat "C:/home/me/Alex\'s ghost ' + process.pid + '/x.md" 2>/dev/null; sudo -u alex cat /c/home/me/absence-gate-ghost-' +
    process.pid + '.txt; echo done', { stdout: 'done', stderr: '' }), true);
} finally {
  try { fsx.unlinkSync(path.join(osx.tmpdir(), TMP_FIXTURE)); } catch (e) { /* ignore */ }
  clearOwnStamps();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed' + (skip ? ', ' + skip + ' skipped' : ''));
process.exit(fail === 0 ? 0 : 1);
