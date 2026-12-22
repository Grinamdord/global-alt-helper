# Issue #0007: Warn when the dashboard's build spec differs from GearQuest's spec

**Status:** open
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/7

## Acceptance Criteria
- [ ] Each draft build in `web/talents/forever-builds.js` has a `spec` field holding GearQuest's spec id (e.g. `warrior-prot` -> `protection`)
- [ ] The Talents character card warns when the active slot's build spec differs from the spec GearQuest saved for the character (`rec.spec`), naming both specs and saying to change it in GearQuest's options in game
- [ ] The character's panel in the Crafting view shows the same warning
- [ ] No warning when there's no build, the build has no `spec` (custom builds), or GearQuest hasn't checked the character yet
- [ ] Tests cover the match, mismatch and missing-data cases

## Working Log
<!-- address-issue appends timestamped entries here -->
