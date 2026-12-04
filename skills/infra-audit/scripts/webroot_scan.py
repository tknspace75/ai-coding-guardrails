#!/usr/bin/env python3
r"""webroot_scan.py -- finds backup, dump and secret-shaped files sitting in WEB-SERVED folders.

Only run against servers and sites you own or administer.

WHY THIS EXISTS
---------------
"Backup before editing" copies can end up inside a site's public web root, and the server
hands such files to anyone who asks for the name. A config copy there exposes every secret the
config holds. A PreToolUse hook
(~/.claude/hooks/webroot-backup-gate.js) stops Claude from creating new ones. It cannot see a
backup made by a WordPress plugin, the hosting dashboard, a git merge (.orig) or a person. This
scan looks for backups in the web roots it covers, whatever made them (see WHAT IT CHECKS and
SCOPE LIMIT for what it does not cover).

A whole folder can be a backup, and the files inside it keep their normal names, so a check
on file names alone will not see it. That is why the classifier judges folders as well as
file names.

WHAT IT CHECKS
  Server  Expects a common hosting layout: one folder per site under WEBROOT_APPS_DIR, each
          with its web root in public_html/ (point the variables below at your own server).
          Each web root is listed by ONE ssh `find`
          (names, sizes, dates only; wp-content/cache is skipped and only counted) and
          classified here, so the rules live in one tested place. The same SSH call reads
          each app's home URL with `wp option get home`. Off-web backup folders
          (`<BACKUP_ROOT>/<OFFWEB_PREFIX>*`) must be mode 700.
  Outside Flagged server files that are not PHP get one HEAD request each from this PC, up to
          60 per run (MAX_PROBES); the rest are marked NOT-PROBED (probe cap reached).
          EXPOSED = 200/206 with the on-disk size, or with no Content-Length (treated as
          exposed). Flagged PHP files are never requested, because a request would RUN them.
  Local   Every public/ static/ public_html/ htdocs/ wwwroot/ www/ folder under
          LOCAL_ROOT, found by walking from the root with excludes, never from a
          hand-kept list.

CONFIGURATION (environment variables)
  WEBROOT_SSH_HELPER_DIR  folder holding your own ssh_helper.py (not in this repo). It must
                          define get_ssh_client(), returning a connected paramiko-style client
                          (exec_command(cmd, timeout=...) and close()). No default: when unset or
                          missing, the server scan fails and the row says so.
  WEBROOT_APPS_DIR        server folder holding one subfolder per app, each with a public_html/
                          inside. Default /srv/sites.
  WEBROOT_BACKUP_ROOT     server folder where off-web backup folders live. Default /srv/backups.
  WEBROOT_OFFWEB_PREFIX   name prefix of those folders. Default offweb. Keep it containing "offweb",
                          the marker hooks/webroot-backup-gate.js trusts, or the scan and the gate disagree.
  WEBROOT_LOCAL_ROOT      local folder to sweep. Default ~/work.
  WEBROOT_EXTRA_PRUNE     extra local folder names to skip, comma-separated.

PROOF IT CAN SEE (a zero is only worth reading when these pass)
  --self-test   the classifier must flag every known-bad path and none of the known-good ones.
  sentinels     the server listing must contain wp-config.php, index.php and
                wp-includes/version.php (WordPress apps), so a broken find cannot report "clean".
  HTTP controls home must answer 200; a random .bak path must NOT answer 200; and a real static
                file (jquery.min.js) must answer 200 with its exact on-disk size, which proves the
                EXPOSED test fires on a real download.
  PHP handler   wp-includes/version.php (it only sets variables) must NOT come back at its
                on-disk size. If it does, PHP is served as source and every .php copy is
                downloadable; the row fails and PHP findings are marked EXPOSED.

SCOPE LIMIT
  The server side covers the ONE server that ssh_helper.get_ssh_client() connects to, every
  app on it. A second server needs its own credentials wired in before it is covered.

SAFETY
  Read-only. Never reads or prints file contents. Reports sites by position (APP1, APP2)
  instead of their server folder names; in error text and printed tracebacks, app folder ids, IP addresses and long opaque runs are masked.
  Site addresses and file paths are printed as found. Imports no subprocess module, so it
  cannot open a console window. ALWAYS exits 0: a monitor must never break the audit that
  calls it.

USAGE
  python webroot_scan.py                         human-readable report
  python webroot_scan.py --self-test --json F    what the monthly infra-audit routine runs
  python webroot_scan.py --local-only            skip the server (no SSH, no HTTP)
The JSON carries "audit_rows" already in the infra-audit findings schema (checks + issues), so
the routine copies them into its report instead of re-deriving anything.
"""

import datetime
import importlib.util
import io
import json
import os
import re
import shlex
import ssl
import sys
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid

# Your own SSH helper folder (not in this repo); see CONFIGURATION in the docstring.
SSH_HELPER_DIR = os.environ.get("WEBROOT_SSH_HELPER_DIR", "")
LOCAL_ROOT = os.environ.get("WEBROOT_LOCAL_ROOT") or os.path.join(os.path.expanduser("~"), "work")
APPS_DIR = os.environ.get("WEBROOT_APPS_DIR", "/srv/sites").rstrip("/")
BACKUP_ROOT = os.environ.get("WEBROOT_BACKUP_ROOT", "/srv/backups").rstrip("/")
OFFWEB_PREFIX = os.environ.get("WEBROOT_OFFWEB_PREFIX") or "offweb"
HTTP_TIMEOUT = 15
MAX_PROBES = 60
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) infra-audit-webroot-scan"
CHECK_NAME = "Web-folder exposure scan"

