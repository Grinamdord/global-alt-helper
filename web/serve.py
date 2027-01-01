"""serve.py - tiny local server for the Global Alt Helper dashboard.

WHAT: Serves the dashboard (this folder) on http://127.0.0.1:8765 and exposes the GlobalAltHelper.lua export of each
      WoW flavor at /api/files (list) and /api/file/<flavor> (contents). Opens the dashboard in the browser on start.
WHY:  Browsers refuse to open files under "C:\\Program Files" through a web page (they're treated as system files), and
      a web page can never read a disk path on its own. A local helper can, so the dashboard loads the data
      automatically with no file picking. It listens on 127.0.0.1 only and serves nothing but this folder, the
      GlobalAltHelper.lua files it finds, and the AllTheThings.lua next to each (for profession skill levels). It
      also relays Wowhead's 3D model viewer files for the Sets page's preview (see "3D viewer relay" below), looks up
      rares and drops on Wowhead, downloads auction prices from AzerothAuctions once a day, and reads the player's own
      Auctionator prices and the game's Config.wtf (region and realm type) for the Camping page. The player's choices
      are saved in the data folder. The one file it writes for the game is the addon's CharacterList.lua (see
      CharacterList below); WoW's own saved files are only read.

Run:  python serve.py        (or double-click "Start Dashboard.cmd" in the project folder)
"""

import base64
import csv
import datetime
import glob
import gzip
import http.client
import http.server
import io
import json
import os
import re
import socket
import statistics
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zlib

# WHAT: Where to look for WoW, and which flavor folders map to which dashboard tab.
# WHY:  Auto-discovery means no account names or paths need configuring; extra install roots can be added here.
WOW_ROOTS = [
    r"C:\Program Files (x86)\World of Warcraft",
    r"C:\Program Files\World of Warcraft",
]
FLAVORS = {"forever": "_forever_", "retail": "_retail_"}
FILE_NAME = "GlobalAltHelper.lua"
# WHAT: ATT's own SavedVariables file, read from the same folder as each export.
# WHY:  ATT saves every character's profession skill levels there (ATTCharacterData[guid].ProfessionRanks), so the
#       dashboard can show levels for all characters without logging into each one.
ATT_FILE_NAME = "AllTheThings.lua"


def att_file_for(export_path):
    """WHAT: Path of AllTheThings.lua next to an export, or None if it doesn't exist."""
    p = os.path.join(os.path.dirname(export_path), ATT_FILE_NAME)
    return p if os.path.isfile(p) else None
HOST, PORT = "127.0.0.1", 8765
WEB_DIR = os.path.dirname(os.path.abspath(__file__))
# WHAT: The project folder's data/ folder: your choices, settings and caches.
# WHY:  Outside web/, so its files are only reachable through the routes below.
DATA_DIR = os.path.join(os.path.dirname(WEB_DIR), "data")
# WHAT: Where the Talents view keeps your choices (which build each character follows, edited builds).
# WHY:  Browser storage can be wiped by clearing site data; a file in the project folder survives that and can be
#       backed up. Outside web/ so it's only reachable through the /api/plans route below.
PLANS_PATH = os.path.join(DATA_DIR, "talent-plans.json")
PLANS_MAX_BYTES = 1_000_000
# WHAT: The Crafting view's ticks (which crafts, how many, which character sends materials).
# WHY:  Same reason as the talent plans: browser storage can be wiped; a project-folder file survives.
CRAFTS_PATH = os.path.join(DATA_DIR, "craft-picks.json")
# WHAT: The Storage view's settings (storage roles per faction, rules, item exceptions).
# WHY:  Same reason as the talent plans: a project-folder file survives clearing browser data.
STORAGE_PATH = os.path.join(DATA_DIR, "storage-rules.json")
# WHAT: Characters forgotten on the dashboard (forget.js). WHY: Same as above: survives clearing browser data.
FORGOTTEN_PATH = os.path.join(DATA_DIR, "forgotten-characters.json")
# WHAT: Items ticked off as reported to ATT (reported.js). WHY: Same as above.
REPORTED_PATH = os.path.join(DATA_DIR, "reported-items.json")
# WHAT: The estimate accuracy record (accuracy.js): pending checks and past results per character.
# WHY:  PRD-001 issue #6: the track record must survive clearing browser data, like the other choices above.
ACCURACY_PATH = os.path.join(DATA_DIR, "estimate-accuracy.json")
# WHAT: History saves deleted on the dashboard, per tab (deleted-saves.js).
# WHY:  PRD-003 issue #20: kept with the dashboard's other choices so it survives a reload and a browser change; the
#       game's saved file is never written.
DELETED_SAVES_PATH = os.path.join(DATA_DIR, "deleted-saves.json")
# WHAT: The Camping page's choices (camping-view.js): which characters camp, and at which rare.
# WHY:  PRD-004: set once, so they must survive a reload and clearing browser data.
CAMPING_PATH = os.path.join(DATA_DIR, "camping.json")
# WHAT: Every JSON file the dashboard may read and write, by route. WHY: One shared, guarded read/write path.
STORES = {"/api/plans": PLANS_PATH, "/api/crafts": CRAFTS_PATH, "/api/storage": STORAGE_PATH,
          "/api/forgotten": FORGOTTEN_PATH, "/api/reported": REPORTED_PATH, "/api/accuracy": ACCURACY_PATH,
          "/api/deleted-saves": DELETED_SAVES_PATH, "/api/camping": CAMPING_PATH}

# WHAT: Battle.net API access for character renders: credentials file (you create it) and an answer cache.
# WHY:  Blizzard's character-media endpoint returns the render/portrait images its armory shows (regenerated at every
#       logout). It needs an app token (OAuth client credentials). The secret stays in this local, git-ignored file and
#       is only ever used here — the page receives image links, never the credentials.
API_CONFIG_PATH = os.path.join(DATA_DIR, "blizzard-api.json")
MEDIA_CACHE_PATH = os.path.join(DATA_DIR, "media-cache.json")
MEDIA_TTL_OK = 6 * 3600        # re-ask after 6 h (renders change only when the character logs out)
MEDIA_TTL_MISS = 3600          # "not found" is re-checked after 1 h
API_REGIONS = ["us", "eu", "kr", "tw"]


SETTINGS_PATH = os.path.join(DATA_DIR, "settings.json")


def load_json(path):
    """WHAT: The JSON object in a file, {} when the file is missing, damaged or holds something else.
    WHY:  For caches and optional settings, where "nothing saved" is a fine answer. The player's own files (STORES) are
          read by do_GET, which reports a damaged file instead of showing it as empty."""
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def write_file(path, body):
    """WHAT: Saves body (bytes) as path: written to a temp name, then swapped in. Raises OSError when that fails.
    WHY:  The swap means a half-written file is never read, and a failed save leaves the old file whole. The thread's
          number keeps two saves at once from writing the same temp file."""
    tmp = f"{path}.{threading.get_ident()}.tmp"
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, "wb") as f:
            f.write(body)
        os.replace(tmp, path)
    except OSError:
        # WHAT: Remove the temp file, if it got as far as being made. WHY: Nothing else ever cleans them up.
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


def wow_roots():
    """WHAT: WoW install folders to search: any listed in data/settings.json ("wowRoots") first, then the defaults.
    WHY:  Public release: players who installed WoW somewhere else (another drive, a custom folder) add the path once
          in a small optional file instead of editing code. A missing or malformed file just means "defaults only"."""
    listed = load_json(SETTINGS_PATH).get("wowRoots")
    extra = [p for p in listed if isinstance(p, str) and p.strip()] if isinstance(listed, list) else []
    # WHAT: De-duplicate while keeping order (case-insensitive, as Windows paths are).
    seen, roots = set(), []
    for r in extra + WOW_ROOTS:
        key = os.path.normcase(os.path.normpath(r))
        if key not in seen:
            seen.add(key)
            roots.append(r)
    return roots


def find_exports(flavor):
    """WHAT: Returns every GlobalAltHelper.lua for a flavor, across all WoW roots and all account folders.
    WHY:  Characters can live on several accounts; the dashboard merges them all."""
    folder = FLAVORS.get(flavor)
    if not folder:
        return []
    paths = []
    for root in wow_roots():
        pattern = os.path.join(root, folder, "WTF", "Account", "*", "SavedVariables", FILE_NAME)
        paths.extend(sorted(glob.glob(pattern)))
    return paths


