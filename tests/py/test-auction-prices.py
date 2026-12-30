"""WHAT: Tests the auction prices in web/serve.py (issue #29): one download per house and day, what is kept from the file,
      failures and changed columns, the route, and the region and realm type guessed from the game files.
WHY:  The page's gold per kill rests on these numbers, and the site must not be asked more than promised. Downloads are
      faked, the clock is set by hand, and everything is saved in a temp folder.

Run:  python tests/py/test-auction-prices.py    (also run by node tests/run-all.js)
"""

import gzip
import http.client
import io
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web"))
import serve  # noqa: E402  (the path has to be set first)

passed = failed = 0
asked = []      # (address, headers) per download
answer = {}     # "body": bytes to answer or an exception to raise; "delay": seconds
HEAD = "item_id,name,variant_key,item_level,quality,is_commodity,min_buyout,median,quantity,num_auctions,avg_7d,trend_7d_pct,sales_per_day,updated_at\n"
ROWS = ('25,Worn Shortsword,,2,1,false,3800,4499,18,18,3348,2680.4,14.86,2026-12-30T21:16:11Z\n'
        '30,"Blade, Odd",,2,1,false,10,20,1,1,30,,,2026-12-30T21:16:11Z\n'
        '40,Many,a,,,false,52000,52000,1,1,16667,,0.14,2026-12-30T21:16:11Z\n'
        '40,Many,b,,,false,62000,62500,1,1,43184,,0.71,2026-12-30T21:16:12Z\n'
        '40,Many,c,,,false,1,2,1,1,,,,2026-12-30T21:16:11Z\n'
        '99,Not asked for,,2,1,false,1,1,1,1,1,,1,2026-12-30T21:16:11Z\n')
WANTED = {25, 30, 40, 50}
KEPT = {"25": [3800, 4499, 3348, 14.86], "30": [10, 20, 30, None], "40": [62000, 62500, 43184, 0.71]}


def check(name, got, want=True):
    """WHAT: Counts and prints one result. WHY: run-all.js reads "FAIL" lines and the final "N passed, M failed"."""
    global passed, failed
    if got == want:
        passed += 1
        print("ok   " + name)
    else:
        failed += 1
        print(f"FAIL {name}\n  got  {got!r}\n  want {want!r}")


class Clock:
    """WHAT: serve.py's `time`, moved by hand. WHY: Days pass without waiting."""
    def __init__(self):
        self.now = time.mktime((2026, 12, 30, 12, 0, 0, 0, 0, -1))

    def time(self):
        return self.now


def fake_urlopen(request, timeout=None):
    """WHAT: Stands in for the price site."""
    asked.append((request.full_url, dict(request.header_items())))
    time.sleep(answer.get("delay", 0))
    if isinstance(answer["body"], Exception):
        raise answer["body"]
    return io.BytesIO(answer["body"])


def start(folder):
    """WHAT: Nothing saved, nothing asked, a good file to answer."""
    asked.clear()
    answer.clear()
    answer["body"] = gzip.compress((HEAD + ROWS).encode())
    serve.AUCTION_PATH = os.path.join(folder, "prices.json")
    serve.time = Clock()
    return serve.AuctionPrices(), serve.time


def test_download(folder):
    """WHAT: What is asked, what is kept, and how often."""
    prices, clock = start(folder)
    got = prices.get("us", "normal", ["alliance"], WANTED)
    check("only the wanted items; the row with the most sales; empty cells", got["alliance"], {"day": "2026-12-30", "asOf": "2026-12-30T21:16:12Z", "items": KEPT, "error": None})
    check("the address is the house's file", [a for a, _ in asked], ["https://data.azerothauctions.com/forever/us/normal-alliance.csv.gz"])
    check("nothing but the dashboard's name is sent", asked[0][1], {"User-agent": serve.UA["User-Agent"]})
    clock.now += 11 * 3600
    prices.get("us", "normal", ["alliance"], WANTED)
    serve.AuctionPrices().get("us", "normal", ["alliance"], WANTED)
    check("again the same day, also after a restart: no download", len(asked), 1)
    prices.get("us", "normal", ["alliance", "horde"], WANTED)
    check("the other faction is a file of its own", asked[1][0].endswith("us/normal-horde.csv.gz"))
    clock.now += 2 * 3600
    got = prices.get("us", "normal", ["alliance"], WANTED)
    check("the next calendar day: one more", (len(asked), got["alliance"]["day"]), (3, "2026-12-31"))
    for _ in range(40):
        clock.now += 86400
        prices.get("us", "normal", ["alliance"], WANTED)
    days = sorted(serve.AuctionPrices().houses["us/normal-alliance"])
    check("30 days are kept", (len(days), days[-1]), (30, "2027-02-09"))


