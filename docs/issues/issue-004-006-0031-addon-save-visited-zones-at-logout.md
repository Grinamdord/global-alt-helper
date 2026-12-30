# Issue #0031: Addon: save visited zones at logout

**Status:** open
**Type:** HITL
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 006
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/31

## Acceptance Criteria
- [ ] At logout, the character's record gets a list of every zone with any explored area, plus the current zone.
- [ ] An empty or failed read never replaces a list saved earlier.
- [ ] The dashboard's file merge keeps the new field, checked through the served page.
- [ ] Suggestions use the saved list when there is one; a character without it keeps the worked-out zones and shows "log in once for more suggestions".
- [ ] Lua tests with a stubbed game API cover the saved list, the empty read and the current zone; JS tests cover the merge and the suggestions.
- [ ] In game: the saved zones match the character's world map after a logout to the character screen, after quitting the game and after a `/reload`.
- [ ] In game: `/gah timings` shows no noticeable extra logout time.

## Working Log
<!-- address-issue appends timestamped entries here -->
