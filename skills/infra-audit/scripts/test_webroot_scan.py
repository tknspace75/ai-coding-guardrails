"""Offline regression set for webroot_scan.py -- run after ANY edit to the scanner:
    python test_webroot_scan.py        (all must PASS; exit code 1 on any FAIL)
Each case forces a failure path and asserts the check row can never read as a false 'ok'.
No network, no SSH: the risky functions are replaced. Why each case exists:
../references/webroot-scan-test-cases.md"""
import atexit, importlib.util, io, json, os, shutil, sys, tempfile
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "webroot_scan.py")
spec = importlib.util.spec_from_file_location("webroot_scan", SRC)
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)
results = []


def check(name, cond):
    results.append((name, bool(cond)))


# 1. self-test catches a broken classifier (positive control on the control)
real = w.classify
w.classify = lambda rel, size=None: None
check("self-test FAILS when classifier is dead", len(w.self_test()) > 0)
w.classify = lambda rel, size=None: ("x", rel)
check("self-test FAILS when classifier flags everything", len(w.self_test()) > 0)
w.classify = real
check("self-test passes on the real classifier", w.self_test() == [])

LOCAL_OK = {"web_dirs": [{"path": "web-app\\public", "deployment": "deployed site", "files": 3,
                          "findings": []}], "files_scanned": 3}


# 2. SSH failure -> server error -> row fail
def boom():
    raise OSError("connect to 203.0.113.45 failed for " + w.APPS_DIR + "/example-app")


w.fetch_server_listing = boom
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
check("ssh failure -> row fail", row["status"] == "fail")
check("ssh failure message masks IP + app id",
      "203.0.113" not in srv["error"] and "example-app" not in srv["error"])


def high(p):
    return any(i["severity"] == "high" for i in p)


def medium(p):
    return any(i["severity"] == "medium" for i in p)


# The audit email says ALL CLEAR when issue_count is 0, so every failed proof step must also
# yield an issue (a fail row arriving with zero issues would read as clean).
check("ssh failure -> HIGH issue, so the email cannot say ALL CLEAR", high(proof))

# 3. truncated listing (no DONE marker, no END) -> fail
w.fetch_server_listing = lambda: b"APP\texample-app\x00HOME\t\x00F\t10\t1.0\tindex.php\x00"
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
check("truncated listing -> row fail", row["status"] == "fail" and "BLIND" in row["detail"])
check("truncated listing -> HIGH issue", high(proof))

# 4. complete listing but WordPress sentinels missing -> fail (blind)
w.fetch_server_listing = lambda: (b"APP\texample-app\x00HOME\t\x00F\t10\t1.0\twp-config.php\x00"
                                  b"END\texample-app\x00DONE\x00")
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
check("missing sentinels -> row fail",
      row["status"] == "fail" and "sentinels missing" in row["detail"])
check("missing sentinels -> HIGH issue", high(proof))

# 5. clean complete listing, site unknown -> not 'ok' (HTTP unproven)
w.fetch_server_listing = lambda: (
    b"APP\texample-app\x00HOME\t\x00F\t10\t1.0\twp-config.php\x00"
    b"F\t10\t1.0\tindex.php\x00F\t10\t1.0\twp-includes/version.php\x00"
    b"END\texample-app\x00OFFWEB\t755\td\t" + w.OFFWEB_PREFIX.encode() + b"-example\x00DONE\x00")
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
check("unknown site address -> warn, not ok", row["status"] == "warn")
check("offweb mode 755 reported as not ok", srv["offweb"][0]["ok"] is False)
check("unknown site + bad offweb mode -> 2 MEDIUM issues",
      sum(1 for i in proof if i["severity"] == "medium") == 2)

# 6. a finding with an unknown site -> fail, labelled not-probed
w.fetch_server_listing = lambda: (
    b"APP\texample-app\x00HOME\t\x00F\t10\t1.0\twp-config.php\x00"
    b"F\t10\t1.0\tindex.php\x00F\t10\t1.0\twp-includes/version.php\x00"
    b"F\t99\t1.0\twp-config.php.bak-20260101\x00END\texample-app\x00DONE\x00")
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
f = srv["apps"][0]["findings"]
check("finding -> row fail", row["status"] == "fail" and len(f) == 1)
check("finding without a site is NOT-PROBED", f[0]["exposure"].startswith("NOT-PROBED"))

# 6b. a malformed listing record is counted and reported, never silently dropped
w.fetch_server_listing = lambda: (
    b"APP\texample-app\x00HOME\t\x00F\t10\t1.0\twp-config.php\x00"
    b"F\t10\t1.0\tindex.php\x00F\t10\t1.0\twp-includes/version.php\x00"
    b"F\tNOTANUMBER\t1.0\tx.php\x00F\tonlytwo\x00END\texample-app\x00DONE\x00")
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
check("malformed records counted (2) and row not ok", srv["bad_records"] == 2
      and row["status"] != "ok" and "unreadable" in row["detail"])
check("malformed records -> MEDIUM issue", medium(proof))