# ------------------------------------------------------------------------------ classifier
# Trees holding code someone else ships. A folder named "backup" in there is source code (a
# vendored AWS SDK inside a plugin has several), not a backup of the site.
CODE_TREES = ("wp-admin/", "wp-includes/", "wp-content/plugins/", "wp-content/mu-plugins/")
CODE_ANYWHERE = ("/vendor/", "/node_modules/")
# WordPress core's own transient update folders: code copies that come and go during updates.
CORE_TRANSIENT = ("wp-content/upgrade-temp-backup/", "wp-content/upgrade/")
# Protection stubs that plugins drop into their backup folders (not a leak themselves).
GUARD_FILES = {".htaccess": 400, "index.html": 400, "index.htm": 400, "index.php": 120,
               "web.config": 600}

# A folder is a backup when backup / old / bak / orig / copy ENDS its name or is followed by a
# date or number: "_backups", "backup-20200101", "mytheme_old", "theme - Copy (2)".
# "backup-generator" or "old-signs" is site content, not a backup, and is left alone.
BACKUP_DIR_RE = re.compile(r"(^|[\s_.\-])(backups?|old|bak|orig|copy)($|[\s_.\-]?\(?[0-9])"
                           r"|^(updraft|ai1wm-backups|backups-dup-lite|wp-snapshots|fm_backup)$"
                           r"|^backwpup-")
REPO_DIRS = (".git", ".svn", ".hg")

# (category, regex on the lowercase file NAME, still applies inside a code tree?)
NAME_RULES = [
    ("backup copy", re.compile(r"\.bak($|[-._~0-9])"), True),
    ("backup copy", re.compile(r"_previous_"), True),
    ("backup copy", re.compile(r"\.(orig|old|save|swp|swo|rej)$"), True),
    ("editor backup", re.compile(r"~$"), True),
    ("php source copy", re.compile(r"\.(php|phtml)[._\-]"), True),
    ("database dump", re.compile(r"\.(sql|sqlite|sqlite3)($|\.)|\.db$"), False),
    ("archive", re.compile(r"\.(zip|tar|tgz|gz|bz2|xz|7z|rar|wpress|daf|jpa)$"), True),
    ("secrets file", re.compile(r"^\.env($|\.)|^\.htpasswd$|^\.git-credentials$"
                                r"|^id_(rsa|dsa|ecdsa|ed25519)"), True),
    ("key file", re.compile(r"\.(pem|key|ppk|p12|pfx)$"), False),
    ("log file", re.compile(r"\.log$|^error_log$|^php_errorlog$"), True),
    # Duplicator's installer sits at the web root; a class named Installer.php inside plugin
    # code is not one (e.g. a plugin's vendor/composer/installers).
    ("installer", re.compile(r"^installer(-backup)?\.php$|^dup-installer"), False),
]
FOLDER_CATEGORIES = ("inside a backup folder", "off-web folder inside the web root")
HIGH_CATEGORIES = ("wp-config copy", "database dump", "secrets file", "key file", "archive",
                   "php source copy")
PHP_EXEC_RE = re.compile(r"\.(php[0-9]?|phtml|phar|pht)$")


def classify(rel, size=None):
    """Return (category, container) when a web-served path should not be there, else None.

    rel is relative to the web root. container is what findings group under: the offending
    folder for a folder hit, the file itself for a name hit."""
    p = rel.replace("\\", "/")
    while p.startswith("./"):
        p = p[2:]
    orig = p.split("/")
    low = p.lower()
    parts = low.split("/")
    base, dirs = parts[-1], parts[:-1]
    in_code = low.startswith(CODE_TREES) or any(t in "/" + low for t in CODE_ANYWHERE)

    for i, d in enumerate(dirs):
        if d in REPO_DIRS:
            return ("exposed repository (%s)" % d, "/".join(orig[:i + 1]))
    for i, d in enumerate(dirs):
        if OFFWEB_PREFIX.lower() in d or "offweb" in d:
            return ("off-web folder inside the web root", "/".join(orig[:i + 1]))
    if not in_code and not low.startswith(CORE_TRANSIENT):
        for i, d in enumerate(dirs):
            if BACKUP_DIR_RE.search(d):
                if base in GUARD_FILES and size is not None and size <= GUARD_FILES[base]:
                    return None
                return ("inside a backup folder", "/".join(orig[:i + 1]))
    if base.startswith("wp-config") and base not in ("wp-config.php", "wp-config-sample.php"):
        return ("wp-config copy", p)
    for cat, rx, in_code_ok in NAME_RULES:
        if in_code and not in_code_ok:
            continue
        if rx.search(base):
            return (cat, p)
    return None


