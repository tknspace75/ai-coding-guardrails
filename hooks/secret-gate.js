#!/usr/bin/env node
// secret-gate.js -- PreToolUse hook (Bash|Read|Grep|PowerShell): BLOCKS wholesale dumps of files
// known to contain live credentials, BEFORE the output can reach the transcript.
//
// WHY THIS EXISTS:
// Printing a whole parsed config object to read a single value, for example
//   python -c "print(json.dumps(cfg['db']))"   (to read one host name)
// puts every nested field in the session transcript, including any API key nested inside it.
// Nothing in the output marks that as a leak, so without a mechanical check it goes unnoticed.
//
// WHY A BLOCKING HOOK AND NOT ANOTHER RULE:
// A written rule can only ask the model to watch its output for keys before showing it.
// That is an attention control with no mechanical backing, and attention
// fails under task focus. Per the enforcement ladder, a check that attention cannot hold
// belongs at a layer that runs every time.
//
// THE TWO REASONING ERRORS THIS TARGETS:
//   1. A file's name and role decide whether it is treated as secret, not what is inside it.
//      A file named for app settings is filed as "config", so it never enters the mental
//      "secrets" bucket. A short list of known secret files tends to be treated as exhaustive.
//   2. A CONTAINER gets dumped to read a SCALAR. One field is needed and the whole
//      object is printed. This hook denies the container dump and names the scalar fix.
//
// DESIGN:
//   - deny, not ask. "deny" refuses the call and returns the reason to Claude. It does NOT
//     prompt the user (if permission prompts are off, "ask" would not stop anything;
//     forge-gate.js avoids "ask" for the same reason).
//   - fail-CLOSED on the DECISION: if a command touches a registry file and is not clearly
//     a safe shape, deny. Safety-critical paths fail closed.
//   - fail-CLOSED on a CRASH too (see failClosed below).
//   - never echoes file contents, matched values, or command text into any log.
//
// KNOWN GAPS: this gate only sees the built-in Read, Grep, Bash and PowerShell tools. Other
// tools that can surface file contents are not inspected, because a PreToolUse hook only
// inspects the tools it is wired for. Within Grep, the content check covers only some search
// shapes; the rest are checked by name only. secret-leak-detector.js (PostToolUse) is the
// only net under those paths. Do not assume a file is safe merely because this gate did not
// fire. The hang guard only recognises UNC paths; a network location reached any other way
// looks local, so a hung mount can still block a synchronous file call past the 3 s timer.

'use strict';

const fs = require('fs');
const path = require('path');

// FAIL-CLOSED: when this gate errors or runs past its 3 s timer it BLOCKS the call.
// Exit 2 blocks on PreToolUse even if the message is lost. Failures this code cannot catch
// (Node missing, a syntax error, a hang) are up to the settings.json entry that wires the
// hook, which lives in your own Claude Code config, not in this file. Recommended wiring:
// onFailure "block" (onFailure, Claude Code hooks docs, v2.1.295+; see the "Command hook
// fields" table) on the Bash|Read|Grep entry, and a hook timeout ABOVE 3 s so the timer
// below fires before the harness kills the hook. The PowerShell entry should have NO
// onFailure, on purpose, to keep a repair path: if Node cannot start at all, PowerShell
// still runs so a session can repair. Repair path when only this script is broken: Edit
// and Write. The timer cannot fire during synchronous work, so UNC (\\ or //) paths are
// skipped before any synchronous file call (see the HANG GUARD below); other network paths
// are not detected (see KNOWN GAPS).
function failClosed(why) {
  try {
    process.stderr.write(
      'secret-gate.js BLOCKED this call because the gate itself failed (' + why + '), not because ' +
      'the call looked unsafe. Credential-dump protection could not run. Tell the user; fix the gate ' +
      'only if they ask (Edit and Write still work), then re-run the fixtures: node ' +
      JSON.stringify(path.join(__dirname, 'tests', 'secret-gate.run.js')) + ' ' +
      JSON.stringify(path.join(__dirname, 'tests', 'secret-gate.cases.jsonl')) + ' ' +
      JSON.stringify(path.join(__dirname, 'secret-gate.js')));
  } catch (_) { /* exit 2 still blocks */ }
  process.exit(2);
}

const guard = setTimeout(() => failClosed('it ran past its 3 s limit'), 3000);

// ---------------------------------------------------------------------------
// CONTENT-BASED DETECTION.
//
// WHY: the registry below is a NAME list. A file such as app/settings.yaml can
// hold a live token while its name matches nothing in the registry and gives no hint it
// holds a credential. That is reasoning error 1 above in another form: a name list
// classifies by NAME.
//
// Extending the name list would fix exactly one filename and leave the class open.
// So: when the target is an identifiable FILE, look at what is actually IN it and
// decide from that. Name-matching stays as a cheap first pass and as the only
// available signal for un-parseable Bash commands.
//
// SAFETY: this reads files but NEVER emits, logs, or echoes their contents. It
// returns a boolean. Bounded by size cap + read cap + per-file try/catch so a
// throw can never escape into the gate that fronts every Bash/Read/Grep/PowerShell call.
// ---------------------------------------------------------------------------

const MAX_PEEK_FILE_BYTES = 2 * 1024 * 1024;  // do not peek at files larger than this
const MAX_PEEK_READ_BYTES = 256 * 1024;       // and only read this much of one
const MAX_PEEK_FILES = 5;                     // cap paths extracted from one Bash/PowerShell command

// Credential-shaped CONTENT. Two families:
//   (a) branded provider keys -- distinctive prefixes, near-zero false positives.
//   (b) UNBRANDED: a key-like field name followed by a long opaque value. This
//       family catches a self-issued local token with no vendor prefix, which
//       every branded pattern misses.
// Value charset deliberately EXCLUDES '.' and '$' and '{' so that
// `apiKey: process.env.FOO` and `token: "${VAR}"` do not match -- those are
// references, not secrets.
const BRANDED_CONTENT = [
  'AIzaSy[A-Za-z0-9_\\-]{20,}',
  'gsk_[A-Za-z0-9]{40,}',
  'sk-ant-[A-Za-z0-9_\\-]{20,}',
  'sk-[a-f0-9]{32,}',
  'AKIA[A-Z0-9]{16}',
  'sk_live_[A-Za-z0-9]{20,}',
  'xox[bpsa]-[0-9A-Za-z\\-]{10,}',
  'ghp_[A-Za-z0-9]{30,}',
  'github_pat_[A-Za-z0-9_]{30,}',
];
const PEM_HEADER = '-----BEGIN [A-Z ]*PRIVATE KEY-----';
// (b) unbranded: <key-ish name> <: or => <20+ opaque chars>
const UNBRANDED_NAME =
  '["\'`]?(?:api[_-]?key|apikey|secret|secret[_-]?key|token|auth[_-]?token|access[_-]?key' +
    '|client[_-]?secret|password|passwd|private[_-]?key)["\'`]?\\s*[:=]\\s*["\'`]?';
const UNBRANDED_VALUE = '[A-Za-z0-9_\\-+/]{20,}';
const CREDENTIAL_CONTENT_RE = new RegExp(
  BRANDED_CONTENT.concat([PEM_HEADER, UNBRANDED_NAME + UNBRANDED_VALUE]).join('|'), 'i');

// The FILE PEEK (Read, content-mode Grep, printing commands) uses this narrower test. It skips
// three shapes that are common in ordinary code and docs; a real key still matches.
//   - a bare PEM header with no key body (security logs, tests, docs). A real key has a base64
//     body after it: plain lines, or the \n-escaped form inside service-account JSON.
//     Optional "Name: value" header lines are matched ONE LINE AT A TIME (a value cannot
//     contain a line break or a backslash, and only line breaks separate them), so there is
//     exactly one way to split the text and the match time stays linear on hostile input.
//   - an unbranded value that is a function call: `token = verifyCronToken(`.
//   - an unbranded value that is an env-var NAME (all caps with underscores, e.g. CRON_SECRET).
const BRANDED_CONTENT_RE = new RegExp(BRANDED_CONTENT.join('|'), 'i');
const PEM_WITH_BODY_RE = new RegExp(
  PEM_HEADER + '(?:\\s|\\\\n)*(?:[A-Za-z-]+:[^\\r\\n\\\\]*(?:\\r?\\n|\\\\n)(?:\\s|\\\\n)*)*[A-Za-z0-9+/=]{40,}');
