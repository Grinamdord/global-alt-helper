# ADR-009: Take auction prices from AzerothAuctions' published files

## Status

Accepted

## Context

The Camping page ranks rares by average gold per kill (PRD-004, issue #29), so it needs a price for about 400 drops, for
Alliance and Horde separately. An asking price alone is misleading: an item can be listed for much more than anyone pays, so
an estimate of how often it sells is needed too.

## Decision

- The helper (`web/serve.py`) downloads AzerothAuctions' published file of an auction house. The page never contacts the site.
- At most one download per house per day, only while the dashboard runs, only for the factions of Camping characters, and only
  after the player has confirmed region and realm type. The address names the region, realm type and faction, nothing else.
- Only the rares' drops are kept, for 30 days, in a file that is never published.
- A drop's price is the median of the last 14 days' middle asking prices once 7 of them are saved, before that the site's
  7-day average (issue #30). It counts if it passes the player's limits for sales and price, otherwise the drop counts at
  its vendor price. Vendor prices come from Wowhead, in the request already made for the drop chance.
- "Data: AzerothAuctions" with a link is shown wherever the prices appear, as the site's terms ask.

## Alternatives Considered

- **Blizzard's auction API.** Rejected: it needs a key, and it has no sales estimates.
- **The player's own Auctionator scans.** Rejected as the main source: a price is only as recent as the last scan and has no
  sales figure. Used only as a backup for drops missing online (issue #30); it counts only with a sales limit of 0.
- **Auctionator's saved vendor prices.** Rejected: they cover only items the player has come across (474 when checked).

## Consequences

- No key or account is needed, and one small file answers for every drop.
- The page depends on an outside site. If it can't be reached or its columns change, the last good prices stay in use and the
  page says so; with none saved, spots are ordered by level.
- Sales per day are the site's estimates, and prices are asking prices before the auction house's cut.
- Not yet seen with really downloaded days: the switch to the median, which needs prices from 7 different days.
- If the site's terms change, the download has to be looked at again.
- Drop chances saved before this change have no vendor price until the background lookup has asked for them again.
