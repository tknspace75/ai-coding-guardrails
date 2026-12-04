#!/usr/bin/env node
// Fixtures for absence-gate.js: batched commands and the read-path tokenizer.
// Run:  node tests/absence-gate-batching.run.js
//
// The suite is deliberately weighted toward FALSE-POSITIVE cases. An advisory hook
// dies of noise, not of misses: a correct hook that fires on benign input still gets
// ignored and switched off.
//
// PLATFORM: Windows + Git Bash only (drive paths, the /c/ mapping, /tmp as the
// Windows temp dir). On any other platform the whole suite prints SKIP and exits 0.
// Cases marked `win: true` also need C:\Program Files (x86) to exist; without it they print SKIP.
//
// STATE: the hook writes its debounce stamps (and may write absence-gate-shape.json)
// in hooks/state/, which is gitignored. Each case uses a fresh session id and removes
// its own stamp right after it runs.

'use strict';

if (process.platform !== 'win32') {
  console.log('SKIP: absence-gate-batching needs Windows + Git Bash');
  process.exit(0);
}

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// The hook NEXT TO this suite, not a hardcoded path, so a run from a git worktree
// tests the copy being edited.
const HOOK = path.join(__dirname, '..', 'absence-gate.js');

// Real, existing paths on any machine that runs this suite (so "exists" cases are genuine):
// the hook itself and this test file, absolute, with forward slashes.
const REAL = HOOK.replace(/\\/g, '/');
const REAL2 = __filename.replace(/\\/g, '/');
// A path that does not exist (no C:/home folder on Windows).
const GHOST = 'C:/home/me/projects/app/data/events.jsonl';
// MSYS spellings of the two above -- the form Git Bash commands actually use.
const REAL_MSYS = '/' + REAL[0].toLowerCase() + REAL.slice(2);
const GHOST_MSYS = '/c/home/me/projects/app/data/events.jsonl';
// A real file in the Windows temp dir, which Git Bash mounts at /tmp. Created here and
// removed at the end, so the /tmp cases never depend on leftovers from another run.
const RAND = Math.random().toString(36).slice(2, 10);
const TMP_NAME = 'absence-gate-fixture-' + RAND + '.txt';
fs.writeFileSync(path.join(os.tmpdir(), TMP_NAME), 'fixture\n');
const TMP_REAL = '/tmp/' + TMP_NAME;
const TMP_GHOST = '/tmp/absence-gate-ghost-' + RAND + '.txt';
// `win: true` cases print SKIP when this folder is missing (see PLATFORM in the header).
const HAS_X86 = fs.existsSync('C:\\Program Files (x86)');
const X86_GHOST = 'C:\\Program Files (x86)\\absence-gate-ghost-' + RAND + '\\ghost.txt';

// The batching shape: wc and tail read a missing path, the find turns up only other
// files, and the echo separators keep the aggregate output non-empty.
const BATCH_CMD =
  'wc -l "' + GHOST + '" 2>/dev/null\n' +
  'echo "== last lines =="\n' +
  'tail -n 5 "' + GHOST + '" 2>/dev/null\n' +
  'echo "== related files =="\n' +
  'find "C:/home/me/projects/app" -name "*.jsonl" 2>/dev/null';
// ...and the output it produces.
const BATCH_OUT =
  '== last lines ==\n' +
  '== related files ==\n' +
  'C:/home/me/projects/app/data/archive.jsonl';

