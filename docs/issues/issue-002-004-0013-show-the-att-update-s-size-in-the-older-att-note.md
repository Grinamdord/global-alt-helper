# Issue #13: Show the ATT update's size in the older-ATT note

**Status:** open
**Type:** AFK
**PRD:** [PRD-002](docs/prd/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/13

## Acceptance Criteria
- [ ] A standalone module takes the shown characters' histories and the newest ATT version and returns nothing or `{ from, to, character, delta, percent }`: the change in overall total between a character's last snapshot on an older recorded version and its first on the newest version
- [ ] Only the newest version is reported when the history spans several updates, and when several characters qualify one is chosen predictably (the first by character order)
- [ ] No size is returned without version-tagged snapshots, or when no character has been scanned on both versions
- [ ] The older-ATT note adds "ATT X changed <character>'s total by +N (+P%)" when a size is known, and shows nothing extra when it isn't
- [ ] Tests cover the module, including +27 on 11,807 → 11,834 giving +0.2%

## Parallelization

None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Blocked by
- [#10](https://github.com/Grinamdord/global-alt-helper/issues/10)
- [#11](https://github.com/Grinamdord/global-alt-helper/issues/11)

## Working Log
<!-- address-issue appends timestamped entries here -->
