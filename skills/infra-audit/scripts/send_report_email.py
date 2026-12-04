#!/usr/bin/env python
"""
send_report_email.py -- standalone SMTP sender for the infra-audit routine.

Imports no app code: a health monitor must be able to report that a system is broken
WITHOUT importing that system's internals (if an app's module tree breaks, the
auditor's alert channel must still work). The one thing it shares with an app is a
.env file holding SMTP_USERNAME and SMTP_PASSWORD (plus optional SMTP_HOST, default
smtp.gmail.com, and SMTP_PORT, default 465). Which file: --env if given, else the
INFRA_AUDIT_SMTP_ENV environment variable. There is no built-in default.

TWO input modes:
  --report-json <file>   Preferred. A structured findings file (schema below) ->
                         rendered as a clean, color-coded HTML email (with a
                         plain-text fallback part) that is easy to scan + diagnose.
                         Subject is derived from the JSON (date + verdict). The
                         verdict counts max(issue_count, len(issues)); with
                         no issues but a check row "fail" it reads CHECK
                         FAILED; ALL CLEAR needs neither.
  --body-file <file>     Simple plain-text body (used for one-off / test sends).
                         Requires --subject.

A report that cannot be parsed or rendered still goes out: it degrades to a
plain-text send of the raw file and prints WARN: (the send is the heartbeat).
Nothing is sent, and it prints ERROR: and exits 1, when: neither input is given,
no SMTP env file is configured, the SMTP credentials cannot be read, the
--body-file cannot be read or has no --subject, or the SMTP send itself fails.
The caller must record that failure somewhere that is not email (the infra-audit
skill notes it in its history file).

--report-json schema:
  {
    "date": "YYYY-MM-DD",
    "issue_count": 0,
    "biggest_risk": "one-line string",
    "checks":  [ {"name": "...", "status": "ok"|"warn"|"fail", "detail": "..."} ],
    "issues":  [ {"title": "...", "severity": "high"|"medium", "detail": "...", "fix": "..."} ],
    "note":    "optional footer note (omitted when absent)",
    "history": "optional path of your own audit history file, shown in the footer"
  }

Exit code 0 on a successful send, non-zero on failure: 1 for the failures above, 2 for a
command-line usage error (argparse, e.g. no --to). Never prints the password. The SMTP
TLS connection verifies the server certificate (ssl.create_default_context()).

Usage:
  python send_report_email.py --to you@example.com --report-json findings.json
  python send_report_email.py --to you@example.com --subject "..." --body-file report.txt
"""
import argparse
import datetime
import html
import json
import os
import smtplib
import ssl
import sys
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

ENV_PATH = os.environ.get("INFRA_AUDIT_SMTP_ENV")  # None when unset: --env is then required

# Unicode glyphs kept as ASCII \u escapes so the SOURCE stays ASCII-only
# (they render fine in the utf-8 email body).
OK_GLYPH = u"\u2705"    # white check mark
WARN_GLYPH = u"\u26a0"  # warning sign
FAIL_GLYPH = u"\u274c"  # cross mark

STATUS = {
    "ok":   {"glyph": OK_GLYPH,   "label": "OK",   "color": "#1a7f37", "bg": "#e6f4ea"},
    "warn": {"glyph": WARN_GLYPH, "label": "WARN", "color": "#9a6700", "bg": "#fff8e1"},
    "fail": {"glyph": FAIL_GLYPH, "label": "FAIL", "color": "#cf222e", "bg": "#ffebe9"},
}
SEV = {
    "high":   {"label": "HIGH",   "color": "#cf222e", "bg": "#ffebe9"},
    "medium": {"label": "MEDIUM", "color": "#9a6700", "bg": "#fff8e1"},
}


def load_smtp_creds(env_path):
    """Manual .env parse for just the SMTP keys -- no python-dotenv dependency."""
    user = pwd = None
    host = "smtp.gmail.com"
    port = 465
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, _, val = line.partition("=")
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key == "SMTP_USERNAME":
                    user = val
                elif key == "SMTP_PASSWORD":
                    pwd = val
                elif key == "SMTP_HOST":
                    host = val
                elif key == "SMTP_PORT":
                    try:
                        port = int(val)
                    except ValueError:
                        pass
    except OSError as e:
        return None, None, host, port, "cannot read env file: %s" % e
    if not (user and pwd):
        return None, None, host, port, "SMTP_USERNAME / SMTP_PASSWORD not found in env"
    return user, pwd, host, port, None


def _esc(s):
    return html.escape(str(s if s is not None else ""))


