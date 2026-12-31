# Architecture

## System Overview

GlobalAltHelper has two halves that only meet through files. The WoW addon runs inside the game next to AllTheThings
(ATT). At every logout it reads ATT's numbers for the logged-in character, without changing them, and writes them to
the game's SavedVariables file together with other data: missing lists, stats, talents, an item database, an
account-wide collection log and history snapshots. The dashboard is a static web page plus a small Python helper
(`web/serve.py`, standard library only) that finds those files on the PC, serves them to the page and stores the
dashboard's own choices in `data/`. Nothing logs characters in or out or acts in game for the player (Blizzard's Terms
of Service), so a character's numbers are as fresh as its last logout. Since PRD-001 the dashboard estimates the rest
itself ([ADR-001](adr/ADR-001-estimate-alts-from-account-wide-log.md)).

---

## Data Flow

<!-- ARCH:data-flow:START -->
```mermaid
flowchart LR
    subgraph Game["WoW client (per flavour: _forever_, _retail_)"]
        ATT["AllTheThings<br/>(Main List, filters, settings)"]
        Addon["GlobalAltHelper addon"]
        ATT -- "read-only TopLevelUpdateGroup pass" --> Addon
    end
    SV[("SavedVariables/<br/>GlobalAltHelper.lua<br/>(one per account and flavour)")]
    Addon -- "written by WoW at logout / reload" --> SV
    subgraph PC["Dashboard (local PC only)"]
        Serve["web/serve.py<br/>127.0.0.1:8765"]
        Page["web/ page<br/>(app.js + modules)"]
        Data[("data/*.json<br/>dashboard's own files")]
        Ref[("data/*-forever.json<br/>reference data")]
    end
    SV -- "GET /api/files, /api/file/&lt;flavor&gt;" --> Serve
    Serve --> Page
    Page -- "PUT /api/plans, crafts, storage,<br/>forgotten, reported, accuracy,<br/>deleted-saves, camping" --> Serve
    Auc[("SavedVariables/<br/>Auctionator.lua<br/>(player's own scans, read-only)")] -- "backup prices" --> Serve
    Serve <--> Data
    Ref -- "GET /api/item-display, npc-map, item-source" --> Serve
    Serve -- "latest release, character renders" --> Ext["GitHub / Battle.net API"]
    Serve -- "rare levels, spawn points,<br/>drop chances, vendor prices" --> WH["Wowhead"]
    Serve -- "auction prices, at most once a day" --> AA["AzerothAuctions"]
    Page -. "Copy for game (mail plan)" .-> Addon
```

- The page checks the saved files for changes every 5 seconds, so a logout or `/reload` shows up on its own.
- Opening `web/index.html` without the helper falls back to a file picker (Edge and Chrome won't open files under
  Program Files), and every dashboard store falls back to browser storage.
- The Camping page's lookups and price downloads run only while the dashboard is open and a character is camping. The page
  asks the helper; it never contacts AzerothAuctions itself (ADR-009).
- The only way back into the game is text the player pastes in (`/gah import`).
<!-- ARCH:data-flow:END -->

---

## Saved Data

<!-- ARCH:saved-data:START -->
`GlobalAltHelper.lua` (SavedVariables, one copy per WoW account and flavour). The README's *Output* section shows the
full shape; the parts the dashboard depends on most:

