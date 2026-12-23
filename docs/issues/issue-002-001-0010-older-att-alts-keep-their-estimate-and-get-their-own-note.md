# Issue #10: Older-ATT alts keep their estimate and get their own note

**Status:** open
**Type:** AFK
**PRD:** [PRD-002](docs/prd/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/10

## Acceptance Criteria
- [ ] An alt scanned with an older ATT version is estimated (same gains as on the newest version) and its result carries an older-ATT flag with its scanned version and the newest version; the other block reasons (no-log, before-log, no-lists, no-filters, bulk) still block, including on an older-ATT alt
- [ ] An older-ATT alt is no longer stale and no longer in the "↻ N need a login" chip; an alt unestimable for another reason stays in the chip with that reason, and the chip no longer shows "ATT updated"
- [ ] A note next to the chip reads "N on older ATT", shown only when at least one shown, non-ignored character is on an older ATT; hovering or focusing it lists those characters with their scanned ATT version
- [ ] Older-ATT characters' names carry a dimmer marker than ↻, and their hover card says they were scanned with ATT X and ATT Y is newer
- [ ] Tests cover the estimate and model behaviour above, replacing the existing "older ATT than the newest" test, and the `--real` pass reports the older-ATT count and confirms no alt is stale only because of its ATT version

## Parallelization

None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Blocked by
None - can start immediately

## Working Log
<!-- address-issue appends timestamped entries here -->
