"""Sitewide JSON-LD for AI/search engines.

- Replaces each page's RealEstateAgent JSON-LD block with one @graph:
  RealEstateAgent (Jerry's practice) + Person (Jerry) + Organization (Next Step Realty).
- Adds/refreshes a FAQPage block built from the page's <details><summary> Q&As
  (only when the page has 2+ of them). BlogPosting blocks are left alone.
Run from anywhere:  python3 _tools/update_schema.py   (idempotent)
Facts here must match the website-manager rules. NEVER add sales counts.
"""
import glob, html, json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://jerrylyonsrealestate.com/"
SAME_AS = [
    "https://nextsteprealtymd.com/agents/jerry-lyons/",
    "https://www.google.com/maps/place/?q=place_id:ChIJo1TeDOUojwkR-Ma18AhWm_Y",
    "https://www.facebook.com/jerrylyonsrealestate/",
    "https://www.instagram.com/jerrylyonsrealestate/",
    "https://www.linkedin.com/in/jerry-lyons-97512517/",
    "https://www.homes.com/real-estate-agents/jerry-lyons/h8zleg2/",
    # TODO(Jerry): Zillow profile URL, Realtor.com profile URL
]
ADDRESS = {"@type": "PostalAddress", "streetAddress": "22 W Padonia Rd, Suite A-100",
           "addressLocality": "Timonium", "addressRegion": "MD", "postalCode": "21093", "addressCountry": "US"}
# Jerry serves all of Maryland (Jerry, Dec 30, 2026): the state comes first, then the towns the site lists.
AREAS = [
    {"@type": "State", "name": "Maryland"},
    {"@type": "City", "name": "Reisterstown", "containedInPlace": {"@type": "State", "name": "Maryland"}},
    {"@type": "City", "name": "Owings Mills", "containedInPlace": {"@type": "State", "name": "Maryland"}},
    {"@type": "AdministrativeArea", "name": "Baltimore County", "containedInPlace": {"@type": "State", "name": "Maryland"}},
    {"@type": "City", "name": "Pikesville", "containedInPlace": {"@type": "State", "name": "Maryland"}},
    {"@type": "City", "name": "Timonium", "containedInPlace": {"@type": "State", "name": "Maryland"}},
]
ORG_ID = "https://nextsteprealtymd.com/#organization"
GRAPH = {
    "@context": "https://schema.org",
    "@graph": [
        {
            "@type": "RealEstateAgent", "@id": SITE + "#agent",
            "name": "Jerry Lyons", "alternateName": "Jerry Lyons, REALTOR®",
            "description": "Jerry Lyons, REALTOR®, a Maryland real estate agent with Next Step Realty, helping home buyers and sellers in Reisterstown, Owings Mills and Baltimore County. Licensed in Maryland since 2021, after 23 years in customer service.",
            "url": SITE, "image": SITE + "jerry-headshot.jpg", "logo": SITE + "logo-mark-black.svg",
            "telephone": "(410) 430-3877", "email": "Jerry@nextsteprealtymd.com",
            "address": ADDRESS, "areaServed": AREAS,
            "parentOrganization": {"@id": ORG_ID},
            "employee": {"@id": SITE + "#jerry"},
            "knowsAbout": ["Buying a home in Maryland", "Selling a home in Maryland", "Home values in Baltimore County",
                           "First-time home buyers", "Reisterstown real estate", "Owings Mills real estate"],
            "sameAs": SAME_AS,
        },
        {
            "@type": "Person", "@id": SITE + "#jerry",
            "name": "Jerry Lyons", "jobTitle": "Real estate agent", "url": SITE + "site-about.html",
            "image": SITE + "jerry-headshot.jpg", "telephone": "(410) 430-3877", "email": "Jerry@nextsteprealtymd.com",
            "worksFor": {"@id": ORG_ID}, "workLocation": {"@type": "Place", "address": ADDRESS},
            "areaServed": AREAS, "sameAs": SAME_AS,
        },
        {
            "@type": "RealEstateAgent", "@id": ORG_ID,
            "name": "Next Step Realty", "url": "https://nextsteprealtymd.com/",
            "telephone": "(443) 901-2200", "address": ADDRESS,
        },
    ],
}
LD = re.compile(r'<script type="application/ld\+json">(.*?)</script>', re.S)
FAQ_MARK = 'data-schema="faq"'


def text(h):
    h = re.sub(r"<[^>]+>", " ", h)
    h = re.sub(r"\s+", " ", html.unescape(h)).strip()
    return re.sub(r"\s+([.,;:!?])", r"\1", h)


def faq(page):
    qs = []
    for summ, body in re.findall(r"<details[^>]*>\s*<summary[^>]*>(.*?)</summary>(.*?)</details>", page, re.S):
        q, a = text(summ), text(body)
        if q and a:
            qs.append({"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}})
    return {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": qs} if len(qs) >= 2 else None


def main():
    changed = []
    for f in sorted(glob.glob(str(ROOT / "site-*.html"))) + [str(ROOT / "index.html")]:
        p = pathlib.Path(f)
        s = p.read_text(encoding="utf-8")
        nl = "\r\n" if "\r\n" in s else "\n"
        new_ld = '<script type="application/ld+json">' + json.dumps(GRAPH, ensure_ascii=False, indent=2).replace("\n", nl) + "</script>"

        def repl(m):
            try:
                j = json.loads(m.group(1))
            except Exception:
                return m.group(0)
            if isinstance(j, dict) and (j.get("@type") == "RealEstateAgent" or "@graph" in j and any(
                    n.get("@id") == SITE + "#agent" for n in j["@graph"])):
                return new_ld
            return m.group(0)

        s2 = LD.sub(repl, s)
        # FAQ block (own marker so it can be refreshed)
        s2 = re.sub(r'\s*<script type="application/ld\+json" ' + FAQ_MARK + r'>.*?</script>', "", s2, flags=re.S)
        fq = faq(s2)
        if fq:
            block = '<script type="application/ld+json" ' + FAQ_MARK + '>' + json.dumps(fq, ensure_ascii=False, indent=2).replace("\n", nl) + "</script>"
            s2 = s2.replace("</head>", block + nl + "</head>", 1)
        if s2 != s:
            p.write_text(s2, encoding="utf-8", newline="")
            changed.append(p.name)
    print("updated:", ", ".join(changed) or "nothing")


if __name__ == "__main__":
    main()
