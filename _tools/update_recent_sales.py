"""Rebuild the Recently Sold blocks from _tools/recent_sales.csv.

CSV columns: closed_date (YYYY-MM-DD), city, price (whole dollars, blank = not shown), side (Buyer/Seller/Both).
Only closings where Jerry represented a side. No street addresses or client names (privacy).
Writes:
  site-recently-sold.html  <!-- RECENTLY-SOLD:START/END -->       all sales
  site-index.html           <!-- RECENTLY-SOLD-HOME:START/END -->  newest 6, then copies to index.html
usage: python3 _tools/update_recent_sales.py   (run from the website repo root)
"""
import csv, datetime, re, shutil, sys

MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
SIDE = {"buyer": "Represented the buyer", "seller": "Represented the seller",
        "both": "Represented the buyer and seller"}

def load():
    rows = []
    with open("_tools/recent_sales.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            d = datetime.date.fromisoformat(r["closed_date"].strip())
            side = SIDE.get(r["side"].strip().lower())
            if not side:
                sys.exit(f"ERROR bad side: {r}")
            price = r["price"].strip()
            rows.append((d, r["city"].strip(), int(price) if price else None, side))
    rows.sort(key=lambda x: x[0], reverse=True)
    return rows

# Jerry 2026-12-15: no closing month/year on the entries (the page footnote gives the overall date range).
def card(d, city, price, side):
    p = f"${price:,}" if price else "Sold"
    return (
        '        <div class="card"><div class="card-body">\n'
        '          <span style="display:inline-block;background:var(--maroon);color:#fff;font-size:.72rem;font-weight:700;letter-spacing:.06em;padding:3px 9px;border-radius:4px;">SOLD</span>\n'
        f'          <div style="font-size:1.5rem;font-weight:700;color:var(--ink);margin-top:10px;">{p}</div>\n'
        f'          <div style="font-weight:600;margin-top:2px;">{city}, MD</div>\n'
        f'          <small>{side}</small>\n'
        '        </div></div>'
    )

def put(path, tag, html):
    t = open(path, encoding="utf-8").read()
    pat = re.compile(rf"(<!-- {tag}:START -->).*?(<!-- {tag}:END -->)", re.S)
    if not pat.search(t):
        sys.exit(f"ERROR no {tag} block in {path}")
    new = pat.sub(lambda m: m.group(1) + "\n" + html + "\n      " + m.group(2), t, count=1)
    if new != t:
        open(path, "w", encoding="utf-8", newline="").write(new)
        print("updated", path)
    return new != t

rows = load()
first_year = min(r[0].year for r in rows)
# Jerry 2026-12-01: never publish a sales count (portals/FUB undercount him).
summary = '      <p class="center" style="color:var(--text-soft);margin:0 0 18px;">Buyer and seller closings</p>'
grid_all = '      <div class="grid-3">\n' + "\n".join(card(*r) for r in rows) + "\n      </div>"
grid_home = '      <div class="grid-3">\n' + "\n".join(card(*r) for r in rows[:6]) + "\n      </div>"
put("site-recently-sold.html", "RECENTLY-SOLD", summary + "\n" + grid_all)
# one overall date range in the footnote, so undated entries are never passed off as newer than they are
FULL = "January February March April May June July August September October November December".split()
rng = " through ".join(f"{FULL[x.month-1]} {x.year}" for x in (rows[-1][0], rows[0][0]))
t = open("site-recently-sold.html", encoding="utf-8").read()
new = re.sub(r"based on Bright MLS closed-sale records(?: for [A-Z][a-z]+ \d{4} through [A-Z][a-z]+ \d{4})?;", f"based on Bright MLS closed-sale records for {rng};", t)
if rng not in new:
    sys.exit("ERROR no footnote date range")
if new != t:
    open("site-recently-sold.html", "w", encoding="utf-8", newline="").write(new)
if put("site-index.html", "RECENTLY-SOLD-HOME", grid_home):
    shutil.copyfile("site-index.html", "index.html")
print(f"ok: {len(rows)} sales, newest {rows[0][0]}")