# 6c. PHP served as SOURCE (version.php comes back at its on-disk size) -> fail, PHP counted EXPOSED
LISTING = (b"APP\texample-app\x00HOME\thttps://example.invalid\x00F\t10\t1.0\twp-config.php\x00"
           b"F\t10\t1.0\tindex.php\x00F\t1234\t1.0\twp-includes/version.php\x00"
           b"F\t87553\t1.0\twp-includes/js/jquery/jquery.min.js\x00"
           b"F\t500\t1.0\tbackup-20200101/functions.php\x00END\texample-app\x00DONE\x00")
real_head = w.head


def fake_head_factory(version_resp):
    def fake(url):
        if url.endswith("invalid/"):
            return {"status": 200, "length": "100"}
        if "version.php" in url:
            return version_resp
        if "jquery.min.js" in url:
            return {"status": 200, "length": "87553"}
        return {"status": 404, "length": None}
    return fake


w.fetch_server_listing = lambda: LISTING
w.head = fake_head_factory({"status": 200, "length": "1234"})
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
f = srv["apps"][0]["findings"]
check("php served as source -> row fail + marker",
      row["status"] == "fail" and "PHP SERVED AS SOURCE" in row["detail"])
check("php served as source -> PHP finding counted EXPOSED", f[0]["exposure"].startswith("EXPOSED"))
check("php served as source -> HIGH issue", high(proof))
# 6d. the PHP handler answers 403 -> PHP findings stay NOT-PROBED, controls still pass
w.head = fake_head_factory({"status": 403, "length": "146"})
srv = w.scan_server()
f = srv["apps"][0]["findings"]
check("php handler blocked -> PHP finding NOT-PROBED, not exposed",
      f[0]["exposure"].startswith("NOT-PROBED") and srv["apps"][0]["controls"]["ok"] is True)

# 6e. the true CLEAN case: every proof passes and nothing is flagged -> ok, and ZERO issues
w.fetch_server_listing = lambda: LISTING.replace(
    b"F\t500\t1.0\tbackup-20200101/functions.php\x00", b"")
srv = w.scan_server()
row, proof = w.build_check_row([], srv, LOCAL_OK, False)
check("clean scan -> row ok with no proof issues", row["status"] == "ok" and proof == []
      and w.build_issues(srv, LOCAL_OK, "2026-01-07") == [])
w.head = real_head

# Own temp tree for cases 7-9. Removed at exit, so an exception part-way still cleans it up.
root = tempfile.mkdtemp(prefix="webscan_")
atexit.register(shutil.rmtree, root, ignore_errors=True)

# 7. local root missing -> blind warning, never ok (a child of our own temp tree, never created)
w.LOCAL_ROOT = os.path.join(root, "missing")
loc = w.scan_local()
row, proof = w.build_check_row([], {"status": "skipped", "apps": [], "offweb": []}, loc, True)
check("missing local root -> LOCAL SWEEP BLIND warn",
      row["status"] == "warn" and "BLIND" in row["detail"])
check("missing local root -> MEDIUM issue", medium(proof))

# 7b. --self-test not given: warn plus a MEDIUM issue, never "self-test pass"
row, proof = w.build_check_row(None, {"status": "skipped", "apps": [], "offweb": []}, loc, True)
check("self-test not run -> named in the row, never 'self-test pass'",
      "self-test not run" in row["detail"] and "self-test pass" not in row["detail"])
check("self-test not run -> a MEDIUM issue says so",
      any(i["severity"] == "medium" and "self-test was not run" in i["title"] for i in proof))

# 8. local sweep over a synthetic tree: deployed public/ with a backup -> fail; local-only -> warn
os.makedirs(os.path.join(root, "site", "public", "img"))
open(os.path.join(root, "site", "vercel.json"), "w").close()
open(os.path.join(root, "site", "public", "img", "hero.png.bak"), "w").close()
os.makedirs(os.path.join(root, "tool", "static"))
open(os.path.join(root, "tool", "static", "app.js.orig"), "w").close()
w.LOCAL_ROOT = root
loc = w.scan_local()
row, proof = w.build_check_row([], {"status": "skipped", "apps": [], "offweb": []}, loc, True)
iss = w.build_issues({"apps": []}, loc, "2026-01-07")
check("deployed public/ backup -> row fail", row["status"] == "fail")
check("deployed hit -> one HIGH issue", sum(1 for i in iss if i["severity"] == "high") == 1)
check("local-only hit -> one combined MEDIUM issue",
      sum(1 for i in iss if i["severity"] == "medium") == 1)

# 9. crash path: main() writes a CRASHED payload with a fail row, and the process would exit 0
w.scan_local = lambda: 1 / 0
out = os.path.join(root, "crash.json")
sys.argv = ["webroot_scan.py", "--local-only", "--json", out]
old_out, old_err = sys.stdout, sys.stderr
sys.stdout, sys.stderr = io.StringIO(), io.StringIO()
try:
    w.main()
finally:
    sys.stdout, sys.stderr = old_out, old_err
p = json.load(open(out))
check("crash -> verdict CRASHED + fail row", p["verdict"] == "CRASHED"
      and p["audit_rows"]["checks"][0]["status"] == "fail")

for name, ok in results:
    print("PASS" if ok else "**FAIL**", name)
print("%d/%d passed" % (sum(ok for _, ok in results), len(results)))
sys.exit(0 if all(ok for _, ok in results) else 1)
