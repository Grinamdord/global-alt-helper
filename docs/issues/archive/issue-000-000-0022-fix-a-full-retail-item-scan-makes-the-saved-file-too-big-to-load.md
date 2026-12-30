# Issue #0022: Fix: a full Retail item scan makes the saved file too big for the game to load, losing all data

**Status:** closed
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/22

## Acceptance Criteria
- [x] After a full Retail item scan with 26 characters saved, the saved file loads in Lua 5.1 and stays clearly under the limit of 262,144 different values, checked against a real save.
- [ ] The addon never writes a saved file the game can't load: when the data gets close to the limit, it leaves out or trims the item database first and never the characters or their history.
- [ ] The player is told in game when the item database was left out or trimmed, and why.
- [x] A save that is already near the limit is brought back under it at the next logout, without losing characters or history.
- [x] A test builds a save above the limit and shows that the written result loads in Lua 5.1.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: addon ItemScan.lua, GlobalAltHelper.lua (InitDB, ScanOnLogout, TimedOnEvent), Kills.lua, MissingList.lua; web/app.js (itemDB merge), web/lua-parse.js; tools/build-catalog.js, build-release.ps1; tests/run-all.js, tests/lua/run.js; ADR-002, ADR-003
Measured (copies in .claude/save-backups/2026-12-29): different values as Lua counts them: broken Retail save 414,343; the same data without itemDB 119,632; Forever 71,535. Item numbers and names alone add ~180,000, so a full Retail scan cannot fit as plain tables. The Retail save already holds strings up to 281,220 characters and loads.
Decisions made: Pack the item database into strings of 200 items at logout when the save reaches 180,000 values; unpack at login. Still 235,000 or more after packing: leave out the item database, then the missing lists' names; never characters or history. Chat message at the next login. Smaller saves (Forever) stay plain. User approved the plan and the test dependency wasmoon-lua5.1.
Built (commit 9b2ef81; made in worktree .claude/worktrees/issue-022, branch issue-022-save-size-guard): addon SaveGuard.lua (new file: full game restart), web/item-pack.js, both dashboard load paths, build-catalog.js, /gah timings line, tests/lua51.js, tests/js/test-saveguard.js, architecture.md. No CORTEX delegation: project not under its ALLOWED_BASE_DIRS.
Self-review (manual) and checks: the hand-picked-file path in app.js didn't unpack; fixed. run-all --real 54 of 54. Real broken save: refused before, loads after the guard; 26 characters, history and 110,561 items identical; 414,343 values to 154,284 by the guard's own (high) count. Served Sets and Weapons pages identical for the plain and the packed save.
Untested in game: packing and unpacking on the Retail client, their time, and the chat message.
In-game check (Retail, 2026-12-29 16:25): started from a repaired copy of the 51.7 MB save; the game loaded it, showed 110,561 items and packed it again at logout. The written file (36.3 MB) loads in Lua 5.1: 169,444 values by the guard, 26 characters, no history rows or items lost. Guard 3.8 s of a 7.1 s logout. The addon's unpacking also reads that file (run in Lua 5.1 outside the game).
Not seen in game: the "left out" step and its chat message (criteria 2 and 3), because the real save is too small after packing; covered by tests only. Verify later.
Blockers: none