# Every entry here is a typical backup shape or a known WordPress backup plugin's layout.
# (path, size) -- size only matters for the guard-stub rule.
KNOWN_BAD = [
    ("dump.sql", None),
    ("wp-config.php.bak", None),
    ("wp-content/themes/mytheme/functions.php.bak-20200104", None),
    ("wp-config.php.bak-20200102", None),
    (".env", None),
    ("wp-config-old.php", None),
    ("wp-content/themes/mytheme/style_css_PREVIOUS_20200103.bak", None),
    ("wp-content/themes/mytheme/_backups/2020-01-05/header.php", 1500),
    ("wp-content/themes/mytheme/_backups/assets/logo.png", 40000),
    ("wp-content/themes/mytheme/_backups/x/index.php", 900),
    ("wp-content/uploads/foo-file-manager/fm_backup/backup_2020_01_08-db.zip", 9000),
    ("wp-content/updraft/backup_2020-01-08-1200_site_1a2b-db.gz", 9000),
    ("wp-content/ai1wm-backups/site-20200108.wpress", 9000),
    ("wp-content/backups-dup-lite/site_archive.zip", 9000),
    ("backup/site.tar.gz", 9000),
    ("db-export.sql.gz", None),
    (".env.local", None),
    (".git/config", None),
    ("wp-content/debug.log", None),
    ("error_log", None),
    ("index.php~", None),
    ("header.php.orig", None),
    ("style.css.old", None),
    ("functions.php.save", None),
    ("functions.php.2020", None),
    ("offweb-backups-site-20200107/wp-config.php.bak", None),
    ("offweb-site-20200107/wp-config.php", None),
    ("installer.php", None),
    ("wp-content/plugins/foo/functions.php.bak", None),
    ("images/logo.png.bak", None),
    ("wp-content/themes/mytheme_old/style.css", None),
    ("wp-content/themes/mytheme - Copy (2)/functions.php", None),
    ("backup-20200101/index.html", 5000),
    (".svn/entries", None),
    ("wp-content/database/.ht.sqlite", None),
    ("certs/server.key", None),
    (".htpasswd", None),
]
KNOWN_GOOD = [
    ("wp-config.php", None),
    ("wp-config-sample.php", None),
    ("index.php", None),
    ("wp-includes/version.php", None),
    ("wp-includes/js/jquery/jquery.min.js", 87553),
    ("wp-content/themes/example-site/style.css", None),
    ("wp-content/themes/example-site/img/backup.svg", None),
    ("icons/backup.svg", None),
    ("wp-content/plugins/foo-cache/vendor/aws/aws-sdk-php/src/Backup/BackupClient.php", None),
    ("wp-content/plugins/foo-cache/vendor/aws/aws-sdk-php/src/data/backup/2020-01-01/"
     "api-2.json.php", None),
    ("wp-content/plugins/bar-backup/bar-backup.php", None),
    ("wp-content/uploads/foo-file-manager/fm_backup/.htaccess", 60),
    ("wp-content/uploads/foo-file-manager/fm_backup/index.html", 0),
    ("wp-content/upgrade-temp-backup/plugins/foo/foo.php", None),
    ("wp-content/uploads/2020/01/old-sign.jpg", None),
    ("wp-content/uploads/2020/01/hold.png", None),
    ("wp-includes/certificates/ca-bundle.crt", None),
    ("wp-content/plugins/foo/vendor/cacert.pem", None),
    ("robots.txt", None),
    ("favicon.ico", None),
    ("wp-content/plugins/foo/readme.txt", None),
    ("_next/static/chunks/main-abc123.js", None),
    ("wp-content/plugins/foo/vendor/composer/installers/src/Composer/Installers/"
     "Installer.php", 10000),
    ("wp-content/uploads/2020/01/backup-generator/photo.jpg", None),
    ("wp-content/uploads/2020/01/backup-generator.jpg", None),
    ("wp-content/uploads/old-signs/front.jpg", None),
    ("wp-content/themes/example-site/img/copy-icon.svg", None),
]


def self_test():
    """Prove the classifier in BOTH directions before any zero is believed."""
    failures = []
    for rel, size in KNOWN_BAD:
        if classify(rel, size) is None:
            failures.append("missed known-bad: " + rel)
    for rel, size in KNOWN_GOOD:
        hit = classify(rel, size)
        if hit is not None:
            failures.append("false alarm on known-good: %s (%s)" % (rel, hit[0]))
    return failures


# ------------------------------------------------------------------------------ helpers
def redact(text):
    """Mask app folder ids, IPs and long opaque runs in error text."""
    s = str(text)
    s = re.sub(re.escape(APPS_DIR + "/") + r"[^/\s'\"]+", APPS_DIR + "/APP", s)
    s = re.sub(r"\b\d{1,3}(?:\.\d{1,3}){3}\b", "IP", s)
    s = re.sub(r"[A-Za-z0-9+/=_-]{32,}", "REDACTED", s)
    return s


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None   # a redirect is reported as-is, never followed to some other page


_OPENER = urllib.request.build_opener(
    _NoRedirect, urllib.request.HTTPSHandler(context=ssl.create_default_context()))


def head(url):
    """One HEAD request. Returns {'status', 'length'} or {'status': None, 'error'}. No body."""
    req = urllib.request.Request(url, method="HEAD",
                                 headers={"User-Agent": UA, "Accept-Encoding": "identity"})
    try:
        with _OPENER.open(req, timeout=HTTP_TIMEOUT) as r:
            return {"status": r.status, "length": r.headers.get("Content-Length")}
    except urllib.error.HTTPError as ex:
        return {"status": ex.code, "length": ex.headers.get("Content-Length") if ex.headers else None}
    except Exception as ex:   # timeout, DNS, TLS: report it, never guess
        return {"status": None, "error": type(ex).__name__}


def exposure(resp, size):
    st = resp.get("status")
    if st is None:
        return "UNVERIFIED"
    if st in (200, 206):
        ln = resp.get("length")
        if ln is None or (str(ln).isdigit() and int(ln) == size):
            return "EXPOSED"
        return "SERVED-OTHER-SIZE"
    if st in (401, 403, 404, 410):
        return "BLOCKED"
    if 300 <= st < 400:
        return "REDIRECTED"
    return "UNVERIFIED"


