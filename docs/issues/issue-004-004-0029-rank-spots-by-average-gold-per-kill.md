# Issue #0029: Rank spots by average gold per kill

**Status:** open
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/29

## Acceptance Criteria
- [ ] Suggestions and assigned spots show average gold per kill, and suggestions are ordered by it.
- [ ] A drop counts at its auction price only with at least 3 estimated sales a day and an average price of at least 1g; both limits can be changed on the page.
- [ ] Any other drop counts at its vendor price, or 0 when that isn't known; where vendor prices come from is decided here after checking Wowhead's item data and Auctionator's saved ones.
- [ ] A drop with an unknown chance is shown but left out of the average.
- [ ] Alliance characters use Alliance prices and Horde characters use Horde prices.
- [ ] Region and realm type are settings, suggested from the game files where possible and confirmed by the player.
- [ ] Each house's file is downloaded at most once a day, only while the dashboard runs, and by the helper, not the page; the request contains nothing about the player or their characters.
- [ ] Each drop shows its chance, price, sales a day and price source, and the page shows the date of the prices and that they are asking prices.
- [ ] "Data: AzerothAuctions" with a link is shown wherever the prices appear, and the README mentions the download.
- [ ] When the download fails or the file's columns have changed, the last good prices stay in use and the page says so.
- [ ] For an item with several rows, the one with the most sales is used.
- [ ] On real data, the top suggestions for both factions are listed with their sums worked out, and a few prices are compared with the source file.
- [ ] Tests use faked downloads, and it is checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->