class CharacterList:
    """WHAT: Writes the addon's CharacterList.lua in each WoW flavor: the characters forgotten on the dashboard and the
          storage characters. The game reads it at every login and /reload (MailTasks.lua ApplyCharacterList).
    WHY:  User request: who can be mailed is separate from the mails to send; forgetting a character used to reach the
          game only inside a pasted mail plan. Only this one file is written, and only where the addon already lists it."""
    FILE = "CharacterList.lua"

    def __init__(self):
        # WHAT: Off until main() turns it on for the normal port.
        # WHY:  A test copy on another port has its own (empty) data and would empty the player's real list.
        self.on = False
        self.lock = threading.Lock()

    @staticmethod
    def quote(text):
        """WHAT: text as a Lua string. WHY: Names come from a file; none may end the string and become code."""
        return '"' + re.sub(r'[\x00-\x1f"\\\x7f]', lambda m: f"\\{ord(m.group()):03d}", str(text)) + '"'

    @classmethod
    def text(cls):
        """WHAT: The whole Lua file, from the two saved dashboard files. Sorted, so equal choices give equal text."""
        q = cls.quote
        lines = ["-- Written by the Global Alt Helper dashboard; changes made here are overwritten.",
                 "local _, ns = ...", "ns.loadedFiles = ns.loadedFiles or {}", f"ns.loadedFiles[{q(cls.FILE)}] = true",
                 "ns.CharacterList = {", "\tforgotten = {"]
        keys = load_json(FORGOTTEN_PATH).get("keys")
        for key, e in sorted(keys.items() if isinstance(keys, dict) else []):
            at = e.get("at") if isinstance(e, dict) else None
            lines.append(f"\t\t[{q(key)}] = {int(at) if isinstance(at, (int, float)) else 0},")
        lines.append("\t},")
        roles = load_json(STORAGE_PATH).get("roles")
        if isinstance(roles, dict):
            # WHAT: When the storage choices were saved. WHY: The game keeps a mail plan's roles if that one is newer.
            lines += [f"\trolesAt = {int(os.path.getmtime(STORAGE_PATH))},", "\troles = {"]
            for faction, chosen in sorted(roles.items()):
                pairs = sorted(chosen.items()) if isinstance(chosen, dict) else []
                lines.append(f"\t\t[{q(faction)}] = {{ " + " ".join(f"[{q(r)}] = {q(k)}," for r, k in pairs if k) + " },")
            lines.append("\t},")
        return "\n".join(lines + ["}", ""])

    def sync(self):
        """WHAT: Brings every flavor's file up to date; answers {"state": ...} for the page: "ok", "old-addon" (the
              installed addon doesn't read the list yet), "no-addon", "off" or "error" (with "error").
        WHY:  Called often (see do_GET), since a CurseForge update puts the empty file back; unchanged files aren't written."""
        if not self.on:
            return {"state": "off"}
        states = set()
        try:
            with self.lock:
                body = self.text().encode("utf-8")
                for root in wow_roots():
                    for folder in FLAVORS.values():
                        addon = os.path.join(root, folder, "Interface", "AddOns", "GlobalAltHelper")
                        toc = os.path.join(addon, "GlobalAltHelper.toc")
                        if not os.path.isfile(toc):
                            continue
                        with open(toc, encoding="utf-8", errors="replace") as f:
                            if self.FILE not in (line.strip() for line in f):
                                states.add("old-addon")
                                continue
                        path = os.path.join(addon, self.FILE)
                        try:
                            with open(path, "rb") as f:
                                same = f.read() == body
                        except FileNotFoundError:
                            same = False
                        if not same:
                            write_file(path, body)
                        states.add("ok")
        except OSError as e:
            return {"state": "error", "error": str(e)}
        return {"state": "old-addon" if "old-addon" in states else "ok" if states else "no-addon"}


CHARACTER_LIST = CharacterList()


class BlizzardMedia:
    """WHAT: Fetches and caches WoW Forever character-media (render image links) from the Battle.net API.
    WHY:  Forever looks characters up by name alone ("first-last", lowercase, hyphen — per wowdb.dev's Forever API guide,
          checked 2026-11-23) in namespace profile-forever-<region>. The region isn't in the export, so regions are tried
          in order and the one that answers is remembered per character."""

    def __init__(self):
        self.lock = threading.Lock()
        self.token = None
        self.token_expires = 0
        self.cache = load_json(MEDIA_CACHE_PATH)

    @staticmethod
    def config():
        """WHAT: {client_id, client_secret, region?} from data/blizzard-api.json, or None if not set up."""
        cfg = load_json(API_CONFIG_PATH)
        return cfg if cfg.get("client_id") and cfg.get("client_secret") else None

    def _get_token(self, cfg):
        """WHAT: App token via OAuth client credentials, reused until shortly before it expires (about a day)."""
        if self.token and time.time() < self.token_expires - 300:
            return self.token
        auth = base64.b64encode(f"{cfg['client_id']}:{cfg['client_secret']}".encode()).decode()
        req = urllib.request.Request("https://oauth.battle.net/token", data=b"grant_type=client_credentials",
                                     headers={"Authorization": "Basic " + auth,
                                              "Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=15) as r:
            data = json.loads(r.read().decode())
        self.token = data["access_token"]
        self.token_expires = time.time() + int(data.get("expires_in", 3600))
        return self.token

    @staticmethod
    def slug(name):
        """WHAT: "Example Name" -> "example-name" (Forever's character path format)."""
        return "-".join(name.strip().lower().split())

    def media(self, name):
        """WHAT: {"assets": {key: url}, "region": r} or {"error": ...} for a character name, cached."""
        cfg = self.config()
        if not cfg:
            return {"error": "not-configured"}
        slug = self.slug(name)
        if not slug:
            return {"error": "no name"}
        with self.lock:
            hit = self.cache.get(slug)
            if hit and time.time() - hit.get("at", 0) < (MEDIA_TTL_OK if hit.get("assets") else MEDIA_TTL_MISS):
                return hit
            regions = [hit["region"]] if hit and hit.get("region") else ([cfg["region"]] if cfg.get("region") else API_REGIONS)
            try:
                token = self._get_token(cfg)
            except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
                return {"error": f"Battle.net login failed — check data/blizzard-api.json ({e})"}
            result = {"at": time.time(), "assets": None, "region": None}
            for region in regions:
                url = (f"https://{region}.api.blizzard.com/profile/wow/character/{urllib.parse.quote(slug)}/character-media"
                       f"?namespace=profile-forever-{region}&locale=en_US")
                req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token})
                try:
                    with urllib.request.urlopen(req, timeout=15) as r:
                        data = json.loads(r.read().decode())
                except urllib.error.HTTPError as e:
                    if e.code == 401:
                        self.token = None
                        return {"error": "Battle.net rejected the token — check data/blizzard-api.json"}
                    continue  # 404 = not in this region (or no render yet)
                except (urllib.error.URLError, OSError, ValueError) as e:
                    return {"error": f"Battle.net API unreachable ({e})"}
                assets = {a.get("key"): a.get("value") for a in data.get("assets", []) if a.get("key") and a.get("value")}
                result.update(assets=assets, region=region)
                break
            if not result["assets"]:
                result["error"] = "not-found"
            self.cache[slug] = result
            save_cached(MEDIA_CACHE_PATH, json.dumps(self.cache).encode("utf-8"))
            return result


MEDIA = BlizzardMedia()


# WHAT: 3D viewer relay: Wowhead's model viewer files (wow.zamimg.com) and item -> model number lookups, cached here.
# WHY:  Wowhead answers 403 to requests carrying another site's Origin, so the Sets page's 3D preview can't load its
#       files directly; this server fetches them instead (plain GET, no Origin) and keeps a copy so repeat views are
#       instant and work offline. Only item numbers and Wowhead's own file paths are sent, nothing about the player.
#       The host is fixed (never taken from the URL), so this is not an open proxy.
#       Wowhead's Forever section ("dataEnv 16") uses the "classicplus" model data: Forever's high-res bodies (Skyborne
#       included) and Forever's item models (found 2026-12-03 from wowhead.com/forever's modelViewerVersion setting).
ZAM_BASE = "https://wow.zamimg.com/modelviewer/"
ZAM_ENV = "classicplus"
ZAM_CACHE_DIR = os.path.join(DATA_DIR, "zam-cache")
# WHAT: Allowed relay paths: classicplus/<folder>/<file>, plain characters only. WHY: Blocks "..", queries, other hosts.
ZAM_PATH_RE = re.compile(r"classicplus(/[A-Za-z0-9_\-][A-Za-z0-9_.\-]*)+")
ZAM_MISSING = set()
ZAM_TTL_TEXT = 7 * 86400      # viewer script and JSON metadata: re-fetched weekly (Wowhead updates them together)
ITEM_DISPLAY_PATH = os.path.join(DATA_DIR, "item-display-forever.json")
ITEM_DISPLAY_TTL_MISS = 7 * 86400  # items Wowhead didn't know are asked again after a week
ITEM_DISPLAY_MAX_IDS = 40
# WHAT: Wowhead inventory types drawn on the body with an armour model (meta/armor/<type>/<display>.json).
# WHY:  Weapons, shields and held items use meta/item/<display>.json instead; neck, rings, trinkets aren't drawn.
ARMOR_TYPES = {1, 3, 4, 5, 6, 7, 8, 9, 10, 16, 19, 20}
HELD_TYPES = {13, 14, 15, 17, 21, 22, 23, 25, 26}
UA = {"User-Agent": "Mozilla/5.0 (GlobalAltHelper dashboard)"}


def zam_path_ok(rel):
    """WHAT: True when rel is a relay-able Wowhead viewer path like "classicplus/m2/1011653.m2"."""
    return bool(ZAM_PATH_RE.fullmatch(rel)) and ".." not in rel


def zam_get(rel):
    """WHAT: (bytes, None) for a Wowhead viewer file, from the cache or fetched and cached; (None, status) if missing.
    WHY:  Shared by the relay route and the item lookup (which checks a model file exists before using a slot)."""
    return cached_fetch(ZAM_BASE + rel, os.path.join(ZAM_CACHE_DIR, *rel.split("/")), rel.endswith((".js", ".json")))


