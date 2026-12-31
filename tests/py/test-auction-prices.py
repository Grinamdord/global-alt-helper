"""WHAT: Tests the auction prices in web/serve.py (issues #29 and #30): one download per house and day, what is kept from
      the file, failures and changed columns, smoothing over the saved days, the player's Auctionator prices as backup,
      the route, and the region and realm type guessed from the game files.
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


def online(item, day="2026-12-30", source="average"):
    """WHAT: KEPT's item as the page gets it."""
    _, median, average, sales = KEPT[item]
    return {"price": median if source == "median" else average, "sales": sales, "from": source, "day": day}


PAGE = {i: online(i) for i in KEPT}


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
    # WHAT: No game installed. WHY: The real Auctionator file must not get into the answers.
    serve.wow_roots = lambda: []
    return serve.AuctionPrices(), serve.time


def test_download(folder):
    """WHAT: What is asked, what is kept, and how often."""
    prices, clock = start(folder)
    got = prices.get("us", "normal", ["alliance"], WANTED)
    check("only the wanted items; the row with the most sales; empty cells", got["alliance"], {"day": "2026-12-30", "asOf": "2026-12-30T21:16:12Z", "items": PAGE, "error": None})
    check("every number is kept for the day", prices.houses["us/normal-alliance"]["2026-12-30"]["items"], KEPT)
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


def test_smooth(_):
    """WHAT: Which saved days make the price. A day's row is [lowest, middle, 7-day average, sales]."""
    def days(*medians, first=1):
        return {f"2026-12-{first + n:02d}": {"items": {} if m is None else {"5": [1, m, m * 10, n]}} for n, m in enumerate(medians)}

    def smooth(saved):
        got = serve.AuctionPrices.smooth(saved, "5")
        return got and (got["price"], got["from"], got["sales"], got["day"][-2:])

    cases = {
        "6 days: still the newest 7-day average": (days(1, 2, 3, 4, 5, 60), (600, "average", 5, "06")),
        "7 days: their median": (days(9, 1, 8, 2, 7, 3, 60), (7, "median", 6, "07")),
        "8 days: between the middle two": (days(9, 1, 8, 2, 7, 3, 60, 4), (5.5, "median", 7, "08")),
        "7 of 14, days missing between": (days(1, None, 2, None, 3, None, 4, None, 5, None, 6, None, None, 70), (4, "median", 13, "14")),
        "a 7th day that is too old doesn't count": (days(1, None, None, 2, 3, 4, 5, 6, None, None, None, None, None, None, 7), (70, "average", 14, "15")),
        "only the last 14 days count": (days(*[1000] * 6, *range(1, 15)), (7.5, "median", 19, "20")),
        "not listed on the newest day: its last one": (days(3, 4, None, None), (40, "average", 1, "02")),
        "last listed 14 days before: none": (days(3, *[None] * 13, None), None),
        "never listed": (days(None, None), None),
        "nothing saved": ({}, None),
    }
    for name, (saved, want) in cases.items():
        check(f"smooth: {name}", smooth(saved), want)
    empty = {"2026-12-01": {"items": {"5": [1, None, None, 2]}}}
    check("smooth: listed without a price: none", smooth(empty), None)


def test_smooth_over_days(folder):
    """WHAT: The switch to the median, reached by asking on 7 days."""
    prices, clock = start(folder)
    seen = []
    for _ in range(7):
        seen.append(prices.get("us", "normal", ["alliance"], WANTED)["alliance"]["items"]["25"])
        clock.now += 86400
    check("the 7th day switches to the median", ([s["from"] for s in seen[:6]], seen[6]), (["average"] * 6, online("25", "2027-01-05", "median")))


