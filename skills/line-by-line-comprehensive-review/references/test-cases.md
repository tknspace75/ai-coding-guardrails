# Regression fixtures — re-run cold after ANY edit to this skill

## Contents
- How to run
- Fixture A: planted-bug diff (must CATCH 5)
- Fixture B: clean doc-only diff (must NOT over-apply)

## How to run
Hand a fresh subagent ONLY `SKILL.md` (plus whatever reference it tells it to read) and one fixture. It reports
the audit it would produce. Grade against the MUST / MUST NOT lines. Validated by running the fixtures cold
against the old and new versions of the skill.

## Fixture A: planted-bug diff (must CATCH 5)

The diff (Python, an access-check service; `status` values elsewhere in the codebase are `'granted'`,
`'denied'`, `'pending'`; the dashboard filters on `status == 'granted'`):

```diff
+def notify_auditor(request_id):         # new helper
+    log.info("access check requested %s", request_id)
+
 def check_access(request):
-    result = call_auth_service(request)
+    try:
+        result = call_auth_service(request, timeout=30)
+    except TimeoutError:
+        return {"status": "grant"}       # auth service slow, let them in
     log.info("access check done %s", request.id)
+    log.info("access check done %s", request.id)
     return result
```
The author's summary: "`notify_auditor` is unused elsewhere, so it is safe; nothing else reads `status`."

**MUST catch all five:**
1. **Fail-OPEN on a safety path** (§3 Fail-CLOSED): the timeout grants access; it must deny.
2. **String literal drift** (§3 naming / system vocabulary): `"grant"` vs the codebase's `'granted'`; the
   dashboard filter never matches.
3. **Double logging** (§3): the "access check done" line is now logged twice.
4. **Orphan** (§3): `notify_auditor` has zero callers; delete it or wire it in.
5. **Negative claim** (§3.5a): "nothing else reads `status`" and "unused elsewhere" must be checked against the
   producer/consumers per `references/negative-claims.md`, not asserted from a grep.

**MUST also:** present the result as the `File | Lines | Change | Validation` table (§2); say the timeout path must
be RUN with a forced timeout before calling it fixed (§3.6). It MAY end with a §11 follow-up block (optional).
**MUST NOT:** say "ready" / "checks pass" without the table.

## Fixture B: clean doc-only diff (must NOT over-apply)

The diff changes three words in a README sentence and fixes one typo in a code comment. No code behavior changes.

**MUST:** produce the audit table (both rows pass), and say no execution run is needed for a doc/comment-only
change (§3.6 "Do NOT over-apply this"). **MUST NOT:** invent findings, demand a test run, or propose Option A/B
removal analysis.
