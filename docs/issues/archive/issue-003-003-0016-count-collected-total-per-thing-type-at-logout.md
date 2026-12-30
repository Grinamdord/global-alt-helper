# Issue #16: Count collected/total per thing type at logout

**Status:** closed
**Type:** HITL
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/16

## Acceptance Criteria
- [x] Before any change, a Retail logout and `/gah timings` give the baseline logout time.
- [x] Per type, a row's counts add up to the row's ATT total and collected; rows plus the outside list add up to the overall (Lua tests with stub ATT trees: complete branches, sourceIgnored, skipParentTotal, sub-zones, lazy copies, dynamic categories, criteria, unknown fields).
- [x] The character's record holds the per-type counts; the dashboard's merge of the saved file keeps them (tested through the served page).
- [x] `/gah timings` shows the per-type walk's time.
- [x] In game on Retail: logout grows by at most 2 s over the baseline, and the saved per-type totals match ATT's overall and a few rows checked by hand.
- [x] In game on Forever: one logout, the saved file has the per-type counts and nothing else changed.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: MissingList.lua, GlobalAltHelper.lua (ScanDatabase, WriteCharacter, TimedOnEvent, ShowTimings), SaveGuard.lua, web/app.js (loadFromServer), web/filter.js, web/thing-types.js, ATT 5.5.12 src/DataHandling.lua and Dynamic Categories.lua
Decisions made: built in worktree .claude/worktrees/issue-016 (branch issue-016-type-counts, uncommitted). MissingList.lua TypeCounts works from ATT's own totals and never asks what is collected; saved as text in characters[key].types; a zone's counts include its sub-zones; `/gah timings` line; twice-listed instances use the copy that has a total. Self-review: no open findings. All tests pass; served-page merge checked on port 8816 with injected counts. In game (2026-12-29): Retail logout save 7.2 / 8.7 s, average 8.0 s (limit 9.0 s), count itself 0.54-0.58 s, no leftovers; every row and the overall add up to ATT on Grinamdord (174,993 things) and Humaan-Huntar (10,122); missing per kind equals the missing lists exactly; Zul'Gurub, Zul'Aman and Naxxramas now have full lists (143, 44, 103). Forever: only the usual save data changed, plus `types`. Hand check: The Deadmines matches under every heading; all 18 Cataclysm raids and dungeons shown on Retail match; ATT's overall 93,568 / 174,993 equals the /reload saves. Found, not caused by this issue: saves made by quitting Retail have 203 fewer collected than /reload saves (93,365), also with the old version; it shows in Ironforge and Undercity (-53 each), Boralus and Dazar'alor (-5 each), Archaeology (-1) and things outside any row (-86). Cause unknown; needs its own issue
Baseline (old version, Grinamdord, Retail, 2026-12-29): logout save 7.1 / 6.4 / 7.5 s, average 7.0 s, so the limit is 9.0 s; item refresh 0.8-0.9 s and size check 4.1 s come on top.
Blockers: in-game checks with the AddOns links on the worktree; point both links back to addon/GlobalAltHelper in the main folder before the worktree is removed. Found: last Retail logout was 7.1 s save + 0.9 s item refresh + 3.8 s size check (Grinamdord, Account Mode); Zul'Gurub, Zul'Aman and Naxxramas have empty or short missing lists on Retail (list and record likely read different copies)