def site_base(home):
    u = urllib.parse.urlsplit(home or "")
    if u.scheme in ("http", "https") and u.netloc:
        return "%s://%s" % (u.scheme, u.netloc)
    return None


def url_for(base, rel):
    return base + "/" + urllib.parse.quote(rel)


# ------------------------------------------------------------------------------ server
# One SSH round trip. NUL-separated records so no file name can break the parse.
SERVER_CMD = r"""
cd __APPS__ 2>/dev/null || { printf 'NOAPPS\0'; exit 0; }
for a in */; do
  a=${a%/}; w="$a/public_html"
  [ -d "$w" ] || continue
  printf 'APP\t%s\0' "$a"
  printf 'HOME\t%s\0' "$(cd "$w" && wp option get home --skip-plugins --skip-themes 2>/dev/null | head -1)"
  find "$w" -path "$w/wp-content/cache" -prune -o -type f -printf 'F\t%s\t%T@\t%P\0' 2>/dev/null
  printf 'CACHE\t%s\0' "$(find "$w/wp-content/cache" -type f 2>/dev/null | wc -l)"
  printf 'END\t%s\0' "$a"
done
find __BACKUP_ROOT__ -maxdepth 1 -name __OFFWEB_GLOB__ -printf 'OFFWEB\t%m\t%y\t%f\0' 2>/dev/null
printf 'DONE\0'
""".replace("__APPS__", shlex.quote(APPS_DIR)).replace(
    "__BACKUP_ROOT__", shlex.quote(BACKUP_ROOT)).replace(
    "__OFFWEB_GLOB__", shlex.quote(OFFWEB_PREFIX + "*"))


def fetch_server_listing():
    """Load your own ssh_helper.py by its file path (never via sys.path) and run SERVER_CMD.

    Raises when WEBROOT_SSH_HELPER_DIR is unset or holds no ssh_helper.py; scan_server reports
    that as a failed server scan."""
    if not SSH_HELPER_DIR:
        raise RuntimeError("WEBROOT_SSH_HELPER_DIR is not set, so the server cannot be scanned")
    path = os.path.join(SSH_HELPER_DIR, "ssh_helper.py")
    if not os.path.isfile(path):
        raise RuntimeError("no ssh_helper.py in WEBROOT_SSH_HELPER_DIR")
    spec = importlib.util.spec_from_file_location("ssh_helper", path)
    helper = importlib.util.module_from_spec(spec)
    # It may read its own credentials. Nothing it returns is printed, but if it raises, the
    # exception text is printed after redact(), so keep secrets out of its error messages.
    spec.loader.exec_module(helper)
    conn = helper.get_ssh_client()
    try:
        _, out, err = conn.exec_command(SERVER_CMD, timeout=300)
        raw = out.read()
        err.read()
    finally:
        conn.close()
    return raw


def parse_listing(raw):
    apps, offweb, done, noapps, bad = [], [], False, False, 0
    cur = None
    for rec in raw.split(b"\0"):
        if not rec.strip():
            continue
        s = rec.decode("utf-8", "replace").lstrip("\r\n")
        tag, _, rest = s.partition("\t")
        if tag == "APP":
            cur = {"label": "APP%d" % (len(apps) + 1), "home": "", "files": [], "cache_files": 0,
                   "complete": False}
            apps.append(cur)
        elif tag == "HOME" and cur is not None:
            cur["home"] = rest.strip()
        elif tag == "F" and cur is not None:
            bits = rest.split("\t", 2)
            try:
                cur["files"].append((bits[2], int(bits[0]), float(bits[1])))
            except (ValueError, IndexError):
                bad += 1   # counted and reported: a skipped record could hide a file
        elif tag == "CACHE" and cur is not None:
            cur["cache_files"] = int(rest.strip() or 0) if rest.strip().isdigit() else 0
        elif tag == "END" and cur is not None:
            cur["complete"] = True
        elif tag == "OFFWEB":
            bits = rest.split("\t", 2)
            if len(bits) == 3:
                offweb.append({"name": bits[2], "mode": bits[0], "type": bits[1]})
        elif tag == "DONE":
            done = True
        elif tag == "NOAPPS":
            noapps = True
    return apps, offweb, done, noapps, bad


def pick_positive_control(files):
    by_rel = dict((f[0], f[1]) for f in files)
    jq = "wp-includes/js/jquery/jquery.min.js"
    if by_rel.get(jq):
        return jq, by_rel[jq]
    for rel, size, _ in files:
        if (size > 0 and rel.count("/") <= 4 and classify(rel, size) is None
                and re.search(r"\.(js|css|png|jpg|jpeg|svg|ico|txt|webp)$", rel.lower())):
            return rel, size
    return None, None


