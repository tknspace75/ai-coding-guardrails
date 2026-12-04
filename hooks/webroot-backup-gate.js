#!/usr/bin/env node
// webroot-backup-gate.js -- PreToolUse hook (Bash|PowerShell|Write|Edit|MultiEdit): BLOCKS
// creating a backup-style copy of a file inside a web-served folder, or next to a live file
// on a server, BEFORE it is written.
//
// WHY THIS EXISTS:
// Making a backup before editing is a good habit with a dangerous default location. On a web server,
// "next to the live file" means inside the web root, and the server hands such files to anyone
// who requests the name (many servers serve .bak-<date> or .old files as plain downloads).
// A config backup made there exposes every secret the config holds.
//
// WHY A HOOK AND NOT A RULE: a backup rule says WHAT, never WHERE, and the safe WHERE differs
// from server to server. This fires at the moment the copy would be written, in every project,
// relying on no one's memory.
//
// THE RULE. A backup-shaped path (.bak, .bak-*, .orig, .old, .save, name~, _PREVIOUS_,
// backup(s) folders, any wp-config.php variant) that a command or script CREATES is DENIED:
//   1. if it sits in a web-served folder: public_html, htdocs, wwwroot, /var/www,
//      /srv/www, nginx html, a site's public/ or static/ folder, or (on a server)
//      wp-content / wp-admin / wp-includes; or
//   2. if it is created on a SERVER (ssh, paramiko, exec_command, deploy(), .put(), a
//      helper module named exactly remote_ssh -- no other *_ssh name is recognised --
//      or a .php script, which runs server-side) and its location cannot be proven
//      private: a relative path, or a variable this hook cannot resolve.
// ALLOWED: a path containing "offweb" (the marker this hook trusts for a private backup
// folder outside the web root, e.g. ~/offweb/); an absolute server path with no web-folder
// marker; and any local backup on this PC outside public/ and static/ (an ordinary local
// backups/ folder).
//
// COPY/MOVE ARE JUDGED BY WHAT LANDS. For cp, mv, install, rsync, scp, ditto, Copy-Item,
// Move-Item and Python shutil/os copies, the created paths are the destination and, for a
// folder destination, destination/<source name>. When the destination is provably private
// (an "offweb" path, or an absolute path outside every web folder), the SOURCES are not
// judged: moving a web-root backup OUT is the cleanup, so it must never be blocked. A folder
// destination inside a web folder is caught too ("cp /private/x.bak public_html/"). An
// "offweb" folder INSIDE a web folder is still public and gets no exemption; an off-web
// folder that MIRRORS the live layout (~/offweb/x/wp-content/...) is private.
//
// A RELATIVE "offweb" path counts only when no cd into a web folder (or into a path this hook
// cannot resolve) came before it, and never in PHP, which runs from its own web folder.
//
// DESIGN:
//   - deny, not ask (in bypass-permissions mode, "ask" would not stop anything).
//   - fail-CLOSED on a matched shape. FAIL-OPEN on this hook's own failure: a crash lets the
//     call through with a warning to the session; a hang past the 3 s timer lets it through
//     silently.
//   - never echoes file contents; the deny names only the offending path, with long
//     opaque strings redacted.
//   - content scanning skips this hooks folder (its sources and fixtures contain these
//     patterns as data) and non-script files (docs describing the risky pattern are fine).
//     One exception: a fixture script a command RUNS from hooks/tests/fixtures/ is still
//     scanned, so the regression cases pass from an installed copy too.
// Regression fixtures: tests/webroot-backup-gate.cases.jsonl, run with the generic runner:
//   node tests/secret-gate.run.js tests/webroot-backup-gate.cases.jsonl webroot-backup-gate.js

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const guard = setTimeout(() => process.exit(0), 3000);

const MAX_SCRIPT_BYTES = 512 * 1024;
const HOOKS_DIR = path.join(os.homedir(), '.claude', 'hooks').replace(/\\/g, '/').toLowerCase();
const SCRIPT_EXT_RE = /\.(py|sh|bash|ps1|psm1|bat|cmd|php|js|mjs|cjs|ts)$/i;

// --- what a backup looks like ------------------------------------------------------------
const BACKUP_TOKEN_RE = new RegExp([
  '\\.bak(?![a-z])',                    // x.bak  x.bak-YYYYMMDD  x.bak.1  x.bak_old
  '_previous_',                         // style_PREVIOUS_YYYYMMDD.css
  '\\.orig(?![a-z])', '\\.old(?![a-z])', '\\.save(?![a-z])',
  '[_.\\-]backups?(?![a-z])',           // _backups/  site-backups-  images_backup
  '(?:^|[\\/])backups?[\\/]',           // backups/x  /theme/backup/x   (not an icon named backup.svg)
  '[^\\/\\s~]~$',                       // index.php~ (editor backups)
].join('|'), 'i');

function basenameOf(t) { return t.replace(/[\\/]+$/, '').split(/[\\/]/).pop(); }

// Any wp-config variant except the live file and WordPress's own sample.
function isWpConfigCopy(t) {
  const b = basenameOf(t).toLowerCase();
  return b.startsWith('wp-config') && b !== 'wp-config.php' && b !== 'wp-config-sample.php';
}