# WHAT: Zone map images: Wowhead's Forever ("classicplus") maps, by Wowhead zone number (and floor), cached on disk.
# WHY:  The hunting panel draws a mob's spawn points on its zone map instead of opening Wowhead's page (user request:
#       the site is heavy and the tab can't stay open). Same image server as the 3D models; plain requests are fine.
MAP_BASE = "https://wow.zamimg.com/images/wow/classicplus/maps/enus/original/"
MAP_NAME_RE = re.compile(r"\d{1,6}(-\d{1,2})?\.jpg")


# WHAT: One lock per cached file, by path; CACHE_LOCKS_GUARD protects the dict itself.
# WHY:  Per file, so a 3D model's many different files still load at the same time.
CACHE_LOCKS = {}
CACHE_LOCKS_GUARD = threading.Lock()


def read_cached(local):
    """WHAT: The saved copy's content, or None if there is none or it can't be read.
    WHY:  Another program (a virus scanner, say) can briefly lock a file; that must not fail the request (#23)."""
    try:
        with open(local, "rb") as f:
            return f.read()
    except OSError:
        return None


def save_cached(local, body):
    """WHAT: write_file for a cache: a failure is logged, never raised.
    WHY:  The cache only saves time, so a request whose file is already downloaded must still be answered when saving
          fails (#23)."""
    try:
        write_file(local, body)
    except OSError as e:
        print(f"Couldn't save {local} to the cache: {e}")


def cached_fetch(url, local, text_like=False):
    """WHAT: (bytes, None) for url, from the local copy or fetched and saved there; (None, status) if missing.
    WHY:  One caching path for model files and map images: misses remembered per run (ZAM_MISSING), text files
          re-fetched weekly, an expired copy used when offline. Requests for the same file take turns: on Windows,
          swapping in a new copy fails while another thread has the file open, and so can opening it mid-swap (#23).
          Taking turns also means one download, as the later requests find the first one's saved copy."""
    with CACHE_LOCKS_GUARD:
        lock = CACHE_LOCKS.setdefault(local, threading.Lock())
    with lock:
        # WHAT: Files Wowhead said don't exist, remembered until the server restarts.
        # WHY:  The item lookup checks model files that may not exist (chest vs robe); don't ask Wowhead twice.
        if url in ZAM_MISSING:
            return None, 404
        if os.path.isfile(local) and not (text_like and time.time() - os.path.getmtime(local) > ZAM_TTL_TEXT):
            body = read_cached(local)
            # WHAT: An unreadable copy falls through to a fresh download.
            if body is not None:
                return body, None
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                ZAM_MISSING.add(url)
            return None, e.code
        except (urllib.error.URLError, OSError):
            # WHAT: Offline: fall back to an expired cached copy if there is one.
            body = read_cached(local)
            return (body, None) if body is not None else (None, 502)
        save_cached(local, body)
        return body, None


def zam_type(rel):
    """WHAT: Content-Type for a relayed file, by extension (binary model files default to octet-stream)."""
    ext = os.path.splitext(rel)[1].lower()
    return {".js": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".png": "image/png",
            ".jpg": "image/jpeg"}.get(ext, "application/octet-stream")


class ItemDisplays:
    """WHAT: Item number -> {"display": model number, "slot": inventory type the viewer draws it in}, from Wowhead's
          Forever item XML (www.wowhead.com/forever/item=<id>&xml), cached in data/item-display-forever.json.
    WHY:  The viewer draws model numbers, not item numbers, and the game API doesn't expose them. Wowhead's Forever
          database knows Forever's own items and Forever's model numbers (some differ from Classic's: the Disciple's
          Stein is 753043 there, 18495 in Classic). The slot is checked against the model files: Wowhead lists some
          robes as chest (5) while their model is filed as robe (20)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.cache = load_json(ITEM_DISPLAY_PATH)

    @staticmethod
    def parse(xml):
        """WHAT: (model number, slot number) from one item XML, (None, None) when it names no model.
        WHY:  Anything but item XML is an error: a block page was saved for a week as "no model" before."""
        if "<wowhead" not in xml:
            raise ValueError("not an item XML")
        d = re.search(r'displayId="(\d+)"', xml)
        s = re.search(r'<inventorySlot id="(\d+)"', xml)
        return (int(d.group(1)), int(s.group(1))) if d and s and d.group(1) != "0" else (None, None)

    @staticmethod
    def _lookup(item_id):
        """WHAT: {"display", "slot"} for one item, {"display": None} if Wowhead doesn't know it, None if it can't be asked.
        WHY:  Asked through WOWHEAD like every other lookup, so that the preview also stops when Wowhead refuses."""
        found = WOWHEAD.ask(f"https://www.wowhead.com/forever/item={item_id}&xml", ItemDisplays.parse, (None, None))
        if found is None:
            return None
        display, slot = found
        # WHAT: Confirm the model file exists for the slot (chest falls back to robe). WHY: See the class note.
        #       Neck, rings, trinkets and bags have no file to check: never drawn.
        files = [(c, f"armor/{c}") for c in ([5, 20] if slot == 5 else [slot])] if slot in ARMOR_TYPES else \
            [(slot, "item")] if slot in HELD_TYPES else []
        for cand, folder in files:
            body, status = zam_get(f"{ZAM_ENV}/meta/{folder}/{display}.json")
            if body is not None:
                return {"display": display, "slot": cand}
            # WHAT: 403 and 404 mean there is no such file; anything else, that it can't be fetched just now.
            # WHY:  The latter must be tried again next time, not saved for a week as "no model".
            if status not in (403, 404):
                return None
        return {"display": None, "slot": slot}

    def get(self, ids):
        """WHAT: {id: {"display", "slot"} | None} for up to ITEM_DISPLAY_MAX_IDS ids; None = Wowhead can't be asked."""
        out, changed = {}, False
        for item_id in ids[:ITEM_DISPLAY_MAX_IDS]:
            key = str(item_id)
            with self.lock:
                hit = self.cache.get(key)
            if hit and (hit.get("display") or time.time() - hit.get("at", 0) < ITEM_DISPLAY_TTL_MISS):
                out[key] = {"display": hit.get("display"), "slot": hit.get("slot")}
                continue
            found = self._lookup(item_id)
            if found is not None:
                with self.lock:
                    self.cache[key] = dict(found, at=time.time())
                changed = True
            out[key] = found
        if changed:
            with self.lock:
                save_cached(ITEM_DISPLAY_PATH, json.dumps(self.cache).encode("utf-8"))
        return out


ITEM_DISPLAYS = ItemDisplays()


ITEM_SOURCE_PATH = os.path.join(DATA_DIR, "item-source-forever.json")
# WHAT: How old a cached item source (and its drop chance) may get before Wowhead is asked again.
# WHY:  User request: drop chances "periodically updated from Wowhead". Wowhead's figures move as more players report
#       loot (most on a new server like Forever), so a week-old figure is refreshed the next time the zone is opened
#       (30 days until 2026-12-30; shortened to 7 at the user's request).
ITEM_SOURCE_TTL = 7 * 86400


class WowheadGate:
    """WHAT: The one way item sources, model numbers and NPC details are asked from Wowhead: one request at a time, and
          none for a while after Wowhead refuses or keeps failing. ask() returns the answer, or None when there is none.
    WHY:  Issue #28 fetches hundreds of these in the background. A site that says no must be left alone, by the clicks
          on the page too, and a short network fault must not stop the work for long."""
    REFUSED = (401, 403, 429)   # "you may not": stop at once
    FAILS_MAX = 3               # anything else (offline, server errors, a page that isn't the expected one)
    WAIT_FIRST = 15 * 60
    WAIT_MAX = 6 * 3600

    def __init__(self):
        # WHAT: Held during a request, and by callers that check their saved copy first (WowheadLookup.refresh).
        # WHY:  Re-entrant, so the caller's check and the request count as one step and nothing is fetched twice.
        self.lock = threading.RLock()
        self.fails = 0
        self.wait = self.WAIT_FIRST
        self.until = 0

    def paused(self):
        """WHAT: Seconds until Wowhead may be asked again, 0 when it may be asked now."""
        return max(0, self.until - time.time())

    def ask(self, url, read, missing):
        """WHAT: read(page text) for url, `missing` when Wowhead says 404, None on failure or during a pause.
              read raises ValueError for a page it can't use, which counts as a failure."""
        with self.lock:
            if self.paused():
                return None
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
                    found = read(r.read().decode("utf-8", "replace"))
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    return self._failed(e.code in self.REFUSED)
                found = missing
            except (OSError, http.client.HTTPException, ValueError):
                return self._failed(False)
            self.fails, self.wait = 0, self.WAIT_FIRST
            return found

    def _failed(self, refused):
        """WHAT: Counts a failure and starts a pause when it's time; returns None, the answer for a failed request.
        WHY:  The count stays after a pause, so one more failure is enough to pause again, twice as long."""
        self.fails += 1
        if refused or self.fails >= self.FAILS_MAX:
            self.until = time.time() + self.wait
            print(f"Wowhead {'refused a lookup' if refused else 'lookups keep failing'}; trying again in {self.wait // 60} min.")
            self.wait = min(self.wait * 2, self.WAIT_MAX)


WOWHEAD = WowheadGate()


