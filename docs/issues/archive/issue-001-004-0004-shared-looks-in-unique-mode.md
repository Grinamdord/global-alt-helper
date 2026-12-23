# Issue #0004: PRD-001: Shared looks in Unique mode

**Status:** closed
**Type:** HITL
**PRD:** [PRD-001](docs/prd/archive/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/4

## Acceptance Criteria
- [x] The Forever "k = 1 never set" item is investigated and the finding is reported; the player decides between the game's appearance-source data and ATT's own source data, and the item is updated in `docs/todo.md`.
- [x] The item scan saves each item's sourceID next to its appearance ID, covered by a Lua test; items saved before the change keep working.
- [x] For a Unique-mode character, the estimate counts every other source of a collected item's appearance that is on the alt's lists; for a Completionist-mode character only the exact item counts; covered by JS tests.
- [x] `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-22 — Session start
Files explored: addon/GlobalAltHelper/ItemScan.lua (Collected: GetItemInfo -> appearanceID, sourceID; k=1 via GetAllAppearanceSources + PlayerHasTransmogItemModifiedAppearance; CollectedByATT; Record saves ap, k), docs/todo.md ("k = 1 never set"), ATT src/Classes/Transmog.lua (FilterItemSourceUnique: same GetAllAppearanceSources + ATT AccountSources, then same filter type f / cosmetic, known source's race/class/faction restrictions shared, same category and slot; FilterItemSourceUniqueOnlyMain variant).
Investigation so far (saved files, 2026-12-22): itemDB 10,841 items, 9,934 with ap, k: 571 = 2, 9,363 = 0, 0 = 1. 6,431 appearance IDs, 2,173 shared by 2+ items, 167 with a k=2 and a k=0 item together (e.g. ap 65038 Worn Battleaxe k=2 / Brave's Axe k=0, both 2H). ATTAccountWideData.Sources has 601 collected sources (close to GAH's 571 k=2), so the "has" check mostly agrees with ATT; the likely gap is GetAllAppearanceSources returning too few sources on Forever. Needs an in-game /run to confirm.
Decisions made: In-game test (Brave's Axe 5777 / Worn Battleaxe 12282): GetAllAppearanceSources(65038) = 158251,160475 (complete); has(160475)=true; ATT source 158251 collected=2. So the game's list is complete on Forever; k=1 never set is GAH's own bug (likely the logout refresh). Player chose: game's data; match rule same item class+subclass (or cosmetic) and same slot; k=1 bug filed separately. CORTEX skipped (not under ALLOWED_BASE_DIRS). Built: ItemScan.lua Collected also returns the sourceID; Record saves `src`; RefreshCollected fills `src` for older items (collected or not) at logout. estimate.js sharedLooks(items) (bySrc/byAp from itemDB, items without src left out) and sameLookSources (same ap, same class+subclass or either cosmetic 4/5, same slot with ROBE=CHEST and WEAPON=WEAPONMAINHAND); in Unique mode a logged Transmog entry also tries v:<other sources>; Completionist exact only. model.js builds the index once from data.itemDB.items. docs/todo.md k=1 item updated; k=1 bug filed as #8. Tests: test-itemscan.lua +5, test-estimate.js +9; 41/41 and --real 41/41.
Blockers: none. Self-review: no findings (manual). Real-data check after the player's logout (2026-12-22 07:21): all 9,934 items with a look got src (Brave's Axe 5777 -> 158251, ATT's number); 6,235 of the 6,345 distinct v: keys on all missing lists are item-scan sources. Estimates with and without the shared index are identical today: only 2 of the 21 logged looks share a look with another item that passes the rule (Ceremonial Leather Bracers -> Savannah Bracers, Nomad Bands -> Nomadic Bracers), and neither partner is on any character's lists (ATT already credits them at each save), so no false credit. The partners' k=0 is issue #8. Note: a few Forever looks ATT tracks under its own source numbers (e.g. Thuggish Shield) won't link through the game's src, so they undercount (safe side).
