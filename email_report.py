"""Emails a short daily summary after the build. Runs only if the Gmail settings are saved
in GitHub (Settings > Secrets and variables > Actions):
  GMAIL_ADDRESS       the Gmail address that sends it
  GMAIL_APP_PASSWORD  a Gmail app password (not the normal password)
  EMAIL_TO            where to send it (optional; defaults to GMAIL_ADDRESS)
"""
import datetime as dt
import html
import json
import os
import smtplib
from email.message import EmailMessage
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SUMMARY = ROOT / "data" / "summary.json"
LAST = ROOT / "cache" / "last_summary.json"


LABEL = {"VIABLE": "Passes", "BELOW SCORE": "Below score", "WATCHLIST": "Watchlist", "FAIL": "Fails a rule", "CHECK DATA": "Check data"}


def site_url():
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if os.environ.get("SITE_URL"):
        return os.environ["SITE_URL"]
    if "/" in repo:
        owner, name = repo.split("/", 1)
        return f"https://{owner.lower()}.github.io/{name}/"
    return ""


def days_to(s, today):
    return (dt.date.fromisoformat(s) - today).days if s else None


def money(x):
    return "–" if x is None else f"${x:,.2f}"


def pct(x):
    return "–" if x is None else f"{x * 100:.1f}%"


def build_email(s, last, today, url):
    e = html.escape
    cos = s["companies"]
    passing = sorted([c for c in cos if c["status"] == "VIABLE"], key=lambda c: -c["score"])
    before = {c["sym"]: c["status"] for c in (last or {}).get("companies", [])}
    new_pass = [c for c in passing if before and before.get(c["sym"]) != "VIABLE"]
    dropped = [c for c in cos if before.get(c["sym"]) == "VIABLE" and c["status"] != "VIABLE"]
    R = s.get("rules", {})
    timing = sorted([c for c in passing if (c.get("bandPos") is not None and c["bandPos"] <= R.get("nearLowerBand", 0.15))
                     or (c.get("supportDist") is not None and c["supportDist"] <= R.get("nearSupportPct", 0.03))], key=lambda c: -c["score"])
    earn = sorted([c for c in cos if (d := days_to(c.get("earnings"), today)) is not None and 0 <= d <= 7], key=lambda c: c["earnings"])
    exdiv = sorted([c for c in cos if (d := days_to(c.get("exDiv"), today)) is not None and 0 <= d <= 14], key=lambda c: c["exDiv"])

    def link(sym):
        return f'<a href="{e(url)}#co={e(sym)}" style="color:#1f5fbf;text-decoration:none"><b>{e(sym)}</b></a>' if url else f"<b>{e(sym)}</b>"

    def table(rows, cols):
        th = "".join(f'<th style="text-align:left;padding:6px 8px;border-bottom:1px solid #ddd;font-size:12px;color:#666">{h}</th>' for h, _ in cols)
        tr = "".join("<tr>" + "".join(f'<td style="padding:6px 8px;border-bottom:1px solid #eee">{f(r)}</td>' for _, f in cols) + "</tr>" for r in rows)
        return f'<table style="border-collapse:collapse;width:100%;font-size:14px"><tr>{th}</tr>{tr}</table>'

    pick_cols = [("Company", lambda c: f"{link(c['sym'])} <span style='color:#666'>{e((c.get('name') or '')[:30])}</span>"),
                 ("Score", lambda c: c["score"]), ("Price", lambda c: money(c.get("price"))),
                 ("Yield", lambda c: pct(c.get("divYield"))), ("Next earnings", lambda c: c.get("earnings") or "–")]
    parts = [f"<h2 style='margin:0 0 4px'>Daily screen · {today:%b %d, %Y}</h2>",
             f"<p style='color:#666;margin:0 0 16px'>Prices through {e(s.get('asOf') or '?')}. {len(passing)} companies pass today."
             + (f" <a href='{e(url)}'>Open the site</a>." if url else "") + "</p>"]
    if s.get("broken"):
        parts.append("<p style='background:#fff4e5;padding:8px'>Many companies failed to load today. Results are incomplete.</p>")
    if s.get("stale"):
        parts.append(f"<p style='color:#8a5a00'>Saved data used for: {e(', '.join(s['stale']))}.</p>")
    if new_pass or dropped:
        parts.append("<h3>Changes since the last run</h3><ul>"
                     + "".join(f"<li>Now passes: {link(c['sym'])} (score {c['score']})</li>" for c in new_pass)
                     + "".join(f"<li>No longer passes: {link(c['sym'])} ({e(LABEL.get(c['status'], c['status']).lower())})</li>" for c in dropped) + "</ul>")
    for sleeve in ("growth", "value"):
        rows = [c for c in passing if c["sleeve"] == sleeve][:6]
        parts.append(f"<h3>Top {sleeve} candidates</h3>" + (table(rows, pick_cols) if rows else "<p>None pass today. Fallback: " + e(", ".join(s["fallback"][sleeve])) + ".</p>"))
    if timing:
        parts.append("<h3>Passing companies near support or their lower band</h3><p style='color:#666;font-size:13px'>A timing hint only. A stock near support can still fall further.</p>"
                     + table(timing, [("Company", lambda c: link(c["sym"])), ("Score", lambda c: c["score"]), ("Price", lambda c: money(c.get("price"))),
                                      ("Nearest support", lambda c: f"{money(c.get('support1'))} ({pct(c.get('supportDist'))} above)"),
                                      ("Bands", lambda c: e(c.get("band") or "–"))]))
    if earn:
        parts.append("<h3>Earnings in the next 7 days</h3>" + table(earn, [("Company", lambda c: link(c["sym"])), ("Date", lambda c: c["earnings"]), ("Result", lambda c: LABEL.get(c["status"], c["status"]))]))
    if exdiv:
        parts.append("<h3>Ex-dividend in the next 14 days</h3><p style='color:#666;font-size:13px'>Own shares before this date to receive the dividend.</p>"
                     + table(exdiv, [("Company", lambda c: link(c["sym"])), ("Ex-dividend", lambda c: c["exDiv"]), ("Yield", lambda c: pct(c.get("divYield")))]))
    parts.append("<p style='color:#888;font-size:12px;margin-top:20px'>Data from Yahoo Finance. Research only, not investment advice. Your account details are on the site under My accounts.</p>")
    body = "<div style='font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:680px'>" + "".join(parts) + "</div>"
    subject = f"Daily screen {today:%b %d}: {len(passing)} pass" + (f", {len(new_pass)} new" if new_pass else "") + (f", {len(timing)} near support" if timing else "") + (f", {len(earn)} earnings this week" if earn else "")
    return subject, body


def main():
    addr, pw = os.environ.get("GMAIL_ADDRESS"), os.environ.get("GMAIL_APP_PASSWORD")
    s = json.loads(SUMMARY.read_text())
    last = json.loads(LAST.read_text()) if LAST.exists() else None
    LAST.parent.mkdir(exist_ok=True)
    LAST.write_text(json.dumps({"companies": [{"sym": c["sym"], "status": c["status"]} for c in s["companies"]]}))
    if not addr or not pw:
        print("No Gmail settings saved, so no email was sent.")
        return
    subject, body = build_email(s, last, dt.date.today(), site_url())
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, addr, os.environ.get("EMAIL_TO") or addr
    msg.set_content("Open this email in an app that shows HTML, or visit " + (site_url() or "the site") + ".")
    msg.add_alternative(body, subtype="html")
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as smtp:
        smtp.login(addr, pw.replace(" ", ""))
        smtp.send_message(msg)
    print("Email sent.")


if __name__ == "__main__":
    main()