def render_from_report(report):
    """Return (subject, plain_text, html_text) from a findings dict."""
    date = report.get("date") or datetime.date.today().isoformat()
    checks = report.get("checks") or []
    issues = report.get("issues") or []
    # Never fewer than the issues actually listed: a stale or wrong issue_count must not
    # turn a report with issues into an all-clear.
    issue_count = max(int(report.get("issue_count") or 0), len(issues))
    failed_checks = [c for c in checks if (c.get("status") or "ok").lower() == "fail"]
    biggest = report.get("biggest_risk") or "(none stated)"
    note = report.get("note") or ""
    history = report.get("history") or ""
    gen_ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")

    # ALL CLEAR only when no issue is counted or listed AND no check row failed.
    clear = issue_count == 0 and not failed_checks
    if issue_count:
        verdict = "%d ISSUE%s" % (issue_count, "" if issue_count == 1 else "S")
    elif failed_checks:
        verdict = "CHECK FAILED"
    else:
        verdict = "ALL CLEAR"
    subject = "[Infra-Audit] %s: %s" % (date, verdict)
    banner_bg = "#1a7f37" if clear else "#cf222e"
    banner_glyph = OK_GLYPH if clear else FAIL_GLYPH

    # ---- plain-text part (scannable even with HTML off) ----
    pl = []
    pl.append("INFRA-AUDIT  %s  --  %s" % (date, verdict))
    pl.append("=" * 52)
    pl.append("Biggest rot risk: %s" % biggest)
    pl.append("")
    if issues:
        pl.append("ACTION NEEDED (%d):" % len(issues))
        for i, it in enumerate(issues, 1):
            sev = (it.get("severity") or "medium").lower()
            pl.append("  %d. [%s] %s" % (i, SEV.get(sev, SEV["medium"])["label"], it.get("title", "")))
            if it.get("detail"):
                pl.append("     %s" % it["detail"])
            if it.get("fix"):
                pl.append("     fix: %s" % it["fix"])
        pl.append("")
    pl.append("CHECKS:")
    for c in checks:
        st = (c.get("status") or "ok").lower()
        pl.append("  [%-4s] %s -- %s" % (STATUS.get(st, STATUS["ok"])["label"],
                                         c.get("name", ""), c.get("detail", "")))
    pl.append("")
    if note:
        pl.append(note)
    pl.append(" | ".join(["Generated %s" % gen_ts]
                         + (["history: %s" % history] if history else [])
                         + ["reply not monitored"]))
    plain = "\n".join(pl)

    # ---- HTML part ----
    h = []
    h.append('<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;'
             'max-width:660px;margin:0 auto;color:#1f2328;font-size:14px;line-height:1.5;">')
    # banner
    h.append('<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" '
             'style="border-collapse:collapse;"><tr>'
             '<td style="background:%s;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0;">'
             '<span style="font-size:20px;font-weight:700;">%s&nbsp;&nbsp;%s</span>'
             '<span style="float:right;font-size:13px;opacity:.9;">Infra-Audit &middot; %s</span>'
             '</td></tr></table>' % (banner_bg, banner_glyph, _esc(verdict), _esc(date)))
    # body container
    h.append('<div style="border:1px solid #d0d7de;border-top:none;border-radius:0 0 8px 8px;padding:18px 20px;">')
    # biggest risk callout
    h.append('<div style="background:#fff8e1;border-left:4px solid #d4a72c;padding:10px 14px;'
             'border-radius:4px;margin-bottom:18px;">'
             '<b>Biggest rot risk:</b> %s</div>' % _esc(biggest))
    # issues
    if issues:
        h.append('<h3 style="margin:0 0 10px;font-size:15px;">Action needed (%d)</h3>' % len(issues))
        for it in issues:
            sev = (it.get("severity") or "medium").lower()
            s = SEV.get(sev, SEV["medium"])
            h.append('<div style="border:1px solid #d0d7de;border-radius:6px;padding:12px 14px;margin-bottom:12px;">')
            h.append('<span style="display:inline-block;font-size:11px;font-weight:700;'
                     'color:%s;background:%s;padding:2px 8px;border-radius:10px;margin-right:8px;">%s</span>'
                     '<b>%s</b>' % (s["color"], s["bg"], s["label"], _esc(it.get("title", ""))))
            if it.get("detail"):
                h.append('<div style="margin:8px 0 0;">%s</div>' % _esc(it["detail"]))
            if it.get("fix"):
                h.append('<div style="margin:8px 0 0;background:#f6f8fa;border:1px solid #d0d7de;'
                         'border-radius:4px;padding:8px 10px;font-family:SFMono-Regular,Consolas,monospace;'
                         'font-size:12.5px;white-space:pre-wrap;word-break:break-word;">%s</div>' % _esc(it["fix"]))
            h.append('</div>')
    # checks table
    h.append('<h3 style="margin:18px 0 8px;font-size:15px;">Checks</h3>')
    h.append('<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" '
             'style="border-collapse:collapse;font-size:13px;">')
    h.append('<tr style="background:#f6f8fa;">'
             '<th align="left" style="padding:6px 10px;border-bottom:1px solid #d0d7de;">Check</th>'
             '<th align="left" style="padding:6px 10px;border-bottom:1px solid #d0d7de;width:78px;">Status</th>'
             '<th align="left" style="padding:6px 10px;border-bottom:1px solid #d0d7de;">Detail</th></tr>')
    for idx, c in enumerate(checks):
        st = (c.get("status") or "ok").lower()
        sd = STATUS.get(st, STATUS["ok"])
        row_bg = "#ffffff" if idx % 2 == 0 else "#fafbfc"
        h.append('<tr style="background:%s;">' % row_bg)
        h.append('<td style="padding:6px 10px;border-bottom:1px solid #eaeef2;">%s</td>' % _esc(c.get("name", "")))
        h.append('<td style="padding:6px 10px;border-bottom:1px solid #eaeef2;color:%s;font-weight:600;white-space:nowrap;">%s&nbsp;%s</td>'
                 % (sd["color"], sd["glyph"], sd["label"]))
        h.append('<td style="padding:6px 10px;border-bottom:1px solid #eaeef2;">%s</td>' % _esc(c.get("detail", "")))
        h.append('</tr>')
    h.append('</table>')
    # footer
    h.append('<p style="margin:16px 0 0;font-size:11.5px;color:#656d76;">%s'
             'Generated %s%s &middot; automated report, reply not monitored.</p>'
             % ((_esc(note) + "<br>") if note else "", gen_ts,
                (" &middot; trend log: <code>%s</code>" % _esc(history)) if history else ""))
    h.append('</div></div>')
    html_text = "".join(h)
    return subject, plain, html_text