function isBackupToken(t) {
  if (!t || /[*?]/.test(t)) return false;            // globs in find/grep patterns are searches
  if (t === '~') return false;                       // the home dir itself, not an editor backup
  const s = t.startsWith('~/') ? t.slice(2) : t;     // judge what is under home (~/x/public_html/y.bak)
  return BACKUP_TOKEN_RE.test(s) || isWpConfigCopy(s);
}

// --- where things are served from ------------------------------------------------------------
const WEB_ANYWHERE_RE = /public_html|htdocs|wwwroot|\/var\/www|\/srv\/www|nginx\/html|(?:^|[\/\\\s'"])(?:public|static)[\/\\]/;
// www: on cPanel hosts ~/www is a link to public_html.
const WEB_SERVER_ONLY_RE = /(?:^|[\/\\])(?:wp-(?:content|admin|includes)|www)(?:[\/\\]|$)/i;
const OFFWEB_RE = /offweb/i;

// --- what creates a file --------------------------------------------------------------------
const VERB_CREATE_RE = /(?:^|[\s(;&|'"`])(cp|mv|install|rsync|scp|tee|dd|ditto|robocopy|xcopy|Copy-Item|Move-Item|Rename-Item|Set-Content|Out-File|Add-Content|New-Item)(?=[\s'"`]|$)/i;
const REDIRECT_RE = />>?\s*(['"]?)([^\s'";&|]+)\1/g;
// The argument spans below are bounded (1024 chars) so a long line repeating "open(",
// "fopen(" or "shutil.copy('" with no match cannot make matching quadratic and outrun the 3 s timer.
const PY_LOCAL_CREATE_RE = /\bopen\s*\([^)]{0,1024}['"][wax]b?\+?['"]|shutil\.(?:copy|copy2|copyfile|copytree|move)\s*\(|os\.(?:rename|replace)\s*\(|\.write_(?:text|bytes)\s*\(/;
const PHP_CREATE_RE = /\b(?:copy|file_put_contents|rename)\s*\(|\bfopen\s*\([^)]{0,1024}['"][wax]/i;
const UPLOAD_RE = /\bdeploy\s*\(|\.put\s*\(|\bsftp\b/i;
const COPY_MOVE_RE = /^(cp|mv|install|rsync|scp|ditto|Copy-Item|Move-Item|Rename-Item)$/i;
const PY_COPY_MOVE_RE = /(?:shutil\.(?:copy|copy2|copyfile|copytree|move)|os\.(?:rename|replace))\s*\(\s*[rRbBfF]{0,2}(['"])(.{0,1024}?)\1\s*,\s*[rRbBfF]{0,2}(['"])(.{0,1024}?)\3/;

// --- where the command runs -----------------------------------------------------------------
const REMOTE_TEXT_RE = /\bremote_ssh\b|\bparamiko\b|exec_command\s*\(|(?:^|[\s;&|(])(?:ssh|plink|sshpass)\s|\bscp\s[^\n]{0,4096}?\S:\S/;   // bounded: no slow backtracking on long input

function toNativePath(p) {
  if (!p) return p;
  p = p.replace(/^["']|["']$/g, '');
  const m = /^\/([a-zA-Z])\/(.*)$/.exec(p);           // Git Bash /c/work/... -> C:/work/...
  if (m) return m[1].toUpperCase() + ':/' + m[2];
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function isUnderHooks(p) {
  if (!p) return false;
  return toNativePath(p).replace(/\\/g, '/').toLowerCase().startsWith(HOOKS_DIR);
}

// A script a command runs is exempt when it is under the hooks folder, except the test fixtures,
// which exist to be caught.
function isExemptRunScript(p) {
  return isUnderHooks(p) &&
    !toNativePath(p).replace(/\\/g, '/').toLowerCase().startsWith(HOOKS_DIR + '/tests/fixtures/');
}

function readScript(p) {
  try {
    if (!p || /^(\\\\|\/\/)/.test(p)) return null;     // never touch network paths (hang risk)
    const st = fs.statSync(p);
    if (!st.isFile() || st.size === 0 || st.size > MAX_SCRIPT_BYTES) return null;
    return fs.readFileSync(p, 'utf8');
  } catch (_) {
    return null;
  }
}

// Collect NAME = "value" / NAME = f"value" / NAME=value assignments so {NAME}, $NAME and
// ${NAME} can be expanded. One file only; values from other modules stay unresolved, and an
// unresolved server path is denied (fail-closed) rather than guessed.
function collectVars(text) {
  const vars = Object.create(null);   // no inherited names: "constructor" etc. are not "present"
  const py = /\b([A-Za-z_]\w*)\s*=\s*[fFrRbB]{0,2}(['"])([^'"\n]*)\2/g;
  let m;
  while ((m = py.exec(text)) !== null) vars[m[1]] = m[3];
  // Shell-style NAME=value, only on lines with no "(": that skips Python code such as
  // ts=datetime.datetime.now().strftime(...), which would otherwise expand into garbage.
  const sh = /(?:^|[\s;&])([A-Za-z_]\w*)=([^\s'";&|()]+)/g;
  for (const line of text.split(/\r?\n/)) {
    if (line.includes('(')) continue;
    sh.lastIndex = 0;
    while ((m = sh.exec(line)) !== null) if (!(m[1] in vars)) vars[m[1]] = m[2];
  }
  return vars;
}

function expand(s, vars) {
  for (let i = 0; i < 6; i++) {
    const before = s;
    s = s.replace(/\{([A-Za-z_]\w*)\}|\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g,
      (all, a, b, c) => { const k = a || b || c; return Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : all; });
    if (s === before) break;
  }
  return s;
}

function tokensOf(s) {
  return s.split(/\s+/).map((t) => t.replace(/^[\s'"`(,]+|[\s'"`),;]+$/g, '')).filter(Boolean);
}

function isAbsoluteServerPath(t) { return /^['"]?\//.test(t) && !/[{$]/.test(t); }
// ~ means home ONLY where a shell expands it: a bare word that starts with ~/ (or is ~) in the command
// as written. Three review rounds found other shapes where ~ stays literal (PHP, "~/x" in quotes,
// --opt=~/x, ~ arriving through a variable, ~\x), so the rule is now positive: anything not on the
// list of bare ~ words is a literal folder named ~ in the current directory. homeWordsOf() builds the
// list from the RAW command, before variables are filled in; findDangerous sets it per command.
let HOME_WORDS = new Set();
function homeWordsOf(rawSeg, php) {
  if (php) return new Set();                         // PHP never expands ~
  const words = rawSeg.split(/\s+/).filter((w) => /^~(?:\/|$)/.test(w));
  if (words.length > 64) return new Set();           // bounded work per command; none = nothing is home
  return new Set(words.map((w) => w.replace(/[\s'"`),;]+$/, '')));
}
// A path is home when it IS a bare ~ word or lies under one (cp x ~/bk/ creates ~/bk/x).
function isHomePath(t) {
  if (!/^~(?:\/|$)/.test(t)) return false;
  for (const w of HOME_WORDS) {
    const base = w.replace(/\/+$/, '');
    if (t === w || t === base) return true;
    // Under a bare ~ word: one level only (cp x ~ creates ~/x), so an unrelated quoted "~/a/b" stays literal.
    if (base === '~' ? /^~\/[^/]+$/.test(t) : t.startsWith(base + '/')) return true;
  }
  return false;
}
function isLocalPcPath(t) { return /^[A-Za-z]:[\\/]/.test(t) || /^\/[a-z]\//.test(t); }
function isWebPath(t) {
  const s = String(t).replace(/[\\/]{2,}/g, '/');    // /usr/share/nginx//html is nginx/html
  return WEB_ANYWHERE_RE.test(s) || WEB_SERVER_ONLY_RE.test(s);
}
// Starts from a fixed place: /, ~ (home), or a drive letter. Anything else is relative.
function isAnchoredPath(t) { return /^['"]?(?:\/|[A-Za-z]:[\\/])/.test(t) || isHomePath(t); }

// An "offweb" folder is private only when no web folder sits ABOVE it. An off-web backup may
// mirror the live layout (~/offweb/x/wp-content/themes/...), so a web word
// AFTER "offweb" is a mirror, not a web root; one BEFORE it (public_html/offweb-x/) is public.
// A RELATIVE path is only as private as the folder the command runs in: after a cd into a web
// folder (or into one this hook cannot resolve), and in PHP, "offweb-x/" lands INSIDE the web
// root and gets no exemption. relUnsafe (from cdLeavesRelUnsafe) says which applies.
function isOffwebPrivate(t, relUnsafe) {
  const m = OFFWEB_RE.exec(t || '');
  if (!m || isWebPath(t.slice(0, m.index) + '/')) return false;
  return !relUnsafe || isAnchoredPath(t);
}

// Folder changes are judged ONE WAY (two review rounds showed that matching every command form a
// shell allows is a losing game). ANY cd-family word in a command (cd, chdir, pushd, popd, sl,
// Set-Location, Push-Location, Pop-Location), wherever it sits (after then/do/{, inside a subshell,
// inside echo text), makes relative paths unsafe. Only a command that is nothing but a plain folder
// change to an anchored path outside every web folder (cd /x, cd -P /x, ssh host "cd /x,
// exec_command("cd /x, os.chdir('/x')) makes them safe again, and only from the next command on.
const CD_WORD_RE = /\b(?:cd|chdir|pushd|popd|sl|Set-Location|Push-Location|Pop-Location)\b/i;
// No closing quote or ) may follow the cd: "(ls && cd /home)" or ssh host "cd /x" closes a child shell,
// so the folder change ends with it. One \s* per position keeps matching linear on long whitespace.
const SAFE_CD_RE = new RegExp('^\\s*(?:(?:ssh|plink|sshpass)\\s[^"\'`]*["\']\\s*|[\\w.]*(?:exec_command|run)\\s*\\(\\s*[rRbBfF]{0,2}["\']\\s*)?' +
  '(?:cd(?:\\s+-[PL])*\\s+(["\']?)([^\\s"\';&|`$(){}]+)\\1|(?:os\\.)?chdir\\s*\\(\\s*[rRbBfF]{0,2}(["\'])([^"\'`$(){}]+)\\3\\s*\\))' +
  '\\s*$');
function cdLeavesRelUnsafe(seg, relUnsafe) {
  if (!CD_WORD_RE.test(seg)) return relUnsafe;
  const m = SAFE_CD_RE.exec(seg);
  if (!m) return true;
  const t = m[2] !== undefined ? m[2] : m[4];
  return !isAnchoredPath(t) || isWebPath('/' + t.replace(/\\/g, '/') + '/');
}

// True when any command in the text could leave relative paths inside a web folder. Used for an
// Edit (its new lines may run after a cd elsewhere in the file) and for a script a command runs.
function textMakesRelUnsafe(text, php) {
  return !!php || text.split(SEGMENT_SPLIT_RE).some((seg) => {
    HOME_WORDS = homeWordsOf(seg, false);
    return cdLeavesRelUnsafe(seg, false);
  });
}

// Private = nothing there is web-served: an off-web folder (see above), or an absolute server,
// home (~/) or local path with no web-folder marker. An unresolved variable is never private (fail-closed).
function isPrivateDest(t, relUnsafe) {
  if (!t || /[{$]/.test(t)) return false;
  if (isOffwebPrivate(t, relUnsafe)) return true;
  if (isWebPath(t)) return false;
  return isAbsoluteServerPath(t) || isHomePath(t) || isLocalPcPath(t);
}

// What a copy/move CREATES: its destination and, when that destination is a folder, each
// destination/<source name>. Flags, redirections and a trailing "&" are skipped; -Destination,
// --target-directory= and (for cp/mv/install only: rsync's -t means "keep times") -t name the
// destination explicitly; -Path and -LiteralPath name sources.
function copyMoveTargets(verbName, argText) {
  // Redirections are not arguments. A bare operator ("2> /dev/null") also takes the next word with it,
  // or /dev/null would pass as the destination and hide the real one.
  const raw = tokensOf(argText);
  const toks = [];
  for (let i = 0; i < raw.length; i++) {
    if (/^(?:\d*>>?|\d*<|&>>?|>&)$/.test(raw[i])) { i++; continue; }
    if (!/^\d*[<>]|^&>|^[\\;+&]+$/.test(raw[i])) toks.push(raw[i]);
  }
  const gnuTarget = /^(cp|mv|install)$/i.test(verbName);
  const canBackup = /^(cp|mv|install|rsync)$/i.test(verbName);
  let dest = null;
  let backupSuffix = null;                           // cp/mv/install/rsync -b: each replaced file gets one
  let explicitSuffix = null;
  let noBackup = false;
  const pos = [];
  const optPaths = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (canBackup && /^--backup=(?:none|off)$/.test(t)) { noBackup = true; continue; }   // backups explicitly off
    // The last --backup= wins (GNU), so a later real type turns backups back on.
    if (canBackup && (/^--backup(?:=.*)?$/.test(t) || /^-[A-Za-z]*b[A-Za-z]*$/.test(t))) { backupSuffix = '~'; noBackup = false; continue; }
    // A suffix alone also turns backups on for cp/mv/install. rsync's -S is --sparse, not a suffix.
    const sx = /^--suffix=(.+)$/.exec(t);
    if (canBackup && sx) { explicitSuffix = sx[1]; if (gnuTarget) backupSuffix = '~'; continue; }
    if (gnuTarget && t === '-S' && i + 1 < toks.length) { explicitSuffix = toks[++i]; backupSuffix = '~'; continue; }
    const m = /^--target-directory=(.+)$/.exec(t);
    if (m) { dest = m[1]; continue; }
    if (((gnuTarget && t === '-t') || /^-Destination$/i.test(t)) && i + 1 < toks.length) { dest = toks[++i]; continue; }
    // PowerShell also takes -Destination:path, and Rename-Item names its new name with -NewName.
    const pd = /^-(?:Destination|NewName):(.+)$/i.exec(t);
    if (pd) { dest = pd[1]; continue; }
    if (/^-NewName$/i.test(t) && i + 1 < toks.length) { dest = toks[++i]; continue; }
    const pp = /^-(?:Path|LiteralPath):(.+)$/i.exec(t);
    if (pp) { pos.push(pp[1]); continue; }
    if (/^-(?:Path|LiteralPath)$/i.test(t) && i + 1 < toks.length) { pos.push(toks[++i]); continue; }
    // rsync options that name a folder create files there too (--backup-dir=x or --backup-dir x).
    // Only --backup-dir keeps backups; the others read from their folder or hold temporary files, but
    // their space-form value still is not a source or destination.
    const ov = /^--backup-dir(?:=(.+))?$/.exec(t);
    if (ov) { if (ov[1]) optPaths.push(ov[1]); else if (i + 1 < toks.length) optPaths.push(toks[++i]); continue; }
    if (/^--(?:temp-dir|partial-dir|compare-dest|copy-dest|link-dest)$/.test(t) && i + 1 < toks.length) { i++; continue; }
    if (t.startsWith('-')) continue;
    pos.push(t);
  }
  let srcs = pos;
  if (dest === null) {
    if (pos.length < 2) return { dest: null, created: [], optPaths };
    dest = pos[pos.length - 1];
    srcs = pos.slice(0, -1);
  }
  // Rename-Item's new name lands in the folder of the item being renamed, not the current folder.
  if (/^Rename-Item$/i.test(verbName) && !/[\\/]/.test(dest) && srcs.length === 1 && /[\\/]/.test(srcs[0])) {
    dest = srcs[0].replace(/[\\/][^\\/]*$/, '') + '/' + dest;
  }
  const created = [dest];
  const clean = dest.replace(/[\\/]+$/, '');
  const looksDir = /[\\/]$/.test(dest) || srcs.length > 1 || !basenameOf(clean).includes('.');
  if (looksDir) for (const s of srcs) created.push(clean + '/' + basenameOf(s));
  // With -b (and no --backup-dir taking the backups elsewhere) each file it replaces is kept as
  // file~ (or the --suffix), right next to the destination.
  if (backupSuffix && !optPaths.length && !noBackup) {
    const suf = explicitSuffix || backupSuffix;
    const files = looksDir ? created.slice(1) : [dest];
    for (const f of files) created.push(f + suf);
  }
  return { dest, created, optPaths };
}

// sed -i.bak / perl -pi.bak / sed -i '.bak' (BSD) / --in-place=.bak write FILE<suffix> next to each
// edited file. The script (first non-flag word unless -e/-f gave it) is not a file.
function inPlaceBackups(seg) {
  // Anywhere a word boundary allows (after ssh host, sudo -u x, env, nice ...): this only ADDS paths
  // to judge, so a stray "sed -i.bak" in a message can cost a false deny but never hide a backup.
  const m = /(?:^|[\s;&|("'`])(sed|perl)\s+(.*)$/.exec(seg);
  if (!m) return [];
  const words = m[2].match(/"[^"]*"|'[^']*'|\S+/g) || [];
  let suffix = null;
  let scriptGiven = false;
  const files = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // Only a backup-shaped suffix counts, and a later flag that merely contains an i (perl -Mwarnings)
    // never overwrites one already found.
    const lp = /^--in-place=(.+)$/.exec(w);
    if (lp) { if (/^[._~*-]/.test(lp[1])) suffix = lp[1]; continue; }
    const sh = /^-[A-Za-z]*i(.+)$/.exec(w);
    if (sh && !w.startsWith('--')) { if (/^[._~*-]/.test(sh[1])) suffix = sh[1]; continue; }
    if (/^-[A-Za-z]*i$/.test(w) && i + 1 < words.length && /^['"]?\.[^\s'"]*['"]?$/.test(words[i + 1])) {
      suffix = words[++i].replace(/^['"]|['"]$/g, '');
      continue;
    }
    if (/^-(?:e|f|-expression|-file)$/.test(w)) { scriptGiven = true; i++; continue; }
    if (w.startsWith('-')) continue;
    if (!scriptGiven) { scriptGiven = true; continue; }
    files.push(w.replace(/^['"]|['"]$/g, ''));
  }
  // A backup suffix starts with . _ - ~ or * (perl -Mstrict is a module, not "-i" + "ct").
  if (!suffix || /['"]/.test(suffix) || !/^[._~*-]/.test(suffix)) return [];
  return files.map((f) => f + suffix);
}

// The files tar / zip / curl / wget write: the archive (-f, --file, old-style "czf NAME", or glued on
// as -czfNAME), zip's first plain word, a download's -o / --output / wget -O. These are only ADDED to
// what the command is judged on, never in place of it: three review rounds showed that a new branch
// replacing the judged words can drop something the original hook caught.
const ARCHIVE_DL_RE = /(?:^|[\s(;&|'"`])(tar|zip|curl|wget)(?=\s)([^;&|]*)/gi;
function archiveDownloadTargets(seg) {
  const out = [];
  ARCHIVE_DL_RE.lastIndex = 0;
  let m;
  while ((m = ARCHIVE_DL_RE.exec(seg)) !== null) {
    const v = m[1].toLowerCase();
    const tt = tokensOf(m[2]);
    if (v === 'tar') {
      if (tt.some((w) => /^(?:-[A-Za-z]*[xt][A-Za-z]*|--extract|--get|--list)$/.test(w)) ||
          /^[A-Za-z]*[xt][A-Za-z]*$/.test(tt[0] || '')) continue;     // extract / list writes no archive
      for (let i = 0; i < tt.length; i++) {
        const fe = /^--file=(.+)$/.exec(tt[i]);
        const glued = /^-[A-Za-z]*f(.*[./\\].*)$/.exec(tt[i]);
        if (fe) out.push(fe[1]);
        else if (glued) out.push(glued[1]);
        else if ((/^-[A-Za-z]*f[A-Za-z]*$/.test(tt[i]) || tt[i] === '--file' ||
                  (i === 0 && /^[A-Za-z]*f[A-Za-z]*$/.test(tt[i]))) && i + 1 < tt.length) out.push(tt[++i]);
      }
    } else if (v === 'zip') {
      const first = tt.find((w) => !w.startsWith('-'));
      if (first) out.push(first);
    } else {
      for (let i = 0; i < tt.length; i++) {
        const eq = /^(?:--output|--output-document)=(.+)$/.exec(tt[i]);
        if (eq) out.push(eq[1]);
        else if ((tt[i] === '-o' || tt[i] === '--output' || tt[i] === '--output-document' ||
                  (v === 'wget' && tt[i] === '-O')) && i + 1 < tt.length) out.push(tt[++i]);
      }
      // A download saved under the address's own file name: wget without -O, curl -O /
      // --remote-name. It lands in the current folder, or in wget -P / curl --output-dir.
      const named = v === 'wget' ? !tt.some((w) => /^(?:-O|--output-document)(?:=|$)/.test(w))
        : tt.some((w) => /^(?:-[A-Za-z]*O[A-Za-z]*|--remote-name(?:-all)?)$/.test(w));
      if (named) {
        let dir = '';
        for (let i = 0; i < tt.length; i++) {
          const de = /^(?:--directory-prefix|--output-dir)=(.+)$/.exec(tt[i]);
          if (de) dir = de[1];
          else if ((tt[i] === '-P' && v === 'wget') || tt[i] === '--directory-prefix' || tt[i] === '--output-dir') {
            if (i + 1 < tt.length) dir = tt[++i];
          }
        }
        for (const w of tt) {
          const u = /^(?:https?|ftp):\/\/[^/?#\s]+((?:\/[^?#\s]*)?)/i.exec(w);
          if (!u) continue;
          const name = (u[1] || '').split('/').pop();
          if (name) out.push(dir ? dir.replace(/[\\/]+$/, '') + '/' + name : name);
        }
      }
    }
  }
  return out;
}

// Where a LOCAL folder change leaves this PC's shell (opts.cwd is the session folder). Only a change
// that IS a command counts, not the letters cd inside a file name. A target this hook cannot resolve,
// popd, or a change it cannot parse at command position makes the folder unknown ('').
// The target is one quoted string or one word with no spaces, so matching stays linear on long input.
const LOCAL_CD_RE = /^\s*(cd|pushd|popd|sl|chdir|Set-Location|Push-Location|Pop-Location)(?![\w-])(?:\s+-{1,2}[A-Za-z][\w-]*)*(?:\s+("[^"]*"|'[^']*'|[^\s"';&|`]+))?\s*$/i;
const CD_AT_COMMAND_RE = /(?:^|[;&|(`]|\b(?:then|do|else)\s)\s*(?:cd|pushd|popd|sl|chdir|Set-Location|Push-Location|Pop-Location)(?![\w-])/i;
function localCwdAfter(seg, cwd) {
  if (!CD_WORD_RE.test(seg)) return cwd;
  const m = LOCAL_CD_RE.exec(seg);
  if (!m) return CD_AT_COMMAND_RE.test(seg) ? '' : cwd;
  if (/^(?:popd|Pop-Location)$/i.test(m[1])) return '';
  const t = (m[2] || '').replace(/^["']|["']$/g, '').trim();
  if (!t || t === '~' || /^~[\\/]/.test(t)) return '~';          // home: never a web folder here
  if (t === '-' || /[{$`]/.test(t)) return '';
  const n = t.replace(/\\/g, '/');
  if (/^\//.test(n) || /^[A-Za-z]:\//.test(n)) return n;
  return cwd ? path.posix.normalize(cwd + '/' + n) : '';
}

// Commands end at a newline, &&, ||, ;, | or a lone & between spaces (a background job; the & in
// R&D/, a=1&b=2, >& or &> is not a break).
const SEGMENT_SPLIT_RE = /\r?\n|&&|\|\||;|\||(?<=\s)&(?=\s|$)/;

// Returns {token, why} for the first dangerous backup the text would create, or null.
function findDangerous(text, opts) {
  const vars = collectVars(text);
  const remoteText = opts.remote || REMOTE_TEXT_RE.test(text);
  let relUnsafe = !!opts.php || !!opts.relStart;         // PHP runs from its own, web-served folder
  let localCwd = opts.cwd || '';                         // the PC folder relative paths land in ('' = unknown)
  const segments = text.split(SEGMENT_SPLIT_RE);
  for (const rawSeg of segments) {
    if (!rawSeg.trim()) continue;
    const trimmed = rawSeg.trim();
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) continue;   // comments
    let seg = expand(rawSeg, vars);
    // In PHP, a string joined onto something (__DIR__ . '/x', ABSPATH . '/x', $root . '/x') hangs off
    // a folder this hook cannot see, usually the web root: judge it as relative.
    if (opts.php) seg = seg.replace(/\.\s*(['"])[\\/]+/g, ' $1');
    HOME_WORDS = homeWordsOf(rawSeg, opts.php);
    // A folder change that makes relative paths unsafe counts at once; one that makes them safe
    // counts from the next command on, so a later "& cd /home" cannot clear an earlier cd.
    const relNext = cdLeavesRelUnsafe(seg, relUnsafe);
    if (!remoteText) localCwd = localCwdAfter(seg, localCwd);
    if (relNext) relUnsafe = true;

    let judged = [];
    let createdOnly = null;                              // for a copy/move: the paths it creates
    let segRemote = remoteText;
    const verb = VERB_CREATE_RE.exec(seg);
    if (PY_LOCAL_CREATE_RE.test(seg) && !verb) {
      judged = tokensOf(seg);
      segRemote = false;                                  // Python file ops run on this PC
      const pm = PY_COPY_MOVE_RE.exec(seg);
      if (pm) {
        const pclean = pm[4].replace(/[\\/]+$/, '');
        createdOnly = new Set([pm[4], pclean + '/' + basenameOf(pm[2])]);   // what lands, not the source
      }
      if (pm && isPrivateDest(pm[4], relUnsafe)) {
        // shutil/os copy or move into a private place: judge only what lands there.
        const clean = pm[4].replace(/[\\/]+$/, '');
        judged = [pm[4]];
        if (/[\\/]$/.test(pm[4]) || !basenameOf(clean).includes('.')) judged.push(clean + '/' + basenameOf(pm[2]));
      }
    } else if (verb) {
      const after = seg.slice(verb.index + verb[0].length);
      judged = tokensOf(after);
      if (verb[1].toLowerCase() === 'dd') {
        // dd writes only of=. Every word stays judged as before; the local folder rule looks only at
        // what is written, so reading if=logo.png.bak in a web folder is not a new backup there.
        createdOnly = new Set(judged.filter((w) => w.startsWith('of=')).map((w) => w.slice(3)));
        judged = judged.concat([...createdOnly]);
      }
      if (/\b(subprocess|os\.system)\b/.test(seg)) segRemote = false;
      if (/(?:^|[\s(])(?:ssh|plink|sshpass)\s/.test(seg)) segRemote = true;
      if (COPY_MOVE_RE.test(verb[1])) {
        const cm = copyMoveTargets(verb[1], after);
        createdOnly = new Set(cm.created.concat(cm.optPaths));
        // rsync folder options are judged by WHERE they point, whatever the file names are (rsync
        // keeps plain names such as wp-config.php there). A relative one sits under the destination.
        for (const v of cm.optPaths) {
          const vp = isAnchoredPath(v) || cm.dest === null ? v : cm.dest.replace(/[\\/]+$/, '') + '/' + v;
          if (localCwd && !segRemote && !isAnchoredPath(vp) && !isLocalPcPath(vp) &&
              WEB_ANYWHERE_RE.test(path.posix.normalize(localCwd + '/' + vp.replace(/\\/g, '/')))) {
            return { token: vp, why: 'an rsync folder option inside a web-served folder (from this PC\'s folder)' };
          }
          if (isPrivateDest(vp, relUnsafe)) continue;
          if (isWebPath(vp)) return { token: vp, why: 'an rsync folder option inside a web-served folder' };
          if (segRemote) return { token: vp, why: 'an rsync folder option on a server, at a location that cannot be proven private' };
        }
        // A $(...) or `...` inside the arguments runs a command of its own, so the cleanup shortcut
        // (judge only what lands) does not apply: every word is judged.
        if (cm.dest !== null && isPrivateDest(cm.dest, relUnsafe) && !/\$\(|`/.test(after)) {
          // Everything lands somewhere private. The sources are being copied or moved OUT,
          // which is the cleanup this hook must never block, so only what lands is judged.
          judged = cm.created.concat(cm.optPaths);
          REDIRECT_RE.lastIndex = 0;
          let r;
          while ((r = REDIRECT_RE.exec(seg)) !== null) judged.push(r[2]);
        } else {
          judged = judged.concat(cm.created);             // + destination (as resolved) and destination/<source name>
        }
      }
    } else if (opts.php && PHP_CREATE_RE.test(seg)) {
      judged = tokensOf(seg);
      segRemote = true;                                   // PHP here runs on the server
    } else if (UPLOAD_RE.test(seg)) {
      judged = tokensOf(seg);
      segRemote = true;                                   // an upload's destination is remote
    } else {
      REDIRECT_RE.lastIndex = 0;
      let r;
      while ((r = REDIRECT_RE.exec(seg)) !== null) judged.push(r[2]);
    }

    const made = inPlaceBackups(seg).concat(archiveDownloadTargets(seg));
    if (made.length) {
      judged = judged.concat(made);
      if (createdOnly) for (const f of made) createdOnly.add(f);
    }
    const psHomeVerb = !!opts.ps && !!verb &&
      /^(?:Copy-Item|Move-Item|Rename-Item|New-Item|Set-Content|Out-File|Add-Content)$/i.test(verb[1]);

    for (const t of judged) {
      // Backup-control flags (--backup=none, --suffix=.bak) name no file; their effect is handled in
      // copyMoveTargets. Every other word, URLs included, is judged as before.
      if (/^--(?:backup|suffix)(?:=[^/\\]*)?$/.test(t)) continue;
      if (!isBackupToken(t)) continue;
      // Local folder rule: a relative path this command CREATES on this PC is judged by where it
      // lands, from the session folder through any cd (localCwd; '' when unknown). A restore or a
      // move OUT is not a new backup there. PowerShell's own cmdlets resolve ~\x and "~/x" to home.
      if (localCwd && !segRemote && (createdOnly === null || createdOnly.has(t)) &&
          !isAnchoredPath(t) && !isLocalPcPath(t) && !(psHomeVerb && /^~(?:[\\/]|$)/.test(t)) &&
          WEB_ANYWHERE_RE.test(path.posix.normalize(localCwd + '/' + t.replace(/\\/g, '/')))) {
        return { token: t, why: 'inside a web-served folder (the session is running in one)' };
      }
      if (isOffwebPrivate(t, relUnsafe)) continue;   // an offweb folder INSIDE a web root is still public
      const tw = t.replace(/[\\/]{2,}/g, '/');            // /usr/share/nginx//html is nginx/html
      if (WEB_ANYWHERE_RE.test(tw) || (segRemote && WEB_SERVER_ONLY_RE.test(tw))) {
        return { token: t, why: 'inside a web-served folder' };
      }
      // A C:/ path is on this PC (e.g. the local side of an scp), never the server side.
      if (segRemote && !isLocalPcPath(t) && !isAbsoluteServerPath(t) && !isHomePath(t)) {
        return { token: t, why: 'on a server, at a location that cannot be proven private' };
      }
    }
    relUnsafe = relNext;
  }
  return null;
}

// Local script files a Bash/PowerShell command runs, resolved against any `cd` before them.
function scriptsRunBy(cmd, cwd) {
  const out = [];
  let dir = cwd || process.cwd();
  const re = /(?:^|[\s;&|(])(?:cd\s+("[^"]+"|'[^']+'|\S+)|(?:python3?|py|node|bash|sh|php|pwsh|powershell)(?:\s+-[A-Za-z]+)*\s+("[^"]+"|'[^']+'|[^\s;&|)]+))/g;
  let m;
  while ((m = re.exec(cmd)) !== null && out.length < 5) {
    if (m[1]) {
      const target = toNativePath(m[1]);
      dir = path.isAbsolute(target) ? target : path.resolve(dir, target);
    } else if (m[2]) {
      const p = toNativePath(m[2]);
      if (!SCRIPT_EXT_RE.test(p)) continue;
      out.push(path.isAbsolute(p) ? p : path.resolve(dir, p));
    }
  }
  return out;
}

// Paths stay readable; any single 28+ character opaque run (a key or token shape) is masked, and so is the
// first folder name under WEBROOT_APPS_DIR (default /srv/sites; the same setting webroot_scan.py reads).
const APPS_DIR = (process.env.WEBROOT_APPS_DIR || '/srv/sites').replace(/\/+$/, '');
const APP_ID_RE = new RegExp(APPS_DIR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[^/\\s\'"]+', 'g');
function redact(t) {
  return String(t).slice(0, 160)
    .replace(APP_ID_RE, APPS_DIR + '/<app>')
    .replace(/[A-Za-z0-9+=_-]{28,}/g, '<redacted>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>');
}

function deny(hit, where) {
  const reason =
    'WEBROOT-BACKUP-GATE BLOCKED THIS CALL.\n' +
    'It would create a backup-style copy ' + where + ':\n  ' + redact(hit.token) + '\n' +
    '(' + hit.why + ').\n\n' +
    'Web servers hand such files to anyone who asks for the name, and a config backup\n' +
    'carries every secret the config holds (database password, API keys).\n\n' +
    'Do this instead:\n' +
    '  - On a server: copy it to an off-web folder in the SSH user\'s home, e.g.\n' +
    '    ~/offweb/<site>-<YYYYMMDD>/  (mkdir -p, then chmod 700; dated, so a later\n' +
    '    backup never overwrites the first),\n' +
    '    or fetch the file back to a local backups/ folder on this PC.\n' +
    '  - In a web project: keep backups out of public/ and static/ (use backups/ or git).\n' +
    'A server backup passes when it is an absolute (or ~/) path that names the off-web\n' +
    'folder ("offweb"), or any absolute path outside every web folder.';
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

let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const tool = input.tool_name || '';
    const ti = input.tool_input || {};
    const cwd = input.cwd || '';

    if (tool === 'Bash' || tool === 'PowerShell') {
      const cmd = ti.command || '';
      // A session that sits in a web folder: a relative backup made on THIS PC lands inside it.
      // The session folder, for the local folder rule (relative paths land there unless a cd moves them).
      const cwdNorm = String(cwd).replace(/\\/g, '/');
      const hit = findDangerous(cmd, { cwd: cwdNorm, ps: tool === 'PowerShell' });
      if (hit) deny(hit, 'from this command');
      for (const p of scriptsRunBy(cmd, cwd)) {
        if (isExemptRunScript(p)) continue;
        const text = readScript(p);
        if (!text) continue;
        // A script started from a web-folder session, with no folder change first, runs there too.
        const h = findDangerous(text, { php: /\.php$/i.test(p), relStart: textMakesRelUnsafe(cmd, false),
          cwd: CD_WORD_RE.test(cmd) ? '' : cwdNorm, ps: /\.ps1$/i.test(p) });
        if (h) deny(h, 'when this command runs ' + path.basename(p));
      }
    }

    if (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit') {
      const fp = ti.file_path || '';
      if (fp && !isUnderHooks(fp)) {
        // The file being written IS a backup copy in a web folder.
        const norm = fp.replace(/\\/g, '/');
        if (isBackupToken(basenameOf(norm)) && WEB_ANYWHERE_RE.test(norm)) {
          deny({ token: fp, why: 'inside a web-served folder' }, 'by writing this file');
        }
        // A script whose code would create one.
        if (SCRIPT_EXT_RE.test(fp)) {
          let text = '';
          if (tool === 'Write') text = ti.content || '';
          else if (tool === 'Edit') text = ti.new_string || '';
          else text = (ti.edits || []).map((e) => e.new_string || '').join('\n');
          const existing = tool === 'Write' ? '' : (readScript(fp) || '');
          const isPhp = /\.php$/i.test(fp) || /<\?php/.test(text);
          // Definitions and imports may live outside the edited snippet: use the file for
          // context, but only judge the NEW text.
          const opts = { php: isPhp, remote: REMOTE_TEXT_RE.test(existing) || isPhp,
            relStart: textMakesRelUnsafe(existing, isPhp) };
          const vars = collectVars(existing);
          const withDefs = Object.keys(vars).map((k) => k + ' = "' + vars[k] + '"').join('\n');
          const h = findDangerous(withDefs + '\n' + text, opts);
          if (h) deny(h, 'from the code being written to ' + path.basename(fp));
        }
      }
    }
  } catch (e) {
    try {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          additionalContext:
            'WARNING: webroot-backup-gate.js ERRORED and is NOT protecting this call ' +
            '(failing open by design so it cannot brick the session). Protection against ' +
            'backups inside web folders is DOWN for this tool call. Tell the user, and re-run: ' +
            'node ~/.claude/hooks/tests/secret-gate.run.js ' +
            '~/.claude/hooks/tests/webroot-backup-gate.cases.jsonl ~/.claude/hooks/webroot-backup-gate.js',
        },
      }));
    } catch (_) { /* stay silent rather than crash the crash handler */ }
  }
  clearTimeout(guard);
  process.exit(0);
});
