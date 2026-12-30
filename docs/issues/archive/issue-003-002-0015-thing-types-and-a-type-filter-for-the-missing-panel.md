# Issue #15: Thing types and a type filter for the missing panel

**Status:** closed
**Type:** AFK
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/15

## Acceptance Criteria
- [x] A pure mapping turns every thing-key prefix found in the user's real Forever and Retail saves into an ATT Thing type name; the names and the place of criteria and plain items are checked against ATT's own settings source.
- [x] The Filter bar lists only types that occur in that tab's data, remembered per tab like the expansion filter.
- [x] Unticking a type hides its things from the missing panel; counts shown in the panel's headings follow the filter.
- [x] While a type filter is on, the Table and History are unchanged and the Filter bar says type filters apply to the missing lists only for now.
- [x] JS tests for the mapping (criteria → Achievements, unknown → Other) and for the panel filtering.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: web/filter.js, web/missing-view.js, web/app.js (filterBarHtml, tabFiltered), MissingList.lua KEY_CODES,
ATT 5.5.12 src/Settings/Pages/General.lua (its checkbox list), the class files' `collectible` settings and
LocalizationDB.lua; key prefixes counted in the real Forever and Retail saves.
Findings: every plain item (`i`, 116 on Retail) is a faction item ATT counts under Reputations; listed spells (`s`) are
Character Unlocks; garrison buildings count under Recipes, artifacts under Appearances, PvP ranks under Titles.
Forever's Lockpicking (`professionID`) has no ATT checkbox -> Other.
Decisions made: plan approved 2026-12-29 (baseline 85c8e5b, built in worktree .claude/worktrees/issue-15, CORTEX skipped:
project not in its allowed folders). User's choices: types found only in the outside-any-row list (Azerite Essences on
Retail, Other on Forever) get no box until #17, since the panel never shows that list; names "Toys" (PRD) and "Warband
Scenes" (ATT's label).
Blockers: none.
Built (uncommitted in .claude/worktrees/issue-15): `web/thing-types.js` (mapping, types per tab, codes remembered per
`missing` table: Retail 54 ms); `filter.js` `offTypes` with `typesActive` kept apart from `isActive`, so the Table and
History never follow a type; second Filter bar row in `app.js`; `missing-view.js` `hideTypes`, "12 of 40 missing shown",
ATT gap check on the unfiltered list. Also fixed: the open panel covered the bar's right end (#14's row too).
Self-review (manual): 1 finding fixed (the open tab's "filtered" mark must ignore forgotten characters).
Checks: 52 of 52 test files; thing-types, missing and filter tests on the real Forever and Retail saves; browser check on
port 8814, both tabs: criteria go with Achievements, heading counts follow, Table and History text identical, note and Clear
filters, remembered after reload, tabs separate.
Known limit: quests and hunter recipes that ATT counts as Character Unlocks are saved as plain quests / recipes, so they
stay under Quests / Recipes.
HITL feedback 2026-12-29: "good but a little crowded" -> the type boxes are now folded behind a "Missing lists: all N types"
button (closed by default, amber while a type is off, open state kept in `attsum.filterTypesOpen`).
Re-check after folding: 52 of 52 test files; browser check passes on both tabs, Retail with the 2026-12-27 save (72 -> 26
without Achievements), because the live Retail save was reset to one character that morning (a separate addon problem).
Closed 2026-12-29: the user ran /close-issue 15 after the folded layout was handed over.
