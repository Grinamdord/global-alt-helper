# Issue #14: Filter bar with expansions

**Status:** open
**Type:** AFK
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/14

## Acceptance Criteria
- [ ] Each game tab has a Filter bar with one checkbox per expansion present in its rows, plus Outside any expansion and Professions.
- [ ] The choice is remembered per tab across reloads; Retail and Forever keep separate choices.
- [ ] With no expansion filter, every number on the tab is unchanged from today (overall = ATT's own number).
- [ ] With an expansion filter, Table rows of unticked expansions are hidden and each character's overall is the total of shown rows (sub-zones not counted twice) plus Outside any expansion and Professions when ticked; the overall is labelled "Total of shown rows".
- [ ] Hover cards, the missing panel's rows and History's overall lines use the same filtered numbers; History's "Outside any expansion" share comes from each save's overall minus its rows.
- [ ] Estimated characters are filtered the same way.
- [ ] The tab shows clearly when a filter is on, and one click clears all filters.
- [ ] Filter logic lives in a pure module with JS tests (no filter, one expansion, Outside / Professions on and off, sub-zones), and the page is checked on the user's real Forever and Retail saves through the served page on a test port.

## Working Log
<!-- address-issue appends timestamped entries here -->