const cases = [
  // ================= THE BATCHING SHAPE =================
  { name: 'batched find+tail+wc, aggregate non-empty', expect: 'fire',
    cmd: BATCH_CMD, out: BATCH_OUT },
  { name: 'batched grep -c where one returns 0', expect: 'fire',
    cmd: 'grep -c foo "' + REAL + '"; echo "---"; grep -c zzz "' + REAL + '"',
    out: '12\n---\n0' },
  { name: 'solo tail on a missing absolute path', expect: 'fire',
    cmd: 'tail -n 5 "' + GHOST + '"', out: '' },
  { name: 'missing path even with large output', expect: 'fire',
    cmd: 'cat "' + REAL + '"; wc -l "' + GHOST + '"', out: 'x'.repeat(5000) },
  // Solo command whose stderr LOUDLY announced the miss: stays silent on purpose,
  // because only SILENT emptiness needs a reminder (see the note at that guard).
  { name: 'solo miss with loud stderr stays silent (by design)', expect: 'silent',
    cmd: 'wc -l "' + GHOST + '"', out: '', stderr: 'wc: no such file' },

  // ============ STILL WORKS (regressions) ============
  { name: 'classic: solo enumerative returns nothing', expect: 'fire',
    cmd: 'grep -rn "neverappears" "C:/home/me/.claude/hooks"', out: '' },
  { name: 'classic: returns literal 0', expect: 'fire',
    cmd: 'grep -c "neverappears" "' + REAL + '"', out: '0' },

  // ============ MUST STAY SILENT (false-positive guards) ============
  { name: 'normal batch, all paths exist, real output', expect: 'silent',
    cmd: 'wc -l "' + REAL + '"; echo "---"; tail -n 2 "' + REAL2 + '"',
    out: '300 absence-gate.js\n---\n{"id":"x"}' },
  { name: 'writing a NEW file is not an absence', expect: 'silent',
    cmd: 'echo hi > "C:/home/me/brand-new-file-xyz.txt"', out: '' },
  { name: 'mkdir on a path that does not exist yet', expect: 'silent',
    cmd: 'mkdir -p "C:/home/me/some-new-dir-xyz"', out: '' },
  { name: 'cp DEST does not exist yet', expect: 'silent',
    cmd: 'cp "' + REAL + '" "C:/home/me/copy-target-xyz.js"', out: '' },
  { name: 'relative missing path is ignored (cwd ambiguity)', expect: 'silent',
    cmd: 'tail -n 5 some/relative/ghost.jsonl', out: '' },
  { name: 'heredoc cat must not fire', expect: 'silent',
    cmd: 'git commit -m "$(cat <<\'EOF\'\nmsg\nEOF\n)"', out: '[master abc] msg' },
  { name: 'data column containing a 0 line, single-line-ish output', expect: 'silent',
    cmd: 'wc -l "' + REAL + '"', out: '300 absence-gate.js' },
  { name: 'hard error stays silent', expect: 'silent',
    cmd: 'grep -rn foo "' + REAL + '"', out: '', stderr: 'grep: command not found' },
  { name: 'MSYS /c/ path that EXISTS must not fire', expect: 'silent',
    cmd: 'wc -l "' + REAL_MSYS + '"', out: '300 absence-gate.js' },
  { name: 'MSYS /c/ path that is genuinely MISSING still fires', expect: 'fire',
    cmd: 'tail -n 5 "/c/home/me/projects/app/data/events.jsonl"', out: '' },
  // Shell metacharacters: the shell expands these before the command runs, so the
  // raw token is never a real path.
  { name: 'glob path must not fire', expect: 'silent',
    cmd: 'cat C:/home/me/.claude/hooks/*.js', out: 'contents' },
  { name: 'unexpanded $VAR path must not fire', expect: 'silent',
    cmd: 'cat "/tmp/$NAME.json"', out: '' },
  { name: 'tilde path must not fire', expect: 'silent',
    cmd: 'tail -n 5 ~/notes-that-do-not-exist.txt', out: '' },
  { name: 'command substitution must not fire', expect: 'silent',
    cmd: 'cat "$(which node)"', out: 'binary' },
  { name: 'non-enumerative, no paths', expect: 'silent',
    cmd: 'npm install', out: '' },

  // ============ FALSE POSITIVES (must stay silent) ============
  // A process substitution around an existing file, for example:
  //   git diff --no-index --stat /c/work/tool.py old.py
  //   diff <(sed 's/^/x/' /c/work/tool.py) <(sed 's/^/x/' old.py)
  // A naive tokenizer reads "/c/work/tool.py)", gluing the ")" that closes the
  // process substitution onto a file that exists. REAL_MSYS stands in for tool.py so
  // this case never depends on a particular file.
  { name: 'process substitution around an existing file', expect: 'silent',
    cmd: 'git diff --no-index --stat ' + REAL_MSYS + ' old.py\n' +
      "diff <(sed 's/^/x/' " + REAL_MSYS + ") <(sed 's/^/x/' old.py)",
    out: ' 2 files changed\n1c1\n< xa\n---\n> xb' },
  { name: 'command substitution $(cat <existing>) must not fire', expect: 'silent',
    cmd: 'echo "$(cat ' + REAL_MSYS + ')" | wc -c', out: '26349' },
  { name: 'subshell (cd .. && cat <existing>) must not fire', expect: 'silent',
    cmd: '(cd C:/home/me && cat ' + REAL_MSYS + ')', out: 'contents' },
  { name: '/tmp file that EXISTS must not fire (Git Bash /tmp = Windows temp dir)', expect: 'silent',
    cmd: 'cat ' + TMP_REAL, out: 'fixture' },
  { name: 'bare /tmp must not fire', expect: 'silent',
    cmd: 'ls -la /tmp | head -n 3', out: 'total 8\ndrwxr-xr-x 1 x 0 Jan 1 .' },
  { name: 'quoted "C:\\Program Files (x86)" that EXISTS must not fire', expect: 'silent', win: true,
    cmd: 'ls -d "C:\\Program Files (x86)"', out: 'C:\\Program Files (x86)' },
  { name: "single-quoted 'C:/Program Files (x86)' that EXISTS must not fire", expect: 'silent', win: true,
    cmd: "ls -d 'C:/Program Files (x86)'", out: 'C:/Program Files (x86)' },
  { name: 'quoted MSYS "/c/Program Files (x86)" that EXISTS must not fire', expect: 'silent', win: true,
    cmd: 'ls -d "/c/Program Files (x86)"', out: '/c/Program Files (x86)' },

  // ============ NEGATIVE CONTROLS (a real miss MUST still fire) ============
  // `reports` pins WHICH path fired. A naive tokenizer can fire on a missing quoted (x86)
  // path for the fragment "C:\Program", so fire/silent alone could pass for the wrong reason.
  { name: 'missing /c/ path in a process substitution fires, paren NOT glued on', expect: 'fire',
    cmd: "diff <(sed 's/^/x/' " + GHOST_MSYS + ") <(sed 's/^/x/' b.py)", out: '0a1\n> xb',
    reports: [GHOST_MSYS] },
  { name: '$(cat <missing>) inside double quotes still fires', expect: 'fire',
    cmd: 'echo "$(cat ' + GHOST_MSYS + ')" | wc -c', out: '1', reports: [GHOST_MSYS] },
  { name: '/tmp file that is genuinely MISSING still fires', expect: 'fire',
    cmd: 'tail -n 5 ' + TMP_GHOST, out: '', reports: [TMP_GHOST] },
  { name: 'both shapes at once: only the missing /tmp side fires', expect: 'fire',
    cmd: 'diff <(sort ' + TMP_REAL + ') <(sort ' + TMP_GHOST + ')', out: '1d0\n< fixture',
    reports: [TMP_GHOST] },
  { name: 'missing quoted (x86) path fires with the FULL path as written', expect: 'fire',
    cmd: 'cat "' + X86_GHOST + '"', out: '', reports: [X86_GHOST] },
  { name: 'a quoted path keeps its parentheses when checked', expect: 'fire',
    cmd: 'cat "C:/home/me/absence-gate-ghost(' + RAND + ')/x.txt"', out: '',
    reports: ['C:/home/me/absence-gate-ghost(' + RAND + ')/x.txt'] },

  // ============ REPLAY-MEASURED CLASSES (must stay silent) ============
  // Shapes taken from a replay of real Bash calls through findMissingReadPaths().
  { name: 'nested quotes in "$( )": quoted path with a space, not its first word', expect: 'silent', win: true,
    cmd: 'echo "total: $(find "C:/Program Files (x86)" -maxdepth 0 | wc -l)"', out: 'total: 1' },
  { name: 'nested quotes in "$( )": no ")" glued onto the path', expect: 'silent',
    cmd: 'echo " <img tags: $(grep -oc "<img" ' + TMP_REAL + ')"', out: ' <img tags: 0' },
  { name: 'URL is not a drive path ("https://x" is not "s://x")', expect: 'silent',
    cmd: 'grep -c "https://example.com" "' + REAL + '"', out: '3' },
  { name: 'unquoted URL in a read segment', expect: 'silent',
    cmd: 'grep -rn http://localhost:8000 "' + REAL + '"', out: 'x:1:http://localhost:8000' },
  { name: 'grep pattern that looks like a root path ("/backups/")', expect: 'silent',
    cmd: 'grep -rn "/backups/" "' + REAL + '"', out: 'x:1:/backups/' },
  // sed alone is not a read verb, so the pattern sits inside diff <( ) as in the replay.
  { name: 'quoted sed address with spaces is not a path', expect: 'silent',
    cmd: "diff <(sed '/return 0 if args else 2/d' \"" + REAL + '") "' + REAL + '"', out: '2d1\n< x' },
  { name: '2> /dev/null is not a missing read', expect: 'silent',
    cmd: 'grep -c foo "' + REAL + '" 2> /dev/null', out: '3' },
  { name: 'Git-install path (/usr/bin/bash) is assumed present', expect: 'silent',
    cmd: 'ls /usr/bin/bash', out: '/usr/bin/bash' },
  { name: 'remote-looking /home path is assumed present (node cannot resolve it)', expect: 'silent',
    cmd: 'cat /home/nobody/.bashrc', out: 'x' },
  { name: 'bare drive root /c is assumed present', expect: 'silent',
    cmd: 'ls /c', out: 'Users' },
  { name: 'single-letter Windows switch (/i) is not a missing drive', expect: 'silent',
    cmd: 'grep -c x "' + REAL + '" /i', out: '3' },
  // ============ EXISTENCE-GUARDED READS (the command already handles absence) ============
  { name: 'if [ -e X ]; then cat X -- missing X is not flagged', expect: 'silent',
    cmd: 'if [ -e ' + GHOST_MSYS + ' ]; then echo "present: $(cat ' + GHOST_MSYS + ')"; else echo absent; fi',
    out: 'absent' },
  { name: '[[ -f "X" ]] && tail X -- quoted guard, missing X is not flagged', expect: 'silent',
    cmd: '[[ -f "' + GHOST + '" ]] && tail -n 2 "' + GHOST + '"; echo done', out: 'done' },
  { name: 'test -s X || echo; wc -l X -- negation-free test form', expect: 'silent',
    cmd: 'test -s ' + TMP_GHOST + ' || echo empty; wc -l ' + TMP_GHOST + ' 2>/dev/null; echo done', out: 'empty\ndone' },
  { name: 'test -e X; with the ";" touching X still guards X', expect: 'silent',
    cmd: 'test -e ' + TMP_GHOST + '; echo "size: $(wc -c < ' + TMP_GHOST + ')"', out: 'size: ' },
  { name: 'guard on X does NOT cover a different missing path Y', expect: 'fire',
    cmd: 'if [ -e ' + GHOST_MSYS + ' ]; then cat ' + GHOST_MSYS + '; fi; tail -n 1 ' + TMP_GHOST,
    out: '', reports: [TMP_GHOST] },
  { name: 'guard spelled differently (C:/ vs /c/) still fires -- exact match only', expect: 'fire',
    cmd: '[ -e ' + GHOST_MSYS + ' ] && echo y; cat ' + GHOST, out: 'y', reports: [GHOST] },
  // ============ BACKTICKS AND PREFIXED READS ============
  { name: 'missing path inside backticks fires, no backtick glued on', expect: 'fire',
    cmd: 'echo "n=`wc -l < ' + GHOST_MSYS + '`"', out: 'n=', reports: [GHOST_MSYS] },
  { name: 'existing path inside backticks stays silent', expect: 'silent',
    cmd: 'echo "n=`wc -l < ' + REAL_MSYS + '`"', out: 'n=500' },
  { name: 'sudo cat <missing> fires', expect: 'fire',
    cmd: 'sudo cat ' + GHOST_MSYS, out: '', reports: [GHOST_MSYS] },
  { name: 'VAR=val grep <missing> fires', expect: 'fire',
    cmd: 'LC_ALL=C grep -c x "' + GHOST + '"; echo done', out: 'done', reports: [GHOST] },
  { name: 'if grep -q x <missing>; then ... fires (read in a condition)', expect: 'fire',
    cmd: 'if grep -q x ' + GHOST_MSYS + '; then echo hit; fi; echo done', out: 'done', reports: [GHOST_MSYS] },
  { name: 'time wc -l <existing> stays silent', expect: 'silent',
    cmd: 'time wc -l "' + REAL + '"', out: '500 x' },
  { name: 'a prefix word inside echo text does not arm a read', expect: 'silent',
    cmd: 'echo "use sudo cat ' + GHOST_MSYS + ' to inspect"', out: 'use sudo cat x' },
  // ============ APOSTROPHES IN QUOTED PATHS, PREFIXES WITH AN ARGUMENT ============
  { name: 'missing double-quoted path holding an apostrophe fires, whole', expect: 'fire',
    cmd: 'cat "C:/home/me/Alex\'s ghost ' + RAND + '/x.md"', out: '',
    reports: ["C:/home/me/Alex's ghost " + RAND + '/x.md'] },
  { name: 'a stray apostrophe after quoted paths does not break their check', expect: 'silent', win: true,
    cmd: 'cat "' + TMP_REAL + '" "C:/Program Files (x86)" # it\'s fine', out: 'fixture' },
  { name: 'single-quoted path holding a double quote is taken whole', expect: 'fire',
    cmd: "cat 'C:/home/me/say \"hi\" " + RAND + ".txt'", out: '',
    reports: ['C:/home/me/say "hi" ' + RAND + '.txt'] },
  { name: 'a " inside a single-quoted grep pattern does not hide the real path', expect: 'fire',
    cmd: "grep -n '^@app.get(\"/api' \"" + GHOST + "\" | head -8", out: '', reports: [GHOST] },
  { name: 'a backslash pattern "\\[\\[" does not hide the path after it', expect: 'fire',
    cmd: 'grep -c "\\[\\[" "' + GHOST + '"', out: '0', reports: [GHOST] },
  { name: 'a "$VAR" pattern does not hide the quoted path after it', expect: 'fire',
    cmd: 'grep -c "$PAT" "' + GHOST + '"', out: '0', reports: [GHOST] },
  { name: 'nested quotes in "$( )" with a spaced path still checked whole', expect: 'fire',
    cmd: 'echo "n: $(find "C:/home/me/ghost dir ' + RAND + '" -type f | wc -l)"', out: 'n: 0',
    reports: ['C:/home/me/ghost dir ' + RAND] },
  { name: "an apostrophe inside plain double-quoted text does not hide a later path", expect: 'fire',
    cmd: 'grep -c "the user\'s" "' + GHOST + '" \'z\'', out: '0', reports: [GHOST] },
  { name: 'sudo -u alex cat <missing> fires', expect: 'fire',
    cmd: 'sudo -u alex cat ' + GHOST_MSYS, out: '', reports: [GHOST_MSYS] },
  { name: 'nice -n 5 tail <missing> fires', expect: 'fire',
    cmd: 'nice -n 5 tail -n 1 ' + GHOST_MSYS + '; echo done', out: 'done', reports: [GHOST_MSYS] },
  { name: 'sudo -E cat <missing> fires (flag without an argument)', expect: 'fire',
    cmd: 'sudo -E cat ' + GHOST_MSYS, out: '', reports: [GHOST_MSYS] },
  { name: 'sudo -u alex cat <existing> stays silent', expect: 'silent',
    cmd: 'sudo -u alex cat ' + REAL_MSYS, out: 'x' },

  // ============ HEREDOC BODIES ARE DATA (for example a commit message) ============
  { name: 'backticked example path in a heredoc commit message is not a read', expect: 'silent',
    cmd: "git commit -q -F - <<'EOF'\nfix: example `` echo \"n=`wc -l < /c/x`\" `` in prose\ncat " + GHOST_MSYS + " is also prose\nEOF\necho ok",
    out: 'ok' },
  { name: '<<- heredoc with tab-indented delimiter is skipped too', expect: 'silent',
    cmd: 'cat > ' + TMP_REAL + ' <<-EOF\n\tcat ' + GHOST_MSYS + '\n\tEOF\necho ok', out: 'ok' },
  { name: 'a real read AFTER the heredoc ends is still checked', expect: 'fire',
    cmd: "cat > " + TMP_REAL + " <<'EOF'\ncat " + GHOST_MSYS + "\nEOF\ntail -n 1 " + TMP_GHOST, out: '',
    reports: [TMP_GHOST] },
  { name: 'a herestring (<<<) is not a heredoc', expect: 'fire',
    cmd: 'grep -c x <<< "abc"\ncat ' + GHOST_MSYS, out: '0', reports: [GHOST_MSYS] },
  { name: 'quoted path glued to an unquoted suffix is ONE word (suffix not read alone)', expect: 'silent',
    cmd: 'ls "' + path.dirname(REAL) + '"/c/absence-gate-ghost-' + RAND, out: 'x' },
  { name: 'escaped space: /c/Program\\ Files is not the path "/c/Program\\"', expect: 'silent',
    cmd: 'ls /c/Program\\ Files', out: 'Git' },

  // ============ REPLAY NEGATIVE CONTROLS (a real miss MUST still fire) ============
  { name: 'nested quotes in "$( )": a MISSING quoted path still fires, whole', expect: 'fire',
    cmd: 'python x.py --ids "$(cat "' + GHOST + '" | tr "\\n" ",")"', out: 'ok',
    reports: [GHOST] },
  { name: 'URL beside a MISSING path: only the path is named', expect: 'fire',
    cmd: 'grep -c "https://example.com" "' + GHOST + '"', out: '0', reports: [GHOST] },
  { name: '> /dev/null beside a MISSING path: only the path is named', expect: 'fire',
    cmd: 'grep -q foo "' + GHOST + '" > /dev/null 2>&1', out: '', reports: [GHOST] },
];

