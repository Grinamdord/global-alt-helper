# Issue #0005: PRD-001: Side panel hides things collected since the save

**Status:** open
**Type:** AFK
**PRD:** [PRD-001](docs/prd/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/5

## Acceptance Criteria
- [ ] For an estimated row, the side panel leaves out the thing keys the estimate counts as collected, so its item count equals total minus estimated progress for that row.
- [ ] The panel shows a short note with how many things were left out for this reason; rows without an estimate are unchanged.
- [ ] Covered by a JS test; `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->
