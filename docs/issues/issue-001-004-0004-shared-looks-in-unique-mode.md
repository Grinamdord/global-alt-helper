# Issue #0004: PRD-001: Shared looks in Unique mode

**Status:** open
**Type:** HITL
**PRD:** [PRD-001](docs/prd/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/4

## Acceptance Criteria
- [ ] The Forever "k = 1 never set" item is investigated and the finding is reported; the player decides between the game's appearance-source data and ATT's own source data, and the item is updated in `docs/todo.md`.
- [ ] The item scan saves each item's sourceID next to its appearance ID, covered by a Lua test; items saved before the change keep working.
- [ ] For a Unique-mode character, the estimate counts every other source of a collected item's appearance that is on the alt's lists; for a Completionist-mode character only the exact item counts; covered by JS tests.
- [ ] `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->
