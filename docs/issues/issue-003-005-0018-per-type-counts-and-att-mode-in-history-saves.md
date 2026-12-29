# Issue #18: Per-type counts, ATT mode and expansion filters in History saves

**Status:** open
**Type:** HITL
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/18

## Acceptance Criteria
- [ ] A History save holds ATT's mode, the list of ATT expansion filters that were on, and the per-type counts; later saves keep only changed rows (Lua tests). The settings are only read, never changed.
- [ ] History draws a separate line per character for each different mode or expansion-filter set, named by it; saves from before this version (no settings recorded) stay on one line of their own.
- [ ] The dashboard's merge keeps the new fields (tested through the served page).
- [ ] History lines use the filtered numbers; under a type filter, points without per-type counts are left out and each line starts at its first point that has them.
- [ ] With no filter, History is unchanged.
- [ ] In game: two logouts on one character, the second with a different ATT expansion setting; each save holds its mode and expansion filters, the second only changed rows, History shows two lines; the saved file's growth per save is reported.

## Working Log
<!-- address-issue appends timestamped entries here -->
