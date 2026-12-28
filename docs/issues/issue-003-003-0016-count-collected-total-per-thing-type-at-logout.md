# Issue #16: Count collected/total per thing type at logout

**Status:** open
**Type:** HITL
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/16

## Acceptance Criteria
- [ ] Before any change, a Retail logout and `/gah timings` give the baseline logout time.
- [ ] Per type, a row's counts add up to the row's ATT total and collected; rows plus the outside list add up to the overall (Lua tests with stub ATT trees: complete branches, sourceIgnored, skipParentTotal, sub-zones, lazy copies, dynamic categories, criteria, unknown fields).
- [ ] The character's record holds the per-type counts; the dashboard's merge of the saved file keeps them (tested through the served page).
- [ ] `/gah timings` shows the per-type walk's time.
- [ ] In game on Retail: logout grows by at most 2 s over the baseline, and the saved per-type totals match ATT's overall and a few rows checked by hand.
- [ ] In game on Forever: one logout, the saved file has the per-type counts and nothing else changed.

## Working Log
<!-- address-issue appends timestamped entries here -->