| Key | Holds | Written |
|-----|-------|---------|
| `characters["Name-Realm"]` | ATT overall, zones, instances, professions (progress/total/percent), stats, talents, class/race/faction IDs, ATT filters, `attVersion`, `lastUpdated` | Each logout of that character |
| `characters[…].missing` | Missing lists: `z[uiMapID]`, `i[instanceID]`, `p[skillLineID]` and `o` (outside any exported row). Each list is `"h,k;h,k"`: `h` indexes `attHeads`, `k` is a thing key such as `q:123`, `v:<sourceID>`, `pet:`, `m:`, `r:`, `toy:`, `t:`, `f:` (older saves: `flightpathID:`) | Each logout |
| `characters[…].types` | Collected / total per kind of thing, as text: `all` (overall), `o` (outside any row), and `z`, `i`, `p` per row, e.g. `z = "mapID:q=5/12,v=3/80;mapID:…"`. Codes are the missing lists' short ones; `?` is a share that isn't a thing of its own ([ADR-005](adr/ADR-005-count-thing-types-from-atts-own-totals.md)) | Each logout |
| `characters[…].visited` | Zones the character has been to: a sorted list of `uiMapID`s (every zone with an explored part on the game's map, except three pieces the game shows to everyone, plus the logout zone); Forever only. Only grows; missing until a login with `Visited.lua` | Read during play; written at each logout |
| `account` | `{ record, history }`: what ATT counted for the whole WoW account. `record` has a character's shape (rows, missing lists, `types`) without the character details ([ADR-008](adr/ADR-008-one-account-record-for-atts-account-mode.md)) | Logout with ATT in Account Mode |
| `heirlooms` | `{ [itemID] = true }`: heirlooms the account owns. The list only grows ([ADR-006](adr/ADR-006-remember-owned-heirlooms-for-the-logout-scan.md)) | During play; logout |
| `attThings`, `attHeads`, `attPending` | Shared names for thing keys, shared headings, names still to fetch | Logout; background name fetch |
| `awLog` | Account-wide collections per session: `{ ts, k, id, f, c, races, r, sk }`, or `{ ts, bulk = n }` when too many to list. Trimmed once every character has saved past an entry | Each logout (every character, ignored ones too) |
| `itemDB.items[itemID]` | Wearable items ATT knows: name, quality, slot, type (`c`/`sc`), levels, set, icon, appearance `ap`, source `src`, collected state `k` (2 own look, 1 through another item, 0 not), ATT source path | `/gah scanitems`; `k` and `src` refreshed at logout |
| `itemDB.packed`, `itemDB.packedCount` | The same items as long strings of 200 each, only when the plain form would make the file too big for the game (format: top of `SaveGuard.lua`). The dashboard reads both forms (`item-pack.js`) | Logout; unpacked at login |
| `history["Name-Realm"]` | One snapshot per save `{ ts, d, p, t, rows, v?, m, x, k }`; first holds every row, later ones only changed rows (a row that disappeared is saved as 0 / 0). `v` is ATT's version, stored only when it differs from the newest earlier snapshot that has one. `m` is ATT's mode, `x` its expansion filters ("all" or the names that are on), `k` the changed counts per type ([ADR-007](adr/ADR-007-record-att-settings-on-every-history-save.md)). Older saves lack `m`, `x` and `k` | Each Solo save; Account Mode saves go to `account.history` |
| `perf` | Load and logout timings, including the missing-list and per-type count times, the outside-list size and the file size check (`guard`) | Logout |
| Other | `ignored`, `inventory`, `kills`, `altMap`, `upgrades`, crafters, mail tasks, `config`, `meta` | By their own modules |

`web/merge.js` merges saved files field by field, so a new field must be added there too or the dashboard drops it.
The dashboard's own files live in `data/` (see Helper and Stored Files).
<!-- ARCH:saved-data:END -->

---

## Addon: Logout and Scans

<!-- ARCH:addon-logout:START -->
WoW writes SavedVariables only at logout, exit, character switch or `/reload`, so the addon does its work at
`PLAYER_LOGOUT` (and **Save now** / `/gah save` reloads the UI to trigger it). `GlobalAltHelper.lua` `ScanOnLogout`:

1. **Account-wide log** (`LogAccountWide`): appends this session's account-wide collections to `awLog`, for every
   character, ignored ones included. In Account Mode ATT marks everything as shared, so the log then follows the
   player's own sharing settings.
2. **Ignored character:** refreshes only gold, location and visited zones; no scan.
3. **ATT pass** (`ScanDatabase`): one read-only `TopLevelUpdateGroup` pass over ATT's Main List gives every zone,
   instance and profession row and the overall number, checked against ATT's own `PrimeData`.
4. **Missing lists** (`MissingList.lua`): in the same pass, `MissingReset` and `MissingCollect` save what ATT still
   counts as missing under each row, following ATT's rules (skip `sourceIgnored` / `skipParentTotal`, read lazy copies'
   sources, stop at containers). Everything under no exported row goes to the outside list `o`, so rows plus `o`
   cover the overall missing count. Before ATT's pass, `MissingReset` also marks owned heirlooms as collected when the
   game denies them, which it does while quitting (ADR-006).
5. **Counts per type** (`TypeCounts` in `MissingList.lua`): one more walk over the Main List, complete branches
   included, splits ATT's own totals by kind of thing for every row, the outside list and the overall number (ADR-005).
