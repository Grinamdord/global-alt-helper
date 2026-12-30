"""WHAT: Tests the Wowhead detail lookups in web/serve.py: item sources (drop chances), NPC levels and spawn points, and
      the background worker that fetches the Camping page's missing ones (issue #28).
WHY:  The worker talks to someone else's site for half an hour on its own. Its order, its pause, what it does when the
      site refuses, and that it never asks twice must hold without trying them on Wowhead. Every download is faked,
      the clock is set by hand, and the saved copies live in a temp folder.

Run:  python tests/py/test-wowhead-lookups.py    (also run by node tests/run-all.js)
"""

import http.client
import io
import json
import os
import re
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web"))
import serve  # noqa: E402  (the path has to be set first)

passed = failed = 0
asked = []        # "n808" / "i2054" per download, in order
answers = {}      # the same keys -> page text, or an exception to raise; anything else is a 404
DAY = 86400


def check(name, got, want=True):
    """WHAT: Counts and prints one result. WHY: run-all.js reads "FAIL" lines and the final "N passed, M failed"."""
    global passed, failed
    if got == want:
        passed += 1
        print("ok   " + name)
    else:
        failed += 1
        print(f"FAIL {name}\n  got  {got!r}\n  want {want!r}")


def fake_urlopen(request, timeout=None):
    """WHAT: Stands in for Wowhead: notes what was asked for, then answers, fails, or says 404."""
    url = request.full_url
    npc = re.search(r"tooltip/npc/(\d+)$", url)
    key = "n" + npc.group(1) if npc else "i" + re.search(r"item=(\d+)&xml$", url).group(1)
    asked.append(key)
    a = answers.get(key)
    if isinstance(a, Exception):
        raise a
    if a is None:
        raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
    return io.BytesIO(a.encode("utf-8"))


def http_error(code):
    """WHAT: The exception urllib raises for an HTTP status."""
    return urllib.error.HTTPError("http://test", code, "no", None, None)


def npc_page(name, *lines, coords=None):
    """WHAT: An NPC tooltip answer as Wowhead writes it. WHY: Same markup as the real one, checked 2026-12-30."""
    rows = "".join(f"<tr><td>{s}</td></tr>" for s in lines)
    out = {"name": name, "tooltip": f"<table>\n    <tr><td><b class=\"q\">{name}</b></td></tr>\n{rows}</table>\n"}
    if coords:
        out["map"] = {"zone": 1, "coords": coords}
    return json.dumps(out)


def item_page(npc=None, mob="", chance=None, vendor=None):
    """WHAT: An item XML answer, cut down to the parts serve.py reads."""
    more = f'"sourcemore":[{{"n":"{mob}","t":1,"ti":{npc},"z":1}}]' if npc else '"source":[2]'
    drop = f"Drop Chance: {chance}%" if chance is not None else ""
    sell = f'<jsonEquip><![CDATA["sellprice":{vendor},"sta":3]]></jsonEquip>' if vendor is not None else ""
    return f'<?xml version="1.0"?><wowhead><item><htmlTooltip>{drop}</htmlTooltip><json><![CDATA[{more}]]></json>{sell}</item></wowhead>'


def fresh_start(folder):
    """WHAT: Empty caches saved in `folder`, no answers, nothing asked."""
    asked.clear()
    answers.clear()
    serve.DATA_DIR = folder
    serve.ITEM_SOURCE_PATH = os.path.join(folder, "items.json")
    serve.NPC_MAP_PATH = os.path.join(folder, "npcs.json")
    return serve.ItemSources(), serve.NpcMaps()


