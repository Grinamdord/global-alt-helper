# Issue #0009: Ship a prebuilt item catalog so new players skip the item scan's server fetch

**Status:** closed
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/9

## Acceptance Criteria
- [x] `build-release.ps1` writes the catalog from a scanned `GlobalAltHelper.lua`. It leaves out `k`, `dead` and the scan's metadata (when it ran, ATT and game versions, totals). *(Amended in the clarifying round: `node tools/build-catalog.js` writes it; build-release.ps1 packs it and fails if it's missing.)*
- [ ] On a fresh install, opening the options window, pressing Update or logging out fills `itemDB.items` from the catalog, with `k`/`from`/`hunt` worked out in game, and asks the server for nothing. *(Amended: Update and logout seed; the window only offers it. Covered by tests; in-game check pending.)*
- [x] Update requests only the wearable items ATT lists that aren't in the catalog.
- [x] An item already saved isn't overwritten by the catalog, and a saved `k` is never lowered (ADR-002).
- [ ] The dashboard's Sets, hunting and crafting pages work unchanged on a database filled from the catalog.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-23 — Session start
Files explored: addon/GlobalAltHelper/ItemScan.lua (Record, Start, RefreshCollected, PLAYER_LOGOUT), GlobalAltHelper.toc, GlobalAltHelper.lua (ADDON_FILES, options window RefreshItemScan), tools/build-release.ps1 (addon allow-list, TOC/ADDON_FILES checks), web/lua-parse.js (Node-usable SavedVariables parser), web/app.js (itemDB merge by collectedAt/scannedAt), web/sets-view.js ("scanned … / not finished" note), tests/lua/test-itemscan.lua, tests/js/real-data.js
Decisions made: (from filing, quick-issue round) catalog ships inside the addon as a Lua data file; from/hunt recomputed in game from ATT; dead list not shipped.
  Clarifying round (user accepted all recommendations):
  - Locale guard: the catalog loads only on a client matching its locale (enUS catalog also on enGB); other languages keep the normal scan.
  - Build: separate `node tools/build-catalog.js` writes a committed ItemCatalog.lua; build-release.ps1 only packs it (New-Zip fails if missing). AC 1 amended accordingly.
  - Seeding runs on Update and at logout, not on window open; the window offers it before the first scan. Dashboard Sets note says "loaded from the built-in catalog". AC 2 amended accordingly.
  - Branch: item-catalog, off item-scan-background-retry (needs Record(id, groups)); issue-file commit cherry-picked onto it.
  - CORTEX delegation skipped: GlobalAltHelper isn't under any CORTEX ALLOWED_BASE_DIRS entry (no live call).
  Built:
  - tools/build-catalog.js (uses web/lua-parse.js): positional entries n,q,e,c,sc,il,rl,set,ic,ap,src; drops k/from/hunt/dead/metadata; picks the _forever_ file with the most items by default. Real output: 10,841 items, 807 KB, 39,040 unique constants (Lua 5.1 limit 262,143); load() 104 ms in fengari.
  - addon/GlobalAltHelper/ItemCatalog.lua (generated): ns.ItemCatalog = { addonVersion, locale, attVersion, gameVersion, count, fields, load() }.
  - ItemScan.lua: UsableCatalog (locale guard), CatalogPending (stamp = version + count), SeedFromCatalog(container) (ATT-listed, unsaved items only; from/hunt from player's ATT; k left for RefreshCollected; clears dead; stamps itemDB.catalog; skips without stamping when ATT lists nothing), ns.ItemCatalogPending; Start seeds first (not on full, which also clears the stamp); PLAYER_LOGOUT seeds before RefreshCollected (pcall).
  - GlobalAltHelper.lua: ADDON_FILES + options-window text (catalog offer before first scan; "from the built-in catalog" origin). TOC + build-release.ps1 lists. web/sets-view.js origin text.
  - Tests: test-itemscan.lua section 11 (14 checks: locale, seeding, no overwrite, only non-catalog requested, once per catalog, rebuilt catalog, ATT not ready, logout seeding, full scan, broken catalog); new tests/js/test-catalog.js (12 checks: dropped fields, order, Lua round trip).
  Self-review (manual; code-review/verify skills not model-invocable): fixed 2 findings — ATT-not-ready logout stamped the catalog for good; a rebuilt catalog with the same version was ignored (now compares count). Security review: n/a (no auth/secret boundary; catalog holds only static item data, no k). Drove it: release build on a scratch copy (zip has ItemCatalog.lua, 340 KB, all checks pass); Sets page note checked in a browser against the user's running serve.py (read-only, non-GET aborted) for both a scanned and a catalog-filled database. Full suite 45/45, --real 45/45.
Blockers: none. Not verifiable here: in-game behaviour (needs the WoW client) — handed to HITL.
