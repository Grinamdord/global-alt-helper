# Issue #0003: PRD-001: Outside-any-row missing list feeds the overall estimate

**Status:** open
**Type:** HITL
**PRD:** [PRD-001](docs/prd/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/3

## Acceptance Criteria
- [ ] The logout scan saves an "outside any row" missing list per character, built in the same ATT update pass and with the same rules as the zone/instance/profession lists, covered by a Lua test on an ATT stub tree with a World Drops category and a header carrying a mapID field.
- [ ] On the stub tree, the zone/instance/profession lists plus the new list together account for the overall total's missing count (allowing for things listed in more than one place).
- [ ] The estimate module adds a logged collection found on the new list to the overall progress only, covered by JS tests.
- [ ] The new list's size in the saved file and the extra logout time are measured in game on the real data and reported; the player decides whether to trim the list to account-wide kinds, and that decision is applied.
- [ ] `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->
