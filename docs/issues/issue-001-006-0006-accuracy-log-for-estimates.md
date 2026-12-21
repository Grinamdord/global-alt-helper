# Issue #0006: PRD-001: Accuracy log for estimates

**Status:** open
**Type:** HITL
**PRD:** [PRD-001](docs/prd/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 006
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/6

## Acceptance Criteria
- [ ] The player chooses where the accuracy report is shown.
- [ ] Each computed estimate is stored through serve.py (data folder) with browser storage as fallback, keeping only the latest per character per base save.
- [ ] When a character's save moves past a stored estimate's base, the difference between estimate and real numbers is recorded per row and overall, with rows the alt gained itself flagged.
- [ ] The report shows the last comparisons and an overall hit rate per character in the chosen place.
- [ ] JS tests cover storing, detecting the next real save, computing the difference and the self-gain flag; `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->