def scan_server():
    t0 = time.time()
    res = {"status": "ok", "error": None, "apps": [], "offweb": [], "probes_used": 0}
    try:
        raw = fetch_server_listing()
    except Exception as ex:
        res["status"] = "error"
        res["error"] = redact("%s: %s" % (type(ex).__name__, ex))[:300]
        return res
    apps, offweb, done, noapps, bad = parse_listing(raw)
    res["bad_records"] = bad
    if noapps:
        res["status"] = "error"
        res["error"] = "no %s folder on the server" % APPS_DIR
    elif not done:
        res["status"] = "error"
        res["error"] = "server listing ended early (no DONE marker); results incomplete"

    probes = 0
    for app in apps:
        names = set(f[0] for f in app["files"])
        is_wp = "wp-config.php" in names
        need = ("wp-config.php", "index.php", "wp-includes/version.php") if is_wp else ()
        missing = [n for n in need if n not in names]
        base = site_base(app["home"])
        a = {"app": app["label"], "domain": base or "(unknown)", "wordpress": is_wp,
             "files_listed": len(app["files"]), "cache_files_skipped": app["cache_files"],
             "listing_complete": app["complete"],
             "sentinels_ok": app["complete"] and not missing and len(app["files"]) > 0,
             "sentinels_missing": missing, "controls": None, "findings": []}
        for rel, size, mtime in app["files"]:
            hit = classify(rel, size)
            if hit:
                a["findings"].append({
                    "path": rel, "size": size,
                    "modified": datetime.datetime.fromtimestamp(mtime).strftime("%Y-%m-%d"),
                    "category": hit[0], "container": hit[1], "http": None, "exposure": None})
        if base:
            ctl = {"home": head(base + "/")}
            ctl["random_bak"] = head(base + "/" + uuid.uuid4().hex + ".bak-00000000")
            pos_rel, pos_size = pick_positive_control(app["files"])
            if pos_rel:
                r = head(url_for(base, pos_rel))
                ctl["positive"] = {"path": pos_rel, "size": pos_size, "http": r,
                                   "exposure": exposure(r, pos_size)}
            else:
                ctl["positive"] = {"path": None, "exposure": "NO-CANDIDATE"}
            ctl["ok"] = (ctl["home"].get("status") == 200
                         and ctl["random_bak"].get("status") not in (200, 206)
                         and ctl["positive"].get("exposure") == "EXPOSED")
            # PHP backups are never requested because a request RUNS them. That premise is checked
            # here every run: version.php only sets variables, so running it is harmless. If it
            # comes back at its exact on-disk size, PHP is being served as SOURCE, and every PHP
            # copy in the web root is a readable download.
            ver = "wp-includes/version.php"
            sizes = dict((f[0], f[1]) for f in app["files"])
            php_source = False
            if ver in sizes:
                r = head(url_for(base, ver))
                php_source = r.get("status") in (200, 206) and str(r.get("length")) == str(sizes[ver])
                ctl["php_handler"] = {"path": ver, "http": r, "source_served": php_source}
            a["controls"] = ctl
            a["php_served_as_source"] = php_source
            order = sorted(a["findings"], key=lambda f: (f["category"] not in HIGH_CATEGORIES,
                                                         f["path"]))
            for f in order:
                if PHP_EXEC_RE.search(f["path"].lower()):
                    f["exposure"] = ("EXPOSED (PHP served as source)" if php_source
                                     else "NOT-PROBED (PHP runs if requested)")
                    continue
                if probes >= MAX_PROBES:
                    f["exposure"] = "NOT-PROBED (probe cap %d reached)" % MAX_PROBES
                    continue
                probes += 1
                f["http"] = head(url_for(base, f["path"]))
                f["exposure"] = exposure(f["http"], f["size"])
        else:
            for f in a["findings"]:
                f["exposure"] = "NOT-PROBED (site address unknown)"
        res["apps"].append(a)

    for o in offweb:
        o["ok"] = o["type"] == "d" and o["mode"] == "700"
    res["offweb"] = offweb
    res["probes_used"] = probes
    res["seconds"] = round(time.time() - t0, 1)
    return res


# ------------------------------------------------------------------------------ local
PRUNE = {"node_modules", ".git", ".next", ".nuxt", ".svelte-kit", "__pycache__", ".venv", "venv",
         "site-packages", ".turbo", ".vercel", ".cache", "worktrees", "backups",
         "archive", "_archive", "dist", "build", "out", ".expo", "pods",
         "deriveddata"}
PRUNE |= {n.strip().lower() for n in os.environ.get("WEBROOT_EXTRA_PRUNE", "").split(",")
          if n.strip()}
WEB_DIR_NAMES = {"public", "static", "public_html", "htdocs", "wwwroot", "www"}
INNER_PRUNE = {"node_modules", ".git"}
DEPLOY_MARKERS = (".vercel", "vercel.json", "netlify.toml", "firebase.json", "wrangler.toml")


def deployment_of(web_dir):
    """A host serves the public/ folder sitting directly in the project root, so only the web
    folder's own parent is checked for a deploy marker. (Walking further up would tag
    template folders deep inside a deployed repo as deployed.)"""
    low = web_dir.lower().replace("/", "\\")
    if "\\android\\" in low or "\\ios\\" in low:
        return "ships inside a mobile app bundle"
    parent = os.path.dirname(web_dir)
    if any(os.path.exists(os.path.join(parent, m)) for m in DEPLOY_MARKERS):
        return "deployed site"
    return "local only"


def scan_local():
    t0 = time.time()
    res = {"root": LOCAL_ROOT, "pruned": sorted(PRUNE), "web_dirs": [], "dirs_walked": 0,
           "files_scanned": 0, "walk_errors": 0}
    if not os.path.isdir(LOCAL_ROOT):
        res["error"] = "local root not found"
        return res

    def onerr(_e):
        res["walk_errors"] += 1

    for dp, dn, _fn in os.walk(LOCAL_ROOT, onerror=onerr):
        res["dirs_walked"] += 1
        keep = []
        for d in dn:
            if d.lower() in WEB_DIR_NAMES:
                res["web_dirs"].append(scan_web_dir(os.path.join(dp, d), onerr))
            elif d.lower() not in PRUNE:
                keep.append(d)
        dn[:] = keep   # a web dir is walked once, by scan_web_dir; never twice
    res["files_scanned"] = sum(w["files"] for w in res["web_dirs"])
    res["seconds"] = round(time.time() - t0, 1)
    return res


