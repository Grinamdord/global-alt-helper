# Issue #0027: Suggest rares by level and visited zone

**Status:** closed
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/27

## Acceptance Criteria
- [x] Normal rares are suggested only at 2 or more levels below the character, Rare Elites only at 4 or more; both margins are settings, and a level range counts as its highest level.
- [x] Only rares in zones the character has visited are suggested.
- [x] The other faction's home zones, including Forever's new zones, are never suggested, even if visited.
- [x] A rare that already has a character is not suggested to another one.
- [x] Each suggestion says "already in this zone", "same continent" or "other continent", and this doesn't change the order.
- [x] One click assigns a suggestion.
- [x] With few or no suggestions, the page says why: too low (with the level needed), few visited zones, or rare details not known yet.
- [x] A manual pick also warns for an enemy home zone and an unvisited zone.
- [x] The actual suggestions for the maintainer's own characters on both factions are listed and checked against these rules.
- [x] JS tests cover the above, and it is checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Request from the user while testing #26
The user wants the suggestions behind a "Recommend" button on a character's card on the Camping page. Not built in #26.

### 2026-12-30 — Session start
Files explored: web/camping.js, camping-view.js, hunt-view.js; flight paths, zones and rare levels in the real Forever save
Findings:
- "Nighthaven, Moonglade" (f:63) is only on druids' lists, so the known-path rule would say every other class knows it.
- Two level 1 characters saved with ATT 5.5.0a have no missing lists at all, so the rule would say they know every path.
- Forever's new zones aren't one faction's home: Zephras Isle is shared, Riverglades has flight paths for both.
- In the zones they are known to have visited, level 12-16 alts have 3 to 9 easy rares with known levels, and 6 of 15 rares in Elwynn + Dun Morogh have no level yet.
Decisions made:
- A Recommend button on each card opens up to five rares, each with Assign; adding a character opens it too. "All rares" is the search.
- Pressing Recommend looks up the levels of the rares in that character's visited zones, at most 40. The rest is #28.
- Known flight paths: Nighthaven's are ignored (druids only), a character without any path on its lists says nothing, and lists made with a newer ATT than the character's are not compared.
- Enemy home zones: Elwynn, Dun Morogh, Teldrassil, Westfall, Loch Modan, Darkshore / Durotar, Mulgore, Tirisfal, Silverpine, The Barrens. None of Forever's new zones.
- The level limits are boxes on the page, saved as `margins` in data/camping.json (0 to 60).
Self-review: manual code review, no findings left. All 63 test files pass with --real.
Real suggestions: listed for all 24 shown characters, both factions, and checked against the rules. Level 12-16 alts get five each; level 1 alts are told the level they need.
Checked in a browser on port 8799 with a scratch copy.
The user closed the issue (2026-12-30).
Blockers: none
