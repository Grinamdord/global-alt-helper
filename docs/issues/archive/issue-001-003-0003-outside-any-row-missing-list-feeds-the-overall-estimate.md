# Issue #0003: PRD-001: Outside-any-row missing list feeds the overall estimate

**Status:** closed
**Type:** HITL
**PRD:** [PRD-001](docs/prd/archive/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/3

## Acceptance Criteria
- [x] The logout scan saves an "outside any row" missing list per character, built in the same ATT update pass and with the same rules as the zone/instance/profession lists, covered by a Lua test on an ATT stub tree with a World Drops category and a header carrying a mapID field.
- [x] On the stub tree, the zone/instance/profession lists plus the new list together account for the overall total's missing count (allowing for things listed in more than one place).
- [x] The estimate module adds a logged collection found on the new list to the overall progress only, covered by JS tests.
- [x] The new list's size in the saved file and the extra logout time are measured in game on the real data and reported; the player decides whether to trim the list to account-wide kinds, and that decision is applied.
- [x] `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-22 — Session start
Files explored: addon/GlobalAltHelper/MissingList.lua (Walk, MissingCollect, ResetTree, Children), GlobalAltHelper.lua ScanDatabase (reset scope = Zones, Instances, learned professions only; containers list) and ShowTimings/TimedOnEvent (db.perf), web/estimate.js (LIST_KINDS, indexLists, estimateCharacter), tests/lua/test-missinglist.lua (Update stub), ATT src/DataHandling.lua (parent sums skip sourceIgnored and skipParentTotal), src/Classes/Dynamic Categories.lua (lazy copies take totals from __lazySource; children not filled until expanded)
Decisions made: User chose: full outside list now, trimming decided after the in-game measurement; estimate only (no new side panel); numbers in /gah timings. CORTEX delegation skipped (GlobalAltHelper not under ALLOWED_BASE_DIRS).
Built: MissingList.lua — MissingCollect(db, containers, root) walks the Main List root with the same stop set and rules and saves missing.o; Walk also skips skipParentTotal groups; Children falls back to a lazy copy's __lazySource. GlobalAltHelper.lua ScanDatabase — stale-number reset covers the whole root; reset and collection timed, outside list entries/chars saved in db.perf.missing at logout and shown by /gah timings. estimate.js — matches on missing.o add to overall (+ breakdown, collectedKeys) and no row. Tests: Lua stub Main List (World Drops, continent header with mapID, unlearned profession, lazy copy, sourceIgnored, skipParentTotal, stale filtered thing): row lists + o = root total - progress; JS: o raises overall only, once per list. 41/41 and --real 41/41.
Blockers: none.
Self-review: no findings (manual; code-review/verify skills not model-invocable). No security-sensitive boundary.
In-game check (2026-12-22, Humaan-Rawrrior, logout 06:48): row lists 6,426 + outside list 3,794 = 10,220 = overall missing (11,187 - 967), exact. Logout save 1,068 ms (+132 ms item refresh); reset over the whole Main List 38 ms; collecting all lists 768 ms. Outside list 3,794 things, 51.5 KB per character (~0.9 MB for 18 characters). By kind: v 3,257, q 293, r 157, a 26, t 15, pvprankID 14, pet 11, rep 7, c 7, toy 5, m 2. By top category: World Drop 2,143, Crafted Item 806, PvP 297, Expansion 281, Outdoor Zones 171.
Decision: the player keeps the full list (trimming to account-wide kinds would save ~9%, about 5 KB per character).