def scan_web_dir(web_dir, onerr):
    w = {"path": os.path.relpath(web_dir, LOCAL_ROOT), "deployment": deployment_of(web_dir),
         "files": 0, "findings": []}
    for dp, dn, fn in os.walk(web_dir, onerror=onerr):
        dn[:] = [d for d in dn if d.lower() not in INNER_PRUNE]
        for f in fn:
            full = os.path.join(dp, f)
            w["files"] += 1
            try:
                size = os.path.getsize(full)
            except OSError:
                size = None
            rel = os.path.relpath(full, web_dir).replace("\\", "/")
            hit = classify(rel, size)
            if hit:
                w["findings"].append({"path": rel, "size": size, "category": hit[0],
                                      "container": hit[1]})
    return w


# ------------------------------------------------------------------------------ report
def group_key(f):
    return f["container"] if f["category"] in FOLDER_CATEGORIES or f["category"].startswith(
        "exposed repository") else f["category"]


def build_issues(server, local, today):
    issues = []
    for a in server.get("apps", []):
        groups = {}
        for f in a["findings"]:
            groups.setdefault(group_key(f), []).append(f)
        host = urllib.parse.urlsplit(a["domain"]).netloc
        site = host or a["app"]
        label = re.sub(r"^www\.", "", site).split(".")[0]
        off = "%s/%s-%s-%s" % (BACKUP_ROOT, OFFWEB_PREFIX, label, today.replace("-", ""))
        for key, fs in sorted(groups.items(), key=lambda kv: -len(kv[1])):
            cat = fs[0]["category"]
            exposed = [f for f in fs if f["exposure"].startswith("EXPOSED")]
            blocked = [f for f in fs if f["exposure"] == "BLOCKED"]
            php = [f for f in fs if (f["exposure"] or "").startswith("NOT-PROBED (PHP")]
            other = len(fs) - len(exposed) - len(blocked) - len(php)
            exts = {}
            for f in fs:
                e = os.path.splitext(f["path"])[1].lower() or "(none)"
                exts[e] = exts.get(e, 0) + 1
            where = ("the folder %s/" % key) if (cat in FOLDER_CATEGORIES
                                                 or cat.startswith("exposed repository")) else cat
            title = "%s: %d file%s in the web root (%s), %d downloadable" % (
                site, len(fs), "" if len(fs) == 1 else "s", where, len(exposed))
            detail = ("Category: %s. Types: %s. From outside: %d downloadable (HTTP 200/206 at the "
                      "on-disk size, or with no Content-Length), %d blocked, %d PHP not "
                      "requested (a request would run them), %d other. Newest file dated %s. "
                      "Examples: %s. Names and sizes only; contents never read." % (
                          cat, ", ".join("%d %s" % (n, e) for e, n in sorted(exts.items(),
                                                                          key=lambda kv: -kv[1])),
                          len(exposed), len(blocked), len(php), other,
                          max(f["modified"] for f in fs),
                          "; ".join(f["path"] for f in fs[:4])))
            if cat in FOLDER_CATEGORIES or cat.startswith("exposed repository"):
                move = "the folder '%s'" % key
            else:
                move = "each file listed in the scanner JSON under category '%s'" % cat
            fix = ("Interactive session only, with the user's OK (a server change; a report-only "
                   "run must not move anything). Confirm "
                   "nothing on the live site uses it, then move %s from the %s web root "
                   "(%s/%s/public_html, run 'wp option get home' there to match the site) into "
                   "%s/ after mkdir -p and chmod 700 on that folder. Purge the site cache for "
                   "those URLs so no cached copy stays downloadable. Re-run webroot_scan.py and "
                   "confirm the row reads OK." % (move, site, APPS_DIR, a["app"], off))
            issues.append({"title": title,
                           "severity": "high" if (exposed or cat in HIGH_CATEGORIES
                                                  or cat.startswith("exposed repository"))
                           else "medium",
                           "detail": detail, "fix": fix})
    local_only = []
    for w in local.get("web_dirs", []):
        if not w["findings"]:
            continue
        if w["deployment"] == "local only":
            local_only.append(w)
            continue
        issues.append({
            "title": "%s (%s): %d backup-shaped file%s in a served folder" % (
                w["path"], w["deployment"], len(w["findings"]),
                "" if len(w["findings"]) == 1 else "s"),
            "severity": "high",
            "detail": "Categories: %s. Examples: %s. Anything in this folder is public once "
                      "deployed." % (", ".join(sorted(set(f["category"] for f in w["findings"]))),
                                     "; ".join(f["path"] for f in w["findings"][:4])),
            "fix": ("Interactive session only, with the user's OK (a report-only run must not "
                    "move anything). Move them out of %s (for example into the project's "
                    "backups/ folder), then ask the user before committing and before "
                    "redeploying. Re-run webroot_scan.py and confirm the row reads OK."
                    % w["path"])})
    if local_only:
        n = sum(len(w["findings"]) for w in local_only)
        issues.append({
            "title": "%d backup-shaped file%s in %d local-only served folder%s (not a deployed "
                     "site)" % (n, "" if n == 1 else "s", len(local_only),
                                "" if len(local_only) == 1 else "s"),
            "severity": "medium",
            "detail": "No deploy marker next to these folders, so nothing suggests they are "
                      "public. Folders: %s." % "; ".join(
                          "%s (%s)" % (w["path"], ", ".join(f["path"] for f in w["findings"][:3]))
                          for w in local_only),
            "fix": "Tidy when convenient: move them into that project's backups/ folder. Only "
                   "urgent if one of these folders is served beyond this PC."})
    return issues