6. **Write the result** (`WriteScan`), with a history snapshot that records ATT's mode and expansion filters (only
   read, never changed):
   - Solo (and Debug Mode): `WriteCharacter` replaces the character's record, carrying its visited zones over.
   - Account Mode (`app.MODE_ACCOUNT`): `WriteAccount` replaces the account record, with every profession that has
     something to collect. The character's own numbers, missing lists and history stay as they were; only its stats,
     level, talents and visited zones are refreshed (ADR-008).
7. **Fallback** if the scan can't run: refresh stats, level, talents and visited zones only.

**Visited zones** (`Visited.lua`, Forever only, [ADR-010](adr/ADR-010-save-visited-zones-read-during-play.md)) are read
during play: every map a few seconds after login, then the current map on a discovery or zone change. Logout only writes
the list with the logout zone added. It never loses a zone, and three map pieces the game shows to everyone don't count.

Other modules hook the same event: `ItemScan.lua` refreshes each saved item's `k` and fills missing `src` (then marks
`k = 1` for looks collected through another item, per
[ADR-002](adr/ADR-002-known-through-another-item-from-the-item-database.md)), and `AltMap.lua` saves the position.
When the character save and the item refresh are both done, `SaveGuard.lua` counts the file's different numbers and
strings (Lua 5.1 loads at most 262,144) and, near the limit, packs the item database
([ADR-004](adr/ADR-004-pack-a-big-item-database-into-strings-at-logout.md)). If that isn't enough it leaves out
the item database, then the missing lists' names, never characters or history, and says so at the next login.
Work that can't run at logout happens during play: the item scan (`/gah scanitems`, throttled server requests),
GearQuest upgrades, crafting recipes, inventory, kill counts, the in-game version check. `/gah timings` shows the
addon's share of load and logout time, including the per-type count, heirlooms put back, the file size check and the
visited-zones read.
<!-- ARCH:addon-logout:END -->

---

## Dashboard Modules

<!-- ARCH:dashboard-modules:START -->
Vanilla HTML/JS with no build step. Pure modules (no DOM) hold the logic so Node tests can load them; `*-view.js`
files render HTML strings, and `app.js` wires them up.

| Module | Role |
|--------|------|
| `lua-parse.js` | Parses the SavedVariables file into plain objects |
| `item-pack.js` | Turns a packed item database (`itemDB.packed`) back into `itemDB.items` |
| `model.js` | Builds the Table's columns (characters by faction and race) and rows (zones, instances, professions), totals, staleness, and applies estimates (`applyEstimates`); flags older-ATT characters (`model.olderAtt`) and attaches the ATT update's size (`model.attUpdate`). For the Account view it builds one "Account" column from the newest account record with the same code |
| `filter.js` | The Filter bar's logic: narrows a built model to the ticked expansions, Outside any expansion, Professions and Thing types. With everything ticked the model is left as it was |
| `thing-types.js` | Maps saved codes to ATT's Thing types and reads the saved counts per type |
| `deleted-saves.js` | History saves hidden on the dashboard, with Undo; takes them out before the model is built |
| `estimate.js` | Estimates a stale alt's numbers from the account-wide log and its missing lists (see Estimates) |
| `att-update.js` | Measures the newest ATT update's size from characters' histories (`updateSize`) and words the note (`noteText`) |
| `accuracy.js` | Keeps each estimate as a pending check and compares it with the alt's next real scan |
| `app.js` | Loading and merging saved files, tabs per flavour, Filter bar with the Solo \| Account switch, Table rendering, hover cards, toolbar, polling |
| `missing-view.js` | "What's still missing" side panel; hides things collected since the save for estimated rows, and unticked Thing types |
| `history.js` | History chart (real snapshots only), one line per character for the ATT setting picked (mode and expansion filters; saves without recorded settings are matched by their total in `model.js`, [ADR-011](adr/ADR-011-match-old-history-saves-to-a-setting-by-total.md)), a card per save with **Delete this save**, and the hover card's trend line |
| `talents.js`, `talents-view.js` | Talent plans, next talent, build editor |
| `sets.js`, `sets-view.js`, `weapons.js`, `weapons-view.js`, `viewer3d.js` | Sets and Weapons pages from the item database, with Unique/Completionist counting and a 3D preview |
| `hunting.js`, `hunt-view.js` | Hunting lists per zone (zone drops, rare mobs, drop rates) |
| `camping.js`, `camping-view.js` | Camping page (Forever): the list of rares, who camps where, visited zones, recommendations, gold per kill, warnings, and "parked" / "on the way". Asks the helper for missing rare details and prices |
| `craft-looks.js`, `crafting-view.js` | Crafting page: crafted upgrades and missing looks a crafter can make |
| `storage.js`, `storage-view.js` | Storage roles, rules and the mail plan for the game |
| `forget.js`, `reported.js` | Forgotten characters; items reported to ATT |
<!-- ARCH:dashboard-modules:END -->

