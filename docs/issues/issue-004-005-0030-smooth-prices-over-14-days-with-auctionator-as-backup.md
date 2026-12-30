# Issue #0030: Smooth prices over 14 days, with Auctionator as backup

**Status:** open
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/30

## Acceptance Criteria
- [ ] Each day's price, 7-day average and sales estimate are kept for 30 days, then removed.
- [ ] With at least 7 of the last 14 days saved, the price is their median; before that it is the site's 7-day average.
- [ ] An item missing online uses the player's Auctionator price for the character's faction, and the page names the source.
- [ ] An Auctionator price has no sales figure, so it is shown but doesn't pass the sales limit by itself.
- [ ] Auctionator's file is only ever read; a missing or unreadable file changes nothing else on the page.
- [ ] Tests cover odd, even and missing days, the switch to the median, the 30-day limit and each fallback.
- [ ] Checked against the maintainer's real Auctionator file for both factions, and through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->