RERUN = ("Then re-run by hand: python ~/.claude/skills/infra-audit/scripts/"
         "webroot_scan.py --self-test")


def build_check_row(st_failures, server, local, local_only):
    """Return (row, proof_issues).

    Every proof step that fails ALSO yields an issue. Without one, the audit email would read
    CHECK FAILED at best and never say which scan could not see."""
    notes, status, problems = [], "ok", []

    def problem(sev, title, detail, fix):
        problems.append({"title": title, "severity": sev, "detail": detail, "fix": fix})

    if st_failures is None:   # --self-test not given: the classifier was not proven this run
        status = "warn"
        notes.append("self-test not run")
        problem("medium", "Web-folder scan self-test was not run, so a clean result is unproven",
                "The classifier was not checked against its known-bad and known-good paths "
                "this run.", RERUN)
    elif st_failures:
        status = "fail"
        notes.append("SELF-TEST FAILED (%d)" % len(st_failures))
        problem("high", "Web-folder scan self-test failed, so a clean result cannot be trusted",
                "; ".join(st_failures[:5]),
                "Fix the classifier in webroot_scan.py and run test_webroot_scan.py. " + RERUN)
    else:
        notes.append("self-test pass")
    if local_only:
        notes.append("server NOT scanned (--local-only)")
        status = "warn" if status == "ok" else status
    elif server.get("status") != "ok":
        status = "fail"
        notes.append("server scan did not complete: %s" % server.get("error"))
        problem("high", "Web-folder scan could not read the server, so the live sites were NOT "
                        "checked", str(server.get("error")),
                "Check SSH access (WEBROOT_SSH_HELPER_DIR set, its ssh_helper.py credentials "
                "valid, server reachable). " + RERUN)
    for a in server.get("apps", []):
        site = urllib.parse.urlsplit(a["domain"]).netloc or a["domain"]
        ctl = a.get("controls") or {}
        bits = "%s %s: %d files" % (a["app"], site, a["files_listed"])
        if not a["sentinels_ok"]:
            status = "fail"
            missing = ", ".join(a["sentinels_missing"]) or "listing incomplete"
            bits += ", BLIND (sentinels missing: %s)" % missing
            problem("high", "%s: server listing incomplete, so this site was NOT fully checked"
                    % site, "Sentinel files not seen: %s." % missing, RERUN)
        else:
            bits += ", sentinels seen"
        if a["controls"] is None:
            status = "warn" if status == "ok" else status
            bits += ", HTTP not checked (site address unknown)"
            problem("medium", "%s: site address unknown, so nothing was checked from outside"
                    % site, "'wp option get home' returned no URL for %s." % a["app"],
                    "Check that WordPress answers 'wp option get home' in that app. " + RERUN)
        elif not ctl.get("ok"):
            status = "warn" if status == "ok" else status
            bits += ", HTTP controls FAILED (downloadable/blocked labels unproven)"
            problem("medium", "%s: HTTP controls failed, so downloadable/blocked labels are "
                              "unproven" % site,
                    "home=%s, random .bak=%s, known file=%s" % (
                        ctl.get("home", {}).get("status"), ctl.get("random_bak", {}).get("status"),
                        ctl.get("positive", {}).get("exposure")),
                    "Check the site is up and the home URL does not redirect. " + RERUN)
        else:
            bits += ", HTTP controls pass"
        if a.get("php_served_as_source"):
            status = "fail"
            bits += ", PHP SERVED AS SOURCE (every .php file is a readable download)"
            problem("high", "%s: PHP is being served as SOURCE" % site,
                    "wp-includes/version.php came back at its exact on-disk size, so every .php "
                    "file in the web root (wp-config.php included) is a readable download.",
                    "Urgent: the web server is not running PHP. Take it to the host "
                    "and treat every .php file as exposed until it is fixed.")
        elif ctl and "php_handler" not in ctl:
            bits += ", PHP handler not checked (no version.php)"
        n = len(a["findings"])
        e = sum(1 for f in a["findings"] if f["exposure"].startswith("EXPOSED"))
        bits += ", %d flagged (%d downloadable)" % (n, e)
        if n:
            status = "fail"
        notes.append(bits)
    if server.get("bad_records"):
        status = "warn" if status == "ok" else status
        notes.append("%d unreadable listing records skipped" % server["bad_records"])
        problem("medium", "Web-folder scan skipped %d unreadable server listing records"
                % server["bad_records"], "A skipped record could hide a file.", RERUN)
    bad_off = [o["name"] for o in server.get("offweb", []) if not o["ok"]]
    if server.get("offweb"):
        notes.append("off-web folders %d/%d mode 700" % (
            len(server["offweb"]) - len(bad_off), len(server["offweb"])))
    if bad_off:
        status = "warn" if status == "ok" else status
        problem("medium", "Off-web backup folder not owner-only (mode 700): %s"
                % ", ".join(bad_off), "Other accounts on the server could read these backups.",
                "chmod 700 each listed folder under %s (a server change: the user's OK "
                "first). " % BACKUP_ROOT + RERUN)
    webs = local.get("web_dirs", [])
    lf = sum(len(w["findings"]) for w in webs)
    ldep = sum(len(w["findings"]) for w in webs if w["deployment"] != "local only")
    notes.append("local: %d served folders, %d files, %d flagged" % (
        len(webs), local.get("files_scanned", 0), lf))
    # Local positive control: if you have deployed static sites under LOCAL_ROOT, a sweep that
    # finds none is blind, not clean. With no deployed sites there, this row stays a warning.
    if local.get("error") or not any(w["deployment"] == "deployed site" for w in webs):
        status = "warn" if status == "ok" else status
        why = local.get("error") or "no deployed site's public folder found"
        notes.append("LOCAL SWEEP BLIND (%s)" % why)
        problem("medium", "Local web-folder sweep saw nothing it expected (%s)" % why,
                "No deployed site's public/ folder was found under %s." % LOCAL_ROOT,
                "Check that folder exists and is readable. " + RERUN)
    if ldep:
        status = "fail"
    elif lf:
        status = "warn" if status == "ok" else status
    return {"name": CHECK_NAME, "status": status, "detail": "; ".join(notes)}, problems


