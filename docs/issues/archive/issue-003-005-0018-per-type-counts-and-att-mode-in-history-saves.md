# Issue #18: Per-type counts, ATT mode and expansion filters in History saves

**Status:** closed
**Type:** HITL
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/18

## Acceptance Criteria
- [x] A History save holds ATT's mode, the list of ATT expansion filters that were on, and the per-type counts; later saves keep only changed rows (Lua tests). The settings are only read, never changed.
- [x] History draws a separate line per character for each different mode or expansion-filter set, named by it; saves from before this version (no settings recorded) stay on one line of their own.
- [x] The dashboard's merge keeps the new fields (tested through the served page).
- [x] History lines use the filtered numbers; under a type filter, points without per-type counts are left out and each line starts at its first point that has them.
- [x] With no filter, History is unchanged.
- [x] In game: two logouts on one character, the second with a different ATT expansion setting; each save holds its mode and expansion filters, the second only changed rows, History shows two lines; the saved file's growth per save is reported.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: GlobalAltHelper.lua (RecordHistory, WriteCharacter), MissingList.lua (TypeCounts), web/history.js, filter.js,
thing-types.js, model.js (historyOf, trendOf), deleted-saves.js, att-update.js, app.js (merge, hover card, Filter bar); ATT's
Filter.lua, Settings.lua and Expansion Filters page; both real saved files (read-only).
Findings:
- ATT's expansion filters only work on Retail (Forever has the settings, but they do nothing), and ATT ignores TLT when deciding
  whether any filter is on.
- Rows that vanish under an expansion filter (Retail: about 425 rows become 250) are not recorded in History saves today.
- Full per-type counts are about 27 KB per Retail character and 4 KB per Forever character.
Decisions made: plan approved 2026-12-29. The hover card's progress keeps counting across the break: older saves without recorded
settings still count, two saves with known different settings are never mixed (user). CORTEX skipped (3-attempt failure streak).
Blockers: none
Built (2026-12-29, uncommitted, in the worktree ../GlobalAltHelper-issue18, branch issue-18-history-settings):
- Addon: each History save gets `m` (ATT's mode), `x` (expansion filters, "all" when ATT filters nothing) and `k` (counts per type:
  all of them first, then changed rows); rows that vanish are saved as 0/0.
- Dashboard: one line per ATT setting (history.js linesOf, model.js settingsOf); History, trend and hover card follow the type
  filter; deleted saves pass their counts on; the ATT update size only compares saves with the same settings.
Self-review (manual): found and fixed Delete storing the line's key instead of the character's, and the range's left edge using the
setting at the edge instead of just before it. All 56 tests pass, and the real-data passes on the Forever save.
Served page (real saves): Table and History identical to the old version without a filter, on both tabs; new fields survive the merge
(copy of the real saves with new-format saves added).
In game (Retail, Grinamdord, user, 2026-12-29): three logouts with all expansions, Midnight only and Wrath only. Each save holds the mode
and filters; counts add up to ATT's overall in each; the 429 rows rebuilt from the saves equal the record. Growth per save about 26 KB
(first, every row), 7 KB and 3 KB (changed rows only). Counting took 33 ms at the last, filtered logout. PRD-003 calls the old saves of
about 14,700 things "current expansion only"; they match Wrath only (incident 042).
Fourth logout, all expansions again: 93,568 / 174,993, on the same line as the first; about 32 KB (every row back). The whole file grew
83 KB over the four logouts (36,439,906 to 36,523,014 bytes). Logout save 5.6 s, of which counting 0.46 s. All 56 tests pass again.
The user answered "done" to the History page checks (port 8800) and the last logout, without details.
At close: merge the worktree branch (its changes are uncommitted), point Retail's AddOns link back to the main folder with WoW closed,
stop the server on 8800, remove the worktree, ask before deleting Desktop/GlobalAltHelper-backup-issue18.
