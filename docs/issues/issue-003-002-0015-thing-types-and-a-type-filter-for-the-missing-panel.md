# Issue #15: Thing types and a type filter for the missing panel

**Status:** open
**Type:** AFK
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/15

## Acceptance Criteria
- [ ] A pure mapping turns every thing-key prefix found in the user's real Forever and Retail saves into an ATT Thing type name; the names and the place of criteria and plain items are checked against ATT's own settings source.
- [ ] The Filter bar lists only types that occur in that tab's data, remembered per tab like the expansion filter.
- [ ] Unticking a type hides its things from the missing panel; counts shown in the panel's headings follow the filter.
- [ ] While a type filter is on, the Table and History are unchanged and the Filter bar says type filters apply to the missing lists only for now.
- [ ] JS tests for the mapping (criteria → Achievements, unknown → Other) and for the panel filtering.

## Working Log
<!-- address-issue appends timestamped entries here -->
