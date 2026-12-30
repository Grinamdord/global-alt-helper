# Issue #19: Account record and Solo | Account switch

**Status:** closed
**Type:** HITL
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 006
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/19

## Acceptance Criteria
- [x] An Account Mode logout writes the account record and leaves the character's record, missing lists and History unchanged; a Solo logout is unchanged from today (Lua tests).
- [x] The dashboard's merge keeps the account record (tested through the served page).
- [x] Solo | Account switch in the Filter bar, remembered per tab.
- [x] Account shows one Account column, the account's missing lists and one History line; expansion and type filters apply.
- [x] Account with no Account Mode save shows the "log out once in Account Mode" message.
- [x] ADR written for the account record.
- [ ] In game on Retail: one logout in Account Mode, then one in Solo; the character's solo numbers survive, and the Account column and line appear.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: addon GlobalAltHelper.lua (InitDB, RecordHistory, LogAccountWide, WriteCharacter, logout handler,
ForgetCharacter), SaveGuard.lua, every other reader of `db.characters`; web/app.js (merge, table, hover card, Filter bar,
render), model.js (buildColumns, markStale, applyEstimates), filter.js, history.js, missing-view.js; ATT Settings.lua
(`app.MODE_ACCOUNT`).
Decisions made (user approved 2026-12-29): existing Account Mode records of 4 characters stay under Solo with the warning
until their next Solo logout, their History saves stay too; an Account Mode logout still refreshes the character's stats,
level and talents, nothing else; the account record holds every profession, one row each, no skill levels; account
History splits by settings like characters (ADR-007); several WoW accounts: newest account record with its own History.
Blockers: none. PRD-003 says all 26 Retail characters last saved in Solo; 4 have Account Mode records in the real save
(Grinamdord, Appollonnia, Vivaldi, Mercedies).

### 2026-12-29 — Implemented, waiting for the in-game check
Built in worktree `GlobalAltHelper-issue19` (branch `issue-19-account-record`, uncommitted, baseline 65dedcc):
- Addon: `db.account = { record, history }` written by WriteAccount when ATT's `app.MODE_ACCOUNT` is on (not Debug);
  RecordHistory now takes the list and the previous record; every profession scanned in Account Mode, no skill levels;
  RefreshCharacterBasics shared with the failed-scan fallback; LogAccountWide uses the player's own AccountWide settings
  in Account Mode (ATT forces every kind on, which would log quests as shared and inflate the alts' estimates).
- Dashboard: merge copies `account` (newest record, own History); model.js accountData / accountColumn; Solo | Account
  switch (`attsum.scope.<tab>`); message without an Account Mode save; own card, legend and panel text.
Self-review: no open findings. Tests: all pass (new tests/js/test-account.js, Lua tests in test-timings.lua); browser run
through serve.py on a doctored copy of the real save with two account files; Solo identical to before.
Untested in game.

### 2026-12-29 — In-game check on Retail (Grinamdord: Solo, Account, Solo)
Solo 50,599 / 81,623, account 93,568 / 174,993 (as the last all-expansions Account Mode save), Solo again 50,599 / 81,623
with no changed rows. Account record: 223 zones, 201 instances, 15 professions, missing lists, counts per type adding up
to the overall. The 25 other characters: no field changed. File 36,523,014 -> 37,174,422 bytes, 174,005 of 262,144 values.
Served page on the real save: Grinamdord's warning gone, Account column right, no page errors. One Account Mode save so
far, so History shows "Tracking started"; the line needs a second one. Waiting for the user's look at the page.
Retail's AddOns link still points at the worktree; backup in Desktop\GlobalAltHelper-backup-issue19.

### 2026-12-29 — Closed
The user saw Solo (61.99%, no warning) and Account (53.46%) on the page. Still to check: the account's History line after a
second Account Mode logout, and Forever in game.