def test_cbor(_):
    """WHAT: Examples from the CBOR standard (RFC 8949, appendix A), and damaged data."""
    cases = {"00": 0, "1818": 24, "1903e8": 1000, "1a000f4240": 1000000, "1b000000e8d4a51000": 10 ** 12, "3863": -100, "f93c00": 1.0,
             "fa47c35000": 100000.0, "fb3ff199999999999a": 1.1, "f4": False, "f5": True, "f6": None, "4401020304": b"\1\2\3\4",
             "6449455446": b"IETF", "80": [], "83010203": [1, 2, 3], "a26161016162820203": {"a": 1, "b": [2, 3]}, "c11a514b67b0": 1363896240,
             "5f42010243030405ff": b"\1\2\3\4\5", "9f018202039f0405ffff": [1, [2, 3], [4, 5]], "bf61610161629f0203ffff": {"a": 1, "b": [2, 3]}}
    check("cbor: the standard's examples", {k: serve.cbor(bytes.fromhex(k)) for k in cases}, cases)
    for name, data in {"empty": "", "cut off": "a261610161", "a list longer than the data": "9bffffffffffffffff01", "no such length": "1c"}.items():
        try:
            serve.cbor(bytes.fromhex(data))
            check(f"cbor: {name} is refused", False)
        except ValueError:
            check(f"cbor: {name} is refused", True)


# WHAT: A made-up Auctionator file. Item 90 is only in Hardcore's part, which has no prices online: it must not show up. Day 2553 = 2026-12-28. The packed part holds {"60": {"m": 700000, "h": {"2551": 700000}}}.
PLAIN = ('''["gr:50:8"] = {
["a"] = {
["2553"] = 3,
},
["l"] = {
},
["m"] = 400,
["h"] = {
["2553"] = 32499,
["2540"] = 9,
},
},
["gr:50:9"] = {
["h"] = {
["2549"] = 300,
},
["m"] = 300,
},
["40"] = {
["h"] = {
["2553"] = 77,
},
["m"] = 77,
},
["gr:70:1"] = {
["h"] = {
},
["m"] = 5,
},
["70"] = {
["h"] = {
["2549"] = 900,
},
["m"] = 900,
},
["p:80"] = {
["h"] = {
},
["m"] = 1,
},
''')
PACKED = bytes.fromhex("a1423630a2416d1a000aae604168a144323535311a000aae60")
SAVED = ('AUCTIONATOR_CONFIG = {\n["50"] = {\n["m"] = 1,\n},\n}\nAUCTIONATOR_PRICE_DATABASE = {\n["__dbversion"] = 8,\n["PvE Horde"] = {\n{\n["50"] = {\n["h"] = {\n["2552"] = 11,\n},\n["m"] = 11,\n},\n},\n["serialized"] = true,\n},\n'
         '["PvE Alliance"] = {\n{\n' + PLAIN + '},\n').encode() + b'"' + PACKED.replace(b"\\", b"\\\\").replace(b'"', b'\\"').replace(b"\0", b"\\000").replace(b"\n", b"\\n") + (
         b'",\n["version"] = 2,\n},\n["HC Horde"] = {\n{\n["90"] = {\n["m"] = 3,\n},\n},\n},\n}\nAUCTIONATOR_VENDOR_PRICE_CACHE = {\n["50"] = {\n["m"] = 2,\n},\n}\n')


def game(folder, *files):
    """WHAT: A made-up game folder with one Auctionator file per account; returns their paths."""
    root, paths = tempfile.mkdtemp(dir=folder), []
    for n, content in enumerate(files):
        saved = os.path.join(root, "_forever_", "WTF", "Account", str(n), "SavedVariables")
        os.makedirs(saved)
        paths.append(os.path.join(saved, "Auctionator.lua"))
        with open(paths[-1], "wb") as f:
            f.write(content)
    serve.wow_roots = lambda: [root]
    return paths