const UNBRANDED_G = new RegExp(UNBRANDED_NAME + '(' + UNBRANDED_VALUE + ')', 'gi');
const ENV_NAME_RE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;  // case-sensitive on purpose
function looksCredentialContent(text) {
  if (BRANDED_CONTENT_RE.test(text) || PEM_WITH_BODY_RE.test(text)) return true;
  for (const m of text.matchAll(UNBRANDED_G)) {
    if (text.charAt(m.index + m[0].length) === '(') continue;
    if (ENV_NAME_RE.test(m[1])) continue;
    return true;
  }
  return false;
}

// Returns true only if p is a readable regular file whose head contains
// credential-shaped content. Any error, any doubt -> false (never blocks on a
// guess; the name registry still covers the known-dangerous set).
function fileLooksCredentialBearing(p) {
  let fd = null;
  try {
    if (!p || typeof p !== 'string') return false;
    // HANG GUARD.
    // This function does SYNCHRONOUS fs I/O inside a hook that fronts every
    // Bash/Read/Grep/PowerShell call. The module's 3s `guard` is a setTimeout -- and a
    // setTimeout CANNOT fire while sync I/O blocks the event loop. So on a hung
    // UNC / network mount, statSync would block with no timeout able to rescue
    // it, hanging the tool call instead of failing open. Local paths cannot
    // realistically hang; network paths can. Skip UNC (\\ or //) paths: the name
    // registry still covers the known-dangerous set on those paths. Mapped network
    // drive letters (Z:\) are NOT detected here (see KNOWN GAPS).
    if (/^(\\\\|\/\/)/.test(p)) return false;
    const st = fs.statSync(p);
    if (!st.isFile() || st.size === 0 || st.size > MAX_PEEK_FILE_BYTES) return false;
    const len = Math.min(st.size, MAX_PEEK_READ_BYTES);
    const buf = Buffer.alloc(len);
    fd = fs.openSync(p, 'r');
    fs.readSync(fd, buf, 0, len, 0);
    // Skip binaries: a NUL byte in the head means this is not a config/text file.
    if (buf.indexOf(0) !== -1) return false;
    return looksCredentialContent(buf.toString('utf8'));
  } catch (_) {
    return false;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) { /* ignore */ } }
  }
}

