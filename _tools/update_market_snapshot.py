"""Render the 'Baltimore Metro Market Right Now' summary on site-market-reports.html
from data/market-numbers.json (the ONE shared record of market numbers).

The summary sits between <!-- MARKET-NOW:START --> and <!-- MARKET-NOW:END -->,
above "This Month's Snapshot". It uses ONLY Baltimore Metro figures:
months[0].baltimore_metro (monthly), baltimore_metro_weekly (weekly) and
mortgage_rate (Freddie Mac PMMS). It is re-rendered automatically whenever
_tools/update_weekly_trends.py runs, and can be run on its own after any
monthly update:
    python3 _tools/update_market_snapshot.py
Exit 0 = rendered (or unchanged), 1 = markers or data missing (page left as is).
"""
import datetime, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / "site-market-reports.html"
DATA = ROOT / "data" / "market-numbers.json"
START, END = "<!-- MARKET-NOW:START -->", "<!-- MARKET-NOW:END -->"


def chg(v):
    if v is None:
        return ""
    if v == 0:
        return "unchanged from a year ago"
    return f"{'up' if v > 0 else 'down'} {abs(v):g}% from a year ago"


def long_date(iso):
    d = datetime.date.fromisoformat(iso)
    return f"{d:%B} {d.day}, {d.year}"


def render(data):
    m = data["months"][0]
    b = m["baltimore_metro"]
    label = m["month_label"]
    w = data.get("baltimore_metro_weekly") or {}
    r = data["mortgage_rate"]
    s1 = (f"In {label}, the Baltimore area (Bright MLS Baltimore Metro) median home price was "
          f"${b['median_home_price']:,}, {chg(b['median_home_price_change_pct'])}. "
          f"Active listings were {b['active_listings']:,} ({chg(b['active_listings_change_pct'])}), "
          f"new purchase contracts were {chg(b['new_purchase_contracts_change_pct'])}, "
          f"and the median days on market was {b['median_days_on_market']}.")
    parts = [f"<p>What's the Baltimore seller's market like right now? {s1}</p>"]
    if w:
        parts.append(
            f"<p>For the week ending {w['week_ending']}, there were {w['active']['value']:,} active listings "
            f"({chg(w['active']['yoy'])}), and the median time to contract was {w['days']['value']} days.</p>")
    parts.append(
        f"<p>Freddie Mac's {long_date(r['release_date'])} survey put the average 30-year fixed mortgage rate at "
        f"{r['rate_30yr']:.2f}% and the 15-year fixed rate at {r['rate_15yr']:.2f}%.</p>")
    notice = b["notice"]
    if w:
        notice += (f" Weekly figures: Based on information from Bright MLS's Weekly Market Report for the week ending "
                   f"{w['week_ending']}; data is reliable but not guaranteed.")
    body = "\n      ".join(parts)
    return f"""{START}
  <section class="section market-now-wrap" style="padding-bottom:0;">
    <div class="container">
      <div class="market-now" style="background:#F7F5EF;border-left:4px solid #C5A46D;border-radius:10px;padding:22px 26px;max-width:900px;">
        <h2 style="color:#10263B;margin-top:0;">Baltimore Metro Market Right Now</h2>
      {body}
        <p style="margin-bottom:0;color:#64748B;font-size:.85rem;">{notice}</p>
      </div>
    </div>
  </section>
  {END}"""


def update():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    html = PAGE.read_text(encoding="utf-8")
    if START not in html or END not in html:
        print("NOT UPDATED: MARKET-NOW markers not found")
        return 1
    new = render(data)
    html2 = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda _: new, html, flags=re.S)
    if html2 != html:
        PAGE.write_text(html2, encoding="utf-8", newline="")
    print("market snapshot rendered")
    return 0


if __name__ == "__main__":
    sys.exit(update())
