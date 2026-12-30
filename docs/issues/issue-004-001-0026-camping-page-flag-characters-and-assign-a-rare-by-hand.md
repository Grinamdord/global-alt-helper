# Issue #0026: Camping page: flag characters and assign a rare by hand

**Status:** open
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/26

## Acceptance Criteria
- [ ] The Forever tab has a Camping page; the Retail tab does not.
- [ ] A character can be flagged and unflagged; unflagging frees its spot. Ignored and forgotten characters are not offered.
- [ ] The page lists each Camping character with its level, class, last logout zone and spot.
- [ ] Any rare can be searched for and assigned, including rares whose drops are already collected; a rare known by number in one place and by name in another appears once.
- [ ] A spot shows the rare's drops, its spawn map, a `/way` line with a Copy button, and the kills and drops the addon has counted for it.
- [ ] A spot can be changed or cleared, and a character has at most one spot.
- [ ] Assigning a rare that already has a character, or whose known level is too high for the character, shows a warning and still allows it.
- [ ] The status is "parked" when the last logout zone is the spot's zone (a city or sub-zone counts as its zone), otherwise "on the way".
- [ ] Flags and spots are stored through the helper, and in browser storage when the helper isn't running; they survive a reload, and the file is git-ignored.
- [ ] Without an item scan the page explains that rares appear after one.
- [ ] JS tests cover the above, and it is checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->