// Home-folder shorthands (`cat ~/x/cfg.json`, `cat $HOME/...`, PowerShell
// `gc $env:USERPROFILE\...`) are expanded first, so the content check finds the real file on disk.
const HOME_DIR = require('os').homedir().replace(/\\/g, '/');
function expandHome(cmd, isBash) {
  const out = cmd
    .replace(/\$env:(USERPROFILE|HOME)\b|\$\{HOME\}|\$HOME\b/gi, HOME_DIR)
    .replace(/(^|[\s'"`(=,])~(?=[\\/])/g, (_, pre) => pre + HOME_DIR);
  // Git Bash drive paths: /c/proj/... -> c:/proj/... (Node reads /c/... as C:\c\...).
  // Bash only: in PowerShell /k/x means \k\x on the current drive.
  return isBash ? out.replace(/(^|[\s'"`(=,])\/([A-Za-z])\//g, (_, pre, drive) => pre + drive + ':/') : out;
}

// The file types whose CONTENT the Bash/PowerShell checks peek at (one list for the plain-path
// check and the wildcard check, so they cannot drift apart).
const CONFIG_EXT = '(?:json|ya?ml|env|ini|conf|cfg|toml|txt|bat|sh|ps1|properties)';
const CONFIG_EXT_RE = new RegExp('\\.' + CONFIG_EXT + '$', 'i');

// Pull plausible config/text file paths out of a Bash or PowerShell command so the content
// check can apply there too. Bounded to MAX_PEEK_FILES.
//
// LINEAR TIME on hostile input. One unanchored pattern such as /[path chars]+\.json\b/g, run
// globally, restarts at every character of a long run of path characters and backtracks across
// the rest of the run each time (quadratic), and the 3 s timer cannot interrupt a synchronous
// regex. So the command is first split into runs of path characters. Inside one run that greedy
// pattern could only ever match from the run start to the LAST qualifying extension, and that is
// exactly what is computed below with simple left-to-right scans.
const PATH_RUN_RE = /[A-Za-z0-9_.:\\/~-]+/g;
const CONFIG_TAIL_RE = new RegExp('\\.' + CONFIG_EXT + '\\b', 'gi');
const CODE_TAIL_RE = /\.(?:py|js|ts|mjs|cjs|mts|tsx|jsx|md|ipynb)\b/gi;
const NAME_STRETCH_RE = /[A-Za-z0-9_.-]+/g;  // characters a file name may hold after "secret"

// End index of the last match of tailRe in s that starts at or after `from`; -1 if none.
function lastTailEnd(s, tailRe, from) {
  let end = -1;
  let m;
  tailRe.lastIndex = 0;
  while ((m = tailRe.exec(s)) !== null) {
    if (m.index >= from) end = m.index + m[0].length;
  }
  return end;
}

function extractCandidatePaths(rawCmd, isBash) {
  const out = [];
  const cmd = expandHome(rawCmd, isBash);
  const runs = cmd.match(PATH_RUN_RE) || [];
  for (const run of runs) {
    if (out.length >= MAX_PEEK_FILES) break;
    // A config path: run start to the last config extension, with at least one character
    // before its dot.
    const end = lastTailEnd(run, CONFIG_TAIL_RE, 1);
    if (end !== -1) out.push(run.slice(0, end).replace(/^["'`]+|["'`]+$/g, ''));
  }
  // Code files named like a secret (lib/secrets.ts, for example) are not on the
  // name list; a printing command on one is content-checked here instead. Match: run start to
  // the last code extension whose file-name stretch holds "secret" before that extension's dot.
  for (const run of runs) {
    if (out.length >= MAX_PEEK_FILES) break;
    let end = -1;
    let s;
    NAME_STRETCH_RE.lastIndex = 0;
    while ((s = NAME_STRETCH_RE.exec(run)) !== null) {
      const at = s[0].toLowerCase().indexOf('secret');
      if (at === -1) continue;
      const e = lastTailEnd(s[0], CODE_TAIL_RE, at + 'secret'.length);
      if (e !== -1) end = s.index + e;
    }
    if (end !== -1) out.push(run.slice(0, end));
  }
  return out;
}

// WILDCARD reach for a PRINTING command that names no registered file.
// A pattern such as `gc C:\x\.en?` reaches a protected file without naming it, and exact glob
// parsing has too many forms to follow ([!x], [[:lower:]], an unclosed [, -Filter *.json with
// the folder named elsewhere, cd x && head *.json, find DIR -name '*.json' -exec cat).
// So this matches a SUPERSET, never an exact glob:
//   - a pattern's bracket part (first [ to last ], or an unclosed [) counts as "anything",
//     * and ? as usual; the regex is built from escaped text, so it cannot throw,
//   - a token with a folder is matched in that folder (relative to the session's cwd),
//   - a bare token (`*.json`, `?env`, `.en?`) is matched in the cwd AND in every real folder
//     named anywhere in the command,
//   - words come from shellWords (quote-aware); they lose a leading -Name: prefix,
//   - a relative token is tried against the cwd AND every real folder named in the command
//     (covers `cd x && cat sub/*.json`); ONE wildcard folder level is expanded (src/*/a.ts),
//   - Bash: a pattern that does not start with "." skips dot-files, as Bash itself does,
//   - a recursive search (find, xargs, ** in Bash; find, -r/-Rec.../-Depth in PowerShell),
//     find -exec, a second wildcard folder level, a session folder on a network path (its
//     synchronous listing could hang past the timer), or more than MAX_GLOB_MATCHES matches
//     is "unresolvable" and the caller fails closed.
// Never reads file contents here; the caller checks each matched path.
const MAX_GLOB_MATCHES = 2000;
const MAX_GLOB_DIRS = 10;
function globRegex(pat) {
  const a = pat.indexOf('[');
  const b = pat.lastIndexOf(']');
  const p = a < 0 ? pat : pat.slice(0, a) + '\u0000' + (b > a ? pat.slice(b + 1) : pat.slice(a + 1));
  const body = p.replace(/[.+^${}()|\\[\]]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0000/g, '.*');
  return new RegExp('^' + body + '$', 'i');
}

// Splits a command into words roughly the way the shell would, for the wildcard check only.
// Words split on whitespace and ; | & < > ( ) , outside quotes; quotes are removed. Bash: a
// wildcard inside quotes does not count (the shell does not expand it), a backslash escapes the
// next character, and an unquoted {a,b} / {1..3} brace group becomes "*". PowerShell: wildcards
// inside quotes still count (PowerShell expands them in -Path), and backslash is a separator.
function shellWords(cmd, isBash) {
  const words = [];
  let cur = '';
  let wild = false;
  let q = '';
  const flush = () => { if (cur) words.push({ text: cur, wild }); cur = ''; wild = false; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      if (c === q) { q = ''; continue; }
      if (isBash && q === '"' && c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; continue; }
      if (!isBash && /[*?[]/.test(c)) wild = true;
      cur += c;
      continue;
    }
    if (c === '"' || c === "'") { q = c; continue; }
    if (isBash && c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; continue; }
    if (isBash && c === '{') {
      const j = cmd.indexOf('}', i + 1);
      const inner = j > i ? cmd.slice(i + 1, j) : '';
      if (j > i && !/\s/.test(inner) && /,|\.\./.test(inner)) { cur += '*'; wild = true; i = j; continue; }
    }
    if (/[\s;|&<>(),]/.test(c)) { flush(); continue; }
    if (/[*?[]/.test(c)) wild = true;
    cur += c;
  }
  flush();
  return words;
}

// Bash heredoc removal for globMatches. Gives the same result as
//   s.replace(/^([^\n]*)<<-?\s*(['"])(\w+)\2[^\n]*\n[\s\S]*?\n\s*\3[ \t]*(?=\n|$)/gm,
//     (m, pre) => (/\b(bash|sh|zsh|dash|ksh|eval|source)\b/.test(pre) ? m : pre))
// but in linear time. That regex rescanned to the end of the input for every opener with no
// terminator (quadratic), and the 3 s timer cannot interrupt a synchronous regex.
const HEREDOC_TERM_RE = /(\w+)[ \t]*(?=[\n\r\u2028\u2029]|$)/y;
const HEREDOC_WORD_RE = /\w+/y;
function dropQuotedHeredocs(s) {
  // Terminator candidates, by word: a \n, a whitespace run, then the word, spaces/tabs and a
  // line end (or the end of the text). `last` is the last \n before the word; `end` is where
  // the match would stop. Recorded in text order, so `last` ascends.
  const terms = new Map();
  for (let i = s.indexOf('\n'); i !== -1;) {
    let last = i;
    let j = i + 1;
    while (j < s.length && /\s/.test(s[j])) { if (s[j] === '\n') last = j; j++; }
    HEREDOC_TERM_RE.lastIndex = j;
    const m = HEREDOC_TERM_RE.exec(s);
    if (m) {
      if (!terms.has(m[1])) terms.set(m[1], []);
      terms.get(m[1]).push({ last, end: j + m[0].length });
    }
    i = s.indexOf('\n', j);
  }
  // First terminator for `word` with a \n at or after `from` (the lazy body's earliest end).
  const findEnd = (word, from) => {
    const list = terms.get(word);
    if (!list) return -1;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].last < from) lo = mid + 1; else hi = mid; }
    return lo < list.length ? list[lo].end : -1;
  };
  let out = '';
  let pos = 0;
  let L = 0; // a line start (^ in multiline mode)
  for (;;) {
    const nl = s.indexOf('\n', L);
    if (nl === -1) break;
    // Openers on this line, tried right to left (the regex's greedy prefix).
    const line = s.slice(L, nl);
    const ps = [];
    for (let k = line.indexOf('<<'); k !== -1; k = line.indexOf('<<', k + 1)) ps.push(L + k);
    let hit = null;
    for (let n = ps.length - 1; n >= 0 && !hit; n--) {
      let k = ps[n] + 2;
      if (s[k] === '-') k++;
      while (k < s.length && /\s/.test(s[k])) k++;
      const qch = s[k];
      if (qch !== "'" && qch !== '"') continue;
      HEREDOC_WORD_RE.lastIndex = k + 1;
      const wm = HEREDOC_WORD_RE.exec(s);
      if (!wm || s[k + 1 + wm[0].length] !== qch) continue;
      const after = k + 2 + wm[0].length;
      const nlo = after <= nl ? nl : s.indexOf('\n', after);
      if (nlo === -1) continue;
      const end = findEnd(wm[0], nlo + 1);
      if (end !== -1) hit = { p: ps[n], end };
    }
    if (!hit) { L = nl + 1; continue; }
    const pre = s.slice(L, hit.p);
    out += s.slice(pos, L) + (/\b(bash|sh|zsh|dash|ksh|eval|source)\b/.test(pre) ? s.slice(L, hit.end) : pre);
    pos = hit.end;
    if (pos >= s.length) break;
    L = pos + 1; // the match always ends just before a line break
  }
  return out + s.slice(pos);
}

// skipBare (name routing only): ignore bare * and *.* words, which in PowerShell are usually
// multiplication or property lists (`'Q' * 30`, `Select-Object *`), not file patterns.
function globMatches(rawCmd, cwd, isBash, skipBare) {
  const res = { paths: [], unresolvable: false };
  const base = cwd || process.cwd();
  // Bash: a heredoc with a QUOTED delimiter is literal text, unless it is fed to a shell; drop
  // only those bodies. An unquoted delimiter expands $(...), so its body is kept and checked.
  const text = isBash ? dropQuotedHeredocs(rawCmd) : rawCmd;
  const words = shellWords(expandHome(text, isBash), isBash);
  const recursive = isBash
    ? /\bfind\b|\bxargs\b|\*\*/.test(text)
    : /\bfind\b|(^|\s)-(r|re|rec|recu|recur|recurs|recurse|depth)\b/i.test(text);
  if (isBash && /\bfind\b[\s\S]*-exec/.test(text)) { res.unresolvable = true; return res; }
  if (recursive && words.some((w) => /[*?[]/.test(w.text))) { res.unresolvable = true; return res; }
  const toks = [];
  for (let i = 0; i < words.length; i++) {
    if (!isBash && /^-Pattern$/i.test((words[i - 1] || {}).text || '')) continue; // Select-String regex
    const t = words[i].text.replace(/^-[A-Za-z]+:/, '');
    if (t) toks.push({ text: t, wild: words[i].wild });
  }
  // A wildcard word must look like a file pattern: a letter or digit, or exactly * or *.*.
  const wild = toks.filter((t) => t.wild && (/[A-Za-z0-9]/.test(t.text) || (!skipBare && /^\*(\.\*)?$/.test(t.text))))
    .map((t) => t.text);
  if (!wild.length) return res;
  const isNet = (d) => /^(\\\\|\/\/)/.test(d);
  if (isNet(path.resolve(base))) { res.unresolvable = true; return res; }
  const namedDirs = [];
  for (const t of toks) {
    if (namedDirs.length >= MAX_GLOB_DIRS || t.wild || isNet(t.text)) continue;
    const p = t.text === '~' ? HOME_DIR : t.text;
    try { const d = path.resolve(base, p); if (fs.statSync(d).isDirectory()) namedDirs.push(d); } catch (_) { /* not a folder */ }
  }
  const roots = [path.resolve(base)].concat(namedDirs);
  const basesFor = (rel) => (path.isAbsolute(rel) ? [rel] : roots.map((r) => path.resolve(r, rel || '.')));
  const push = (p) => { res.paths.push(p); return res.paths.length > MAX_GLOB_MATCHES; };
  for (const tok of wild) {
    const cut = Math.max(tok.lastIndexOf('/'), tok.lastIndexOf('\\'));
    const dirPart = cut >= 0 ? tok.slice(0, cut + 1) : '';
    const last = tok.slice(cut + 1);
    if (isNet(dirPart) || !last) continue; // network path, or a folder-only pattern such as */
    let dirs = [];
    const segs = dirPart.split(/[\\/]/);
    const k = segs.findIndex((s) => /[*?[]/.test(s));
    if (k < 0) {
      dirs = dirPart ? basesFor(dirPart) : roots;
    } else {
      const prefix = segs.slice(0, k).join('/') + (k > 0 ? '/' : '');
      const rest = segs.slice(k + 1).join('/');
      if (/[*?[]/.test(rest)) {
        // Two or more wildcard folder levels: real path if the leading folder exists.
        if (basesFor(prefix).some((d) => { try { return fs.statSync(d).isDirectory(); } catch (_) { return false; } })) {
          res.unresolvable = true;
          return res;
        }
        continue;
      }
      const segRe = globRegex(segs[k]);
      for (const b of basesFor(prefix)) {
        let ents = [];
        try { ents = fs.readdirSync(b, { withFileTypes: true }); } catch (_) { continue; }
        for (const e of ents) {
          if (e.isDirectory() && segRe.test(e.name)) dirs.push(path.join(b, e.name, rest));
          if (dirs.length > MAX_GLOB_MATCHES) { res.unresolvable = true; return res; }
        }
      }
    }
    const re = globRegex(last);
    const skipDot = isBash && !last.startsWith('.');
    for (const d of dirs) {
      let names = [];
      try { names = fs.readdirSync(d); } catch (_) { continue; } // missing folder: nothing to print
      for (const n of names) {
        if ((skipDot && n.startsWith('.')) || !re.test(n)) continue;
        if (push(path.join(d, n))) { res.unresolvable = true; return res; }
      }
    }
  }
  return res;
}

// ---------------------------------------------------------------------------
// Registry: paths whose CONTENT is known or likely to include live credentials.
// Deliberately broad. A false positive costs one redirected command; a false
// negative costs a key rotation across every project.
// ---------------------------------------------------------------------------
const SECRET_PATH_PARTS = [
  'api-keys\\.json',
  // ".env" not preceded by a word character, so a space-preceded bare `cat .env` matches as
  // well as `/path/.env`, `.env.local`, `.env.bak` and `.envrc`.
  '(^|[^A-Za-z0-9_])\\.env',
  'secrets?\\.(bat|sh|env|json|ya?ml|txt)',
  'credentials?\\.(json|ya?ml|ini|txt)',
  '\\.credentials\\.json',
  '\\.npmrc',                            // can carry a registry auth token
  // Gaps in the next patterns stop at a repeat of their own prefix, so a long run of the prefix
  // cannot make the check slow; a later repeat matches the same text, so the result is unchanged.
  'service[-_]?account(?:(?!service[-_]?account).)*?\\.json',
  'id_rsa|id_ed25519',
  // Key-file extensions match anywhere in the command, not only at its end
  // (`cat key.pem && echo ok`); `.key_id` / `.key(` are code, not key files.
  '\\.(pem|pfx|p12|key)($|[^A-Za-z0-9_(])',
  // Secret-named FILES (client_secret, .local-secrets, client_secret.json). Skips `secret-`
  // mid-word and code-file extensions, so a code file such as lib/secrets.ts is code, not a
  // protected name. The code-extension scan stops at the next secret-named part of the same
  // word and leaves the decision to that later part (same word end, same result), so a long
  // run like `_secret_secret...` is checked in linear time.
  '[-_.]secrets?(?![A-Za-z0-9-])(?!(?:(?![-_]secrets?(?![A-Za-z0-9-]))[A-Za-z0-9_-])*' +
    '(?:\\.(?:py|js|ts|mjs|cjs|mts|tsx|jsx|md|ipynb)\\b|[-_]secrets?(?![A-Za-z0-9-])))',
  'token\\.json',
  'settings\\.json',                     // Claude settings.json carries an env block
  // Codex's login and config: the same guard also runs for Codex through
  // hooks\codex\codex-adapter.js, so Codex's own credential files are in the registry for
  // both agents. auth.json holds Codex's login; config.toml holds MCP server settings that
  // can carry tokens. The last entry is also matched by the generic secrets entry above; it
  // is listed by name as well. The name list is a first pass only: a file whose name matches no
  // entry is not blocked by name, and the content checks cover only some shapes (see the header).
  'auth\\.json',
  // also `cd ~/.codex && cat config.toml`; the gap stops at a repeated `.codex` (see above).
  '\\.codex\\b(?:(?!\\.codex\\b).)*?config\\.toml',
  '\\.sandbox-secrets',
];
const SECRET_PATH_RE = new RegExp(SECRET_PATH_PARTS.join('|'), 'i');

// Shapes that reveal a whole file or a whole parsed container.
//
// Do not loosen this list without a real Bash parser. These words over-block on purpose:
// `find . -type d` matches `type`, and `grep -rn x . | head` matches `head` (such a block
// usually costs one retry). But they also quietly cover readers that are NOT on the list (grep,
// awk, nl, wc --files0-from, while-read loops): a command with one of these words gets its
// referenced files content-checked. Each simple loosening (exempting `-type`, skipping `| head`,
// a "names-only" allow-list) reopens a way to print a key file (`grep ... | head`, `>(cat f)`,
// `grep -ec f`, quoted flags, `>|` redirects, `printf -v BASH_CMDS[ls]`) while freeing very few
// blocks. Loosening it needs a real shell parser, not more regexes.
const DUMP_PARTS = [
  '\\bcat\\b', '\\btype\\b', '\\bmore\\b', '\\bless\\b',
  '\\bhead\\b', '\\btail\\b',
  'Get-Content',
  // json.dumps( ) returns a string that almost always gets printed. That is the leak
  // path this hook is built around. json.dump(obj, fh) WRITES to a file and
  // is safe, so it is deliberately NOT matched here.
  'json\\.dumps\\s*\\(',
  'json\\.dump\\s*\\([^,)]*,\\s*sys\\.stdout',
  '\\.read\\s*\\(\\s*\\)',
  'readFileSync',
  'pprint',
  // The gap stops at a repeated `dotenv`, so a long run of it stays linear; same matches.
  '\\bdotenv\\b(?:(?!\\bdotenv\\b).)*?\\bprint\\b',
];
const DUMP_RE = new RegExp(DUMP_PARTS.join('|'), 'i');

// PowerShell-only print shapes. PowerShell gets the same file-name check as Bash, fail-closed;
// this is not a full PowerShell parser. Kept out of DUMP_RE so Bash is unchanged
// (`gc` / `sls` are ordinary words in Bash: `node --expose-gc`, Serverless `sls deploy`).
// Used for the content check on unregistered names; registered names get psNamedFileSafe below.
const PS_DUMP_PARTS = [
  '\\bgc\\b', 'Select-String', '\\bsls\\b', 'ReadAll(Text|Lines|Bytes)', 'ReadLines', 'ReadToEnd',
  'OpenText', 'StreamReader', 'Import-(Csv|Clixml|PowerShellDataFile)', 'Format-Hex', '\\bfindstr\\b',
  '\\bcertutil\\b', '\\$\\{[A-Za-z]:',
];
const PS_DUMP_RE = new RegExp(PS_DUMP_PARTS.join('|'), 'i');

// WHOLE-COMMAND ALLOWLIST for a PowerShell command that NAMES a registered file.
// Checking only a command's FIRST word lets a second command hide behind an allowed one
// (sub-commands, interpreter flags, Python's own print scripts,
// `New-Item function:\cd-x -Value '...'; cd-x`), so the WHOLE command is matched, not its start:
//   - exactly ONE statement (no ; | CR LF),
//   - every token plain (letters, digits and _ . : \ / ~ = , + -): no quotes, ( ) @ $ ` { } & < > #,
//   - no provider drive other than a one-letter disk (no function: alias: env: variable: HKLM: ...),
//   - first token EXACTLY one of the no-print verbs below, or a plain script run: interpreter,
//     bare script path that is not itself a protected name, and no later argument naming a
//     protected file.
// An allowlist can be finished; a blocklist never is. Over-blocks on
// purpose (e.g. `cd C:\p; Test-Path .env` must be split into two calls).
const PS_SAFE_VERB_RE = /^(Test-Path|Get-ChildItem|Get-FileHash|Get-Item|Resolve-Path|Split-Path|Copy-Item|Move-Item|Remove-Item|Rename-Item|cp|copy|mv|move|rm|del|ls|dir)$/i;
const PS_PLAIN_TOKEN_RE = /^[A-Za-z0-9_.:\\/~=,+-]+$/;
const PS_INTERP_RE = /^(python3?|py|node|pwsh|powershell)$/i;
const PS_SCRIPT_PATH_RE = /^[A-Za-z0-9_.:\\/~][A-Za-z0-9_.:\\/~-]*\.(py|js|ps1)$/i;
function psNamedFileSafe(cmd) {
  const s = cmd.trim();
  if (!s || /[;|\r\n]/.test(s)) return false;
  const tokens = s.split(/[ \t]+/);
  if (!tokens.every((t) => PS_PLAIN_TOKEN_RE.test(t))) return false;
  if (tokens.some((t) => /[A-Za-z]{2,}:/.test(t))) return false;
  if (PS_SAFE_VERB_RE.test(tokens[0])) return true;
  // The script itself must not be a protected file (a parse error echoes its lines).
  const scriptOk = !SECRET_PATH_RE.test(tokens[1]);
  return PS_INTERP_RE.test(tokens[0]) && tokens.length >= 2 && PS_SCRIPT_PATH_RE.test(tokens[1]) &&
    scriptOk && !SECRET_PATH_RE.test(tokens.slice(2).join(' '));
}

// BASH WHOLE-COMMAND ALLOWLIST for a command that NAMES a registered file.
// A safe word ANYWHERE in the command is not enough: one safe statement would let another print
// the file (`ls .env; nl .env`, `cp .env x; awk 1 .env`, `cp .env /dev/stdout`). A safe FIRST word
// per statement is not enough either (function definitions `echo () ( nl .env ); echo`, $'..'
// quoting that fools a splitter, options that read the file: file -f, wc --files0-from, grep -ec,
// sed 'e', git check-ignore --stdin < f). So, as for PowerShell, the WHOLE statement is matched:
//   - the statement holds none of ( ) { } $ ` < > # ! \ and no /dev/ or /proc/ path except
//     /dev/null (after dropping a trailing 2>/dev/null or 2>&1),
//   - EVERY statement (split on unquoted ; & && || | and newlines) is one of: an allowlisted verb
//     with ONLY its allowlisted options (BASH_VERBS), the exact recommended scalar read, a plain
//     script run, or a piped pure text filter with no file argument and no recursive flag.
// Allowed shapes, with their reasons:
//   - chained safe ops (cd X && mkdir Y && cp Z) pass, statement by statement;
//   - grep with -c / -l / -L prints counts and file names only;
//   - sed -i edits in place with no stdout: Read is denied on registry files and Edit needs a prior
//     Read, so without it a registry file (settings.json, for one) is un-editable.
//     Only one plain s/old/new/ script with flags g or I is accepted (no e, w, r commands);
//   - the TARGETED SCALAR read the deny message recommends, print(json.load(open(P))['a']['b']),
//     plus print(list(...keys())) and print(len(...)), in exactly that shape;
//   - RUNNING a script by path: bare script path first, not itself a protected name, and no
//     later argument naming a protected file.
// Over-blocks on purpose: `cp .env .env.bak.$(date +%F)`, `if [ -f .env ]; then ...`.
const BASH_BAD_CHARS_RE = /[(){}$`<>#!\\\r]/;
const noDash = (a) => a.every((t) => !t.startsWith('-'));
const flagsOnly = (re) => (a) => a.every((t) => !t.startsWith('-') || re.test(t));
const DEVICE_RE = /^(CON|PRN|AUX|COM\d|LPT\d)(:|\.|$)/i;
const BASH_VERBS = {
  cp: (a) => flagsOnly(/^-[finpRrauv]+$/)(a) && !a.some((t) => DEVICE_RE.test(t)),
  mv: (a) => flagsOnly(/^-[finuv]+$/)(a) && !a.some((t) => DEVICE_RE.test(t)),
  ls: flagsOnly(/^-[A-Za-z1]+$/),
  dir: flagsOnly(/^-[A-Za-z1]+$/),
  stat: flagsOnly(/^-[cLft]$/),
  wc: flagsOnly(/^-[lcwmL]+$/),
  sha256sum: noDash,
  md5sum: noDash,
  file: noDash,
  basename: noDash,
  dirname: noDash,
  mkdir: flagsOnly(/^-[pv]+$/),
  touch: flagsOnly(/^-[acm]+$/),
  rm: flagsOnly(/^-[rRfiv]+$/),
  chmod: flagsOnly(/^-[Rv]+$|^-[rwx]+$/),
  test: () => true,
  '[': () => true,
  echo: () => true,
  true: (a) => a.length === 0,
  grep: (a) => {
    const flags = a.filter((t) => t.startsWith('-'));
    return flags.every((t) => /^-[clLiwFE]$/.test(t)) && flags.some((t) => /^-[clL]$/.test(t));
  },
  // -v / -n show which .gitignore rule matched, never file content; --stdin would read a file.
  git: (a) => a[0] === 'check-ignore' && a.slice(1).every((t) => /^-[qvn]+$/.test(t) || !t.startsWith('-')),
  sed: (a) => {
    let sawI = false;
    const rest = [];
    for (const t of a) {
      if (/^-i(\.[A-Za-z0-9_.-]+)?$/.test(t)) sawI = true;
      else if (t === '-E' || t === '-r') { /* regex dialect only */ } else if (t.startsWith('-')) return false;
      else rest.push(t);
    }
    return sawI && rest.length >= 2 && /^s\/[^/\n]*\/[^/\n]*\/[gI]*$/.test(rest[0]);
  },
};

// Quote-aware word split of ONE statement (quotes removed). Null on an unbalanced quote.
function bashTokens(stmt) {
  const out = [];
  let cur = '';
  let q = '';
  let quoted = false;
  for (const c of stmt) {
    if (q) { if (c === q) q = ''; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; quoted = true; continue; }
    if (/\s/.test(c)) { if (cur || quoted) out.push(cur); cur = ''; quoted = false; continue; }
    cur += c;
  }
  if (q) return null;
  if (cur || quoted) out.push(cur);
  return out;
}

// The exact recommended read: [python|python3|py] [-I] -c "[import json;]print(<expr>)" where <expr>
// is json.load(open('P'[, encoding='E']))['a']..['z'], or list(<that>.keys()), or len(<that>).
// Checked on the RAW statement (its code legitimately holds parentheses).
const SCALAR_LOAD = "json\\.load\\(\\s*open\\(\\s*['\"][^'\"$`\\\\]+['\"]\\s*(?:,\\s*encoding\\s*=\\s*['\"][A-Za-z0-9_-]+['\"]\\s*)?\\)\\s*\\)";
const SCALAR_SUB = "(?:\\[\\s*['\"][^'\"\\]$`\\\\]+['\"]\\s*\\])";
const SCALAR_CODE_RE = new RegExp('^(?:import json\\s*;\\s*)?print\\(\\s*(?:' +
  SCALAR_LOAD + SCALAR_SUB + '+' +
  '|list\\(\\s*' + SCALAR_LOAD + SCALAR_SUB + '*\\.keys\\(\\s*\\)\\s*\\)' +
  '|len\\(\\s*' + SCALAR_LOAD + SCALAR_SUB + '*\\s*\\)' +
  ')\\s*\\)\\s*;?\\s*$');
// The subscript form could name a whole section (`['db']`) and print everything inside it,
// or end on a key's own value, so the hook opens the JSON itself (never printing it) and
// allows the read only when the subscripts land on ONE plain value whose field
// name and value do not look like a credential. The list(...keys()) and len(...) forms print key
// names or a count only. Unreadable file, missing key or any doubt: refused.
function inlineScalarSafe(stmt, cwd) {
  const m = stmt.match(/^(?:python3?|py)\s+(?:-I\s+)?-c\s+(["'])([^"'$`\\]*(?:(?!\1)["'][^"'$`\\]*)*)\1$/);
  if (!m || !SCALAR_CODE_RE.test(m[2])) return false;
  const code = m[2];
  if (/^(?:import json\s*;\s*)?print\(\s*(?:list|len)\(/.test(code)) return true;
  const file = (code.match(/open\(\s*['"]([^'"]+)['"]/) || [])[1] || '';
  const subs = [...code.matchAll(/\[\s*['"]([^'"\]]+)['"]\s*\]/g)].map((x) => x[1]);
  try {
    const f = file.replace(/^~(?=[\\/]|$)/, HOME_DIR).replace(/^\/([A-Za-z])\//, '$1:/');
    const p = path.resolve(cwd || '.', f);
    // HANG GUARD (as in fileLooksCredentialBearing): no synchronous I/O on a network path.
    if (/^(\\\\|\/\/)/.test(p)) return false;
    if (fs.statSync(p).size > 5 * 1024 * 1024) return false;
    let v = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const k of subs) {
      if (v === null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, k)) return false;
      v = v[k];
    }
    if (v !== null && typeof v === 'object') return false;
    const last = subs[subs.length - 1] || '';
    if (/key|token|secret|pass|cred|auth|bearer|cookie|session|private/i.test(last)) return false;
    if (typeof v === 'string' && (/^[A-Za-z0-9_\-+/=.]{24,}$/.test(v) ||
      CREDENTIAL_CONTENT_RE.test(v) || CREDENTIAL_CONTENT_RE.test(last + ': ' + v))) return false;
    return true;
  } catch (_) {
    return false;
  }
}

// toks = the statement's words; abs = its non-option words resolved to full paths (same order).
function scriptRunSafe(toks, abs) {
  if (!/^(python3?|py|node|bash|sh|pwsh|powershell)$/i.test(toks[0])) return false;
  let i = 1;
  while (/^(python3?|py)$/i.test(toks[0]) && /^-[IuB]$/.test(toks[i] || '')) i++;
  const script = toks[i] || '';
  if (!/^[A-Za-z0-9_.~:\\/][A-Za-z0-9_.~:\\/-]*\.(py|js|sh|ps1)$/i.test(script)) return false;
  const scriptAbs = abs[0] || script;
  const scriptOk = !SECRET_PATH_RE.test(scriptAbs);
  return scriptOk && !SECRET_PATH_RE.test(toks.slice(i + 1).join(' ')) && !abs.slice(1).some((w) => SECRET_PATH_RE.test(w));
}

// Quote-aware statement split into { text, piped } (piped = it reads the previous statement's
// output through a single |). Returns null on an unbalanced quote (statements cannot be told
// apart, so the caller fails closed). `&` inside a redirection (2>&1, &>) is not a separator.
// Each statement also records `sep`, the separator written before it ('' for the first one, or
// '&&', '||', '|', ';', '&', 'nl'), so a cd can be trusted only where its failure stops the rest.
function splitStatements(cmd) {
  const out = [];
  let cur = '';
  let q = '';
  let piped = false;
  let sep = '';
  const flush = (nextSep) => {
    if (cur.trim()) out.push({ text: cur.trim(), piped, sep });
    cur = '';
    piped = nextSep === '|';
    sep = nextSep;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      if (c === q) q = '';
      else if (q === '"' && c === '\\' && i + 1 < cmd.length) { cur += c + cmd[++i]; continue; }
      cur += c;
      continue;
    }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '\\' && i + 1 < cmd.length) { cur += c + cmd[++i]; continue; }
    if (c === '|' && cmd[i + 1] === '|') { flush('||'); i++; continue; }
    if (c === '|') { flush('|'); continue; }
    if (c === '&' && cmd[i + 1] === '&') { flush('&&'); i++; continue; }
    const redirAmp = c === '&' && (cmd[i - 1] === '>' || cmd[i + 1] === '>');
    if (!redirAmp && c === '&') { flush('&'); continue; }
    if (c === ';') { flush(';'); continue; }
    if (c === '\r' || c === '\n') { flush('nl'); continue; }
    cur += c;
  }
  if (q) return null;
  const trailingSep = cur.trim() ? '' : sep;
  flush('');
  out.trailingSep = trailingSep; // e.g. '&' for `cd x && ls &` (the whole list runs in the background)
  return out;
}

// Pure text filters that may READ A PIPE after a safe statement (sha256sum .env | cut -d' ' -f1).
// They read ONLY the previous statement's output, so they take NO file argument
// (`echo | uniq id_rsa` would name a dot-less protected file). Per filter: cut, sort, uniq, wc take
// options only; tr takes its one or two character sets; grep takes one pattern and no recursive,
// directory or pattern-file flag. No long options; nothing may match a protected name.
const PIPE_FILTERS = {
  cut: (pos) => pos.length === 0,
  sort: (pos) => pos.length === 0,
  uniq: (pos) => pos.length === 0,
  wc: (pos) => pos.length === 0,
  tr: (pos) => pos.length >= 1 && pos.length <= 2,
  // Allowlisted flags only (`grep -e. FILE` turns the pattern slot into a file name).
  grep: (pos, flags) => pos.length === 1 && flags.every((f) => /^-[ivwFEcnhox]+$/.test(f)),
};
function pipeFilterSafe(toks) {
  // Own keys only: a word like `constructor` must not find Object.prototype.
  const rule = Object.hasOwn(PIPE_FILTERS, toks[0]) ? PIPE_FILTERS[toks[0]] : null;
  if (!rule) return false;
  const args = toks.slice(1);
  if (args.some((t) => t.startsWith('--') || SECRET_PATH_RE.test(t))) return false;
  return rule(args.filter((t) => !t.startsWith('-')), args.filter((t) => t.startsWith('-')));
}

// A RESOLVED path word (see bashNamedFileSafe: quotes removed, ~ expanded, joined to the folder
// the command has cd'd into, normalized) that points at a device or the kernel's process files.
// Spellings such as `/de"v"/stdout`, `./CON`, `/./dev/stdout`, `../../dev/stdout` and
// `cd / && cp .env dev/stdout` all resolve to /dev/... before this test. Spelling-based /dev
// checks cannot cover every form (`/DEV/stdout`, Git for Windows' own
// `C:/Program Files/Git/dev/stdout` symlink), so ANY path segment named dev or proc, in any case
// and at any depth, is refused. Over-blocks folders literally named dev on purpose.
function deviceWord(n0) {
  // Unknown session folder: a path that climbs above its start is checked as if it reached /.
  const n = n0.replace(/^(\.\.\/)+/, '/').replace(/^\.\.$/, '/');
  if (n === '/dev/null') return false;
  const segs = n.split('/');
  if (segs.some((g) => /^(dev|proc)$/i.test(g))) return true;
  return DEVICE_RE.test(segs[segs.length - 1]);
}

// True when the statement has a wildcard (* ? [) OUTSIDE quotes, i.e. one the shell expands
// (`cp .env /de[v]/stdout`). Quoted wildcards are plain text (grep patterns).
function unquotedGlob(stmt) {
  let q = '';
  for (const c of stmt) {
    if (q) { if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (/[*?[]/.test(c)) return true;
  }
  return false;
}

function bashNamedFileSafe(cmd, cwd) {
  const stmts = splitStatements(cmd);
  if (!stmts || !stmts.length) return false;
  // Every non-option word is RESOLVED to a full path: quotes removed, ~ expanded, joined
  // to the folder the command has cd'd into so far (statements in written order), normalized. All
  // device and protected-name checks below use these resolved words, so `cd / && cp .env
  // dev/stdout` and `cd ~/.codex && python quopri.py config.toml` are seen for what they reach.
  // Git Bash form: C:/x -> /c/x, so `..` climbs to / (where /dev lives) the way Git Bash does.
  const gitBash = (p) => p.replace(/\\/g, '/').replace(/^([A-Za-z]):(?=\/|$)/, (_, d) => '/' + d.toLowerCase());
  let base = gitBash(cwd || '.');
  const absOf = (w) => {
    const x = gitBash(w.replace(/^~(?=[\\/]|$)/, HOME_DIR));
    return path.posix.normalize(x.startsWith('/') ? x : base + '/' + x);
  };
  const parsed = [];
  let sawCd = false;
  for (const s of stmts) {
    // Once a cd has run, EVERY later statement must be joined with && or | (a failed
    // cd then stops the rest, and nothing runs in a background subshell from another folder);
    // checked for every kind of statement, scalar reads included.
    if (sawCd && !/^cd(\s|$)/.test(s.text) && !(s.sep === '&&' || s.sep === '|')) return false;
    if (inlineScalarSafe(s.text, cwd)) { parsed.push({ s, scalar: true, toks: bashTokens(s.text) || [], abs: [] }); continue; }
    let t = s.text;
    for (let prev = ''; prev !== t;) { prev = t; t = t.replace(/\s+(?:\d?>\s*\/dev\/null|2>&1|&>\s*\/dev\/null)$/, ''); }
    if (BASH_BAD_CHARS_RE.test(t) || unquotedGlob(t)) return false;
    const toks = bashTokens(t);
    if (!toks || !toks.length) return false;
    // Only ~ and ~/... are expanded here; ~-, ~+, ~user mean other folders to Bash.
    if (toks.some((w) => /^~[^/]/.test(w))) return false;
    const abs = toks.slice(1).filter((w) => !w.startsWith('-')).map(absOf);
    if (abs.some(deviceWord)) return false;
    if (toks[0] === 'cd') {
      // A cd is trusted only in the LEADING run of `cd DIR &&` statements with one plain
      // argument, so a failed cd stops the rest and no cd runs in a subshell or out of order.
      if (toks.length !== 2 || !toks[1] || toks[1].startsWith('-')) return false;
      if (!parsed.every((p) => p.cd) || !(s.sep === '' || s.sep === '&&')) return false;
      base = abs[0];
      sawCd = true;
      parsed.push({ s, cd: true, toks, abs });
      continue;
    }
    parsed.push({ s, toks, abs });
  }
  if (sawCd && stmts.trailingSep === '&') return false;
  const namesSecret = (p) => p.abs.some((w) => SECRET_PATH_RE.test(w)) || p.toks.some((w) => SECRET_PATH_RE.test(w));
  // The command matched SECRET_PATH_RE as a whole, so at least one (resolved) word must
  // match it on its own; otherwise the name is split in a way these checks cannot follow.
  if (!parsed.some(namesSecret)) return false;
  // `cp .env x.py && python x.py` (or a sed -i.py backup) runs a copy of the file as
  // a script, so the interpreter's error echoes its lines. Decided over ALL statements first,
  // because `&` can run a later-written copy before an earlier-written script run.
  const movedSecret = parsed.some((p) => !p.scalar && !p.cd &&
    (p.toks[0] === 'cp' || p.toks[0] === 'mv' || (p.toks[0] === 'sed' && p.toks.some((w) => /^-i./.test(w)))) &&
    namesSecret(p));
  return parsed.every((p) => {
    if (p.cd) return true;
    // `cp .env json.py && python -c "import json;..."` makes the scalar read import the
    // copy (python -c searches the current folder first), so a copy blocks it too.
    if (p.scalar) return !movedSecret;
    if (p.s.piped && pipeFilterSafe(p.toks) && !p.abs.some((w) => SECRET_PATH_RE.test(w))) return true;
    const verb = Object.hasOwn(BASH_VERBS, p.toks[0]) ? BASH_VERBS[p.toks[0]] : null;
    if (verb && verb(p.toks.slice(1))) return true;
    return !movedSecret && scriptRunSafe(p.toks, p.abs);
  });
}

// fs.writeSync, not process.stdout.write: on a pipe (macOS) stdout writes are asynchronous, and the
// process.exit below could drop the deny, which the harness would read as an allow.
function deny(reason) {
  fs.writeSync(1, JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  clearTimeout(guard);
  process.exit(0);
}

const HOWTO =
  'SECRET-GATE BLOCKED THIS CALL.\n' +
  'It touches a protected file (a name on the secrets list, or a file whose contents look ' +
  'like credentials). The WHY line at the bottom says exactly which check fired.\n\n' +
  'This is the shape that prints live API keys into a session ' +
  '(json.dumps of a config container to read one scalar).\n\n' +
  'DO THIS INSTEAD -- extract only the one field you actually need:\n' +
  '  python -c "import json;print(json.load(open(PATH))[\'SECTION\'][\'FIELD_NAME\'])"\n' +
  'Or prove presence without revealing a value:\n' +
  '  grep -c "FIELD_NAME" PATH      (count only)\n' +
  '  grep -l "FIELD_NAME" PATH      (filename only)\n' +
  '  python -c "...print(list(d.keys()))"   (key NAMES, never values)\n\n' +
  'Never print a dict/object that could nest a credential. If you genuinely need the ' +
  'raw file, tell the user what you need and why, and let them hand it over.';

const SAFE_WAYS =
  '\nSAFE WAYS that pass the gate: put the work in a script FILE and run it by path ' +
  '(python x.py / node x.js; the script must never print a secret value), or use ' +
  'ls / cp / mv / wc / stat / sha256sum, grep -c or grep -l, sed -i, or print ONE named field.';

// PowerShell has no grep -c / sed -i, so it gets its own advice.
const PS_SAFE_WAYS =
  '\nSAFE WAYS in PowerShell: put the work in a script FILE and run it by path (python x.py / ' +
  'node x.js), or use ONLY Test-Path / Copy-Item / Move-Item / Get-ChildItem / Get-FileHash in a ' +
  'command that names the file (one statement each, no pipes into other commands, no { } $( ) ::).';

// Cap the buffered hook input so a huge tool_input cannot eat the 3 s budget; over the cap
// the gate fails closed (blocks) rather than scanning a partial command.
const MAX_STDIN_CHARS = 5 * 1024 * 1024;
let raw = '';
// An error outside the 'end' handler's try block would otherwise exit 1, which does not block.
// Only the error NAME is reported, for the same reason as in the catch below.
process.on('uncaughtException', (e) => failClosed('it crashed: ' + ((e && e.name) || 'unknown error')));
process.stdin.on('error', (e) => failClosed('stdin failed: ' + ((e && e.name) || 'unknown error')));
process.stdin.on('data', (c) => {
  raw += c;
  if (raw.length > MAX_STDIN_CHARS) failClosed('input too large');
});
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const tool = input.tool_name || '';
    const ti = input.tool_input || {};

    // Read tool echoes the entire file into the tool result.
    if (tool === 'Read') {
      const p = ti.file_path || '';
      if (SECRET_PATH_RE.test(p)) {
        deny(HOWTO + '\n\nTool: Read (echoes the ENTIRE file into the transcript).' +
          '\nWHY: this file NAME is on the secrets list.' + SAFE_WAYS);
      }
      if (fileLooksCredentialBearing(p)) {
        deny(HOWTO + '\n\nTool: Read (echoes the ENTIRE file into the transcript).' +
          '\nMATCHED BY CONTENT, not by filename: this file\'s name is not on the registry, ' +
          'but its contents contain credential-shaped material. A file with an innocuous ' +
          'name (app/settings.yaml, for example) can hold a live token.' +
          '\nWHY: content match (the file holds credential-shaped text).' + SAFE_WAYS);
      }
    }

    // The Grep TOOL with output_mode:"content" prints MATCHING LINES, so
    // `Grep(pattern:"AIza", path:".env", output_mode:"content")` would print the key straight
    // into the transcript. Grep's default output_mode is files_with_matches (filenames only,
    // safe), so only the content/-o shapes are denied here.
    if (tool === 'Grep') {
      const gp = (ti.path || '') + ' ' + (ti.glob || '');
      const mode = ti.output_mode || 'files_with_matches';
      const revealing = (mode === 'content' || ti['-o'] === true);
      if (revealing) {
        const GREP_NOTE =
          '\n\nTool: Grep with output_mode="content" prints MATCHING LINES, which is the ' +
          'value itself. Use output_mode:"count" or "files_with_matches" instead.';
        if (SECRET_PATH_RE.test(gp)) {
          deny(HOWTO + GREP_NOTE + '\nWHY: content-mode Grep on a path or glob that names a protected file.');
        }
        // A name list misses an unregistered file that holds a key, and a -A/-B/-C context
        // window can print a credential line next to a harmless match. When `path` is a single
        // file its contents are checked here. Other paths are checked by name only (see
        // KNOWN GAPS at the top of this file).
        if (fileLooksCredentialBearing(ti.path || '')) {
          deny(HOWTO + GREP_NOTE +
            '\nMATCHED BY CONTENT, not by filename. Note that -A/-B/-C context windows ' +
            'print NEIGHBOURING lines, so a match on a harmless key can still reveal an ' +
            'adjacent secret.' +
            '\nWHY: content-mode Grep on a file whose contents look like credentials.');
        }
      }
    }

    // PowerShell: the same file-name and content checks as Bash, on the command text,
    // plus PowerShell print shapes, and a stricter all-statements-safe rule for registered names.
    if (tool === 'Bash' || tool === 'PowerShell') {
      const isPS = tool === 'PowerShell';
      const cmd = ti.command || '';
      // The name and print checks also run on the command with quotes
      // (and, for Bash, backslash escapes) removed, because the shell joins `.e""nv` into .env and
      // `c''at` into cat before running it.
      const dequoted = cmd.replace(/\$(?=['"])/g, '').replace(/["'`]/g, '');
      const variants = isPS ? [cmd, dequoted] : [cmd, dequoted, dequoted.replace(/\\(.)/g, '$1')];
      const looksDump = variants.some((v) => DUMP_RE.test(v) || (isPS && PS_DUMP_RE.test(v)));
      const SAFE_WAYS_FOR = isPS ? PS_SAFE_WAYS : SAFE_WAYS;
      // A wildcard that reaches a protected NAME (`awk 1 .en?`) counts as naming it, so
      // the strict named-file rules below apply whatever program is used.
      const named0 = variants.some((v) => SECRET_PATH_RE.test(v));
      const globHit = !named0 && /[*?[]/.test(cmd)
        ? (globMatches(cmd, input.cwd, !isPS, true).paths.find((gp) => SECRET_PATH_RE.test(gp)) || '') : '';
      if (named0 || globHit) {
        const looksSafe = isPS ? psNamedFileSafe(cmd) : bashNamedFileSafe(cmd, input.cwd);
        // Touches a registry file. Allow only clearly-safe shapes.
        if (looksDump || !looksSafe) {
          // A deny that does not say which check fired invites blind retries, so
          // say WHICH check fired. Message only; the decision above is unchanged. The quoted
          // labels are the fixed registry patterns from this file that fired, never command
          // text, so a value typed into the command cannot be echoed back.
          const firstPart = (parts, s) => parts.find((p) => new RegExp(p, 'i').test(s)) || '';
          const nameSrc = variants.find((v) => SECRET_PATH_RE.test(v)) || path.basename(globHit);
          const nameHit = firstPart(SECRET_PATH_PARTS, nameSrc);
          const dumpSrc = variants.find((v) => DUMP_RE.test(v) || (isPS && PS_DUMP_RE.test(v))) || '';
          const dumpHit = firstPart(DUMP_PARTS, dumpSrc) || (isPS && firstPart(PS_DUMP_PARTS, dumpSrc)) || '';
          const why = looksDump
            ? `\n\nWHY: the command PRINTS (pattern \`${dumpHit}\`) ` +
              `and names a protected file (pattern \`${nameHit}\`).`
            : `\n\nWHY: the command text names a protected file (pattern \`${nameHit}\`) and its shape is ` +
              'not on the safe list. This fires even when the command would print nothing ' +
              '(a search for that file name, a cd into its folder).';
          deny(HOWTO + why + SAFE_WAYS_FOR);
        }
      } else if (looksDump) {
        // Name is not on the registry, but the command has a DUMP shape. Peek at
        // the files it actually references and decide on their real contents.
        // Gated on looksDump (not on !looksSafe) deliberately: a command that
        // merely PASSES a config path to a program -- `node app.js config.json`,
        // `python run.py settings.yaml` -- does not print it, so blocking those
        // would be pure over-reach. Only printing shapes get content-checked.
        for (const cand of extractCandidatePaths(cmd, !isPS)) {
          // Relative paths are read from the session's folder, not the hook's.
          if (fileLooksCredentialBearing(path.resolve(input.cwd || '.', cand))) {
            deny(HOWTO +
              '\n\nMATCHED BY CONTENT, not by filename: this command has a dump shape ' +
              '(cat/head/tail/type/read) and one of the files it references contains ' +
              'credential-shaped material, even though its name is not on the registry.' +
              '\nWHY: content match on a printing command.' + SAFE_WAYS_FOR);
          }
        }
        // Wildcards: check what the pattern really reaches, by name and by content.
        const g = globMatches(cmd, input.cwd, !isPS);
        if (g.unresolvable) {
          deny(HOWTO + '\n\nWHY: a printing command uses a wildcard or file search this gate cannot ' +
            'resolve (a recursive search, find -exec, xargs, two wildcard folder levels, a network ' +
            'session folder, or more than ' +
            MAX_GLOB_MATCHES + ' matches). Name the exact file instead.' + SAFE_WAYS_FOR);
        }
        // Name check on every match; content check on the same config-type files the plain path
        // checks (extractCandidatePaths), so a wildcard is never stricter than naming the file
        // (CLAUDE.md / AGENTS / SECURITY docs often hold example key shapes).
        let peeks = 0;
        for (const gp of g.paths) {
          const peek = CONFIG_EXT_RE.test(gp) && peeks++ < MAX_PEEK_FILES * 20;
          if (SECRET_PATH_RE.test(gp) || (peek && fileLooksCredentialBearing(gp))) {
            deny(HOWTO + '\n\nWHY: a printing command uses a wildcard that matches a protected file ' +
              '(by name or by content). Name the exact file you need instead.' + SAFE_WAYS_FOR);
          }
        }
      }
    }
  } catch (e) {
    // Fails CLOSED. Only the error NAME is reported: a JSON.parse message can quote
    // the input, which may hold the very credential this gate exists to stop.
    failClosed('it errored: ' + ((e && e.name) || 'unknown error'));
  }
  clearTimeout(guard);
  process.exit(0);
});
