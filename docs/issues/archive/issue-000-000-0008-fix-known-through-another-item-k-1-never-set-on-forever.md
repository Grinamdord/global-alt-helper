# Issue #0008: Fix: "known through another item" (k = 1) never set on Forever

**Status:** closed
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/8

## Acceptance Criteria
- [x] The cause is confirmed in game (e.g. the shared-look list's length printed at logout vs during play). — Not the issue's guess: at logout the game returned 9,358 shared-look lists, 0 empty, 0 with another source it counts as collected. Its collected check never recognises another item's source on Forever, so k = 1 was unreachable at any time.
- [x] An item whose look is collected only through another item saves k = 1 (Brave's Axe after a logout), covered by a Lua test.
- [x] Items with their own look collected stay k = 2, and items with no collected look stay k = 0.
- [x] `node tests/run-all.js` passes.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-22 — Session start
Files explored: addon/GlobalAltHelper/ItemScan.lua (Collected, CollectedByATT, RefreshCollected, Record, PLAYER_LOGOUT), tests/lua/test-itemscan.lua, web/sets.js, web/craft-looks.js, web/hunting.js, web/weapons.js; real saved file (read-only): Brave's Axe 5777 ap 65038 src 158251 k=0, Worn Battleaxe 12282 same ap src 160475 k=2, ATT Sources[160475]=1; 0 of 10,841 items ever k=1; 167 looks have a k=2 item beside a k=0 one. Items scanned during play are k=0 too, so "empty list at logout" alone doesn't explain it. sets/craft-looks/hunting already derive k=1 from ap; weapons.js and the addon's own counts don't.
Decisions made: (1) Derive k=1 from the saved item DB at each logout refresh (an item sharing `ap` with a k=2 item), keeping the game's GetAllAppearanceSources check as the first pass. (2) Confirm the cause with `/gah lookcheck <itemID>` (play-time API answers) plus a logout count of empty shared-look lists shown in `/gah timings`. (3) k=1 never drops back to 0; dashboard workarounds (sets/craft-looks/hunting) stay. CORTEX delegation skipped: project not under ALLOWED_BASE_DIRS.
Built: ItemScan.lua — listStats counters in Collected (asked/empty/hits), ShareKnownLooks(items) at the end of RefreshCollected and on scan finish, k only ever raised (vs -1 so a nil k still gets its first answer), RefreshCollected returns (changed, stats), logout saves db.perf.sharedLooks, ns.LookCheck. GlobalAltHelper.lua — `/gah lookcheck <itemID>`, help line, /gah timings shared-look line. README + curseforge command lists. Tests: test-itemscan.lua (+Brave's Axe fixture, no-downgrade, nil-k, counts, lookcheck; 69 pass), test-timings.lua (+2). run-all 43/43.
Blockers: Concurrent session working on #6 in the same tree (app.js, estimate.js, index.html, serve.py, accuracy.js); no overlap with #8's files. HEAD stayed 8f409ff.
Self-review (manual; code-review/verify not model-invocable): fixed — listStats comment had split Collected's doc comment from the function; only-raise used `or 0`, which would leave a look's nil k unset (now -1, tested). Stale IDE "undefined global listStats" warning: declaration is above all uses.
Drive: addon runs only in WoW; simulated the rule on the real saved file (read-only): 294 items become k=1 incl. Brave's Axe; looks collected 576 → 870. In-game confirmation is the HITL step.
HITL (user, 2026-12-22): verified — Brave's Axe saved k = 1 after logout. Saved file (read-only) after the user's logouts: perf.sharedLooks = asked 9358, empty 0, hits 0, shared 0 (the 294 were marked by an earlier logout in the same check); k distribution 0: 9063, 1: 294, 2: 577, nil: 907. Cause: lists are full at logout but PlayerHasTransmogItemModifiedAppearance never reports another item's source as collected on Forever — the issue's "empty list at logout" guess was wrong.
