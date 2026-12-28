# Issue #18: Per-type counts and ATT mode in History saves

**Status:** open
**Type:** HITL
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/18

## Acceptance Criteria
- [ ] A History save holds ATT's mode and the per-type counts; later saves keep only changed rows (Lua tests).
- [ ] The dashboard's merge keeps the new fields (tested through the served page).
- [ ] History lines use the filtered numbers; under a type filter, points without per-type counts are left out and each line starts at its first point that has them.
- [ ] With no filter, History is unchanged.
- [ ] In game: two logouts on one character; the second save holds only the changed rows and the mode; the saved file's growth per save is reported.

## Working Log
<!-- address-issue appends timestamped entries here -->