def print_report(st_failures, server, local, row, issues, local_only):
    print("WEB-FOLDER EXPOSURE SCAN  %s" % datetime.datetime.now().strftime("%Y-%m-%d %H:%M"))
    print("=" * 74)
    print("Self-test: %s" % ("not run" if st_failures is None
                             else "PASS" if not st_failures else "FAIL"))
    for f in st_failures or []:
        print("   " + f)
    if local_only:
        print("Server: skipped (--local-only)")
    else:
        print("Server: %s%s" % (server.get("status"), (" -- " + server["error"])
                                if server.get("error") else ""))
        for a in server.get("apps", []):
            print("  %s  %s  files=%d  cache-skipped=%d  sentinels=%s" % (
                a["app"], a["domain"], a["files_listed"], a["cache_files_skipped"],
                "OK" if a["sentinels_ok"] else "MISSING " + ",".join(a["sentinels_missing"])))
            ctl = a.get("controls")
            if ctl:
                print("     controls: home=%s  random-.bak=%s  positive(%s)=%s  => %s" % (
                    ctl["home"].get("status"), ctl["random_bak"].get("status"),
                    ctl["positive"].get("path"), ctl["positive"].get("exposure"),
                    "PASS" if ctl["ok"] else "FAIL"))
            for f in a["findings"]:
                print("     FLAG  %-34s %-22s %9s  %s" % (f["category"][:34], f["exposure"][:22],
                                                        f["size"], f["path"]))
        for o in server.get("offweb", []):
            print("  off-web folder %s mode=%s %s" % (o["name"], o["mode"],
                                                     "OK" if o["ok"] else "NOT 700"))
    print("Local: %d served folders under %s, %d files, %d dirs walked, %d walk errors" % (
        len(local.get("web_dirs", [])), LOCAL_ROOT, local.get("files_scanned", 0),
        local.get("dirs_walked", 0), local.get("walk_errors", 0)))
    for w in local.get("web_dirs", []):
        print("  %-66s %-28s files=%-4d flagged=%d" % (w["path"], w["deployment"], w["files"],
                                                     len(w["findings"])))
        for f in w["findings"]:
            print("     FLAG  %-30s %s" % (f["category"][:30], f["path"]))
    print("")
    print("ROW    [%s] %s" % (row["status"].upper(), row["detail"]))
    for i in issues:
        print("ISSUE  [%s] %s" % (i["severity"].upper(), i["title"]))


def main():
    args = sys.argv[1:]
    if "--help" in args or "-h" in args:
        print(__doc__)
        return
    json_out = None
    if "--json" in args:
        i = args.index("--json")
        if i + 1 < len(args):
            json_out = args[i + 1]
    local_only = "--local-only" in args
    today = datetime.date.today().isoformat()
    payload = {"check": "webroot_scan", "generated": datetime.datetime.now().isoformat(
        timespec="seconds"), "self_test": "not_run"}
    try:
        # None = not run (never reported as a pass); [] = ran and passed.
        st_failures = self_test() if "--self-test" in args else None
        payload["self_test"] = ("fail" if st_failures else "pass") if "--self-test" in args \
            else "not_run"
        payload["self_test_failures"] = st_failures or []
        server = {"status": "skipped", "apps": [], "offweb": []} if local_only else scan_server()
        local = scan_local()
        row, proof = build_check_row(st_failures, server, local, local_only)
        issues = proof + build_issues(server, local, today)   # a blind scan leads the list
        payload.update({"verdict": {"ok": "CLEAN", "warn": "CHECK", "fail": "ACTION NEEDED"}[
            row["status"]], "server": server, "local": local,
            "audit_rows": {"checks": [row], "issues": issues}})
        print_report(st_failures, server, local, row, issues, local_only)
    except Exception as ex:
        print(redact(traceback.format_exc()), file=sys.stderr)
        row = {"name": CHECK_NAME, "status": "fail",
               "detail": "scanner crashed: %s" % redact("%s: %s" % (type(ex).__name__, ex))[:200]}
        payload.update({"verdict": "CRASHED", "audit_rows": {"checks": [row], "issues": [{
            "title": "Web-folder exposure scan crashed", "severity": "high",
            "detail": row["detail"],
            "fix": "Run it by hand to see the traceback: python "
                   "~/.claude/skills/infra-audit/scripts/webroot_scan.py "
                   "--self-test"}]}})
    if json_out:
        try:
            with io.open(json_out, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, indent=2)
            print("JSON written: %s" % json_out)
        except Exception:
            print("WARNING: could not write JSON to %s" % json_out)
            print(redact(traceback.format_exc()), file=sys.stderr)


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(errors="replace")
    except Exception:
        pass
    try:
        main()
    except Exception:
        print("webroot_scan.py crashed, reporting and exiting 0:")
        print(redact(traceback.format_exc()), file=sys.stderr)
    sys.exit(0)