class WowheadLookup:
    """WHAT: Answers by number from Wowhead, kept in a JSON file: get() for the page's requests, refresh() for one number.
          A subclass says where the file is, how to ask (_lookup), and how long an answer lasts (fresh).
    WHY:  Item sources and NPC details had a copy of this each, and the background worker needs the same rules."""

    def __init__(self, path):
        self.path = path
        self.cache = load_json(path)

    def is_fresh(self, key):
        """WHAT: Whether the saved answer for this number can be used without asking again."""
        return self.fresh(self.cache.get(str(key)), time.time())

    def saved(self, key):
        """WHAT: The saved answer as the page gets it, None if there is none."""
        hit = self.cache.get(str(key))
        return self.public(hit) if hit else None

    def is_complete(self, key):
        """WHAT: As is_fresh, and nothing the background lookup is after is missing from the saved answer."""
        return self.is_fresh(key)

    def refresh(self, key, complete=False):
        """WHAT: Asks Wowhead unless the saved answer is fresh (or, on request, complete); True when a usable answer is
              saved afterwards.
        WHY:  The check comes after waiting for the lock: another request may just have fetched the same number."""
        with WOWHEAD.lock:
            if self.is_complete(key) if complete else self.is_fresh(key):
                return True
            found = self._lookup(key)
            if found is None:
                return False
            self.cache[str(key)] = dict(found, at=time.time())
            save_cached(self.path, json.dumps(self.cache).encode("utf-8"))
            return True

    def get(self, ids):
        """WHAT: {id: answer | None} for up to ITEM_DISPLAY_MAX_IDS ids; None = Wowhead unreachable and nothing saved.
        WHY:  A stale answer is served when Wowhead can't be reached: the page must keep working offline."""
        out = {}
        for key in ids[:ITEM_DISPLAY_MAX_IDS]:
            if not self.is_fresh(key):
                self.refresh(key)
            out[str(key)] = self.saved(key)
        return out


class ItemSources(WowheadLookup):
    """WHAT: Item number -> {"npc": NPC number, "mob": its name, "chance": drop chance in % from that mob, "vendor": what a
          vendor pays, in copper} of the item's main drop source, from Wowhead's Forever item XML (the "sourcemore" list
          in its JSON part, and the tooltip's "Drop Chance: 4.35%" line), cached in data/item-source-forever.json. {"npc": None} when Wowhead names no
          single mob (e.g. drops from any mob of a zone); "chance" None when the tooltip has no drop chance.
    WHY:  The Table page's hunting list groups a zone's missing looks by the mob to kill. ATT files most of them only
          as "Zone Drop"; Wowhead's item data names the mob that drops it most (e.g. Trogg Hand Axe: Rockjaw Raider).
          The drop chance gives the hunter an estimate of how many kills to expect (user request, 2026-12-18). The
          item web pages with full drop lists refuse automated requests; the XML's tooltip carries only the main
          mob's chance, which is the mob the panel groups the item under. Only item numbers are sent."""

    def __init__(self):
        super().__init__(ITEM_SOURCE_PATH)

    @staticmethod
    def _lookup(item_id):
        """WHAT: {"npc", "mob", "chance", "vendor"} for one item ({"npc": None} when there's no single mob or Wowhead
              doesn't know the item), None if Wowhead can't be asked."""
        return WOWHEAD.ask(f"https://www.wowhead.com/forever/item={item_id}&xml", ItemSources.parse,
                           {"npc": None, "mob": None, "chance": None, "vendor": None})

    @staticmethod
    def parse(xml):
        """WHAT: {"npc", "mob", "chance", "vendor"} from one item XML.
        WHY:  Split from _lookup so the parsing can be tested without the network."""
        # WHAT: Anything but Wowhead's item XML is an error. WHY: A block or error page would otherwise be saved for a
        #       week as "no single mob". An unknown item is XML too ("Item not found!").
        if "<wowhead" not in xml:
            raise ValueError("not an item XML")
        # WHAT: The tooltip's 'Drop Chance: 4.35%' (the main mob's chance; absent when Wowhead has too few reports).
        c = re.search(r'Drop Chance:\s*([\d.]+)\s*%', xml)
        chance = float(c.group(1)) if c else None
        # WHAT: "sellprice":121 = 1 silver 21 copper; absent when no vendor buys the item.
        # WHY:  Issue #29 needs it for drops nobody buys at auction. Auctionator saves only the vendor prices the player
        #       has come across (474 items), and this comes with the drop chance at no extra request.
        v = re.search(r'"sellprice":(\d+)', xml)
        vendor = int(v.group(1)) if v else None
        # WHAT: "sourcemore":[{"n":"Rockjaw Raider","t":1,"ti":1718,"z":1}, ...]; t 1 = NPC. First NPC entry wins.
        m = re.search(r'"sourcemore":(\[.*?\])', xml)
        if m:
            try:
                for s in json.loads(m.group(1)):
                    if isinstance(s, dict) and s.get("t") == 1 and s.get("ti"):
                        return {"npc": int(s["ti"]), "mob": str(s.get("n") or ""), "chance": chance, "vendor": vendor}
            except ValueError:
                pass
        return {"npc": None, "mob": None, "chance": None, "vendor": vendor}

    def is_complete(self, key):
        """WHAT: Fresh, and read since vendor prices were. WHY: Older answers lack one. Only the slow background lookup
              asks for those again; a zone's hunting list doesn't need it and shouldn't wait for it."""
        return self.is_fresh(key) and "vendor" in self.cache[str(key)]

    @staticmethod
    def fresh(hit, now):
        """WHAT: Whether a cached entry can be served without asking Wowhead again.
        WHY:  "No single mob" is re-asked after a week (as ItemDisplays); a mob is re-asked after ITEM_SOURCE_TTL so
              its drop chance stays current, and at once when it was cached before drop chances were read."""
        if not hit:
            return False
        age = now - hit.get("at", 0)
        if not hit.get("npc"):
            return age < ITEM_DISPLAY_TTL_MISS
        return "chance" in hit and age < ITEM_SOURCE_TTL

    @staticmethod
    def public(hit):
        """WHAT: A saved entry as the page gets it. WHY: "at" is only for this file; older entries lack "chance", and
              one without "vendor" stays without, so the page can tell "not asked yet" from "no vendor price"."""
        out = {"npc": hit.get("npc"), "mob": hit.get("mob"), "chance": hit.get("chance")}
        return dict(out, vendor=hit["vendor"]) if "vendor" in hit else out


ITEM_SOURCES = ItemSources()


NPC_MAP_PATH = os.path.join(DATA_DIR, "npc-map-forever.json")


class NpcMaps(WowheadLookup):
    """WHAT: NPC number -> {"name", "info" (e.g. "Level 3 - 4 Humanoid (Normal)"), "zone" (Wowhead zone number),
          "floor", "coords" ([[x, y], ...] in % of the zone map)} from Wowhead's Forever NPC tooltip feed
          (nether.wowhead.com/forever/tooltip/npc/<id>, its "map" part), cached in data/npc-map-forever.json.
          {"zone": None} when Wowhead has no spawn map for it.
    WHY:  The hunting panel draws where a mob spawns. The feed is the small one Wowhead's own tooltips use (it
          answers plain requests, unlike Wowhead's pages). Only the NPC number is sent."""

    def __init__(self):
        super().__init__(NPC_MAP_PATH)

    @staticmethod
    def _lookup(npc_id):
        """WHAT: The entry for one NPC (zone None when it has no map or Wowhead doesn't know it), None if it can't be asked."""
        return WOWHEAD.ask(f"https://nether.wowhead.com/forever/tooltip/npc/{npc_id}", NpcMaps.parse, {"zone": None})

    @staticmethod
    def parse(text):
        """WHAT: The entry from one tooltip answer; ValueError when it isn't one."""
        data = json.loads(text)
        if not isinstance(data, dict):
            raise ValueError("not a tooltip")
        info = re.sub(r"<[^>]+>", "\n", str(data.get("tooltip") or ""))
        lines = [s.strip() for s in info.split("\n") if s.strip()]
        # WHAT: The line under the name that starts with "Level"; without one, the last line ("Giant (Elite)").
        # WHY:  A mob with a title has it in between ("Den'dralass", "The Great Mother", "Level 12 - 13 Beast (Rare)").
        level = next((s for s in lines[1:] if re.match(r"Level \d", s)), lines[-1] if len(lines) > 1 else "")
        out = {"name": str(data.get("name") or ""), "info": level, "zone": None, "titled": True}
        m = data.get("map")
        if isinstance(m, dict) and m.get("zone") and isinstance(m.get("coords"), dict):
            # WHAT: Floors are keyed "0", "1", ...: take the first with points (most zones have only "0").
            for floor, pts in sorted(m["coords"].items()):
                good = [[float(p[0]), float(p[1])] for p in (pts or []) if isinstance(p, list) and len(p) >= 2]
                if good:
                    out.update(zone=int(m["zone"]), floor=int(floor) if str(floor).isdigit() else 0, coords=good)
                    break
        return out

    @staticmethod
    def fresh(hit, now):
        """WHAT: A mob with a spawn map is kept for good, one without is asked again after a week.
        WHY:  Spawn points don't move. "titled" marks answers read since titles were understood: an older one whose
              level line is something else may hold a title, so it is asked again once."""
        if not hit:
            return False
        if hit.get("info") and not hit["info"].startswith("Level ") and not hit.get("titled"):
            return False
        return bool(hit.get("zone")) or now - hit.get("at", 0) < ITEM_DISPLAY_TTL_MISS

    @staticmethod
    def public(hit):
        """WHAT: A saved entry as the page gets it. WHY: "at" and "titled" are only for this file."""
        return {k: v for k, v in hit.items() if k not in ("at", "titled")}