def test_auctionator(folder):
    """WHAT: Reading the player's own scans: both formats, variants, several accounts, damaged and missing files."""
    start(folder)
    every = {"40", "50", "60", "70", "80", "90"}
    want = {"40": (77, "2026-12-28"), "50": (300, "2026-12-24"), "60": (700000, "2026-12-26"), "70": (900, "2026-12-24")}
    for name, text in {"": SAVED, " (Windows line ends)": SAVED.replace(b"\n", b"\r\n")}.items():
        path, = game(folder, text)
        reader = serve.AuctionatorPrices()
        check("own price before variants, else the lowest variant; packed part" + name, reader.get("normal", "alliance", every), want)
        check("the other faction, another ruleset" + name, (reader.get("normal", "horde", every), reader.get("pvp", "horde", every)), ({"50": (11, "2026-12-27")}, {}))
        with open(path, "rb") as f:
            check("the file isn't changed" + name, f.read() == text)
    game(folder, SAVED, SAVED.replace(b'"2553"] = 77', b'"2554"] = 88').replace(b'["m"] = 77', b'["m"] = 88'))
    check("two accounts: the newer scan", serve.AuctionatorPrices().get("normal", "alliance", {"40"}), {"40": (88, "2026-12-29")})

    path, = game(folder, SAVED)
    reader, reads, real = serve.AuctionatorPrices(), [], serve.read_cached
    serve.read_cached = lambda p: reads.append(p) or real(p)
    try:
        reader.get("normal", "alliance", every), reader.get("normal", "horde", every)
        check("read once while it stays the same", len(reads), 1)
        with open(path, "ab") as f:
            f.write(b"\n")
        reader.get("normal", "alliance", every)
        check("read again after it changed", len(reads), 2)
        serve.read_cached = lambda p: None
        os.utime(path, (1, 1))
        check("locked: nothing now", reader.get("normal", "alliance", every), {})
        serve.read_cached = real
        check("and read once it can be", reader.get("normal", "alliance", every), want)
    finally:
        serve.read_cached = real
    os.remove(path)
    check("removed: nothing", reader.get("normal", "alliance", every), {})
    bad = {"empty": b"", "not Lua": b"\0\xff" * 5000, "no prices": b"AUCTIONATOR_CONFIG = {\n}\n",
           "damaged packed part": SAVED.replace(b"\xa1", b"\xbf", 1), "nested without end": SAVED.replace(b'"' + PACKED[:3], b'"' + b"\x81" * 5000 + PACKED[:3])}
    for name, text in bad.items():
        game(folder, text)
        check(f"{name}: nothing, no error", serve.AuctionatorPrices().get("normal", "alliance", every), {})


def test_backup(folder):
    """WHAT: Auctionator's prices in the answer to the page: only for items without an online price."""
    prices, _ = start(folder)
    game(folder, SAVED)
    serve.AUCTIONATOR = serve.AuctionatorPrices()
    got = prices.get("us", "normal", ["alliance", "horde"], WANTED | {60})
    scan = {"price": 300.0, "sales": None, "from": "scan", "day": "2026-12-24"}
    check("missing online: the scan, without sales; listed online: not the scan", got["alliance"]["items"], dict(PAGE, **{"50": scan, "60": dict(scan, price=700000, day="2026-12-26")}))
    check("each faction its own", got["horde"]["items"]["50"], dict(scan, price=11, day="2026-12-27"))
    game(folder, b"\0")
    check("an unreadable file changes nothing else", prices.get("us", "normal", ["alliance"], WANTED)["alliance"]["items"], PAGE)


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
        check(f"{name}: yesterday's prices stay, and it says why", (got["day"], got["items"] == PAGE, got["error"]), ("2026-12-30", True, says))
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
        lost = 0
        for _ in range(60):
            try:
                post({"Content-Type": "text/plain"}, **good)
            except OSError:
                lost += 1
        check("a refusal always arrives", lost, 0)
        check("prices for the page", post(**good), (200, {"horde": {"day": "2026-12-30", "asOf": "2026-12-30T21:16:12Z", "items": {"25": PAGE["25"]}, "error": None}}))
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