let pass = 0, fail = 0, skip = 0;
try {
for (const c of cases) {
  if (c.win && !HAS_X86) {
    skip++;
    console.log(`SKIP  ${c.name}  (needs C:\\Program Files (x86))`);
    continue;
  }
  // fresh session id per case so the 3-min debounce never masks a result
  const sid = 'test' + Math.random().toString(36).slice(2, 10);
  const payload = {
    session_id: sid,
    tool_name: 'Bash',
    tool_input: { command: c.cmd },
    tool_response: { stdout: c.out, stderr: c.stderr || '' },
  };
  const r = spawnSync('node', [HOOK], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 10000 });
  const fired = (r.stdout || '').includes('ABSENCE-GATE');
  const got = fired ? 'fire' : 'silent';
  // The paths the hook actually named, for `reports` and for the FAIL line.
  let reported = [];
  try {
    const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    // Each path is fenced in backticks by the hook's asData() (untrusted data in the message).
    const m = /THE PATH THAT DOES NOT EXIST \(data\): ([^\n]*)/.exec(ctx);
    if (m) reported = m[1].split(' , ').map((p) => p.replace(/^`|`$/g, ''));
  } catch (e) { /* silent run: no JSON on stdout */ }
  const pathsOk = !c.reports || JSON.stringify(reported) === JSON.stringify(c.reports);
  const ok = got === c.expect && pathsOk;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}  expected=${c.expect} got=${got}` +
    (ok ? '' : '  reported=' + JSON.stringify(reported) +
      (c.reports ? ' wanted=' + JSON.stringify(c.reports) : '')));
  // clean the debounce stamp this case just wrote
  try { fs.unlinkSync(path.join(__dirname, '..', 'state', 'absence-gate-' + sid + '.stamp')); } catch (e) {}
}
} finally {
  try { fs.unlinkSync(path.join(os.tmpdir(), TMP_NAME)); } catch (e) { /* already gone */ }
}
console.log(`\n${pass} passed, ${fail} failed` + (skip ? `, ${skip} skipped` : ''));
process.exit(fail ? 1 : 0);