NPC_MAPS = NpcMaps()


class RareLookups:
    """WHAT: Fetches the Camping page's missing rare details and drop chances in the background. The page sends every
          number it can use, most wanted first ("n808" = NPC, "i2054" = item), every 15 seconds; a thread looks up the
          first one without a fresh saved copy, pauses, and goes on until the page stops asking.
    WHY:  Issue #28: several hundred lookups, slowly, one at a time, and only while the dashboard is open. The page
          sends the order because only it knows the characters; the helper does the asking so that two open tabs
          don't ask twice as fast."""
    PAUSE = 3               # seconds between lookups
    IDLE = 5                # seconds between looks at an empty list
    PAGE_GONE = 3 * 60      # no word from the page for this long: stop. Browsers slow hidden tabs to one call a minute.
    RETRY_ONE = 10 * 60     # a number that failed is left alone this long, then tried again after all the others
    KEY_RE = re.compile(r"[ni][1-9]\d{0,6}")
    MAX_KEYS = 5000

    def __init__(self):
        self.lock = threading.Lock()
        self.wanted = []
        self.heard = 0
        self.failed = {}
        self.running = False

    @staticmethod
    def _store(key):
        """WHAT: (the lookup, the number) behind a key. WHY: Read at each use, so tests can swap the lookups."""
        return (NPC_MAPS if key[0] == "n" else ITEM_SOURCES), int(key[1:])

    def _is_complete(self, key):
        """WHAT: Whether the number behind a key needs no lookup."""
        store, number = self._store(key)
        return store.is_complete(number)

    def want(self, order, since):
        """WHAT: Takes the page's list and answers {at, npcs, items, left, retry}: details saved from `since` on (the
              previous answer's `at`, 0 for all), how many are still to come, and seconds until the next try when paused.
              Starts the thread when it isn't running."""
        at = time.time()
        keys = list(dict.fromkeys(k for k in order[:self.MAX_KEYS] if isinstance(k, str) and self.KEY_RE.fullmatch(k)))
        out = {"at": at, "npcs": {}, "items": {}, "left": 0, "retry": round(WOWHEAD.paused())}
        for key in keys:
            store, number = self._store(key)
            hit = store.cache.get(str(number))
            if hit and hit.get("at", 0) >= since:
                out["npcs" if key[0] == "n" else "items"][str(number)] = store.public(hit)
            out["left"] += not store.is_complete(number)
        with self.lock:
            self.wanted, self.heard = keys, at
            if out["left"] and not self.running:
                self.running = True
                threading.Thread(target=self._run, daemon=True).start()
        return out

    def step(self):
        """WHAT: Does at most one lookup; returns the seconds to wait before the next step, None to stop.
        WHY:  Split from the thread's loop so tests can go through it without waiting."""
        now = time.time()
        with self.lock:
            if now - self.heard > self.PAGE_GONE:
                self.running = False
                return None
            wanted = self.wanted
        # WHAT: During a pause, look again at least every minute. WHY: To notice that the page has been closed.
        if WOWHEAD.paused():
            return min(WOWHEAD.paused(), 60)
        # WHAT: The page's order, but numbers that failed before go last. WHY: One that always fails can't hold up the
        #       rest, and one that only happened to be asked when Wowhead refused is soon tried again.
        due = [k for k in wanted if now - self.failed.get(k, 0) >= self.RETRY_ONE and not self._is_complete(k)]
        key = min(due, key=lambda k: self.failed.get(k, 0), default=None)
        if key is None:
            return self.IDLE
        store, number = self._store(key)
        if store.refresh(number, complete=True):
            self.failed.pop(key, None)
        else:
            self.failed[key] = now
        return self.PAUSE

    def _run(self):
        """WHAT: The thread: one step, then its wait, until a step says to stop."""
        while True:
            try:
                wait = self.step()
            except Exception as e:  # WHY: An unexpected answer must not end the thread with `running` still set.
                print(f"Rare lookup failed: {e!r}")
                wait = 60
            if wait is None:
                return
            time.sleep(wait)


RARE_LOOKUPS = RareLookups()


# WHAT: A "string" as WoW writes it in saved variables, with \n, \r, \", \\ and \000 for the bytes it can't write plainly.
LUA_ESCAPE = re.compile(rb'\\(\d{1,3}|.)', re.S)


def lua_bytes(raw):
    """WHAT: The bytes a saved-variables string stands for. WHY: Packed data (see cbor) is full of escaped bytes."""
    special = {b"n": b"\n", b"r": b"\r", b"t": b"\t"}
    return LUA_ESCAPE.sub(lambda m: bytes([int(m[1]) & 255]) if m[1].isdigit() else special.get(m[1], m[1]), raw)


def cbor(data):
    """WHAT: Decodes CBOR (RFC 8949), the packed form Auctionator saves most of its prices in. Text and byte strings both
          become bytes, map keys str. ValueError when the data is damaged.
    WHY:  Python has no reader for it, and the dashboard installs nothing. Only what the game's own packer can write."""
    at = 0

    def take(n):
        nonlocal at
        if at + n > len(data):
            raise ValueError("packed data is cut off")
        at += n
        return data[at - n:at]

    END = object()  # closes a list or map of unknown length

    def item():
        first = take(1)[0]
        kind, size = first >> 5, first & 31
        if kind == 7:
            if size in (25, 26, 27):
                return struct.unpack({25: ">e", 26: ">f", 27: ">d"}[size], take(1 << (size - 24)))[0]
            return END if size == 31 else {20: False, 21: True}.get(size)
        if 27 < size < 31:
            raise ValueError("packed data is damaged")
        # WHAT: The number itself, or how long the string, list or map is; None = until END.
        n = size if size < 24 else None if size == 31 else int.from_bytes(take(1 << (size - 24)), "big")
        if kind < 2:
            return n if kind == 0 else -1 - n
        if kind == 6:
            return item()  # a tag only says how to read the value after it
        if kind < 4 and n is not None:
            return take(n)
        parts = []
        while n is None or len(parts) < n * (2 if kind == 5 else 1):
            part = item()
            if part is END:
                break
            parts.append(part)
        if kind < 4:
            return b"".join(parts)
        if kind == 4:
            return parts
        return {k.decode("utf-8", "replace") if isinstance(k, bytes) else k: v for k, v in zip(parts[::2], parts[1::2])}

    return item()


def auctionator_files():
    """WHAT: The Auctionator addon's saved Forever files, one per WoW account."""
    return [p for root in wow_roots() for p in
            sorted(glob.glob(os.path.join(root, FLAVORS["forever"], "WTF", "Account", "*", "SavedVariables", "Auctionator.lua")))]


