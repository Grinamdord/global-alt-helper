# Issue #17: Type filters on the Table and hover cards

**Status:** open
**Type:** AFK
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/17

## Acceptance Criteria
- [ ] Unticking a type removes it from every Table cell, overall % and hover card for characters with per-type counts.
- [ ] Characters without per-type counts show "—" with the hover-card reason while any type filter is on; with no type filter they show ATT's numbers as before.
- [ ] Type and expansion filters combine (e.g. Dragonflight, quests only).
- [ ] Estimates add only gains of ticked types.
- [ ] The Filter bar's "missing lists only" note from the previous issue is gone.
- [ ] JS tests in the filter module (type filter, combined filters, no per-type data, estimates), and a check on the user's real saves through the served page.

## Working Log
<!-- address-issue appends timestamped entries here -->
