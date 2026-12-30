# Issue #0028: Look up the remaining rares in the background

**Status:** open
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/28

## Acceptance Criteria
- [ ] With the dashboard open, missing rare details and drop chances are fetched one at a time with a pause between requests, and never twice while the saved copy is fresh.
- [ ] Rares likely to suit the Camping characters' levels are fetched first.
- [ ] Fetching stops when the site refuses or fails repeatedly, and tries again later instead of straight away.
- [ ] The page shows how many rares are still being looked up and updates without a reload.
- [ ] A drop chance is used only when the rare is the item's main mob; otherwise the player's own rate is used from 20 counted kills on; otherwise it says "chance unknown".
- [ ] A rare Wowhead doesn't know is remembered as unknown and doesn't block the rest.
- [ ] Tests with faked downloads cover the order, the pause, failures and the saved copy; no test contacts Wowhead.
- [ ] Checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Found while working on #27
Den'dralass (Zephras Isle) has a title, "The Great Mother", where serve.py (`NpcMaps._lookup`, `lines[1]`) expects the level line, so its level stays unknown and it is never recommended. Look for the line that starts with "Level" instead; the wrong text is already in the cached file.
