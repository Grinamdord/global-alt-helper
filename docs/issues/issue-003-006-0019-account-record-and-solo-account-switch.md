# Issue #19: Account record and Solo | Account switch

**Status:** open
**Type:** HITL
**PRD:** [PRD-003](docs/prd/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 006
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/19

## Acceptance Criteria
- [ ] An Account Mode logout writes the account record and leaves the character's record, missing lists and History unchanged; a Solo logout is unchanged from today (Lua tests).
- [ ] The dashboard's merge keeps the account record (tested through the served page).
- [ ] Solo | Account switch in the Filter bar, remembered per tab.
- [ ] Account shows one Account column, the account's missing lists and one History line; expansion and type filters apply.
- [ ] Account with no Account Mode save shows the "log out once in Account Mode" message.
- [ ] ADR written for the account record.
- [ ] In game on Retail: one logout in Account Mode, then one in Solo; the character's solo numbers survive, and the Account column and line appear.

## Working Log
<!-- address-issue appends timestamped entries here -->
