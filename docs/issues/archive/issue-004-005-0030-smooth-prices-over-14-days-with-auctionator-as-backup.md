# Issue #0030: Smooth prices over 14 days, with Auctionator as backup

**Status:** closed
**Type:** AFK
**PRD:** [PRD-004](docs/prd/PRD-004-camping-tab.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/30

## Acceptance Criteria
- [x] Each day's price, 7-day average and sales estimate are kept for 30 days, then removed.
- [x] With at least 7 of the last 14 days saved, the price is their median; before that it is the site's 7-day average.
- [x] An item missing online uses the player's Auctionator price for the character's faction, and the page names the source.
- [x] An Auctionator price has no sales figure, so it is shown but doesn't pass the sales limit by itself.
- [x] Auctionator's file is only ever read; a missing or unreadable file changes nothing else on the page.
- [x] Tests cover odd, even and missing days, the switch to the median, the 30-day limit and each fallback.
- [x] Checked against the maintainer's real Auctionator file for both factions, and through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-30 — Session start
Files explored: web/serve.py (AuctionPrices, guess_market), web/camping.js (dropValue, hasPrices), web/camping-view.js (valueText, pricesText), tests/py/test-auction-prices.py, tests/js/test-camping.js; outside the repo: Auctionator's source and the real saved file
Measured on the real files (2026-12-30): of 397 rare drops, Alliance misses 178 online and Auctionator has 35 of them; Horde misses 221 and Auctionator has 1. Some of those prices are up to 40 days old. For items in both, Auctionator's price is close to the online lowest (typically 1.02 to 1.04 times). The day's middle asking price is typically 0.95 to 0.96 times the 7-day average, the lowest 0.90 to 0.91 times (items with 3 or more sales a day).
Decisions made (plan approved by the user):
- The helper smooths: the median of the days' middle asking prices once an item has 7 of the newest 14 days, before that the site's 7-day average. The 14 days end at the newest saved day, so the last good prices stay when the site is down.
- An item not listed today keeps its price from the last 14 days, with its last known sales figure; the page says when it was last listed.
- Auctionator: plain and packed (CBOR) parts are read; the item's own price before its variants', of those the lowest; the page shows the scan's age. It counts only when the player sets the sales limit to 0.
Self-review: a ruleset without online prices (Hardcore) was added to the section before it; fixed, with a test. The first reader took 3 to 34 s on the 6 MB file, replaced by one that takes about 1 s of processor time.
Also fixed: a request the helper refuses without reading its body lost its answer on Windows in 64 of 400 tries. It was there before #30 and may be the one-off test failure seen in #29 (not proven).
Checked on the real Forever file: all 7,736 Alliance and 157 Horde items give the same price and day as the dashboard's own Lua reader. The packed form was read from the real Retail file. For the rare drops, 44 Alliance items and 1 Horde item get a scan price.
Checked through the served page (port 8799) with made-up earlier days: Alliance with 14 days uses the median, Horde with 5 the 7-day average; Broken Tooth's Flayed Hide shows the scan of 4 days ago, 4g 15s, as in the file.
Tests: 65 of 65 files, twice, after the last change.
To see later: the switch to the median with really downloaded days, after 7 days of use.
Blockers: none
