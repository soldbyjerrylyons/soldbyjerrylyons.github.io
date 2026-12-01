"""Tell Bing (and other IndexNow engines) which pages changed, right after a publish.

Usage:  python3 _tools/indexnow.py site-about.html site-index.html ...   (paths as in the repo)
        python3 _tools/indexnow.py --all                                   (every URL in sitemap.xml)
The key file (1368a019f66bbc93624c62a6eed2cf3c.txt) must stay in the site root.
"""
import json, re, sys, urllib.request, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
HOST = "jerrylyonsrealestate.com"
KEY = "1368a019f66bbc93624c62a6eed2cf3c"

def urls(args):
    if args == ["--all"]:
        return re.findall(r"<loc>([^<]+)</loc>", (ROOT / "sitemap.xml").read_text(encoding="utf-8"))
    out = []
    for a in args:
        a = a.lstrip("./")
        out.append(f"https://{HOST}/" if a in ("index.html", "site-index.html") else f"https://{HOST}/{a}")
    return sorted(set(out))

def main():
    u = urls(sys.argv[1:])
    if not u:
        print(__doc__); return 1
    body = json.dumps({"host": HOST, "key": KEY, "keyLocation": f"https://{HOST}/{KEY}.txt", "urlList": u}).encode()
    req = urllib.request.Request("https://api.indexnow.org/indexnow", data=body,
                                 headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        r = urllib.request.urlopen(req, timeout=30); print("IndexNow:", r.status, len(u), "URLs")
    except urllib.error.HTTPError as e:
        print("IndexNow error:", e.code, e.read()[:200]); return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