class AuctionatorPrices:
    """WHAT: The last price the player's Auctionator addon saw for an item, and the day it saw it. The files are only read.
          Saved as AUCTIONATOR_PRICE_DATABASE = {"PvE Alliance": {part, part, ..., serialized, version}, ...}; a part is a
          table, or that table packed (see cbor), of item key -> {m: last lowest price, h: {day: price}, ...}.
    WHY:  Issue #30: a backup for drops missing online."""
    NAMES = {"normal": "PvE", "pvp": "PvP", "rp": "RP", "rppvp": "RPPvP"}
    # WHAT: Where an auction house's part of the file starts, and the next part of the file.
    SECTION = re.compile(rb'^(?:\["([^"\n]+ (?:Alliance|Horde))"\]|[A-Z_]+) = ', re.M)
    # WHAT: One item's entry (its key and content), or a packed part, which is a string on a line of its own.
    # WHY:  Matching whole entries reads the 6 MB in a moment; taking the Lua apart piece by piece took 3 to 34 seconds.
    #       Only the game writes this file, always one value to a line.
    ENTRY = re.compile(rb'^\["([^"\n]+)"\] = \{\r?\n((?:\["\w+"\] = (?:\{[^{}]*\}|[^{}\n]*),\r?\n)*)\},'
                       rb'|^"([^"\\]*(?:\\.[^"\\]*)*)",', re.M | re.S)
    PRICE = re.compile(rb'^\["m"\] = ([\d.]+),', re.M)
    HIGHS = re.compile(rb'^\["h"\] = \{([^{}]*)\}', re.M)
    # WHAT: "2899", or a variant: "gr:2899:8" (a suffix such as "of the Bear"), "g:2899:40" (an item level).
    KEY = re.compile(r"(gr?:)?(\d+)(?::.*)?")
    DAY_0 = datetime.date(2020, 1, 1)  # Auctionator counts days from here (its SCAN_DAY_0)

    def __init__(self):
        self.lock = threading.Lock()
        self.files = {}  # path -> (time and size it was read at, {section: {item: (price, day)}})

    @classmethod
    def add(cls, best, key, price, days):
        """WHAT: Adds one entry to `best`: {item: (is a variant, price, day)}. The item's own price wins over its variants';
              of those the lowest counts.
        WHY:  A drop's variant isn't known, and the lowest promises no more than the player would get."""
        m = cls.KEY.fullmatch(key)
        if not m or not isinstance(price, (int, float)) or price <= 0:
            return
        found = (bool(m[1]), price, max((int(d) for d in days if str(d).isdigit()), default=None))
        if m[2] not in best or found[:2] < best[m[2]][:2]:
            best[m[2]] = found

    @classmethod
    def add_packed(cls, best, value):
        """WHAT: Adds every entry of a packed part, {key: {"m": price, "h": {day: price}}}. WHY: An entry, or a list of parts,
              can be packed once more inside it; Auctionator's own reader allows for that too."""
        value = cbor(value) if isinstance(value, bytes) else value
        if isinstance(value, list):
            for part in value:
                cls.add_packed(best, part)
        for key, entry in value.items() if isinstance(value, dict) else ():
            entry = cbor(entry) if isinstance(entry, bytes) else entry
            if isinstance(entry, dict):
                cls.add(best, str(key), entry.get("m"), entry["h"] if isinstance(entry.get("h"), dict) else ())

    @classmethod
    def parse(cls, text):
        """WHAT: {section: {item: (price, day number or None)}} from a file's content."""
        start = text.find(b"\nAUCTIONATOR_PRICE_DATABASE = ")
        marks = list(cls.SECTION.finditer(text, start + 1)) if start >= 0 else []
        out = {}
        for n, mark in enumerate(marks[1:], 1):
            if not mark[1]:
                break  # the next saved variable: the price database is over
            best, end = {}, marks[n + 1].start() if n + 1 < len(marks) else len(text)
            for m in cls.ENTRY.finditer(text, mark.end(), end):
                if m[1] is None:
                    cls.add_packed(best, lua_bytes(m[3]))
                    continue
                price, highs = cls.PRICE.search(m[2]), cls.HIGHS.search(m[2])
                cls.add(best, m[1].decode("utf-8", "replace"), float(price[1]) if price else None,
                        re.findall(r'"(\d+)"', highs[1].decode("ascii", "replace")) if highs else ())
            out[mark[1].decode()] = {item: found[1:] for item, found in best.items()}
        return out

    def _sections(self, path):
        """WHAT: A file's prices, read again only when it changed; none when it's missing, locked or damaged.
        WHY:  It is several MB. Without it the page only lacks the backup prices, so nothing else may fail."""
        try:
            stat = os.stat(path)
        except OSError:
            return {}
        stamp = (stat.st_mtime_ns, stat.st_size)
        if self.files.get(path, (None,))[0] != stamp:
            text, sections = read_cached(path), {}
            if text is None:
                return {}  # locked for a moment: not remembered, so the next request tries again
            try:
                sections = self.parse(text)
            except (ValueError, RecursionError, OverflowError, TypeError) as e:
                print(f"Couldn't read Auctionator's prices: {e!r}")
            self.files[path] = (stamp, sections)
        return self.files[path][1]

    def get(self, realm_type, faction, wanted):
        """WHAT: {item: (price, date it was seen or None)} of the wanted items (numbers as text) for one auction house; the
              newest of several accounts' files."""
        best, section = {}, f"{self.NAMES[realm_type]} {faction.capitalize()}"
        with self.lock:
            for path in auctionator_files():
                items = self._sections(path).get(section, {})
                for item in wanted & items.keys():
                    price, day = items[item]
                    if item not in best or (day or 0) > (best[item][1] or 0):
                        best[item] = (price, day)
        return {item: (price, (self.DAY_0 + datetime.timedelta(days=day)).isoformat() if day and day < 100_000 else None)
                for item, (price, day) in best.items()}


AUCTIONATOR = AuctionatorPrices()


AUCTION_PATH = os.path.join(DATA_DIR, "auction-prices.json")


class AuctionPrices:
    """WHAT: Auction prices of the player's rare drops, from AzerothAuctions' published file of one auction house
          (data.azerothauctions.com/forever/<region>/<type>-<faction>.csv.gz), kept per day in data/auction-prices.json:
          {house: {day: {"asOf": time of the data, "items": {item: [lowest, median, 7-day average, sales a day]}}}},
          prices in copper.
    WHY:  Issue #29 (PRD-004). The site publishes whole files for tools to download, without a key, and asks for a
          visible credit (the page shows it) and no copying of the data for others: only the drops asked for are kept.
          The address names a region, a realm type and a faction; nothing about the player is sent.
          The page gets one price per item, smoothed over the saved days (issue #30, see smooth)."""
    REGIONS = ("us", "eu", "kr", "tw")
    TYPES = ("normal", "pvp", "rp", "rppvp")
    FACTIONS = ("alliance", "horde")
    COLUMNS = ("item_id", "min_buyout", "median", "avg_7d", "sales_per_day", "updated_at")
    KEEP_DAYS = 30
    SMOOTH_DAYS, ENOUGH = 14, 7  # the median of this many days, once an item has a price on this many of them
    RETRY = 3600            # after a failed download
    MAX_BYTES = 60_000_000  # unpacked; the real files are under 3 MB

    def __init__(self):
        # WHAT: One download at a time. WHY: Two open pages would otherwise fetch the same file at once.
        self.lock = threading.Lock()
        self.failed = {}    # house -> (when, why)
        self.houses = load_json(AUCTION_PATH)

    @staticmethod
    def today():
        return datetime.date.fromtimestamp(time.time()).isoformat()

    @staticmethod
    def number(text):
        """WHAT: A cell as a number, None when it's empty."""
        return float(text) if text else None

    @classmethod
    def parse(cls, text, wanted):
        """WHAT: {"asOf", "items"} from a house's file, for the item numbers in `wanted`. ValueError when the columns or
              the values aren't the expected ones.
        WHY:  An item can have several rows (variants). The one that sells most counts: that is what the drop usually is."""
        rows = csv.DictReader(io.StringIO(text))
        if not set(cls.COLUMNS) <= set(rows.fieldnames or []):
            raise ValueError("the file has other columns than expected")
        items, best, as_of = {}, {}, ""
        for row in rows:
            as_of = max(as_of, row["updated_at"] or "")
            if not row["item_id"].isdigit() or int(row["item_id"]) not in wanted:
                continue
            low, median, average, sales = (cls.number(row[c]) for c in ("min_buyout", "median", "avg_7d", "sales_per_day"))
            key = row["item_id"]
            if key not in best or (sales or 0) > best[key]:
                best[key] = sales or 0
                items[key] = [low, median, average, sales]
        if not as_of:
            raise ValueError("the file is empty")
        return {"asOf": as_of, "items": items}

    def _download(self, house, wanted):
        """WHAT: Today's prices for a house, or an error text."""
        url = f"https://data.azerothauctions.com/forever/{house}.csv.gz"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                packed = gzip.GzipFile(fileobj=io.BytesIO(r.read(self.MAX_BYTES)))
                return self.parse(packed.read(self.MAX_BYTES).decode("utf-8"), wanted), None
        except urllib.error.HTTPError as e:
            return None, f"the site answered {e.code}"
        except (ValueError, TypeError, AttributeError, csv.Error, EOFError, zlib.error, gzip.BadGzipFile) as e:
            print(f"Auction prices {house}: {e!r}")
            return None, str(e) if str(e).startswith("the file") else "the file couldn't be read"
        except (OSError, http.client.HTTPException):
            return None, "the site can't be reached"

    def _update(self, house, wanted):
        """WHAT: Downloads a house's file unless today's is saved or a download failed within the hour.
        WHY:  Once a day is what PRD-004 promises the site; a failure keeps the days saved earlier."""
        days = self.houses.get(house, {})
        when, _ = self.failed.get(house, (0, None))
        if self.today() in days or time.time() - when < self.RETRY:
            return
        found, error = self._download(house, wanted)
        if error:
            self.failed[house] = (time.time(), error)
            return
        self.failed.pop(house, None)
        oldest = (datetime.date.fromisoformat(self.today()) - datetime.timedelta(days=self.KEEP_DAYS - 1)).isoformat()
        self.houses[house] = {d: v for d, v in days.items() if d >= oldest}
        self.houses[house][self.today()] = found
        save_cached(AUCTION_PATH, json.dumps(self.houses).encode("utf-8"))

    @classmethod
    def smooth(cls, days, item):
        """WHAT: {"price", "sales", "from", "day"} for an item number (as text) from a house's saved days, None when it has no
              price in the newest 14 days: "median" of the days' middle asking prices when at least 7 have one, before that
              the site's 7-day "average". Sales and "day" are the newest day's that lists the item.
        WHY:  PRD-004 story 22: one day's odd prices shouldn't reshuffle the list. The middle asking price, not the lowest,
              because it is nearer to the 7-day average (0.95 against 0.9 of it, measured 2026-12-30), so the switch moves
              prices less. The 14 days end at the newest saved day, so that the last good prices stay when the site is down."""
        end = max(days, default=None)
        if end is None:
            return None
        start = (datetime.date.fromisoformat(end) - datetime.timedelta(days=cls.SMOOTH_DAYS - 1)).isoformat()
        rows = [(d, days[d]["items"][item]) for d in sorted(days) if d >= start and item in days[d]["items"]]
        if not rows:
            return None
        medians, averages = [r[1] for _, r in rows if r[1] is not None], [r[2] for _, r in rows if r[2] is not None]
        source = "median" if len(medians) >= cls.ENOUGH else "average"
        price = statistics.median(medians) if source == "median" else averages[-1] if averages else None
        return None if price is None else {"price": price, "sales": rows[-1][1][3], "from": source, "day": rows[-1][0]}

    def get(self, region, realm_type, factions, items):
        """WHAT: {faction: {"day", "asOf", "items", "error"}} from each house's saved days, after downloading today's where
              due. Items are as smooth() gives them; one it has no price for gets the player's Auctionator price ("scan",
              no sales). "day" is the newest saved day, None when there is none; "error" says why today's is missing."""
        out = {}
        for faction in factions:
            house = f"{region}/{realm_type}-{faction}"
            with self.lock:
                self._update(house, items)
                days = self.houses.get(house, {})
                day = max(days, default=None)
                found = {str(i): self.smooth(days, str(i)) for i in items}
                error = self.failed.get(house, (0, None))[1]
            scans = AUCTIONATOR.get(realm_type, faction, {i for i, price in found.items() if not price})
            found.update({i: {"price": price, "sales": None, "from": "scan", "day": seen} for i, (price, seen) in scans.items()})
            out[faction] = {"day": day, "asOf": days[day]["asOf"] if day else None, "items": {i: p for i, p in found.items() if p}, "error": error}
        return out


