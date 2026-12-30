# Issue #0021: Fix: tell apart different item sets that share a name on the Sets page

**Status:** closed
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/21

## Acceptance Criteria
- [x] No two bonus-set cards have the same name on the Sets page, checked against the real item database.
- [x] An original dungeon or PvP set and its re-issue are labelled "original" and "newer version". Virtuous shows as "Virtuous (original)", "Virtuous (newer version, style 1 of 2)" and "Virtuous (newer version, style 2 of 2)".
- [x] The 30 "Premier" sets are named by rank and material from their pieces, e.g. "Premier Warlord's Felweave" and "Premier Field Marshal's Silk".
- [x] Sets with no such difference (Conviction, Glory, Grovekeeper, Justice, Spiritcaller) are numbered, e.g. "Justice (set 1 of 3)". The same set always gets the same number.
- [x] Sets with a unique name keep it, and collected counts and totals don't change.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: `web/sets.js` (`buildSets` names the sets), `web/sets-view.js`, `web/viewer3d.js` (re-finds a set by a key built from its name), `tests/js/test-sets.js`, `tests/js/real-data.js`; the real Forever item database (10,988 items, 186 bonus-set cards). The Retail save has no item database.
Decisions made: plan approved; work stays on `prd-003-filter-bar-and-account-mode` (not a PRD-003 issue). Built `longerName` and `labelSharedNames` in `web/sets.js`. A shared name gets the first rule that fits: a longer name from the head piece (Premier); "original" / "newer version" for two sets whose item numbers don't overlap; otherwise "set N of M" by the game's set number.
Self-review: manual code review, no findings; no security-sensitive code touched.
Verified: `tests/run-all.js --real` 52 of 52. Old and new output compared on the real database in both counting modes: 653 cards, 87 renamed, nothing but names differs. Served page (port 8799): 186 bonus-set cards, 186 different names; search and 3D preview work.
Found, not part of this issue: `web/serve.py` `cached_fetch` failed once with a PermissionError at `os.replace` while the 3D preview loaded uncached files; no errors on a repeat with files cached. Likely parallel requests for one file (not confirmed).
Blockers: none