def test_saved_copies(folder):
    """WHAT: What the hunting lists rely on: saved answers, their age, and working offline."""
    items, npcs = fresh_start(folder)
    answers["i1"] = item_page(808, "Grik'nir", 4.35, 121)
    answers["n808"] = npc_page("Grik'nir", "Level 5 Humanoid (Normal)", coords={"0": [], "1": [[28.3, 79.7], ["x"]]})
    want_item = {"npc": 808, "mob": "Grik'nir", "chance": 4.35, "vendor": 121}
    want_npc = {"name": "Grik'nir", "info": "Level 5 Humanoid (Normal)", "zone": 1, "floor": 1, "coords": [[28.3, 79.7]]}
    check("an item's main mob and chance", items.get([1]), {"1": want_item})
    check("a mob's level line, zone, floor and points", npcs.get([808]), {"808": want_npc})
    check("asked again: from the saved copy", (items.get([1]), npcs.get([808]), asked), ({"1": want_item}, {"808": want_npc}, ["i1", "n808"]))
    again = serve.ItemSources(), serve.NpcMaps()
    check("after a restart: from the file", (again[0].get([1]), again[1].get([808]), len(asked)), ({"1": want_item}, {"808": want_npc}, 2))

    # WHAT: Age: chances after 7 days, spawn points never, "unknown" after a week.
    items.cache["1"]["at"] -= 8 * DAY
    npcs.cache["808"]["at"] -= 400 * DAY
    answers["i1"] = item_page(808, "Grik'nir", 5)
    check("an old chance is asked again, old spawn points aren't", (items.get([1])["1"]["chance"], npcs.get([808])["808"]["zone"], asked[2:]), (5.0, 1, ["i1"]))
    items.cache["1"]["at"] -= 8 * DAY
    answers["i1"] = urllib.error.URLError("offline")
    check("offline: the old chance is still served", items.get([1])["1"]["chance"], 5.0)
    check("a mob Wowhead doesn't know is remembered", (npcs.get([9]), npcs.get([9]), asked.count("n9")), ({"9": {"zone": None}},) * 2 + (1,))
    npcs.cache["9"]["at"] -= 8 * DAY
    npcs.get([9])
    check("and asked again after a week", asked.count("n9"), 2)
    answers["i2"] = item_page()
    items.get([2]), items.get([2])
    check("an item without a single mob is remembered", asked.count("i2"), 1)
    answers["n10"] = urllib.error.URLError("offline")
    check("offline with nothing saved: no answer", npcs.get([10]), {"10": None})
    check("at most 40 per request", len(npcs.get(list(range(100, 200)))), 40)


class Clock:
    """WHAT: serve.py's `time`, moved by hand. WHY: Pauses of minutes and hours are tested without waiting."""
    def __init__(self):
        self.now = 1_800_000_000.0

    def time(self):
        return self.now


def worker_start(folder):
    """WHAT: Empty caches behind the background worker, a new gate, and a clock set by hand; no thread is started."""
    folder = tempfile.mkdtemp(dir=folder)  # one test starts several workers, and none may find another's saved file
    serve.ITEM_SOURCES, serve.NPC_MAPS = fresh_start(folder)
    serve.WOWHEAD = serve.WowheadGate()
    serve.time = Clock()
    work = serve.RareLookups()
    work.running = True
    return work, serve.time


def go(work, clock, steps, keep_page=True):
    """WHAT: Runs the worker's steps, moving the clock by each wait; returns the waits. The page is heard from meanwhile."""
    waits = []
    for _ in range(steps):
        if keep_page:
            work.heard = clock.now
        waits.append(work.step())
        if waits[-1] is None:
            break
        clock.now += waits[-1]
    return waits


def test_order_and_pause(folder):
    """WHAT: The page's order, a pause after each, nothing twice, unknown ones remembered, new ones picked up."""
    work, clock = worker_start(folder)
    answers.update(n2=npc_page("Two", "Level 9 Beast (Rare)"), i5=item_page(2, "Two", 10), n1=npc_page("One", "Level 5 Beast (Rare)"))
    first = work.want(["n2", "i5", "n7", "n1", "n2", "x1", "n0", "i-3", 5, "n12345678"], 0)
    check("first answer: nothing known, four to go (repeats and nonsense left out)", (first["npcs"], first["items"], first["left"], first["retry"]), ({}, {}, 4, 0))
    waits = go(work, clock, 6)
    check("one lookup per step, in the page's order", asked, ["n2", "i5", "n7", "n1"])
    check("a pause after each, then idle", waits, [3, 3, 3, 3, 5, 5])
    got = work.want(["n2", "i5", "n7", "n1"], first["at"])
    check("next answer: the new ones, nothing left; the unknown rare is one of them",
          (sorted(got["npcs"]), got["items"], got["left"], got["npcs"]["7"]), (["1", "2", "7"], {"5": {"npc": 2, "mob": "Two", "chance": 10.0, "vendor": None}}, 0, {"zone": None}))
    clock.now += 1
    check("answer after that: only what is new since", [work.want(["n2", "i5"], clock.now)[k] for k in ("npcs", "items")], [{}, {}])
    work.want(["n3", "n2"], clock.now)
    go(work, clock, 2)
    check("a new list is picked up; saved ones aren't asked again", asked[4:], ["n3"])
    clock.now += 8 * DAY
    work.want(["n1", "n2", "i5", "n7"], clock.now)
    # WHAT: n1 and n2 have no spawn map in this test, so like the unknown n7 they are asked again after a week.
    go(work, clock, 5)
    check("after a week: refreshed once", asked[5:], ["n1", "n2", "i5", "n7"])


