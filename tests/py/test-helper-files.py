"""WHAT: Tests the files web/serve.py keeps for the dashboard: the player's own (talent plans, Camping choices...), its
      caches and settings, the ?ids= routes, and the 3D preview's model numbers.
WHY:  The player's files can't be fetched again, so a failed save must be reported and must leave the old file whole.
      Everything runs on temp folders and faked downloads.

Run:  python tests/py/test-helper-files.py    (also run by node tests/run-all.js)
"""

import http.client
import io
import json
import os
import sys
import tempfile
import threading
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web"))
import serve  # noqa: E402  (the path has to be set first)

passed = failed = 0


def check(name, got, want=True):
    """WHAT: Counts and prints one result. WHY: run-all.js reads "FAIL" lines and the final "N passed, M failed"."""
    global passed, failed
    if got == want:
        passed += 1
        print("ok   " + name)
    else:
        failed += 1
        print(f"FAIL {name}\n  got  {got!r}\n  want {want!r}")


def write(path, text):
    """WHAT: Puts text in a file, as a player's editor or an earlier run would have."""
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def with_server(use):
    """WHAT: Runs use(ask) against the real request handler on a free port; ask() returns (status, answer)."""
    server = serve.Server(("127.0.0.1", 0), serve.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def ask(method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        try:
            conn.request(method, path, body, headers or {"Content-Type": "application/json", "X-AttSum": "1"})
            r = conn.getresponse()
            return r.status, json.loads(r.read())
        finally:
            conn.close()
    try:
        use(ask)
    finally:
        server.shutdown()
        server.server_close()


def test_player_files(folder):
    """WHAT: Saving and reading back one of the player's files, and every way a save is turned down."""
    target = os.path.join(folder, "data", "plans.json")
    serve.STORES = {"/api/plans": target}

    def use(ask):
        check("nothing saved yet: empty", ask("GET", "/api/plans"), (200, {}))
        check("saved (the folder is made)", ask("PUT", "/api/plans", '{"a": "é"}'.encode("utf-8")), (200, {"ok": True}))
        check("read back", ask("GET", "/api/plans"), (200, {"a": "é"}))
        check("another site can't save", ask("PUT", "/api/plans", "{}", {"Content-Type": "application/json"})[0], 403)
        check("not a known file", ask("PUT", "/api/other", "{}")[0], 404)
        check("empty, broken or not an object", [ask("PUT", "/api/plans", b) for b in ("", "{", "[1]")],
              [(400, {"error": "bad size"}), (400, {"error": "not JSON"}), (400, {"error": "expected an object"})])
        check("none of those changed the file, nothing is left over", (ask("GET", "/api/plans")[1], os.listdir(os.path.dirname(target))), ({"a": "é"}, ["plans.json"]))
        write(target, "{broken")
        check("a damaged file is an error, not an empty one", ask("GET", "/api/plans")[0], 500)
    with_server(use)


def test_ids(folder):
    """WHAT: The three routes that take ?ids=1,2,3 pass on the same clean list of numbers."""
    class Echo:
        def get(self, ids):
            return {"ids": ids}
    old = serve.ITEM_DISPLAYS, serve.NPC_MAPS, serve.ITEM_SOURCES
    serve.ITEM_DISPLAYS = serve.NPC_MAPS = serve.ITEM_SOURCES = Echo()

    def use(ask):
        for route in ("item-display", "npc-map", "item-source"):
            check(route + ": only sensible numbers", ask("GET", f"/api/{route}?ids=5,x,0,-3,10000000,7")[1], {"ids": [5, 7]})
            check(route + ": none given", ask("GET", f"/api/{route}")[1], {"ids": []})
    try:
        with_server(use)
    finally:
        serve.ITEM_DISPLAYS, serve.NPC_MAPS, serve.ITEM_SOURCES = old


def test_settings_and_caches(folder):
    """WHAT: Optional files that are missing, damaged or of the wrong kind count as empty; caches survive a restart."""
    serve.DATA_DIR = folder
    serve.SETTINGS_PATH, serve.API_CONFIG_PATH, serve.MEDIA_CACHE_PATH, serve.AUCTION_PATH, serve.ITEM_DISPLAY_PATH = \
        (os.path.join(folder, n) for n in ("settings.json", "api.json", "media.json", "auction.json", "display.json"))
    usual = serve.wow_roots()
    check("no files: defaults, not set up, empty", (serve.BlizzardMedia.config(), serve.BlizzardMedia().cache, serve.AuctionPrices().houses, serve.ItemDisplays().cache), (None, {}, {}, {}))
    for path in (serve.SETTINGS_PATH, serve.API_CONFIG_PATH, serve.MEDIA_CACHE_PATH, serve.AUCTION_PATH, serve.ITEM_DISPLAY_PATH):
        write(path, "{broken")
    check("damaged files: the same", (serve.wow_roots(), serve.BlizzardMedia.config(), serve.BlizzardMedia().cache, serve.AuctionPrices().houses, serve.ItemDisplays().cache), (usual, None, {}, {}, {}))
    write(serve.SETTINGS_PATH, "[1]")
    write(serve.API_CONFIG_PATH, '["client_id"]')
    check("a list instead of an object: the same", (serve.wow_roots(), serve.BlizzardMedia.config()), (usual, None))
    write(serve.SETTINGS_PATH, '{"wowRoots": ["Q:/Games/WoW", 5]}')
    write(serve.API_CONFIG_PATH, '{"client_id": "a", "client_secret": "b", "region": "eu"}')
    check("an extra WoW folder comes first; the credentials are read", (serve.wow_roots(), serve.BlizzardMedia.config()["region"]), (["Q:/Games/WoW"] + usual, "eu"))

    # WHAT: A character's render: asked once, saved, and used again after a restart.
    asked = []

    def battle_net(request, timeout=None):
        asked.append(request.full_url)
        if "oauth" in request.full_url:
            return io.BytesIO(b'{"access_token": "t", "expires_in": 3600}')
        return io.BytesIO(b'{"assets": [{"key": "main", "value": "http://img"}]}')
    urllib.request.urlopen = battle_net
    first = serve.BlizzardMedia().media("Example Name")
    check("a render's links", (first["assets"], first["region"], len(asked), "/example-name/" in asked[1]), ({"main": "http://img"}, "eu", 2, True))
    check("after a restart: from the file", (serve.BlizzardMedia().media("Example Name"), len(asked)), (first, 2))


def item_xml(display, slot):
    """WHAT: The parts of Wowhead's item XML that the 3D preview uses."""
    return f'<?xml version="1.0"?><wowhead><item><inventorySlot id="{slot}">x</inventorySlot><icon displayId="{display}">i</icon></item></wowhead>'.encode()


def test_item_display(folder):
    """WHAT: Item number to model number, checked against the model files, and saved."""
    serve.DATA_DIR = folder
    serve.ITEM_DISPLAY_PATH = os.path.join(folder, "display.json")
    serve.WOWHEAD = serve.WowheadGate()
    asked, pages, models = [], {}, {}

    def wowhead(request, timeout=None):
        asked.append(request.full_url)
        page = pages.get(int(request.full_url.split("item=")[1].split("&")[0]))
        if page is None:
            raise urllib.error.HTTPError(request.full_url, 404, "no", None, None)
        if isinstance(page, Exception):
            raise page
        return io.BytesIO(page)
    urllib.request.urlopen = wowhead
    serve.zam_get = lambda rel: models.get(rel.split("/meta/")[1], (None, 404))
    models.update({"armor/1/11.json": (b"{}", None), "armor/20/12.json": (b"{}", None), "item/13.json": (b"{}", None)})
    pages.update({1: item_xml(11, 1), 2: item_xml(12, 5), 3: item_xml(13, 21), 4: item_xml(14, 1), 5: item_xml(15, 11),
                  6: b"<wowhead><error>Item not found!</error></wowhead>"})
    want = {"1": {"display": 11, "slot": 1}, "2": {"display": 12, "slot": 20}, "3": {"display": 13, "slot": 21},
            "4": {"display": None, "slot": 1}, "5": {"display": None, "slot": 11}, "6": {"display": None, "slot": None}}
    check("helm, robe filed as chest, sword, no model file, ring, unknown item", serve.ItemDisplays().get([1, 2, 3, 4, 5, 6]), want)
    check("after a restart: from the file", (serve.ItemDisplays().get([1, 2, 3, 4, 5, 6]), len(asked)), (want, 6))
    pages[7] = urllib.error.URLError("offline")
    shown = serve.ItemDisplays()
    check("offline: no answer, not saved", (shown.get([7]), "7" in shown.cache), ({"7": None}, False))

    # WHAT: The model file can't be fetched just now. WHY: "No model" would be believed for a week.
    models["armor/1/16.json"] = (None, 502)
    pages[8] = item_xml(16, 1)
    check("model files out of reach: no answer, not saved", (shown.get([8]), "8" in shown.cache), ({"8": None}, False))
    pages[9] = b"<html>Just a moment...</html>"
    check("a page that isn't item data: no answer, not saved", (shown.get([9]), "9" in shown.cache), ({"9": None}, False))
    # WHAT: Wowhead refuses: one request, then none, but saved answers still come.
    serve.WOWHEAD = serve.WowheadGate()
    asked.clear()
    pages.update({n: urllib.error.HTTPError("http://test", 403, "no", None, None) for n in range(20, 50)})
    got = shown.get([1] + list(range(20, 50)))
    check("refused: not asked again, saved ones still answered", (len(asked), got["1"], got["49"]), (1, want["1"], None))


def test_failed_save(folder):
    """WHAT: The disk refuses a save of the player's file: never answered as saved, and the old file stays whole."""
    target = os.path.join(folder, "plans.json")
    write(target, '{"old": 1}')
    serve.STORES = {"/api/plans": target}
    swap = os.replace

    def refuse(src, dst):
        raise PermissionError("locked")

    def use(ask):
        serve.os.replace = refuse
        try:
            status = ask("PUT", "/api/plans", '{"new": 1}')[0]
        except (http.client.HTTPException, OSError):
            status = "no answer"
        finally:
            serve.os.replace = swap
        check("not reported as saved", status != 200)
        check("the old file is whole, nothing is left over", (ask("GET", "/api/plans")[1], os.listdir(folder)), ({"old": 1}, ["plans.json"]))
    with_server(use)


def test_installed_version(folder):
    """WHAT: The version on disk is read anew for each answer, while the running one stays. WHY: The "restart" banner."""
    check("serve.py's own file gives its own version", serve.installed_version(), serve.DASHBOARD_VERSION)
    path = os.path.join(folder, "serve.py")
    check("no file: unknown", serve.installed_version(path), None)
    write(path, "broken")
    check("no version line: unknown", serve.installed_version(path), None)
    write(path, 'x = 1\nDASHBOARD_VERSION = "9.9.9"\n')
    check("another version on disk", serve.installed_version(path), "9.9.9")
    release, real = serve.LatestRelease(), serve.installed_version
    release.answer, release.at = {"latest": "9.9.9", "url": None, "dashboard": serve.DASHBOARD_VERSION}, serve.time.time()
    try:
        serve.installed_version = lambda: "1.0.0"
        first = release.get()["installed"]
        serve.installed_version = lambda: real(path)
        check("updated while running: seen despite the cached release", (first, release.get()), ("1.0.0", dict(release.answer, installed="9.9.9")))
    finally:
        serve.installed_version = real


for test in [t for n, t in list(globals().items()) if n.startswith("test_")]:
    # WHAT: A fresh folder per test. WHY: One test's leftovers can't fail (or hide a failure in) the next.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        test(tmp_dir)
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