def send(user, pwd, host, port, to, msg):
    # A verifying context: without one, smtplib may skip certificate checks, and the
    # password could then go to a man-in-the-middle.
    ctx = ssl.create_default_context()
    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=30, context=ctx) as srv:
            srv.login(user, pwd)
            srv.sendmail(user, [to], msg.as_string())
    else:
        with smtplib.SMTP(host, port, timeout=30) as srv:
            srv.starttls(context=ctx)
            srv.login(user, pwd)
            srv.sendmail(user, [to], msg.as_string())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--to", required=True)
    ap.add_argument("--report-json")
    ap.add_argument("--body-file")
    ap.add_argument("--subject")
    ap.add_argument("--env", default=ENV_PATH)
    args = ap.parse_args()

    if not (args.report_json or args.body_file):
        print("ERROR: provide --report-json or --body-file")
        return 1

    if not args.env:
        print("ERROR: SMTP env file not configured (pass --env or set INFRA_AUDIT_SMTP_ENV)")
        return 1

    user, pwd, host, port, err = load_smtp_creds(args.env)
    if err:
        print("ERROR: %s" % err)
        return 1

    subject = args.subject
    plain = None
    html_text = None

    if args.report_json:
        try:
            with open(args.report_json, "r", encoding="utf-8") as f:
                report = json.load(f)
            subject, plain, html_text = render_from_report(report)
        except Exception as e:
            # Never drop the send: degrade to a plain email of the raw file.
            print("WARN: could not render report JSON (%s: %s) -- sending raw fallback." % (type(e).__name__, e))
            raw = ""
            try:
                with open(args.report_json, "r", encoding="utf-8") as f:
                    raw = f.read()
            except OSError:
                raw = "(could not read report file)"
            subject = subject or ("[Infra-Audit] %s: REPORT (render failed)" % datetime.date.today().isoformat())
            plain = "Report render failed -- raw findings below:\n\n" + raw
            html_text = None
    else:
        try:
            with open(args.body_file, "r", encoding="utf-8") as f:
                plain = f.read()
        except OSError as e:
            print("ERROR: cannot read body file: %s" % e)
            return 1
        if not subject:
            print("ERROR: --subject required with --body-file")
            return 1

    if html_text:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = user
        msg["To"] = args.to
        msg.attach(MIMEText(plain, "plain", "utf-8"))
        msg.attach(MIMEText(html_text, "html", "utf-8"))
    else:
        msg = MIMEText(plain, "plain", "utf-8")
        msg["Subject"] = subject
        msg["From"] = user
        msg["To"] = args.to

    try:
        send(user, pwd, host, port, args.to, msg)
    except Exception as e:
        print("ERROR: SMTP send failed: %s: %s" % (type(e).__name__, e))
        return 1

    print("OK: email sent to %s (subject: %s)" % (args.to, subject))
    return 0


if __name__ == "__main__":
    sys.exit(main())
