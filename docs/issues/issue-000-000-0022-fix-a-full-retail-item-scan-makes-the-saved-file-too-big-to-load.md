# Issue #0022: Fix: a full Retail item scan makes the saved file too big for the game to load, losing all data

**Status:** open
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/22

## Acceptance Criteria
- [ ] After a full Retail item scan with 26 characters saved, the saved file loads in Lua 5.1 and stays clearly under the limit of 262,144 different values, checked against a real save.
- [ ] The addon never writes a saved file the game can't load: when the data gets close to the limit, it leaves out or trims the item database first and never the characters or their history.
- [ ] The player is told in game when the item database was left out or trimmed, and why.
- [ ] A save that is already near the limit is brought back under it at the next logout, without losing characters or history.
- [ ] A test builds a save above the limit and shows that the written result loads in Lua 5.1.

## Working Log
<!-- address-issue appends timestamped entries here -->
