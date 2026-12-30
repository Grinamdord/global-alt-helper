# Issue #17: Type filters on the Table and hover cards

**Status:** closed
**Type:** AFK
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/17

## Acceptance Criteria
- [x] Unticking a type removes it from every Table cell, overall % and hover card for characters with per-type counts.
- [x] Characters without per-type counts show "—" with the hover-card reason while any type filter is on; with no type filter they show ATT's numbers as before.
- [x] Type and expansion filters combine (e.g. Dragonflight, quests only).
- [x] Estimates add only gains of ticked types.
- [x] The Filter bar's "missing lists only" note from the previous issue is gone.
- [x] JS tests in the filter module (type filter, combined filters, no per-type data, estimates), and a check on the user's real saves through the served page.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: web/filter.js, web/estimate.js, web/thing-types.js, web/model.js (cells, sections, derivedStats), web/app.js (merge, Table, hover card, Filter bar), web/missing-view.js, web/history.js, MissingList.lua TypeCounts (saved format), tests/js/test-filter.js; per-type counts in the real Retail and Forever saves.
Findings: one character per game has counts so far (Retail Grinamdord, 429 rows; Forever Humaan-Huntar, 96 rows); every row and overall adds up to ATT's number. The served page's merge keeps `types` (it copies whole character records). Azerite Essences occurs only outside every row.
Decisions made: plan approved 2026-12-29 (baseline 97e1380, built in worktree .claude/worktrees/issue-017, branch issue-017-type-filters, uncommitted; CORTEX skipped: project not in its allowed folders). User's choice: until #18 the hover card hides its progress lines and trend chart while a type is unticked; the History page keeps counting every type and the Filter bar says so there.
Built: `typedView` in filter.js gives each character a copy of its record with only the ticked types' numbers, so the expansion rules work on it unchanged; `model.filter` now has `byRows` (expansions, Outside, Professions) and `byTypes`; estimate.js keeps each gain's thing key (`gains`, `narrow`); thing-types.js reads the saved counts and offers types from the outside list and the counts; `noTypesCell` in model.js keeps "no counts" apart from "nothing to collect"; race and All characters sums say how many characters they leave out; the missing panel shows the clicked cell's numbers.
Self-review (manual): no open findings. Checks: 56 of 56 test files with --real; on real Retail each type alone adds up to ATT's number in all 442 rows; browser check on port 8817 against an unchanged copy on 8818, both tabs: Table identical without a filter and after Clear, hover cards, panel, combined filter, reload; no page errors.
Known limit: no real character has both saved counts and an estimate yet, so estimates under a type filter are only checked with made-up data.
HITL: handed over on port 8817; the user then ran /close-issue 17 (2026-12-29).
Blockers: none