def test_failures(folder):
    """WHAT: The site down, refusing, slow to break, or with another file. WHY: The last good prices must stay in use."""
    broken = {
        "offline": (urllib.error.URLError("offline"), "the site can't be reached"),
        "timeout": (TimeoutError("timed out"), "the site can't be reached"),
        "404": (urllib.error.HTTPError("u", 404, "no", None, None), "the site answered 404"),
        "a column renamed": (gzip.compress((HEAD.replace("avg_7d", "avg_week") + ROWS).encode()), "the file has other columns than expected"),
        "no rows": (gzip.compress(HEAD.encode()), "the file is empty"),
        "words for numbers": (gzip.compress((HEAD + ROWS.replace("4499", "n/a")).encode()), "the file couldn't be read"),
        "not packed": (b"<html>Just a moment</html>", "the file couldn't be read"),
        "cut off": (gzip.compress((HEAD + ROWS).encode())[:-20], "the file couldn't be read"),
        "damaged": (gzip.compress((HEAD + ROWS).encode())[:30] + b"x" * 80, "the file couldn't be read"),
    }
    for name, (body, says) in broken.items():
        prices, clock = start(tempfile.mkdtemp(dir=folder))
        prices.get("us", "normal", ["alliance"], WANTED)
        clock.now += 86400
        answer["body"] = body
        got = prices.get("us", "normal", ["alliance"], WANTED)["alliance"]
        check(f"{name}: yesterday's prices stay, and it says why", (got["day"], got["items"] == KEPT, got["error"]), ("2026-12-30", True, says))
        clock.now += 1800
        prices.get("us", "normal", ["alliance"], WANTED)
        tries = len(asked)
        clock.now += 1800
        answer["body"] = gzip.compress((HEAD + ROWS).encode())
        got = prices.get("us", "normal", ["alliance"], WANTED)["alliance"]
        check(f"{name}: tried again after an hour, not before", (tries, len(asked), got["day"], got["error"]), (2, 3, "2026-12-31", None))
    prices, _ = start(tempfile.mkdtemp(dir=folder))
    answer["body"] = urllib.error.URLError("offline")
    check("failed with nothing saved", prices.get("us", "normal", ["horde"], WANTED), {"horde": {"day": None, "asOf": None, "items": {}, "error": "the site can't be reached"}})


def test_two_pages(folder):
    """WHAT: Two pages ask while the file is still loading. WHY: Once a day also counts then."""
    prices, _ = start(folder)
    answer["delay"] = 0.05
    threads = [threading.Thread(target=prices.get, args=("us", "normal", ["alliance"], WANTED)) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    check("asked at the same time: one download", len(asked), 1)


def test_route(folder):
    """WHAT: The real route, on a free port the system picks."""
    serve.AUCTION_PRICES, _ = start(folder)
    server = serve.Server(("127.0.0.1", 0), serve.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def post(headers=None, **body):
        conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        try:
            conn.request("POST", "/api/auction-prices", json.dumps(body), headers or {"Content-Type": "application/json", "X-AttSum": "1"})
            r = conn.getresponse()
            return r.status, json.loads(r.read())
        finally:
            conn.close()

    good = {"region": "us", "type": "normal", "factions": ["horde"], "items": [25, "x"]}
    try:
        check("another site can't start a download", post({"Content-Type": "text/plain"}, **good)[0], 403)
        bad = [{"region": "../x"}, {"region": ["us"]}, {"type": "x"}, {"factions": ["x"]}, {"factions": "horde"}, {"items": []}, {"items": None}]
        check("anything unknown is refused before it reaches an address", ([post(**dict(good, **b))[0] for b in bad], asked), ([400] * len(bad), []))
        check("prices for the page", post(**good), (200, {"horde": {"day": "2026-12-30", "asOf": "2026-12-30T21:16:12Z", "items": {"25": KEPT["25"]}, "error": None}}))
    finally:
        server.shutdown()
        server.server_close()


def test_guess(folder):
    """WHAT: Region and realm type from made-up game folders."""
    real = serve.wow_roots

    def game(portal, *auctionator):
        root = tempfile.mkdtemp(dir=folder)
        saved = os.path.join(root, "_forever_", "WTF", "Account", "A", "SavedVariables")
        os.makedirs(saved)
        if portal:
            with open(os.path.join(root, "_forever_", "WTF", "Config.wtf"), "w") as f:
                f.write(f'SET textLocale "enUS"\nSET portal "{portal}"\n')
        if auctionator:
            with open(os.path.join(saved, "Auctionator.lua"), "w") as f:
                f.write("AUCTIONATOR_PRICE_DATABASE = {\n" + "".join(f'["{k}"] = {{\n}},\n' for k in auctionator) + "}\n")
        return root

    cases = {
        "US, PvE": ([game("US", "__dbversion", "PvE Horde", "PvE Alliance")], ("us", "normal")),
        "EU, role-playing PvP": ([game("EU", "RP-PvP Horde")], ("eu", "rppvp")),
        "role-playing": ([game("EU", "RP Horde")], ("eu", "rp")),
        "no Auctionator": ([game("KR")], ("kr", None)),
        "a region without prices": ([game("CN", "PvP Alliance")], (None, "pvp")),
        "no game": ([os.path.join(folder, "none")], (None, None)),
    }
    try:
        for name, (roots, want) in cases.items():
            serve.wow_roots = lambda: roots
            got = serve.guess_market()
            check(f"guess: {name}", (got["region"], got["type"]), want)
    finally:
        serve.wow_roots = real


urllib.request.urlopen = fake_urlopen
for test in [t for n, t in list(globals().items()) if n.startswith("test_")]:
    # WHAT: A fresh folder per test. WHY: One test's leftovers can't fail (or hide a failure in) the next.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        test(tmp_dir)
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
