# Issue #0031: Addon: save visited zones at logout

**Status:** closed
**Type:** HITL
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 006
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/31

## Acceptance Criteria
- [x] At logout, the character's record gets a list of every zone with any explored area, plus the current zone.
- [x] An empty or failed read never replaces a list saved earlier.
- [x] The dashboard's file merge keeps the new field, checked through the served page.
- [x] Suggestions use the saved list when there is one; a character without it keeps the worked-out zones and shows "log in once for more suggestions".
- [x] Lua tests with a stubbed game API cover the saved list, the empty read and the current zone; JS tests cover the merge and the suggestions.
- [x] In game: the saved zones match the character's world map after a logout to the character screen, after quitting the game and after a `/reload`.
- [x] In game: `/gah timings` shows no noticeable extra logout time.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Session start
Files explored: addon `GlobalAltHelper.lua` (WriteCharacter, RefreshCharacterBasics, ScanOnLogout, `/gah timings`), `AltMap.lua`; `web/camping.js` (visitedZones, suggest), `web/camping-view.js`, `web/merge.js`; tests `test-altmap.lua`, `test-timings.lua`, `test-camping.js`. Other Forever addons (Leatrix Maps, LoreForever, social_diary) read explored areas with `C_MapExplorationInfo.GetExploredMapTextures(mapID)` during play; none was found reading it at logout.
Decisions made: zones are read during play (new `Visited.lua`: every map a few seconds after login, then only the current map on a discovery or zone change) and written at logout by `GlobalAltHelper.lua`. The list only grows; without an earlier list, one is started only after a complete read that found something. A saved list replaces the flight-path guess in `camping.js`. Account Mode, failed-scan and ignored-character logouts refresh it too. A character remade under the same name keeps its old zones until Forget.
Self-review: no findings (manual, not the code-review skill). 67 of 67 test files pass with real data; served page checked in a browser with a list injected into one character. Untested in game.
Blockers: none.

### 2026-12-31 — In-game check, first round
Failed: Skyborne-Drued's list held Elwynn Forest, Alterac Mountains and Moonglade, never visited (incident-044). In-game dumps on three characters (both factions) showed the same three pieces as explored for everyone: Stormwind City, Dalaran and Moonglade. `Visited.lua` now skips those, and collects on Forever only (the page isn't on Retail). The three characters' saved lists need cleaning before the retest, as a list only grows.

### 2026-12-31 — In-game check, second round
Passed on Forever, confirmed by the user: Skyborne-Drued has only Zephras Isle (after a `/reload` and a logout); Humaan-Rowgue has Dun Morogh and Elwynn Forest (after a logout and after quitting). Writing the list is part of the 15 to 39 ms of the logout save outside ATT's update and the missing lists. Retail: not confirmed. The user reported no errors and no line, but no Retail save or log was written that day, so the new code probably didn't run there (not an acceptance criterion; the Lua test covers "not Forever"). The three wrong lists from round one were removed from the saved file (backup in the main folder's `.claude/backups`).
