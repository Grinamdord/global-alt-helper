# Issue #0009: Ship a prebuilt item catalog so new players skip the item scan's server fetch

**Status:** open
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/9

## Acceptance Criteria
- [ ] `build-release.ps1` writes the catalog from a scanned `GlobalAltHelper.lua`. It leaves out `k`, `dead` and the scan's metadata (when it ran, ATT and game versions, totals).
- [ ] On a fresh install, opening the options window, pressing Update or logging out fills `itemDB.items` from the catalog, with `k`/`from`/`hunt` worked out in game, and asks the server for nothing.
- [ ] Update requests only the wearable items ATT lists that aren't in the catalog.
- [ ] An item already saved isn't overwritten by the catalog, and a saved `k` is never lowered (ADR-002).
- [ ] The dashboard's Sets, hunting and crafting pages work unchanged on a database filled from the catalog.

## Working Log
<!-- address-issue appends timestamped entries here -->