---

## Estimates

<!-- ARCH:estimates:START -->
An alt's own state can't change while it's logged out; only account-wide collections made on other characters can
([ADR-001](adr/ADR-001-estimate-alts-from-account-wide-log.md)). `estimate.js` takes one character's saved record, its
account's `awLog`, the item database's shared-look index and the ATT count mode, and returns `estimable`, per-row
gains, the overall gain, `collectedKeys`, `keyLists` and a breakdown by kind.

- **Matching:** each log entry since the alt's save is turned into a thing key. A key found on one of the alt's
  missing lists raises that row and every ancestor row (sub-zone lists don't include their parent's things), plus the
  overall number, by one per list it's on. A key found only on the outside list `o` raises only the overall number.
  Keys on no list do nothing (filtered out for this alt, or already collected). Totals never change.
- **Unique mode:** a logged appearance also counts every other source of the same look on the alt's lists, if it has
  the same type and slot (or is cosmetic), like ATT's own Unique filter. Completionist counts only the exact source.
- **Blocked** (the alt keeps "needs a login", with the reason): no log, save older than the log, no missing lists or
  filters saved, or a bulk log entry since the save.
- **Older ATT** (ADR-001, amended 2026-12-23): an alt scanned with an older ATT version than the newest any shown
  character was scanned with is still estimated; the result carries `olderAtt: { scanned, newest }`. Its gains stay
  right but its totals may be slightly off, so it is listed in a muted "N on older ATT" note next to the "needs a
  login" chip and gets a dim ◦ name marker. An alt with no recorded version isn't flagged.
- **Update size** (`att-update.js`): carrying each history's recorded `v` forward, the first shown character whose
  snapshot just before its first one on the newest version is on a known, different version gives the change in
  overall total. The note then reads e.g. "ATT 5.5.10 changed Humaan Rowgue's total by +27 (+0.4%)". The size is only
  shown, never applied. History saved before versions were recorded can't give a size.
- **Display:** estimated cells are marked, the hover card shows saved → estimated and the breakdown, and History stays
  on real scans.
- **Filter bar:** estimated rows are filtered like scanned ones. Under a type filter, `narrow` keeps only the gains of
  ticked types. The Account view has no estimates.
- **Accuracy check** (`accuracy.js`): each estimate's counted keys are kept per tab and character. When the alt's
  save timestamp moves on, each key is checked against the new real missing lists (still missing = wrong); the last
  10 checks per character show on its hover card. A pending check stores its base save's `attVersion`; a check whose
  next scan is on a different version gets `attUpdated` and the line "ATT updated in between", and still counts in
  the hit rate.
<!-- ARCH:estimates:END -->

---

## Helper and Stored Files

<!-- ARCH:helper-storage:START -->
`web/serve.py` listens on `127.0.0.1:8765` only and serves the `web/` folder plus these routes:

| Route | Does |
|-------|------|
| `GET /api/files`, `GET /api/file/<flavor>` | Finds and serves every `GlobalAltHelper.lua` under the WoW folders (all accounts) |
| `GET /api/item-display`, `/api/npc-map`, `/api/item-source` | Read-only Forever reference data from `data/*-forever.json` |
| `POST /api/rare-lookup` | Takes the rares still missing details, most useful first, and looks them up on Wowhead one at a time, about 3 seconds apart. After refusals or repeated failures it stops for 15 minutes, then longer each time, up to 6 hours |
| `GET /api/market-guess` | Suggests region and realm type from the game files; the player confirms them on the page |
| `POST /api/auction-prices` | One price per rare drop and faction. Downloads AzerothAuctions' file at most once a day per auction house and keeps the drops from rares for 30 days in `data/auction-prices.json` ([ADR-009](adr/ADR-009-take-auction-prices-from-azerothauctions.md)) |
| `GET /api/latest-release` | GitHub's latest release, for the update banner (cached, at most every 6 hours) |
| `GET /api/character-media` | Blizzard character renders through the player's own API client (`data/blizzard-api.json`, cached in `data/media-cache.json`) |
| `GET`/`PUT` `/api/plans`, `/api/crafts`, `/api/storage`, `/api/forgotten`, `/api/reported`, `/api/accuracy`, `/api/deleted-saves`, `/api/camping` | The dashboard's own stores: `talent-plans.json`, `craft-picks.json`, `storage-rules.json`, `forgotten-characters.json`, `reported-items.json`, `estimate-accuracy.json`, `deleted-saves.json`, `camping.json` in `data/` |
| `POST /api/shutdown` | The toolbar's **Stop** button |

