# Issue #0028: Look up the remaining rares in the background

**Status:** closed
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/28

## Acceptance Criteria
- [x] With the dashboard open, missing rare details and drop chances are fetched one at a time with a pause between requests, and never twice while the saved copy is fresh.
- [x] Rares likely to suit the Camping characters' levels are fetched first.
- [x] Fetching stops when the site refuses or fails repeatedly, and tries again later instead of straight away.
- [x] The page shows how many rares are still being looked up and updates without a reload.
- [x] A drop chance is used only when the rare is the item's main mob; otherwise the player's own rate is used from 20 counted kills on; otherwise it says "chance unknown".
- [x] A rare Wowhead doesn't know is remembered as unknown and doesn't block the rest.
- [x] Tests with faked downloads cover the order, the pause, failures and the saved copy; no test contacts Wowhead.
- [x] Checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Found while working on #27
Den'dralass (Zephras Isle) has a title, "The Great Mother", where serve.py (`NpcMaps._lookup`, `lines[1]`) expects the level line, so its level stays unknown and it is never recommended. Look for the line that starts with "Level" instead; the wrong text is already in the cached file.

### 2026-12-30 — Session start
Files explored: web/serve.py (ItemSources, NpcMaps, cached_fetch, Handler), web/camping.js, web/camping-view.js, web/hunt-view.js (lookup, mapHtml), web/hunting.js (killStats, rateText), web/app.js (startup, polling), web/store.js, tests/py/test-cached-fetch.py
Measured on the real save: 331 rares (all numbered), 397 drops; 41 rares and 63 drops are cached (26 drops still fresh), so about 660 lookups. For the 40 rares with a known level, the level is 0 to 5 above the drops' required level, usually 3.
Decisions made: plan approved by the user ("go"). CORTEX delegation skipped: this project isn't in its ALLOWED_BASE_DIRS.
- serve.py: ItemSources and NpcMaps share WowheadLookup and one WowheadGate (one request at a time; 403/429 or 3 failures in a row pause it 15 min, doubling to 6 h; clicks on the page wait too). RareLookups is the background thread, 3 s apart, fed by POST /api/rare-lookup; stops 3 min after the page's last call. A failed number is retried after 10 min, after the others.
- The page sends the full order every 15 s (camping.js lookupOrder), only with at least one Camping character shown; the answer holds what was saved since the last one.
- Unknown level guessed as the drops' required level + 3. Drop chance rule in camping.js dropChance.
- Den'dralass: the level line is found under a title; wrongly saved lines are asked again once.
Self-review (by hand, code-review can't be called here): fixed a refused rare waiting an hour, a "Try again" note that stayed after everything was found, and a wrong count before the helper's first answer.
Checks: 64 of 64 test files with --real; browser on test ports 8798 (faked Wowhead: refusal, pause, all 331 finished without a reload, 661 requests, none twice) and 8799 (real Wowhead, scratch data). The user closed the issue (2026-12-30).
Blockers: none
