"""Generate tests/webroot-backup-gate.cases.jsonl (EXPECT|description|payload-json per line).

All paths, hosts and script names in the cases are made up. The first line of the output is a
header case (an empty payload the hook allows) that says so.

DENY cases are made-up deploy scripts that put backup copies inside a site's public
web folder, plus the other shapes that do the same thing. ALLOW cases are the safe patterns and
normal work that must keep flowing. Re-run this after changing the hook (it overwrites the
.jsonl and the fixture scripts and prints what it wrote), then, FROM THE HOOKS FOLDER (the
producer cases use paths relative to it):
  node tests/secret-gate.run.js tests/webroot-backup-gate.cases.jsonl webroot-backup-gate.js
It also writes the made-up producer scripts in tests/fixtures/site-tools/ that those cases run.
Installed under ~/.claude/hooks, this generator is never scanned by the hook (it holds dangerous
shapes on purpose), but fixture scripts a command runs from tests/fixtures/ still are, so the
suite passes from an installed copy as well as from a repo checkout.
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SITE_TOOLS = r"C:\home\me\site-tools"
WEB = "/var/www/site/public_html"
OFF = "/home/user/offweb-backups"
cases = []

# Made-up producer scripts with the dangerous shape (a remote copy next to the live file). The DENY
# cases run them by path, so the hook has to open the file to catch them.
FIX = os.path.join(HERE, "fixtures", "site-tools")
FIX_REL = "tests/fixtures/site-tools"
PRODUCERS = ["deploy_page_a", "deploy_page_b", "deploy_page_c", "deploy_page_d",
             "deploy_page_e", "deploy_page_f", "deploy_page_g", "deploy_page_h",
             "deploy_page_i", "fix_page_a", "fix_page_b", "fix_page_c",
             "sync_page_a", "sync_page_b"]
PRODUCER_CODE = ("# Made-up test fixture for webroot-backup-gate (written by webroot-backup-gate.make-cases.py). "
                 "Not a real deploy script.\n"
                 "import remote_ssh as s\nimport time\nT = s.THEME\nFN = f\"{T}/functions.php\"\n"
                 "ts = time.strftime('%Y%m%d')\n"
                 "out, _ = s.run(f\"cp '{FN}' '{FN}.bak-{ts}' && echo BACKED_UP\")\n")
os.makedirs(FIX, exist_ok=True)
for _name in PRODUCERS:
    with open(os.path.join(FIX, _name + ".py"), "w", encoding="utf-8", newline="\n") as _fh:
        _fh.write(PRODUCER_CODE)
print(f"wrote {len(PRODUCERS)} fixture scripts -> {FIX}")


def bash(expect, desc, command, cwd=r"C:\work"):
    cases.append((expect, desc, {"tool_name": "Bash", "tool_input": {"command": command}, "cwd": cwd}))


def ps(expect, desc, command):
    cases.append((expect, desc, {"tool_name": "PowerShell", "tool_input": {"command": command}, "cwd": SITE_TOOLS}))


def write(expect, desc, file_path, content):
    cases.append((expect, desc, {"tool_name": "Write", "tool_input": {"file_path": file_path, "content": content}}))


def edit(expect, desc, file_path, new_string):
    cases.append((expect, desc, {"tool_name": "Edit", "tool_input": {
        "file_path": file_path, "old_string": "x", "new_string": new_string}}))


# ---- DENY: the made-up producer scripts, each run by path ----
for name in PRODUCERS:
    bash("DENY", f"producer script {name}.py", f"cd {FIX_REL} && python {name}.py", cwd="")
bash("DENY", "producer run by quoted path",
     f'python "{FIX_REL}/deploy_page_b.py"', cwd="")

# ---- DENY: other shapes of the same risk ----
bash("DENY", "inline wp-config copy next to the live file",
     f"python -c \"import remote_ssh; remote_ssh.run('cp {WEB}/wp-config.php {WEB}/wp-config.php.bak-20260102')\"")
bash("DENY", "cd into web root then relative backup",
     f"python -c \"import remote_ssh; remote_ssh.run('cd {WEB} && cp wp-config.php wp-config.php.save')\"")
bash("DENY", "ssh copy to .orig under /var/www",
     'ssh user@host "cp /var/www/html/index.php /var/www/html/index.php.orig"')
bash("DENY", "local web project public/ backup",
     "cp public/logo.png public/logo.png.bak", cwd=r"C:\work\web-app")
bash("DENY", "_PREVIOUS_ rename inside the theme",
     f"python -c \"import remote_ssh; remote_ssh.run('mv {WEB}/wp-content/themes/t/header.php "
     f"{WEB}/wp-content/themes/t/header_PREVIOUS_.php')\"")
bash("DENY", "redirect a wp-config dump into the web root",
     f"python -c \"import remote_ssh; remote_ssh.run('cat {WEB}/wp-config.php > {WEB}/wp-config.bak')\"")
bash("DENY", "heredoc script with a next-to-file backup",
     "python - <<'EOF'\nimport remote_ssh as s\nFN = s.THEME + '/functions.php'\n"
     "s.run(f\"cp '{FN}' '{FN}.bak-20260108'\")\nEOF")
ps("DENY", "PowerShell Copy-Item into a site's public folder",
   r"Copy-Item C:\work\web-app\public\a.png C:\work\web-app\public\a.png.orig")
write("DENY", "Write a backup file straight into public/",
      r"C:\work\web-app\public\hero.webp.bak", "x")
write("DENY", "Write a deploy script that backs up next to the live file",
      r"C:\home\me\site-tools\example_deploy.py",
      "import remote_ssh as s\nimport time\nT = s.THEME\nFN = f\"{T}/functions.php\"\nts = time.strftime('%Y%m%d')\n"
      "out, _ = s.run(f\"cp '{FN}' '{FN}.bak-{ts}' && echo BACKED_UP\")\n")
write("DENY", "Write a PHP script that copies to .bak- on the server",
      r"C:\home\me\site-tools\example_copy.php",
      "<?php\n$f = ABSPATH . 'wp-config.php';\ncopy($f, $f . '.bak-' . date('Ymd'));\n")
write("DENY", "Write a script that uploads a backup into the theme",
      r"C:\home\me\site-tools\example_upload.py",
      f"import remote_ssh\nTHEME = \"{WEB}/wp-content/themes/t\"\nremote_ssh.deploy('functions.php', f\"{{THEME}}/functions.php.bak\")\n")
edit("DENY", "Edit an existing deploy script to add a next-to-file backup",
     f"{FIX_REL}/deploy_page_d.py", "out, _ = s.run(f\"cp '{FN}' '{FN}.bak-2' && echo OK\")")

# ---- ALLOW: the safe patterns ----
bash("ALLOW", "backup to the off-web folder, chmod 700",
     f"python -c \"import remote_ssh; remote_ssh.run('mkdir -p {OFF} && chmod 700 {OFF} && "
     f"cp -a {WEB}/wp-config.php {OFF}/wp-config.php.bak')\"")
bash("ALLOW", "backup to an absolute server path outside every web folder",
     f"python -c \"import remote_ssh; remote_ssh.run('cp {WEB}/x.php /home/user/private-backups/x.php.bak')\"")
bash("ALLOW", "move stray backups OUT of the web root (a cleanup)",
     f"python -c \"import remote_ssh; remote_ssh.run(\\\"find {WEB} -name '*.bak-*' -exec mv {{}} {OFF}/ \\\\;\\\")\"")
bash("ALLOW", "restore a live file FROM the off-web folder",
     f"python -c \"import remote_ssh; remote_ssh.run('cp {OFF}/wp-config.php.bak {WEB}/wp-config.php')\"")
write("ALLOW", "fetch a live file back to local backups/ (Python open w)",
      r"C:\home\me\site-tools\example_fetch_backup.py",
      "import os, remote_ssh\nHERE = os.path.dirname(os.path.abspath(__file__))\n"
      "open(os.path.join(HERE, \"backups\", \"functions_php_backup_20260108.php\"), \"wb\").write("
      "remote_ssh.fetch(remote_ssh.THEME + \"/functions.php\"))\n")
bash("ALLOW", "local .bak next to a source file",
     "cp src/app.py src/app.py.bak.20260108",
     cwd=r"C:\work\app")
bash("ALLOW", "local copy into site-tools backups/",
     "cp C:/home/me/site-tools/server.py C:/home/me/site-tools/backups/server_copy.py")
ps("ALLOW", "PowerShell local copy into backups/",
   r"Copy-Item C:\home\me\site-tools\server.py C:\home\me\site-tools\backups\server_copy.py")
bash("ALLOW", "read-only grep for backup names", 'grep -rn "\\.bak-" docs/',
     cwd=r"C:\work\site-project")
bash("ALLOW", "read-only remote listing piped to head",
     f"python -c \"import remote_ssh; print(remote_ssh.run('ls {WEB} | head'))\"")
bash("ALLOW", "read-only remote find with backup globs",
     f"python -c \"import remote_ssh; print(remote_ssh.run(\\\"find {WEB} -name '*.bak-*' -o -name '*_PREVIOUS_*' 2>/dev/null | wc -l\\\"))\"")
bash("ALLOW", "print a string that mentions .bak", "python -c \"print('.bak')\"")
bash("ALLOW", "git status", "git status --porcelain")
bash("ALLOW", "commit from a message file", "git commit -F msg.txt")
bash("ALLOW", "cd to the home dir", "cd ~ && ls")
write("ALLOW", "Write a doc that describes the risky pattern",
      r"C:\work\site-project\docs\NOTES.md",
      f"Never run cp functions.php functions.php.bak-DATE inside {WEB}; use {OFF} instead.")
write("ALLOW", "Write a legit icon named backup.svg into public/",
      r"C:\work\web-app\public\icons\backup.svg", "<svg></svg>")
write("ALLOW", "Write into local site-tools backups/",
      r"C:\home\me\site-tools\backups\example_backup_20260108.py", "x = 1\n")
edit("ALLOW", "Edit this hook's own source (hooks folder is exempt)",
     "~/.claude/hooks/webroot-backup-gate.js",   # the hook expands ~ itself, so no real home path lands in the cases
     f"// example: cp '{{FN}}' '{{FN}}.bak-{{ts}}' inside {WEB}")
bash("ALLOW", "run a read-only server scan script",
     "python scan.py",
     cwd=r"C:\home\me\AppData\Local\Temp\claude\C--work-site\0000-session\scratchpad")
bash("ALLOW", "run a scanner whose regexes mention the backup patterns",
     "python find_backup_producers.py",
     cwd=r"C:\home\me\AppData\Local\Temp\claude\C--work-site\0000-session\scratchpad")
bash("ALLOW", "run a server.py regression test", "cd /c/home/me/site-tools && python test_server.py")

# ---- a copy/move is judged by what it CREATES, not its sources ----
# A cleanup that moves a web-root backup OUT must pass; a copy that lands one IN must not.
bash("ALLOW", "cleanup: mv a web-root backup FOLDER to the off-web folder",
     f"ssh user@host \"mkdir -p {OFF} && mv {WEB}/wp-content/themes/t/_backups {OFF}/theme-backups\"")
bash("ALLOW", "cleanup: mv one .bak-date file to the off-web folder",
     f"ssh user@host \"mv {WEB}/wp-config.php.bak-20260101 {OFF}/\"")
write("ALLOW", "cleanup script moves the theme _backups folder to offweb via remote_ssh",
      rf"{SITE_TOOLS}\move_theme_backups_offweb.py",
      f"import remote_ssh\nSRC = \"{WEB}/wp-content/themes/t/_backups\"\nDST = \"{OFF}/theme-backups\"\n"
      f"remote_ssh.run(f\"mkdir -p {OFF} && chmod 700 {OFF} && mv {{SRC}} {{DST}}\")\n")
bash("ALLOW", "fetch a web-root backup to local backups/ with scp",
     f"scp user@host:{WEB}/wp-config.php.bak-20260101 C:/home/me/site-tools/backups/")
write("ALLOW", "local cleanup: shutil.move a public/ backup into backups/",
      r"C:\work\web-app\scripts\tidy_public.py",
      "import shutil\nshutil.move(r\"C:\\work\\web-app\\public\\hero.webp.bak\", "
      "r\"C:\\work\\web-app\\backups\\hero.webp.bak\")\n")
bash("ALLOW", "run the infra-audit web-folder scanner (backup patterns are data there)",
     "python C:/home/me/.claude/skills/infra-audit/scripts/webroot_scan.py --self-test --json out.json")
bash("DENY", "restore a backup-named file INTO the web root through a folder destination",
     f"ssh user@host \"cp {OFF}/wp-config.php.bak-20260101 {WEB}/\"")
bash("DENY", "an offweb-named folder INSIDE public_html is still public",
     f"ssh user@host \"mkdir -p {WEB}/offweb-backups && cp {WEB}/wp-config.php {WEB}/offweb-backups/wp-config.php.bak\"")
ps("DENY", "Copy-Item -Destination a public folder keeps the backup name there",
   r"Copy-Item -Path C:\home\me\site-tools\backups\logo.png.bak -Destination C:\work\web-app\public\ ")
bash("DENY", "rsync -t means keep-times, not target: a backup into the web root is still caught",
     f"ssh user@host \"rsync -t {OFF}/wp-config.php.bak-20260101 {WEB}/\"")
bash("DENY", "a trailing & is not the destination",
     f"ssh user@host \"cp {OFF}/wp-config.php.bak-20260101 {WEB}/ &\"")
bash("ALLOW", "cleanup into an off-web MIRROR of the live layout (offweb-.../wp-content/...)",
     f"ssh user@host \"mkdir -p {OFF}/wp-content/themes/t && mv {WEB}/wp-content/themes/t/_backups "
     f"{OFF}/wp-content/themes/t/\"")
write("ALLOW", "cleanup script with shell variables moves _backups into the off-web mirror",
      rf"{SITE_TOOLS}\example_backups_mirror.py",
      "import remote_ssh\nCMD = r'''\nW=$(ls -d /var/www/*/public_html | head -1)\n"
      f"DEST={OFF}/wp-content/themes/t\nmkdir -p \"$DEST\"\nmv \"$W/wp-content/themes/t/_backups\" \"$DEST/\"\n'''\n"
      "remote_ssh.run(CMD)\n")
bash("ALLOW", "cp -t names an off-web target folder (GNU form)",
     f"ssh user@host \"cp -t {OFF}/ {WEB}/wp-config.php.bak-20260101\"")
write("DENY", "shutil.copy a public/ file to a .bak copy inside public/",
      r"C:\work\web-app\scripts\copy_logo.py",
      "import shutil\nshutil.copy(r\"C:\\work\\web-app\\public\\logo.png\", "
      "r\"C:\\work\\web-app\\public\\logo.png.bak\")\n")

# Relative "offweb" paths: private only while the working folder is known to be off-web.
bash("DENY", "relative offweb folder after cd into the web root",
     f"ssh user@host \"cd {WEB} && mkdir -p offweb-x && cp wp-config.php offweb-x/wp-config.php.bak\"")
bash("DENY", "relative offweb folder after cd into a theme folder below the web root",
     f"ssh user@host \"cd {WEB} && cd wp-content/themes/t && cp functions.php offweb/functions.php.bak\"")
bash("DENY", "relative offweb folder after cd to a path the hook cannot resolve",
     "ssh user@host \"cd $APP_DIR && cp wp-config.php offweb/wp-config.php.bak\"")
write("DENY", "paramiko script copies into a relative offweb folder after cd into the web root",
      r"C:\home\me\site-tools\backup_rel_offweb.py",
      "import paramiko\nssh = paramiko.SSHClient()\n"
      f"ssh.exec_command(\"cd {WEB} && cp wp-config.php offweb/wp-config.php.bak\")\n")
write("DENY", "PHP copies into a relative offweb folder (PHP runs from its web folder)",
      r"C:\home\me\site-tools\backup_offweb.php",
      "<?php\ncopy('wp-config.php', 'offweb/wp-config.php.bak');\n")
write("DENY", "PHP copies into __DIR__ . '/offweb/' (inside its web folder)",
      r"C:\home\me\site-tools\backup_offweb_dir.php",
      "<?php\ncopy(__DIR__ . '/wp-config.php', __DIR__ . '/offweb/wp-config.php.bak');\n")
bash("ALLOW", "relative offweb folder with no cd lands in the SSH user's home",
     f"ssh user@host \"mkdir -p offweb-x && cp {WEB}/wp-config.php offweb-x/wp-config.php.bak\"")
bash("ALLOW", "relative offweb folder after cd back out to an absolute private folder",
     f"ssh user@host \"cd {WEB} && cd /home && cp {WEB}/wp-config.php offweb-x/wp-config.php.bak\"")
bash("ALLOW", "relative offweb folder after cd into the app folder ABOVE the web root",
     "ssh user@host \"cd /srv/sites/example-app && cp public_html/wp-config.php offweb/wp-config.php.bak\"")
bash("ALLOW", "home-anchored ~/offweb/ path after cd into the web root",
     f"ssh user@host \"cd {WEB} && mkdir -p ~/offweb/site-20260101 && cp wp-config.php ~/offweb/site-20260101/wp-config.php.bak\"")

# Home-relative (~/) paths are judged too: home is private unless the path names a web folder.
bash("DENY", "a ~/ path that names a web root inside the home folder",
     f"ssh user@host \"cp {WEB}/wp-config.php ~/sites/example-app/public_html/wp-config.php.bak\"")
bash("ALLOW", "a ~/backups folder on the server is private",
     f"ssh user@host \"cp {WEB}/wp-config.php ~/backups/wp-config.php.bak\"")

# Review round 1 of the relative-offweb fix: folder-change tracking, rsync folder options, PHP joins.
bash("DENY", "rsync --backup-dir into the web root while the destination is a private ~/ folder",
     f"ssh user@host \"rsync -a --backup --backup-dir={WEB}/old.bak /srv/in/wp-config.php ~/stage/\"")
bash("DENY", "rsync --backup-dir (space form) into the web root, absolute private destination",
     f"ssh user@host \"rsync -a --backup --backup-dir {WEB}/old.bak /srv/in/wp-config.php /home/stage/\"")
bash("DENY", "a tilde-backslash name is a literal file in the web root, not home",
     f"ssh user@host \"cd {WEB} && cp wp-config.php ~\\x.bak\"")
bash("DENY", "cd -P into the web root is still a cd into the web root",
     f"ssh user@host \"cd -P {WEB} && cp wp-config.php offweb/wp-config.php.bak\"")
bash("DENY", "the words cd /home inside echo text do not move the shell",
     f"ssh user@host \"cd {WEB} && echo now cd /home please && cp wp-config.php offweb/x.bak\"")
bash("DENY", "pushd then popd returns to the web root",
     f"ssh user@host \"cd {WEB} && pushd /tmp && popd && cp wp-config.php offweb/x.bak\"")
bash("DENY", "cd to a command substitution cannot be resolved",
     "ssh user@host \"cd `ls -d /srv/*/public_html` && cp wp-config.php offweb/x.bak\"")
write("DENY", "os.chdir to a variable, then a relative offweb copy over ssh",
      r"C:\home\me\site-tools\chdir_var_offweb.py",
      "import os, paramiko\nW = get_dir()\nos.chdir(W)\nssh = paramiko.SSHClient()\n"
      "ssh.exec_command(\"cp wp-config.php offweb/x.bak\")\n")
bash("DENY", "a later & cd /home does not clear an earlier cd into the web root",
     f"ssh user@host \"cd {WEB} && cp wp-config.php offweb/x.bak & cd /home\"")
write("DENY", "PHP joins ABSPATH . '/offweb/' (the web root)",
      r"C:\home\me\site-tools\abspath_offweb.php",
      "<?php\ncopy(ABSPATH . 'wp-config.php', ABSPATH . '/offweb/wp-config.php.bak');\n")
write("DENY", "PHP joins dirname(__DIR__) . '/offweb/'",
      r"C:\home\me\site-tools\parent_dir_offweb.php",
      "<?php\ncopy('wp-config.php', dirname(__DIR__) . '/offweb/wp-config.php.bak');\n")
bash("DENY", "~/www is cPanel's link to public_html",
     f"ssh user@host \"cp {WEB}/wp-config.php ~/www/wp-config.php.bak\"")
bash("ALLOW", "cd -P to an absolute private folder, then a relative offweb copy",
     f"ssh user@host \"cd -P /home && cp {WEB}/wp-config.php offweb-x/wp-config.php.bak\"")
bash("ALLOW", "2>&1 is a redirect, not a command break",
     f"ssh user@host \"cp {WEB}/wp-config.php {OFF}/wp-config.php.bak 2>&1\"")
write("ALLOW", "PHP copies to an absolute offweb folder",
      r"C:\home\me\site-tools\absolute_offweb.php",
      f"<?php\ncopy('wp-config.php', '{OFF}/wp-config.php.bak');\n")

# Review round 2: one-way folder-change rule, quoted &, ~ that a shell or PHP never expands, rsync folders.
bash("DENY", "an & inside a quoted folder name does not split the copy",
     "cp \"R&D/wp-config.php\" public_html/wp-config.php.bak")
bash("DENY", "a cd after then still moves into the web root",
     f"ssh user@host \"if true; then cd {WEB}; fi; cp wp-config.php offweb-b/wp-config.php.bak\"")
bash("DENY", "cd -- into the web root",
     f"ssh user@host \"cd -- {WEB} && cp wp-config.php offweb/x.bak\"")
bash("DENY", "a subshell cd does not move the outer shell out of the web root",
     f"ssh user@host \"cd {WEB} && (cd /home && ls) && cp wp-config.php offweb-b/x.bak\"")
write("DENY", "PHP never expands ~, so ~/ is a folder inside its web folder",
      r"C:\home\me\site-tools\tilde_in_php.php",
      "<?php\ncopy('wp-config.php', '~/wp-config.php.bak');\n")
bash("DENY", "a quoted '~/' is a literal folder in the web root",
     f"ssh user@host \"cd {WEB} && cp wp-config.php '~/offweb-x/wp-config.php.bak'\"")
bash("DENY", "rsync --backup-dir into the web root with plain file names",
     f"ssh user@host \"rsync -a --backup --backup-dir={WEB}/old /srv/in/wp-config.php /home/stage/\"")
bash("ALLOW", "rsync --backup-dir relative to an off-web destination",
     f"ssh user@host \"rsync -a --backup --backup-dir=old {WEB}/wp-config.php {OFF}/\"")

# Review round 3: ~ is home only as a bare word; a cd that closes a child shell; the session's folder.
bash("DENY", "~ after = in an option word is not expanded",
     f"ssh user@host \"cd {WEB} && cp wp-config.php.bak --target-directory=~/bk\"")
bash("DENY", "~ that arrives through a quoted variable is not expanded",
     f"ssh user@host 'cd {WEB}; B=\"~/bk\"; cp wp-config.php.bak $B/'")
bash("DENY", "a cd inside a closed subshell does not leave the web root",
     f"ssh user@host \"cd {WEB} && (ls && cd /home) && cp wp-config.php offweb-b/x.bak\"")
bash("DENY", "a double slash does not hide nginx/html",
     "ssh user@host \"cd /usr/share/nginx//html && cp index.html offweb/index.html.bak\"")
bash("DENY", "a local relative backup while the session sits in a public/ folder",
     "cp logo.png logo.png.bak", cwd=r"C:\home\me\site-tools\site\public")
bash("DENY", "a local relative offweb folder inside a public/ session folder is still public",
     "cp logo.png offweb/logo.png.bak", cwd=r"C:\home\me\site-tools\site\public")
bash("ALLOW", "a server-side relative offweb copy is not judged by the local session folder",
     "ssh user@host \"cp wp-config.php offweb-x/wp-config.php.bak\"", cwd=r"C:\home\me\site-tools\site\public")

# Review round 4: what a copy into a ~ folder creates; a doubled slash in the final check; the session
# folder rule only for what is created, and only before a folder change.
bash("ALLOW", "copy into a ~/offweb folder after cd into the web root",
     f"ssh user@host \"cd {WEB} && cp wp-config.php ~/offweb-backups-x-20261203/\"")
bash("ALLOW", "move a stray backup into a ~/backups folder on the server",
     f"ssh user@host \"mv {WEB}/wp-config.php.bak ~/backups/\"")
bash("ALLOW", "rsync relative --backup-dir under a ~ destination",
     f"ssh user@host \"rsync -a --backup --backup-dir=old {WEB}/wp-config.php ~/stage/\"")
bash("DENY", "a doubled slash in an absolute nginx web root target",
     f"ssh user@host \"cp {WEB}/wp-config.php /usr/share/nginx//html/wp-config.php.bak\"")
bash("ALLOW", "restoring a backup inside a public/ session folder is not a new backup",
     "cp logo.png.bak logo.png", cwd=r"C:\home\me\site-tools\site\public")
bash("ALLOW", "moving a backup OUT of a public/ session folder",
     "mv logo.png.bak ../../backups/", cwd=r"C:\home\me\site-tools\site\public")
bash("ALLOW", "a local cd out of the public/ session folder first",
     "cd ../../bk && cp ../site/public/logo.png logo.png.bak", cwd=r"C:\home\me\site-tools\site\public")
cases.append(("ALLOW", "PowerShell resolves ~\\ to home from a public/ session folder",
              {"tool_name": "PowerShell", "tool_input": {"command": "Copy-Item logo.png ~\\bk\\logo.png.bak"},
               "cwd": r"C:\home\me\site-tools\site\public"}))

# Review round 5: local cd tracking for the session folder rule; redirects; in-place and -b backups;
# archives and downloads; what Rename-Item, dd and shutil create.
bash("DENY", "a cd into a subfolder of a public/ session folder, then a relative backup",
     "cd img && cp logo.png logo.png.bak", cwd=r"C:\home\me\site-tools\site\public")
bash("DENY", "a cd into public/ from a normal session folder, then a relative backup",
     "cd site/public && cp logo.png logo.png.bak", cwd=r"C:\home\me\site-tools")
bash("ALLOW", "the letters cd inside a file name are not a folder change",
     "cp abc-cd.txt ../../bk/abc-cd.txt.bak", cwd=r"C:\home\me\site-tools\site\public")
bash("DENY", "a bare 2> redirect does not hide the real destination",
     f"ssh user@host \"cp {WEB}/wp-config.php {WEB}/wp-config.php.bak 2> /dev/null\"")
bash("DENY", "sed -i.bak inside the web root",
     f"ssh user@host \"sed -i.bak 's/a/b/' {WEB}/wp-config.php\"")
bash("DENY", "perl -pi.bak inside the web root",
     f"ssh user@host \"perl -pi.bak -e 's/a/b/' {WEB}/wp-config.php\"")
bash("ALLOW", "sed -i with no suffix keeps no backup",
     f"ssh user@host \"sed -i 's/a/b/' {WEB}/wp-config.php\"")
bash("DENY", "cp -b into the web root leaves file~ there",
     f"ssh user@host \"cp -b /srv/in/wp-config.php {WEB}/wp-config.php\"")
bash("DENY", "a site backup archive written into the web root",
     f"ssh user@host \"tar -czf {WEB}/site-backup.tar.gz {WEB}\"")
bash("ALLOW", "extracting a backup archive does not create one",
     f"ssh user@host \"tar -xzf /home/stage/site-backup.tar.gz -C /home/stage/restore\"")
bash("DENY", "zip a backup into the web root",
     f"ssh user@host \"zip -r {WEB}/old-backup.zip {WEB}/wp-content\"")
bash("DENY", "curl -o a backup into the web root",
     f"ssh user@host \"curl -o {WEB}/db-backup.sql https://example.com/x\"")
bash("DENY", "curl redirected into a backup file in the web root",
     f"ssh user@host \"curl -s https://example.com/x > {WEB}/db-backup.sql\"")
bash("ALLOW", "perl -Mstrict is not an in-place suffix",
     f"ssh user@host \"perl -Mstrict -e 'print 1' {WEB}/wp-config.php\"")
bash("ALLOW", "a URL with /backup/ in it is not a file written here",
     "ssh user@host \"curl -s https://example.com/backup/status\"")
bash("ALLOW", "Rename-Item restoring a backup in a public/ session folder",
     "Rename-Item logo.png.bak logo.png", cwd=r"C:\home\me\site-tools\site\public")
bash("ALLOW", "dd reading a backup in a public/ session folder",
     "dd if=logo.png.bak of=../../bk/logo.png", cwd=r"C:\home\me\site-tools\site\public")

# Review round 6: scp:// and rsync:// destinations; rsync -S; tar judges only its archive; -S alone;
# Rename-Item's folder; --backup=none; "sed -i.bak" inside a message.
bash("DENY", "an scp:// destination inside the web root",
     "scp wp-config.php scp://user@host/var/www/site/public_html/wp-config.php.bak")
bash("DENY", "rsync -S is --sparse, not a suffix",
     f"rsync -a -S {OFF}/wp-config.php.bak public_html/")
bash("ALLOW", "archiving a leaked backup OUT of the web root is cleanup",
     f"ssh user@host \"tar czf {OFF}/leak.tgz {WEB}/wp-config.php.bak\"")
bash("DENY", "cp -S alone turns backups on",
     f"ssh user@host \"cp -S .bak /srv/in/wp-config.php {WEB}/wp-config.php\"")
cases.append(("DENY", "Rename-Item's new name lands next to the renamed file",
              {"tool_name": "PowerShell", "tool_input": {"command": "Rename-Item public_html\\wp-config.php wp-config.php.bak"},
               "cwd": r"C:\home\me\site-tools"}))
bash("ALLOW", "--backup=none makes no backup",
     f"ssh user@host \"cp --backup=none /srv/in/wp-config.php {WEB}/wp-config.php\"")
bash("DENY", "sed -i.bak after env in an unquoted ssh command",
     f"ssh user@host env LC_ALL=C sed -i.bak 's/a/b/' {WEB}/wp-config.php", cwd=r"C:\home\me\site-tools\site\public")

# Review round 7: new coverage only ADDS paths to judge; sed after sudo flags; a glued tar archive;
# --backup=none with a suffix; a relative rsync folder option from a web-folder session.
bash("DENY", "sed -i.bak after sudo -u",
     f"ssh user@host \"sudo -u www sed -i.bak 's/a/b/' {WEB}/wp-config.php\"")
write("DENY", "a Python copy into the web root whose comment mentions tar",
      r"C:\home\me\site-tools\copy_then_tar.py",
      "import shutil\nshutil.copy('wp-config.php', 'public_html/wp-config.php.bak')  # then tar it\n")
bash("DENY", "a tar archive name glued to the flags",
     f"ssh user@host \"tar -czf{WEB}/site-backup.tgz {WEB}\"")
bash("ALLOW", "--backup=none with --suffix keeps no backup",
     f"ssh user@host \"cp --backup=none --suffix=.bak /srv/in/wp-config.php {WEB}/wp-config.php\"")
bash("DENY", "a relative rsync --backup-dir from a public/ session folder",
     "rsync -a --backup --backup-dir=old logo.png ./", cwd=r"C:\home\me\site-tools\site\public")

# Review round 8 (final): web addresses are judged again; the last --backup= wins; rsync options that
# only read or hold temporary files are not backup folders.
write("DENY", "an upload to a backup-named web address",
      r"C:\home\me\site-tools\upload_bak.py",
      "import paramiko\nclient.put(\"wp-config.php\", \"https://site.example/wp-config.php.bak\")\n")
bash("DENY", "a later --backup=simple turns backups back on",
     f"ssh user@host \"cp --backup=none --backup=simple /srv/in/wp-config.php {WEB}/wp-config.php\"")
bash("ALLOW", "rsync --link-dest only reads from its folder",
     "ssh user@host \"rsync -a --link-dest=../current/ build/ releases/new/\"")

# The four gaps left after round 8: downloads saved under the address's name; PowerShell -Destination:
# and -NewName; perl -i.bak followed by -M; a command hidden in $(...) inside a cleanup copy.
bash("DENY", "wget saves a backup-named download into the folder it runs in on a server",
     f"ssh user@host \"cd {WEB} && wget https://example.com/files/site-backup.zip\"")
bash("DENY", "curl -O saves a backup-named download into a public/ session folder",
     "curl -O https://example.com/files/db-backup.sql", cwd=r"C:\home\me\site-tools\site\public")
bash("ALLOW", "wget -P an absolute private folder",
     "ssh user@host \"wget -P /home/stage https://example.com/files/site-backup.zip\"")
bash("ALLOW", "a download that is not backup-named",
     "wget https://example.com/files/logo.png", cwd=r"C:\home\me\site-tools\site\public")
cases.append(("DENY", "Copy-Item -Destination:path into a public folder",
              {"tool_name": "PowerShell", "tool_input": {"command": "Copy-Item -Path C:\\work\\in\\wp-config.php -Destination:C:\\work\\site\\public\\wp-config.php.bak"},
               "cwd": r"C:\home\me\site-tools"}))
cases.append(("DENY", "Rename-Item with -NewName first, next to a file in public_html",
              {"tool_name": "PowerShell", "tool_input": {"command": "Rename-Item -NewName wp-config.php.bak -Path public_html\\wp-config.php"},
               "cwd": r"C:\home\me\site-tools"}))
bash("DENY", "perl -i.bak followed by -Mwarnings still keeps a backup",
     f"ssh user@host \"perl -i.bak -Mwarnings -pe 's/a/b/' {WEB}/wp-config.php\"")
bash("DENY", "a command hidden in $(...) inside a copy to a private folder",
     f"ssh user@host 'cp \"$(tee {WEB}/x.bak < /srv/a)\" /home/bk/'")

out = os.path.join(HERE, "webroot-backup-gate.cases.jsonl")
with open(out, "w", encoding="utf-8", newline="\n") as fh:
    # Header as a case the runner can read: an empty payload, which the hook allows.
    fh.write("ALLOW|header: generated by tests/webroot-backup-gate.make-cases.py; "
             "all paths, hosts and script names are made up|{}\n")
    for expect, desc, payload in cases:
        assert "|" not in desc
        fh.write(f"{expect}|{desc}|{json.dumps(payload)}\n")
print(f"wrote {len(cases)} cases plus the header ({sum(1 for c in cases if c[0] == 'DENY')} DENY, "
      f"{sum(1 for c in cases if c[0] == 'ALLOW')} ALLOW) -> {out}")