Every store has the same pattern: the page keeps a copy in browser storage and PUTs the whole file to the helper, so
the page still works when it's opened without the helper. A drop's price is the median of the last 14 days once 7 of them
are saved, before that the site's 7-day average; a drop missing online takes the last price from the player's own
Auctionator scans, whose file is only read. `data/settings.json` can add WoW folders (`wowRoots`).
The helper ignores command-line flags it doesn't know and starts on its default port, so run it with an explicit
`--port` when testing next to the player's own dashboard.
<!-- ARCH:helper-storage:END -->

---

## Testing

<!-- ARCH:testing:START -->
`node tests/run-all.js` runs every test file; `--real` adds checks against the player's own saved files (path from
`GAH_SAVED` or the default WoW folder).

- **JS** (`tests/js/test-*.js`): load the dashboard's pure modules in Node and check their outputs on small hand-built
  data, e.g. `test-estimate.js`, `test-accuracy.js`, `test-missing.js`, `test-filter.js`, `test-account.js`, `test-camping.js`. `tests/js/real-data.js`
  loads the real file for the `--real` passes.
- **Python** (`tests/py/test-*.py`): check the dashboard server (`web/serve.py`) with faked downloads and a temporary
  cache folder; `run-all.js` needs Python for these.
- **Lua** (`tests/lua/test-*.lua`): run addon files under Fengari (Lua in JS, installed with `npm install` in
  `tests/`) with stubs for the WoW and ATT APIs: `node tests/lua/run.js test-X.lua addon/GlobalAltHelper/X.lua`.
- **Real Lua 5.1** (`tests/lua51.js`, used by `test-saveguard.js`): loads a written saved file the way the game does,
  because Fengari is Lua 5.3 and accepts files that are too big for the game.
- Behaviour that needs the game (what ATT and the client really return) is checked in game, with `/gah` debugging
  commands such as `/gah timings` and `/gah lookcheck`.
- Not yet seen in game (2026-12-29): the Account view's History line from two real saves (tested with made-up data), and
  the history settings and account record on Forever.
- Not yet seen in real use (2026-12-31): the switch to 14-day median prices, which needs prices from 7 different days, and
  the addon with `Visited.lua` on Retail, where it should do nothing.
<!-- ARCH:testing:END -->

---

## Feature Inventory

