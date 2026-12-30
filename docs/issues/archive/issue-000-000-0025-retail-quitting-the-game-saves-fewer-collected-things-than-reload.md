# Issue #0025: Retail: quitting the game saves fewer collected things than /reload

**Status:** closed
**Type:** HITL
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/25

## Acceptance Criteria
- [x] The things that lose their collected state on a quit are identified by type and name, and the cause is shown by a repeated in-game test.
- [x] In game on Retail: a `/reload` save and a quit save made right after it have the same collected number, overall and in every row.
- [x] Logging out to the character screen is checked too.
- [x] In game on Forever: a `/reload` save and a quit save are compared; any difference is fixed or explained.
- [x] If some data can't be read during a quit, the last good numbers are kept instead of lower ones.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: GlobalAltHelper.lua (ScanDatabase, ScanOnLogout, event handler, ShowTimings), MissingList.lua (ResetTree, Walk), ATT 5.5.12 src/Classes/Heirloom.lua, src/DataHandling.lua, src/Cache.lua; saved Retail and Forever files and their .bak
Decisions made: built in worktree .claude/worktrees/issue-025 (branch issue-025-heirlooms, committed as 52a8d20). db.heirlooms = account-wide {[itemID] = true}, only ever added to: read 5 s after entering the world, on HEIRLOOMS_UPDATED, and from ATT's own entries whenever the game says yes. MissingList.lua ResetTree marks a known heirloom as collected on ATT's entry when the game denies it; `/gah timings` shows how many. Self-review: no open findings. All tests pass; the quit tests fail without the put-back. Real Retail save with the field: size check and unpacking fine, both dashboard tabs load. In game (2026-12-29, Grinamdord): /reload save 0 put back; quit, character screen and second quit; all four saves 93,568 / 174,993. No row changed between the four saves; the last two also have the same missing lists. The game denied 268 heirloom entries at the quit and at the logout to the character screen (shown by /gah timings), and at the last quit (saved file); ATT counts 203 of them. Forever (Humaan-Huntar): /reload save 8:17 PM and quit save 8:18 PM both 792 / 10,122, with all 96 rows, all missing lists and the counts per type the same; no heirlooms there. Found from the saves: the lost things are all heirlooms (ATT "Unlocked Heirloom", heirloomUnlockID). The quit save has 0/204 collected: Ironforge 53, Undercity 53, Boralus 5, Dazar'alor 5, Archaeology 1, outside any row 87; the gap to a /reload save is 203, so one is really missing. ATT reads this straight from C_Heirloom.PlayerHasHeirloom and keeps no copy. Confirmed in game: it answers "no" during a quit and a logout, not during a /reload
Blockers: none. The AddOns links point to addon/GlobalAltHelper again (2026-12-29); the fix is merged there