AUCTION_PRICES = AuctionPrices()


def guess_market():
    """WHAT: {"region", "type"} of the player's auction houses as far as the game files tell, each None when they don't.
          Region: the login portal in Forever's Config.wtf. Realm type: the names under which the Auctionator addon saves
          its prices ("PvE Alliance").
    WHY:  Only a suggestion for the page, which asks the player to confirm it. GlobalAltHelper's own saves have no realm."""
    region = realm_type = None
    for root in wow_roots():
        config = read_cached(os.path.join(root, FLAVORS["forever"], "WTF", "Config.wtf")) or b""
        m = re.search(rb'^SET portal "(\w+)"', config, re.M)
        if not region and m and m.group(1).decode().lower() in AuctionPrices.REGIONS:
            region = m.group(1).decode().lower()
    for path in auctionator_files():
        m = re.search(rb'^\["(PvE|PvP|RP|RP[- ]?PvP) (?:Alliance|Horde)"\] = ', read_cached(path) or b"", re.M)
        if not realm_type and m:
            realm_type = {"PvE": "normal", "PvP": "pvp", "RP": "rp"}.get(m.group(1).decode(), "rppvp")
    return {"region": region, "type": realm_type}


# WHAT: This dashboard's version. Keep equal to the addon .toc's "## Version" (tools/build-release.ps1 checks).
# WHY:  The update banner compares it with the latest release; both programs are released together.
DASHBOARD_VERSION = "0.8.0"
# WHAT: GitHub's "latest release" answer for the project (public, no key). Every release is published there and on
#       CurseForge at the same time, so its tag is the current version.
# WHY:  User request: a notice when the addon is out of date. CurseForge's own API needs a private key, which can't
#       ship in a public download. Nothing about the player is sent; the answer is kept for 6 hours (1 hour after a
#       failure) so the page's checks never reach GitHub's limit for anonymous requests (60 an hour).
RELEASE_URL = "https://api.github.com/repos/Grinamdord/global-alt-helper/releases/latest"
RELEASE_TTL_OK, RELEASE_TTL_FAIL = 6 * 3600, 3600
RELEASE_TAG_RE = re.compile(r"v?(\d+\.\d+\.\d+)")


def installed_version(path=os.path.abspath(__file__)):
    """WHAT: The version in serve.py as it is on disk now, or None when it can't be read.
    WHY:  DASHBOARD_VERSION is read once, at the start. After an update under a running dashboard the two differ, and
          the banner must ask for a restart, not for another download (user report, 2026-12-31)."""
    try:
        with open(path, encoding="utf-8") as f:
            m = re.search(r'^DASHBOARD_VERSION = "(\d+\.\d+\.\d+)"', f.read(), re.M)
    except (OSError, ValueError):
        return None
    return m.group(1) if m else None


class LatestRelease:
    """WHAT: {"latest": "0.4.0" | None, "url": release page | None, "dashboard": DASHBOARD_VERSION}, cached in memory,
          plus "installed": the version on disk, read anew for every answer."""

    def __init__(self):
        self.lock = threading.Lock()
        self.answer, self.at = None, 0

    @staticmethod
    def _fetch():
        """WHAT: (version, page url) of the latest release, or (None, None) when GitHub can't be reached or answers oddly."""
        req = urllib.request.Request(RELEASE_URL, headers={"User-Agent": UA["User-Agent"], "Accept": "application/vnd.github+json"})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                data = json.loads(r.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, OSError, ValueError):
            return None, None
        m = RELEASE_TAG_RE.fullmatch(str(data.get("tag_name") or "")) if isinstance(data, dict) else None
        if not m:
            return None, None
        url = data.get("html_url")
        # WHAT: Only a link on GitHub's own site is passed on. WHY: The page shows it as a link.
        return m.group(1), url if isinstance(url, str) and url.startswith("https://github.com/") else None

    def get(self):
        with self.lock:
            ttl = RELEASE_TTL_OK if self.answer and self.answer.get("latest") else RELEASE_TTL_FAIL
            if self.answer is None or time.time() - self.at > ttl:
                latest, url = self._fetch()
                self.answer, self.at = {"latest": latest, "url": url, "dashboard": DASHBOARD_VERSION}, time.time()
            # WHY: Not cached: the files can be updated at any time, long before GitHub is asked again.
            return dict(self.answer, installed=installed_version())


LATEST_RELEASE = LatestRelease()


