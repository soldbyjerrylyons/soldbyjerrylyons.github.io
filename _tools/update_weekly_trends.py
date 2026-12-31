"""Refresh the 'This Week in the Baltimore Area' box on site-market-reports.html.

Source: Bright MLS Weekly Market Report PDF (public file; the link is on
https://www.brightmls.com/weeklystats under "Download the Full Report").
Uses ONLY the Baltimore Metro weekly snapshot page, and ONLY counts/trends
(no prices: the $405K monthly median stays the only price on the site).

Usage:  python3 _tools/update_weekly_trends.py <pdf-url-or-local-path>
Exit 0 = updated (or unchanged), 1 = could not parse (page left as is).
"""
import io, json, re, sys, urllib.request, datetime, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / "site-market-reports.html"
DATA = ROOT / "data" / "market-numbers.json"
START, END = "<!-- WEEKLY-TRENDS:START -->", "<!-- WEEKLY-TRENDS:END -->"


def load_pdf(src):
    from pypdf import PdfReader
    if re.match(r"https?://", src):
        req = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0"})
        raw = urllib.request.urlopen(req, timeout=60).read()
    else:
        raw = open(src, "rb").read()
    return PdfReader(io.BytesIO(raw))


def num(s):
    return float(s.replace(",", "").replace("%", "").replace(" ", ""))


def parse(reader):
    week = None
    for p in reader.pages:
        t = p.extract_text() or ""
        if week is None:
            m = re.search(r"Week Ending (\w+ \d{1,2}, \d{4})", t)
            if m:
                week = m.group(1)
        if "BALTIMORE METRO" in t and "Weekly Snapshot" in t:
            rows = {}
            pats = {
                "contracts": r"New Purchase\s+Contracts\s+([\d,]+)\s+([+-])\s?([\d.]+)%\s+([+-])\s?([\d.]+)%",
                "new_listings": r"New Listings\s+([\d,]+)\s+([+-])\s?([\d.]+)%\s+([+-])\s?([\d.]+)%",
                "active": r"Active Listings\s+([\d,]+)\s+([+-])\s?([\d.]+)%\s+([+-])\s?([\d.]+)%",
                "days": r"Median Time\s+to Contract\s+(\d+) days\s+([+-])\s?(\d+) days\s+([+-])\s?(\d+) days",
            }
            for k, pat in pats.items():
                m = re.search(pat, t)
                if not m:
                    raise ValueError("missing row: " + k)
                rows[k] = {
                    "value": int(num(m.group(1))),
                    "yoy": (1 if m.group(2) == "+" else -1) * num(m.group(3)),
                    "wow": (1 if m.group(4) == "+" else -1) * num(m.group(5)),
                }
            if not week:
                raise ValueError("week ending date not found")
            return week, rows
    raise ValueError("Baltimore Metro snapshot page not found")


def pct(v):
    return ("up " if v > 0 else "down " if v < 0 else "flat ") + (f"{abs(v):.1f}%" if v else "")


def block(week, r):
    d = r["days"]
    dd = d["yoy"]
    days_note = f"{abs(int(dd))} day{'s' if abs(dd) != 1 else ''} {'longer' if dd > 0 else 'shorter'} than a year ago" if dd else "same as a year ago"
    return f"""{START}
  <section class="section" style="padding-top:0;">
    <div class="container">
      <h2>This Week in the Baltimore Area</h2>
      <p style="color:var(--text-soft);text-transform:none;">How the market moved in the week ending {week}, compared with the same week a year ago. Updated every week.</p>
      <div class="stats" style="grid-template-columns:repeat(2,1fr);">
        <div class="stat"><div class="num">{r['contracts']['value']:,}</div><div class="lbl">New purchase contracts ({pct(r['contracts']['yoy'])} from a year ago)</div></div>
        <div class="stat"><div class="num">{r['new_listings']['value']:,}</div><div class="lbl">New listings ({pct(r['new_listings']['yoy'])} from a year ago)</div></div>
        <div class="stat"><div class="num">{r['active']['value']:,}</div><div class="lbl">Homes for sale ({pct(r['active']['yoy'])} from a year ago)</div></div>
        <div class="stat"><div class="num">{d['value']} days</div><div class="lbl">Median time to contract ({days_note})</div></div>
      </div>
      <p style="margin-top:16px;color:var(--text-soft);font-size:.85rem;text-transform:none;">Baltimore area = Bright MLS Baltimore Metro (Baltimore City plus Anne Arundel, Baltimore, Carroll, Harford and Howard counties). Median time to contract is a different measure from the monthly days on market. One week of data also moves around more than a month does; the monthly snapshot above is the steadier read. Based on information from Bright MLS's Weekly Market Report for the week ending {week}; data is reliable but not guaranteed.</p>
    </div>
  </section>
  {END}"""


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 1
    try:
        week, rows = parse(load_pdf(sys.argv[1]))
    except Exception as e:  # leave the page untouched
        print("NOT UPDATED:", e)
        return 1
    html = PAGE.read_text(encoding="utf-8")
    new = block(week, rows)
    if START in html:
        html2 = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda _: new, html, flags=re.S)
    else:  # first run: insert right before the "What Rates Are Doing" section
        anchor = '  <section class="section" style="padding-top:0;">\n    <div class="container">\n      <h2>What Rates Are Doing</h2>'
        a2 = anchor.replace("\n", "\r\n")
        if anchor in html:
            html2 = html.replace(anchor, new + "\n\n" + anchor, 1)
        elif a2 in html:
            html2 = html.replace(a2, new.replace("\n", "\r\n") + "\r\n\r\n" + a2, 1)
        else:
            print("NOT UPDATED: insertion point not found")
            return 1
    if html2 != html:
        PAGE.write_text(html2, encoding="utf-8", newline="")
    try:
        data = json.loads(DATA.read_text(encoding="utf-8"))
        data["baltimore_metro_weekly"] = {
            "week_ending": week,
            "source": "Bright MLS Weekly Market Report (Baltimore Metro snapshot)",
            "updated": datetime.date.today().isoformat(),
            **rows,
        }
        DATA.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    except Exception as e:
        print("note: market-numbers.json not updated:", e)
    print("UPDATED: week ending", week, json.dumps(rows))
    try:  # keep the "Baltimore Metro Market Right Now" summary in step with the record
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import update_market_snapshot
        update_market_snapshot.update()
    except Exception as e:
        print("note: market snapshot not refreshed:", e)
    return 0


if __name__ == "__main__":
    sys.exit(main())
