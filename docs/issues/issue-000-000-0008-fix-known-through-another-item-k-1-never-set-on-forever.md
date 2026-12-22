# Issue #0008: Fix: "known through another item" (k = 1) never set on Forever

**Status:** open
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/8

## Acceptance Criteria
- [ ] The cause is confirmed in game (e.g. the shared-look list's length printed at logout vs during play).
- [ ] An item whose look is collected only through another item saves k = 1 (Brave's Axe after a logout), covered by a Lua test.
- [ ] Items with their own look collected stay k = 2, and items with no collected look stay k = 0.
- [ ] `node tests/run-all.js` passes.

## Working Log
<!-- address-issue appends timestamped entries here -->
