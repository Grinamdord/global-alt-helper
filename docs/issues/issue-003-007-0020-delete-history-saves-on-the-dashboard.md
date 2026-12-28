# Issue #20: Delete History saves on the dashboard

**Status:** open
**Type:** AFK
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 007
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/20

## Acceptance Criteria
- [ ] Clicking a save's dot shows its date and numbers and a Delete this save button.
- [ ] A deleted save disappears from the chart, the trend line and the update-size calculation; the Table is unchanged.
- [ ] The deleted list is stored through the helper (and browser storage when the helper isn't running), survives a reload, and is per tab.
- [ ] The line under the chart lists deleted saves with Undo, and Undo brings the save back everywhere.
- [ ] The game's saved file is never written.
- [ ] JS tests (chart series, trend line, update size skip deleted saves; Undo), plus a check through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->
