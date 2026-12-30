# Issue #0026: Camping page: flag characters and assign a rare by hand

**Status:** closed
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/26

## Acceptance Criteria
- [x] The Forever tab has a Camping page; the Retail tab does not.
- [x] A character can be flagged and unflagged; unflagging frees its spot. Ignored and forgotten characters are not offered.
- [x] The page lists each Camping character with its level, class, last logout zone and spot.
- [x] Any rare can be searched for and assigned, including rares whose drops are already collected; a rare known by number in one place and by name in another appears once.
- [x] A spot shows the rare's drops, its spawn map, a `/way` line with a Copy button, and the kills and drops the addon has counted for it.
- [x] A spot can be changed or cleared, and a character has at most one spot.
- [x] Assigning a rare that already has a character, or whose known level is too high for the character, shows a warning and still allows it.
- [x] The status is "parked" when the last logout zone is the spot's zone (a city or sub-zone counts as its zone), otherwise "on the way".
- [x] Flags and spots are stored through the helper, and in browser storage when the helper isn't running; they survive a reload, and the file is git-ignored.
- [x] Without an item scan the page explains that rares appear after one.
- [x] JS tests cover the above, and it is checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Session start
Files explored: web/hunting.js, hunt-view.js, store.js, forget.js, merge.js, app.js, index.html, serve.py; the real Forever save
Decisions made:
- Built on branch prd-004-camping-tab in the worktree .claude/worktrees/prd-004. CORTEX skipped: project not under its ALLOWED_BASE_DIRS.
- New: web/camping.js (logic), web/camping-view.js (page), /api/camping -> data/camping.json. hunt-view.js now shares its map, lookup and scan hint; test-huntview.js pinned its output first.
- Last logout zone comes from the saved map number (`currentZone`), because an inn can be saved as the zone's name ("Lion's Pride Inn").
- Cities count as the zone around them through a fixed list. Dungeon rares are left out (PRD out of scope).
- The "too high" warning uses the PRD's margins (2 normal, 4 elite); making them settings is #27. An unknown level gives no warning.
- An ignored or forgotten character's spot counts as free. Drop chances from Wowhead are left to #28.
- Added on the user's request (2026-12-30): cards fold to one line, character → rare with status and a warning mark. Folded by default; Collapse all / Expand all. An unfolded card always shows the drops and map (no button to hide them).
Self-review: manual code review, no findings left. All 63 test files pass with --real (331 rares, 401 drops on the real save).
Checked in a browser on port 8799 with a scratch copy, and opened from disk without the helper.
The user tried the page and closed the issue (2026-12-30).
Blockers: none