<!-- ARCH:feature-inventory:START -->
| Feature | Modules | ADRs |
|---------|---------|------|
| Per-character ATT numbers (zones, instances, professions, overall) | `GlobalAltHelper.lua`; `lua-parse.js`, `model.js`, `app.js` | — |
| Missing lists and "What's still missing" panel | `MissingList.lua`; `missing-view.js` | — |
| Needs a login (alts that can't be estimated) | `GlobalAltHelper.lua` (`awLog`); `model.js`, `app.js` | ADR-001 |
| Older-ATT note and ATT update size | `GlobalAltHelper.lua` (history `v`); `estimate.js`, `att-update.js`, `model.js`, `app.js` | ADR-001 |
| Estimates for stale alts | `MissingList.lua` (outside list), `ItemScan.lua` (`src`); `estimate.js`, `model.js`, `app.js`, `missing-view.js` | ADR-001 |
| Estimate accuracy log | `accuracy.js`, `app.js`, `serve.py` | ADR-001 |
| Filter bar (expansions, Outside any expansion, Professions, Thing types) | `filter.js`, `thing-types.js`, `app.js`, `missing-view.js` | ADR-005 |
| Counts per Thing type | `MissingList.lua` (`TypeCounts`); `thing-types.js`, `filter.js` | ADR-005 |
| Account record and Solo \| Account switch | `GlobalAltHelper.lua` (`WriteAccount`); `model.js`, `app.js` | ADR-008 |
| Owned heirlooms kept in quit saves | `GlobalAltHelper.lua` (`heirlooms`), `MissingList.lua` (`MissingReset`) | ADR-006 |
| History chart (with an ATT setting picker) and trend line | `GlobalAltHelper.lua` (`history`); `history.js`, `model.js` | ADR-007, ADR-011 |
| Delete History saves, with Undo | `deleted-saves.js`, `history.js`, `serve.py` | — |
| Item database, Sets and Weapons pages | `ItemScan.lua`; `sets.js`, `sets-view.js`, `weapons.js`, `weapons-view.js`, `viewer3d.js` | ADR-002, ADR-003 |
| Saved file kept small enough for the game | `SaveGuard.lua`; `item-pack.js` | ADR-004 |
| Hunting lists | `Kills.lua`, `ItemScan.lua`; `hunting.js`, `hunt-view.js` | — |
| Camping page: Camping characters and spots | `camping.js`, `camping-view.js`, `hunt-view.js` (spawn map, `/way`), `serve.py` | — |
| Recommended rares by level and visited zone | `Visited.lua`; `camping.js`, `camping-view.js` | ADR-010 |
| Background lookup of rare details | `camping.js` (order), `camping-view.js`, `serve.py` | — |
| Gold per kill from auction and vendor prices | `camping.js`, `camping-view.js`, `serve.py` | ADR-009 |
| Talents planner | `GlobalAltHelper.lua` (talents); `talents.js`, `talents-view.js` | — |
| Crafting and alt upgrades | `Crafting.lua`, `Upgrades.lua`; `craft-looks.js`, `crafting-view.js` | — |
| Storage rules and mail checklist | `Inventory.lua`, `MailTasks.lua`; `storage.js`, `storage-view.js` | — |
| Alts on the world map | `AltMap.lua` | — |
| Update notice (game and dashboard) | `VersionCheck.lua`; `serve.py` | — |
| Character renders | `serve.py`; `talents-view.js` | — |
<!-- ARCH:feature-inventory:END -->

---

## ADR Index

<!-- ARCH:adr-index:START -->
| ADR | Decision |
|-----|----------|
| [ADR-001](adr/ADR-001-estimate-alts-from-account-wide-log.md) | Estimate stale alts from the account-wide log and missing lists, not by logging in or swapping ATT state. Amended 2026-12-23: an ATT update no longer stops an estimate; the alt is marked Older ATT |
| [ADR-002](adr/ADR-002-known-through-another-item-from-the-item-database.md) | Mark "known through another item" (`k = 1`) from the item database, and never lower a saved `k` |
| [ADR-003](adr/ADR-003-ship-a-prebuilt-item-catalog-inside-the-addon.md) | Ship a prebuilt item catalog inside the addon and seed the item database from it in game |
| [ADR-004](adr/ADR-004-pack-a-big-item-database-into-strings-at-logout.md) | Pack a big item database into strings at logout, so the game can still load the saved file |
| [ADR-005](adr/ADR-005-count-thing-types-from-atts-own-totals.md) | Count Thing types from ATT's own totals, saved as text |
| [ADR-006](adr/ADR-006-remember-owned-heirlooms-for-the-logout-scan.md) | Remember owned heirlooms and put them back in ATT's list at logout |
| [ADR-007](adr/ADR-007-record-att-settings-on-every-history-save.md) | Record ATT's settings and the changed type counts on every History save |
| [ADR-008](adr/ADR-008-one-account-record-for-atts-account-mode.md) | Save Account Mode logouts to one account record, apart from the characters |
| [ADR-009](adr/ADR-009-take-auction-prices-from-azerothauctions.md) | Take auction prices from AzerothAuctions' published files, downloaded by the helper at most once a day per auction house |
| [ADR-010](adr/ADR-010-save-visited-zones-read-during-play.md) | Save the visited zones, read from the game's map during play and only written at logout |
| [ADR-011](adr/ADR-011-match-old-history-saves-to-a-setting-by-total.md) | Match History saves without recorded ATT settings to a setting by their total, and show one setting at a time |
<!-- ARCH:adr-index:END -->
