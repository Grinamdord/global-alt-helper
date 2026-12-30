# Issue #0029: Rank spots by average gold per kill

**Status:** closed
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/29

## Acceptance Criteria
- [x] Suggestions and assigned spots show average gold per kill, and suggestions are ordered by it.
- [x] A drop counts at its auction price only with at least 3 estimated sales a day and an average price of at least 1g; both limits can be changed on the page.
- [x] Any other drop counts at its vendor price, or 0 when that isn't known; where vendor prices come from is decided here after checking Wowhead's item data and Auctionator's saved ones.
- [x] A drop with an unknown chance is shown but left out of the average.
- [x] Alliance characters use Alliance prices and Horde characters use Horde prices.
- [x] Region and realm type are settings, suggested from the game files where possible and confirmed by the player.
- [x] Each house's file is downloaded at most once a day, only while the dashboard runs, and by the helper, not the page; the request contains nothing about the player or their characters.
- [x] Each drop shows its chance, price, sales a day and price source, and the page shows the date of the prices and that they are asking prices.
- [x] "Data: AzerothAuctions" with a link is shown wherever the prices appear, and the README mentions the download.
- [x] When the download fails or the file's columns have changed, the last good prices stay in use and the page says so.
- [x] For an item with several rows, the one with the most sales is used.
- [x] On real data, the top suggestions for both factions are listed with their sums worked out, and a few prices are compared with the source file.
- [x] Tests use faked downloads, and it is checked through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Session start
Files explored: web/serve.py (WowheadLookup, ItemSources, RareLookups, STORES), web/camping.js (suggest, dropChance, clean), web/camping-view.js (fetchDetails, rareHtml, recommendedHtml), README.md, ADRs, glossary; outside the repo: AzerothAuctions' manifest, terms and both US normal files, one Wowhead item XML, Config.wtf (portal), Auctionator's saved file
Measured on the real save (397 drops from rares, file of 2026-12-30): Alliance lists 219, 103 pass both limits; Horde lists 176, 83 pass. Rows with several variants: 2 and 1 items. Files exist gzipped, per region (us, eu, kr, tw) and type (normal, pvp, rp, rppvp; kr and tw only normal and pvp).
Vendor prices: Wowhead's item XML has "sellprice" in the request already made for the drop chance; Auctionator's saved list has 474 items and lacked the one checked.
Region: portal line in Config.wtf. Realm type: Auctionator's keys ("PvE Alliance"); GAH's own saves have no realm name.
Decisions made (plan approved by the user):
- Vendor prices come from Wowhead's item XML, in the request already made for the drop chance. Answers saved before this lack one, so the background lookup asks for those items again; the page says "vendor price not looked up yet" until then.
- The helper keeps one row per rare drop and day, for 30 days (issue #30 needs the days). A failed download is tried again after an hour.
- Nothing is downloaded until the player confirms region and realm type with "Load prices".
- "At least" is shown when a drop's chance or vendor price is missing; rares with no known chance come last.
Self-review: found on the real save that vendor prices not looked up yet were worded as "no vendor price known" and gave "0c per kill"; fixed, with a test. No other findings.
Checked through the served page (port 8799, real save, real prices): suggestion US/PvE, load, ranking for an Alliance and a Horde character, changed gold limit, reload, a real 404 (Korea RP).
Checked against the source files: for all 331 rares and both factions the page's code gives the same value as a separate calculation from the raw files.
Top sums, 2026-12-30: Alliance Den'dralass 10g 90s = 25.64% x 17.79g + 14.53% x 18.60g + 11.11% x 32.75g; Horde Den'dralass 11g 37s = 25.64% x 22.30g + 14.53% x 22.19g + 11.11% x 21.83g. Next: Alliance Snapbeak the Quick 1g 94s, Fury Shelda 92s; Horde Leprithus 2g 10s, Sergeant Brashclaw 1g 33s (some of these still lack a vendor price).
Tests: 65 of 65 files in four of five full runs; one run had a failing file whose name wasn't kept, and it didn't come back.
Not from this issue: the dashboard takes about 16 s to load in the test browser, the same with the committed version.
Blockers: none
