# Made-up test fixture for webroot-backup-gate (written by webroot-backup-gate.make-cases.py). Not a real deploy script.
import remote_ssh as s
import time
T = s.THEME
FN = f"{T}/functions.php"
ts = time.strftime('%Y%m%d')
out, _ = s.run(f"cp '{FN}' '{FN}.bak-{ts}' && echo BACKED_UP")
