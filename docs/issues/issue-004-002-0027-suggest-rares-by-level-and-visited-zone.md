# Issue #0027: Suggest rares by level and visited zone

**Status:** open
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/27

## Acceptance Criteria
- [ ] Normal rares are suggested only at 2 or more levels below the character, Rare Elites only at 4 or more; both margins are settings, and a level range counts as its highest level.
- [ ] Only rares in zones the character has visited are suggested.
- [ ] The other faction's home zones, including Forever's new zones, are never suggested, even if visited.
- [ ] A rare that already has a character is not suggested to another one.
- [ ] Each suggestion says "already in this zone", "same continent" or "other continent", and this doesn't change the order.
- [ ] One click assigns a suggestion.
- [ ] With few or no suggestions, the page says why: too low (with the level needed), few visited zones, or rare details not known yet.
- [ ] A manual pick also warns for an enemy home zone and an unvisited zone.
- [ ] The actual suggestions for the maintainer's own characters on both factions are listed and checked against these rules.
- [ ] JS tests cover the above, and it is checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Request from the user while testing #26
The user wants the suggestions behind a "Recommend" button on a character's card on the Camping page. Not built in #26.