class Handler(http.server.SimpleHTTPRequestHandler):
    """WHAT: Static files from WEB_DIR plus the /api routes: reading (do_GET), questions with a body and stopping the
          server (do_POST), and saving the dashboard's own files (do_PUT).
    WHY:  SimpleHTTPRequestHandler already confines static paths to `directory`; the API only opens files that
          find_exports() produced or that have a fixed name here, never a path taken from the URL."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def end_headers(self):
        # WHAT: Disable caching. WHY: The export changes after every /reload in game; always serve the fresh copy.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def query(self, name):
        """WHAT: The value of ?name=... in the address, "" without one."""
        return (urllib.parse.parse_qs(self.path.partition("?")[2]).get(name) or [""])[0]

    def query_ids(self):
        """WHAT: ?ids=1,2,3 as a list of numbers, leaving out anything that can't be an item or NPC number."""
        return [int(x) for x in self.query("ids").split(",") if x.isdigit() and 0 < int(x) < 10_000_000]

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/files":
            # WHAT: For each tab, the export files found and their modification times (seconds since epoch).
            # WHY:  The page polls this cheaply to know when to re-download the data.
            result = {}
            for flavor in FLAVORS:
                entries = []
                for p in find_exports(flavor):
                    att = att_file_for(p)
                    # WHAT: Include ATT's file mtime so a change there (new skill levels) also triggers a reload.
                    entries.append({"path": p, "modified": os.path.getmtime(p),
                                    "attModified": os.path.getmtime(att) if att else None})
                result[flavor] = entries
            # WHAT: Keep the game's character list current too. WHY: The page asks this every few seconds, so a list
            #       emptied by an addon update is back soon.
            CHARACTER_LIST.sync()
            return self.send_json(result)
        if path == "/api/character-list":
            # WHAT: Whether the character list reaches the game (see CharacterList.sync).
            return self.send_json(CHARACTER_LIST.sync())
        if path.startswith("/api/file/"):
            # WHAT: Contents of every export for the flavor, as a list (one entry per account).
            flavor = path[len("/api/file/"):]
            if flavor not in FLAVORS:
                return self.send_json({"error": "unknown flavor"}, 404)
            files = []
            for p in find_exports(flavor):
                with open(p, "r", encoding="utf-8", errors="replace") as f:
                    entry = {"path": p, "modified": os.path.getmtime(p), "text": f.read()}
                att = att_file_for(p)
                if att:
                    with open(att, "r", encoding="utf-8", errors="replace") as f:
                        entry["attText"] = f.read()
                files.append(entry)
            return self.send_json(files)
        if path.startswith("/zam/"):
            # WHAT: A Wowhead viewer file (script, metadata, model, texture) through the relay (see zam_get).
            rel = path[len("/zam/"):]
            if not zam_path_ok(rel):
                return self.send_json({"error": "bad path"}, 400)
            body, status = zam_get(rel)
            if body is None:
                return self.send_json({"error": "not found"}, status or 404)
            self.send_response(200)
            self.send_header("Content-Type", zam_type(rel))
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/api/item-display":
            # WHAT: Model numbers for ?ids=1,2,3 (see ItemDisplays).
            return self.send_json(ITEM_DISPLAYS.get(self.query_ids()))
        if path.startswith("/wmap/"):
            # WHAT: A zone map image (see MAP_BASE); name like "1.jpg" or "1-2.jpg" (zone, floor).
            name = path[len("/wmap/"):]
            if not MAP_NAME_RE.fullmatch(name):
                return self.send_json({"error": "bad map name"}, 400)
            body, status = cached_fetch(MAP_BASE + name, os.path.join(ZAM_CACHE_DIR, "maps", name))
            if body is None:
                return self.send_json({"error": "not found"}, status or 404)
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/api/npc-map":
            # WHAT: Spawn points for ?ids=1,2,3 (see NpcMaps).
            return self.send_json(NPC_MAPS.get(self.query_ids()))
        if path == "/api/item-source":
            # WHAT: Main drop mob for ?ids=1,2,3 (see ItemSources).
            return self.send_json(ITEM_SOURCES.get(self.query_ids()))
        if path == "/api/market-guess":
            # WHAT: Region and realm type suggested from the game files (see guess_market).
            return self.send_json(guess_market())
        if path == "/api/latest-release":
            # WHAT: The latest released version and this dashboard's version (see LatestRelease).
            return self.send_json(LATEST_RELEASE.get())
        if path == "/api/character-media":
            # WHAT: Render/portrait image links for ?name=<in-game name> (see BlizzardMedia).
            return self.send_json(MEDIA.media(self.query("name")[:64]))
        if path in STORES:
            # WHAT: A saved dashboard file (talent plans, crafting ticks), or {} before its first save.
            try:
                with open(STORES[path], "r", encoding="utf-8") as f:
                    return self.send_json(json.load(f))
            except FileNotFoundError:
                return self.send_json({})
            except (OSError, ValueError) as e:
                return self.send_json({"error": f"could not read {os.path.basename(STORES[path])}: {e}"}, 500)
        return super().do_GET()

    def do_POST(self):
        """WHAT: POST /api/shutdown stops the server (the dashboard's "Stop" button); /api/rare-lookup takes the Camping
              page's list of numbers to look up and answers what is known so far (see RareLookups); /api/auction-prices
              answers the prices of the items named (see AuctionPrices).
        WHY:  The server runs without a window (pythonw, see Start Dashboard.cmd), so there's no window to close. Same
              guard as the save routes: the X-AttSum header and JSON content type can't be sent by another site without
              a CORS preflight this server never approves, so only the dashboard page itself can stop it, or make it ask
              Wowhead for hundreds of numbers."""
        path = self.path.split("?", 1)[0]
        if path not in ("/api/shutdown", "/api/rare-lookup", "/api/auction-prices"):
            return self.refuse("not found", 404)
        if self.headers.get("X-AttSum") != "1" or not (self.headers.get("Content-Type") or "").startswith("application/json"):
            return self.refuse("forbidden", 403)
        if path == "/api/rare-lookup":
            return self.rare_lookup()
        if path == "/api/auction-prices":
            return self.auction_prices()
        self.send_json({"ok": True})
        print("Stopped from the dashboard page.")
        # WHAT: shutdown() waits for serve_forever to return, so it must run on another thread than this request's.
        threading.Thread(target=self.server.shutdown, daemon=True).start()

    def refuse(self, error, status):
        """WHAT: Answers an error to a request whose body hasn't been read, after reading it.
        WHY:  Windows drops the connection when a body is left unread, and often the answer with it (64 of 400 tries)."""
        self.rfile.read(max(0, min(int(self.headers.get("Content-Length") or 0), PLANS_MAX_BYTES)))
        self.send_json({"error": error}, status)

    def json_body(self):
        """WHAT: The request's JSON object, {} when it isn't one. WHY: The callers then find their fields missing: 400."""
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > PLANS_MAX_BYTES:
            return {}
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except ValueError:
            return {}
        return data if isinstance(data, dict) else {}

    def auction_prices(self):
        """WHAT: Body {"region", "type", "factions", "items": [item numbers]}; answers AuctionPrices.get().
        WHY:  Region, type and faction become part of a web address, so only the known ones are let through."""
        data = self.json_body()
        region, realm_type, factions, items = (data.get(k) for k in ("region", "type", "factions", "items"))
        if region not in AuctionPrices.REGIONS or realm_type not in AuctionPrices.TYPES or not isinstance(factions, list) \
                or not isinstance(items, list) or not items or any(f not in AuctionPrices.FACTIONS for f in factions):
            return self.send_json({"error": "expected region, type, factions and items"}, 400)
        return self.send_json(AUCTION_PRICES.get(region, realm_type, factions, {i for i in items if isinstance(i, int)}))

    def rare_lookup(self):
        """WHAT: Body {"order": ["n808", "i2054", ...], "since": time of the last answer}; answers RareLookups.want()."""
        data = self.json_body()
        order, since = data.get("order"), data.get("since", 0)
        if not isinstance(order, list) or not isinstance(since, (int, float)):
            return self.send_json({"error": "expected order and since"}, 400)
        return self.send_json(RARE_LOOKUPS.want(order, since))

    def do_PUT(self):
        """WHAT: Saves one of the dashboard's files (talent plans, crafting ticks): the only write routes (STORES).
        WHY:  Requires Content-Type application/json and an X-AttSum header: a page on another site can't send those
              to 127.0.0.1 without a CORS preflight, which this server never approves, so only the dashboard itself
              can write. The body must be a JSON object under 1 MB; write_file keeps the old file when saving
              fails, and its error means the page never hears "ok"."""
        path = self.path.split("?", 1)[0]
        if path not in STORES:
            return self.refuse("not found", 404)
        if self.headers.get("X-AttSum") != "1" or not (self.headers.get("Content-Type") or "").startswith("application/json"):
            return self.refuse("forbidden", 403)
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > PLANS_MAX_BYTES:
            return self.send_json({"error": "bad size"}, 400)
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except ValueError:
            return self.send_json({"error": "not JSON"}, 400)
        if not isinstance(data, dict):
            return self.send_json({"error": "expected an object"}, 400)
        write_file(STORES[path], json.dumps(data, indent=1).encode("utf-8"))
        if path in ("/api/forgotten", "/api/storage"):
            CHARACTER_LIST.sync()
        return self.send_json({"ok": True})

    def log_message(self, fmt, *args):
        # WHAT: Silence per-request logging. WHY: The page polls every few seconds; the console would fill up.
        pass


class Server(http.server.ThreadingHTTPServer):
    """WHAT: The dashboard's HTTP server with a deep connection queue and daemon request threads.
    WHY:  The stock queue holds only 5 waiting connections. The Sets page's 3D viewer fires dozens of file requests at
          once, and on Windows the overflow was refused: 9 of 80 parallel downloads failed, and the lost files left
          the helm, chest or whole body undrawn (incident-015). Daemon threads let the window close mid-download."""
    request_queue_size = 256
    daemon_threads = True
    # WHAT: On Windows, claim the port exclusively instead of with the stock SO_REUSEADDR.
    # WHY:  On Windows SO_REUSEADDR lets a SECOND server bind a port that is already in use. Restarting the dashboard
    #       (Start Dashboard.cmd again, e.g. after updating) then ran a second, new server beside the old one, and the
    #       old one kept answering the page: the user saw "update the dashboard" after updating. With exclusive use
    #       the second bind fails, so main() can see the old server and replace it.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def stop_running_server(port):
    """WHAT: Asks a dashboard server already on `port` to stop (the same request as its Stop button). True if it agreed.
    WHY:  Starting the dashboard again should give you the code now on disk, not the old server that is still running."""
    req = urllib.request.Request(f"http://{HOST}:{port}/api/shutdown", data=b"{}", method="POST",
                                 headers={"Content-Type": "application/json", "X-AttSum": "1"})
    try:
        with urllib.request.urlopen(req, timeout=3) as r:
            return r.status == 200
    except OSError:
        return False


def bind_server(port):
    """WHAT: The server on `port`. If another dashboard server holds it, stops that one and takes over (waiting up to
    ~5 s for it to let go). None if the port stays busy (something else is using it)."""
    try:
        return Server((HOST, port), Handler)
    except OSError:
        pass
    if not stop_running_server(port):
        return None
    print("Stopped the dashboard that was already running, to start this one.")
    for _ in range(25):
        time.sleep(0.2)
        try:
            return Server((HOST, port), Handler)
        except OSError:
            continue
    return None


def log_to_file_if_windowless():
    """WHAT: Without a console (started with pythonw), send prints and errors to data/dashboard.log.
    WHY:  pythonw has no stdout/stderr (they're None), so a print would crash the server and an error would vanish.
          The log keeps the last run only (overwritten at each start) so it never grows."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    os.makedirs(DATA_DIR, exist_ok=True)
    log = open(os.path.join(DATA_DIR, "dashboard.log"), "w", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = log


def main():
    log_to_file_if_windowless()
    # WHAT: Optional "--port N" (default 8765).
    # WHY:  Lets a test instance run beside the user's running dashboard without touching it.
    port = PORT
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
    open_browser = "--no-browser" not in sys.argv
    url = f"http://{HOST}:{port}/index.html"
    server = bind_server(port)
    if server is None:
        # WHAT: The port stays busy and isn't a dashboard that would stop: just open the page (unless --no-browser).
        print(f"Port {port} is in use by something else; opening {url}")
        if open_browser:
            webbrowser.open(url)
        return
    # WHAT: Only the normal dashboard writes the game's character list. WHY: See CharacterList.__init__.
    CHARACTER_LIST.on = port == PORT
    CHARACTER_LIST.sync()
    for flavor in FLAVORS:
        found = find_exports(flavor)
        print(f"{flavor}: " + (", ".join(found) if found else "no export found yet"))
    # WHAT: Say plainly what's running and how to stop it (in the console when there is one, else in the log).
    print()
    print(f"Global Alt Helper dashboard is running at {url}")
    print("Stop it with the Stop button on the dashboard's toolbar" + (" or by closing this window." if sys.stdout is sys.__stdout__ else "."))
    # WHAT: Open the browser unless --no-browser was given.
    # WHY:  The flag allows headless testing without popping a window on the user's screen.
    if open_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())
