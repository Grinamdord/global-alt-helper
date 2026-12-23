# Issue #12: Mark accuracy checks that span an ATT update

**Status:** open
**Type:** AFK
**PRD:** [PRD-002](docs/prd/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/12

## Acceptance Criteria
- [ ] A pending check stores its base save's ATT version
- [ ] When the check resolves on a save with a different ATT version, the stored check is marked as spanning an ATT update and still counts in the hit rate
- [ ] The hover card's last-check line adds "ATT updated in between" for a marked check
- [ ] Checks already in the store (no stored version) are treated as not spanning an update
- [ ] Tests in the accuracy test file cover the above

## Parallelization

None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Blocked by
None - can start immediately

## Working Log
<!-- address-issue appends timestamped entries here -->