def test_vendor_price_added(folder):
    """WHAT: An answer saved before vendor prices were read. WHY: Only the slow background lookup may ask for it again."""
    work, clock = worker_start(folder)
    serve.ITEM_SOURCES.cache["5"] = {"npc": 2, "mob": "Two", "chance": 10.0, "at": clock.now - DAY}
    answers["i5"] = item_page(2, "Two", 11, 350)
    check("a hunting list uses it as it is", (serve.ITEM_SOURCES.get([5]), asked), ({"5": {"npc": 2, "mob": "Two", "chance": 10.0}}, []))
    first = work.want(["i5"], 0)
    check("the background lookup still counts it, and serves it meanwhile", (first["left"], first["items"]["5"]["chance"]), (1, 10.0))
    go(work, clock, 3)
    check("asked again once, now with the vendor price", (asked, work.want(["i5"], 0)["items"]["5"]), (["i5"], {"npc": 2, "mob": "Two", "chance": 11.0, "vendor": 350}))


def test_page_closed(folder):
    """WHAT: The page isn't heard from any more. WHY: Lookups may only run while the dashboard is open."""
    work, clock = worker_start(folder)
    work.want(["n%d" % n for n in range(1, 500)], 0)
    waits = go(work, clock, 500, keep_page=False)
    check("page closed: stops within three minutes", (waits[-1], len(asked) <= 61, work.running), (None, True, False))


def test_refused(folder):
    """WHAT: Wowhead says no (403, 429). WHY: The worker must stop at once, and wait longer each time."""
    for code in (403, 429):
        work, clock = worker_start(folder)
        for n in range(1, 30):
            answers[f"n{n}"] = http_error(code)
        keys = ["n%d" % n for n in range(1, 30)]
        start = clock.now
        work.want(keys, 0)
        go(work, clock, 1)
        check(f"{code}: one refusal is enough", (asked, work.want(keys, 0)["retry"]), (["n1"], 900 - 3))
        check(f"{code}: clicks on the page don't ask either", (serve.NPC_MAPS.get([50]), asked), ({"50": None}, ["n1"]))
        times = []
        while clock.now - start < 2 * DAY:
            before = len(asked)
            go(work, clock, 1)
            if len(asked) > before:
                times.append(clock.now)
        gaps = [round((b - a) / 60) for a, b in zip([start] + times, times)]
        check(f"{code}: tried again after 15 min, then twice as long each time, at most 6 hours", gaps[:7], [15, 30, 60, 120, 240, 360, 360])
        # WHAT: Wowhead answers again.
        for n in range(1, 30):
            answers[f"n{n}"] = npc_page("N", "Level 5 Beast (Rare)")
        clock.now += 6 * 3600
        before = len(asked)
        waits = go(work, clock, 3)
        check(f"{code}: carries on normally afterwards", (len(asked) - before, waits, serve.WOWHEAD.wait), (3, [3, 3, 3], 900))


def test_failing(folder):
    """WHAT: Failures that aren't a refusal: offline, a hanging connection, a server error, a page that isn't the data."""
    kinds = {"offline": urllib.error.URLError("offline"), "timeout": TimeoutError("timed out"), "500": http_error(500),
             "cut off": http.client.IncompleteRead(b""), "block page": "<html>Just a moment...</html>"}
    for name, problem in kinds.items():
        work, clock = worker_start(folder)
        keys = ["n1", "i2", "n3", "n4", "n5"]
        answers.update({k: problem for k in keys})
        work.want(keys, 0)
        go(work, clock, 6)
        check(f"{name}: three different ones tried, then a pause; none saved", (asked, serve.WOWHEAD.paused() > 0, serve.NPC_MAPS.cache, serve.ITEM_SOURCES.cache), (["n1", "i2", "n3"], True, {}, {}))
    # WHAT: One bad number among good ones.
    work, clock = worker_start(folder)
    answers.update({"n1": http_error(500), "n2": npc_page("A", "Level 5 Beast"), "n3": npc_page("B", "Level 5 Beast"), "n4": npc_page("C", "Level 5 Beast")})
    work.want(["n1", "n2", "n3", "n4"], 0)
    go(work, clock, 10)
    check("one bad number doesn't hold up the rest", (asked, serve.WOWHEAD.paused(), work.want(["n1", "n2", "n3", "n4"], 0)["left"]), (["n1", "n2", "n3", "n4"], 0, 1))
    clock.now += 600
    work.want(["n1", "n5", "n6"], 0)
    go(work, clock, 3)
    check("and is tried again ten minutes later, after the ones not tried yet", asked[4:], ["n5", "n6", "n1"])


def test_title(folder):
    """WHAT: Den'dralass, whose tooltip has a title above the level line, also when the wrong line was saved before."""
    _, npcs = fresh_start(folder)
    serve.WOWHEAD = serve.WowheadGate()
    answers["n250936"] = npc_page("Den'dralass", "The Great Mother", "Level 12 - 13 Beast (Rare)", coords={"0": [[53.3, 42.7]]})
    answers["n259907"] = npc_page("Amethrax", "Giant (Elite)", coords={"0": [[46, 46]]})
    for n, wrong in ((250936, "The Great Mother"), (259907, "Giant (Elite)")):
        npcs.cache[str(n)] = {"name": "X", "info": wrong, "zone": 1, "floor": 0, "coords": [[1, 1]], "at": serve.time.time()}
    npcs.get([250936, 259907])
    got = npcs.get([250936, 259907])
    check("the level is found under a title; a mob without a level keeps its type", [v["info"] for v in got.values()], ["Level 12 - 13 Beast (Rare)", "Giant (Elite)"])
    check("wrongly saved ones asked again only once", asked, ["n250936", "n259907"])
    check("the mark stays inside the file", "titled" in got["250936"], False)


def test_same_time(folder):
    """WHAT: Many page requests for the same numbers while the first is still loading. WHY: That is how the page loads."""
    _, npcs = fresh_start(folder)
    serve.WOWHEAD = serve.WowheadGate()
    busy, most = [0], [0]

    def slow(request, timeout=None):
        busy[0] += 1
        most[0] = max(most[0], busy[0])
        time.sleep(0.01)
        try:
            return fake_urlopen(request)
        finally:
            busy[0] -= 1

    answers.update({f"n{n}": npc_page("N", "Level 5 Beast") for n in range(1, 6)})
    urllib.request.urlopen = slow
    try:
        threads = [threading.Thread(target=npcs.get, args=([1, 2, 3, 4, 5],)) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    finally:
        urllib.request.urlopen = fake_urlopen
    check("each number asked once, one request at a time", (sorted(asked), most[0]), (["n1", "n2", "n3", "n4", "n5"], 1))


def test_route(folder):
    """WHAT: The real route and thread, on a free port the system picks, with a short pause."""
    serve.time = time
    serve.ITEM_SOURCES, serve.NPC_MAPS = fresh_start(folder)
    serve.WOWHEAD, serve.RARE_LOOKUPS = serve.WowheadGate(), serve.RareLookups()
    serve.RareLookups.PAUSE = 0.01
    answers.update({f"n{n}": npc_page("N", "Level 5 Beast") for n in range(1, 21)})
    server = serve.Server(("127.0.0.1", 0), serve.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def post(body, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        try:
            conn.request("POST", "/api/rare-lookup", body, headers or {"Content-Type": "application/json", "X-AttSum": "1"})
            r = conn.getresponse()
            return r.status, json.loads(r.read())
        finally:
            conn.close()

    try:
        check("another site can't start lookups", (post("{}", {"Content-Type": "text/plain"})[0], asked), (403, []))
        check("nonsense is refused", [post(b)[0] for b in ("[]", "{}", "x", '{"order":[],"since":"a"}')], [400] * 4)
        body = json.dumps({"order": [f"n{n}" for n in range(1, 21)], "since": 0})
        check("the page is told how many are to come", post(body)[1]["left"], 20)
        end = time.time() + 10
        while time.time() < end and post(body)[1]["left"]:
            time.sleep(0.05)
        got = post(body)[1]
        check("the thread fetched them all, in order, once", (got["left"], len(got["npcs"]), asked), (0, 20, [f"n{n}" for n in range(1, 21)]))
        check("and saved them", len(serve.NpcMaps().cache), 20)
    finally:
        server.shutdown()
        server.server_close()


urllib.request.urlopen = fake_urlopen
for test in [t for n, t in list(globals().items()) if n.startswith("test_")]:
    # WHAT: A fresh folder per test. WHY: One test's leftovers can't fail (or hide a failure in) the next.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        test(tmp_dir)
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
