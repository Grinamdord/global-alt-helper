# PRD-004: Camping tab: park alts at rares worth selling

**Status:** Complete
**Completed:** 2026-12-31
**Docs Updated:** 2026-12-31
**Date:** 2026-12-30
**Author:** Synthesized from design session with Grinamdord

---

## Problem Statement

The player has many alts on World of Warcraft: Forever that sit unused while a few characters are levelled. Each one
could be parked where a rare mob spawns, so that logging in for a minute now and then has a chance of a drop that sells.

Doing this by hand takes too much looking up. For each alt the player would have to find a rare that is easy enough for
its level, is somewhere the alt can get to, and drops something that sells for a decent price and sells often. They
would also have to remember which alt is parked where. The dashboard knows the alts and which rares drop which gear, but
it has no auction prices, and its hunting lists only show looks the account is still missing.

The player does not want a farming routine. A check should take a minute or two, whenever they feel like it.

## Solution

A **Camping** page on the dashboard's Forever tab.

- The player flags a character as a **Camping character**.
- The dashboard suggests its five best **Camping spots**: rares that are easy to kill at its level, in zones it has
  already visited, ranked by average gold per kill. Each suggestion shows why it is there: the rare and its level, the
  zone and how far away it is, the drops with their chance, price and daily sales, a spawn map and a `/way` line to copy.
- The player assigns one spot with a click, or picks any other rare by hand.
- The page lists every Camping character with its spot, marked "on the way" until the character logs out in the spot's
  zone and "parked" after that.

Prices come from AzerothAuctions once a day, separately for Alliance and Horde, and are smoothed over 14 days so that a
single odd listing or a one-day crash doesn't change the ranking.

There are no timers, reminders or schedules.

## User Stories

### Camping characters

1. As a player, I want to flag a character as a Camping character, so that the dashboard looks for spots for it.
2. As a player, I want only characters I flag to be used, so that the characters I'm levelling are left alone.
3. As a player, I want to remove the flag again, so that a character I start levelling leaves the list and frees its spot.
4. As a player, I want my flags and assignments kept after a reload or a dashboard restart, so that I set them once.
5. As a player, I want characters that are ignored or forgotten on the dashboard left off the page, so that it matches
   the rest of the dashboard.
6. As a player, I want each Camping character's level, class and last logout zone shown, so that I can judge a
   suggestion without opening another page.

### Suggestions

7. As a player, I want the five best spots for a character, so that I choose from a short list.
8. As a player, I want normal rares suggested only when they are at least 2 levels below the character, so that they are
   easy to kill.
9. As a player, I want Rare Elites suggested only when they are at least 4 levels below the character, so that I get
   their better drops without the risk.
10. As a player, I want a character that is too low for any rare to say so, with the level it needs, so that I don't
    think the page is broken.
11. As a player, I want suggestions only in zones the character has already visited, so that I'm not sent somewhere it
    can't get to.
12. As a player, I want the other faction's home zones never suggested, so that a low-level alt isn't sent into danger.
13. As a player, I want each suggestion marked "already in this zone", "same continent" or "other continent", so that I
    know how long the one-time trip is.
14. As a player, I want distance to be a label only, so that the ranking still shows the most profitable spots first.
15. As a player, I want a rare that already has a character left out of the others' suggestions, so that my alts cover
    different rares.
16. As a player, I want to be told why a character has few or no suggestions (too low, few visited zones, prices or
    rare details still loading), so that I know what to do about it.

### Value and prices

17. As a player, I want spots ranked by average gold per kill, so that a rare with one expensive but very unlikely drop
    doesn't win by default.
18. As a player, I want a drop to count at its auction price only if it sells at least 3 a day and averages at least 1g,
    so that items nobody buys don't inflate a spot.
19. As a player, I want any other drop counted at its vendor price, so that the average is still honest.
20. As a player, I want to change both limits on the page, so that I can adjust them once I've tried it.
21. As a player, I want Alliance prices for Alliance characters and Horde prices for Horde characters, so that the value
    matches the auction house the character uses.
22. As a player, I want prices smoothed over 14 days, so that daily ups and downs don't reshuffle my list.
23. As a player, I want sensible prices on the first day, so that I don't wait two weeks to use the page.
24. As a player, I want my own Auctionator scan used when an item isn't in the online prices, so that fewer drops are
    left without a price.
25. As a player, I want to see each drop's chance, price, daily sales and price source, so that I can check the number.
26. As a player, I want the date of the prices shown, so that I notice when they are old.
27. As a player, I want the page to keep working with the last saved prices when I'm offline or the site is down, so
    that it is never empty because of someone else's outage.
28. As a player, I want a drop whose chance isn't known marked as unknown and left out of the average, so that a guess
    isn't shown as a fact.
29. As a player, I want to choose my region and realm type, so that the prices are from my own auction houses.

### Assigning spots

30. As a player, I want to assign a suggested spot with one click, so that setting up an alt is quick.
31. As a player, I want to search for and pick any rare by hand, so that I can use a spot the rules wouldn't suggest.
32. As a player, I want a warning, not a block, when I pick a rare that is too high, in an enemy home zone, unvisited or
    already taken, so that the final choice is mine.
33. As a player, I want to change or clear a character's spot, so that I can move it when prices change.
34. As a player, I want a character to have at most one spot, so that the list shows where each alt is parked.

### Using the page

35. As a player, I want one list of my Camping characters with their spots and best drops, so that I can see at a glance
    whom to log in.
36. As a player, I want "on the way" and "parked" worked out from the character's last logout zone, so that I don't have
    to tick anything.
37. As a player, I want the rare's spawn map and a `/way` line with a Copy button, so that I can get there and park in
    the right place.
38. As a player, I want the kills and drops the addon already counts for a rare shown on its spot, so that I can see how
    it has gone.
39. As a player, I want no timers or reminders, so that camping never feels like a job.
40. As a Retail player, I want the page left off the Retail tab, so that I don't see something that doesn't work there.

### Visited zones

41. As a player, I want the addon to save which zones a character has visited, including before the update, so that one
    login and logout per alt is enough.
42. As a player, I want characters that haven't logged in since the update to use what is already known, with a "log in
    once for more suggestions" note, so that the page is useful straight away.
43. As a player, I want this to add no noticeable time to logout, so that the game feels the same.

## Implementation Decisions

### Modules

- **Camping logic (new, pure, no page code).** The deep module of this PRD. It takes the characters, the rares with
  their drops, prices, visited zones, assignments and settings, and returns each character's ranked suggestions with
  reasons, a spot's value, warnings for a manual pick, and the parked state. Everything below about rules and value
  lives here.
- **Price logic (new, pure).** Turns daily prices into the price to use: median, fallbacks and source label.
- **Price fetcher (new, in the local helper).** Downloads, trims and stores daily prices, and serves them to the page.
- **Auctionator reader (new, in the local helper).** Serves the prices from the player's own Auctionator file, read only.
- **Camping page (new view).** Renders the list, suggestions, manual picker and settings.
- **Visited zones (new, small addon module).** Saves the zones the logged-in character has visited.
- **Changed:** the hunting view (its spawn map and `/way` parts become shared), the lookup of Wowhead details, the
  file merge, the helper's list of stores, and the page's navigation.

### Rares and their drops

- The list of rares is built from the item database's zone placements of the "rare" kind. It must **not** reuse the
  hunting lists' result, which leaves out looks the account already has. A collected item sells just as well.
- One rare is one target. Entries with an NPC number and entries with only a name are joined, as the hunting lists do.
- Level, Rare or Rare Elite, and spawn points come from the existing Wowhead lookup. For a level range, the highest
  level counts. A rare whose details aren't known yet isn't suggested.
- Only some of the 331 rares have been looked up so far. The rest are fetched gradually in the background, slowly and
  only while the dashboard is open, then cached as today. Rares near the Camping characters' levels go first where the
  drops' required level allows a guess.
- The saved drop chance belongs to the item's main mob on Wowhead. It is used only when that mob is the rare itself.
  Otherwise the player's own counted kills are used if there are at least 20; if not, the chance is unknown.

### Easy to kill

- Normal rare: rare's level <= character's level - 2. Rare Elite: rare's level <= character's level - 4.
- Both margins are settings with those defaults.

### Value of a spot

- Average gold per kill = the sum over its drops of chance x value.
- A drop's value is its smoothed auction price if it passes both limits (at least 3 estimated sales a day and an average
  price of at least 1g), otherwise its vendor price, or 0 if that isn't known. Both limits are settings.
- Prices are asking prices before the auction house's cut, and the page says so.
- Soulbound drops need no rule of their own: they can't be listed, so they never have an auction price.

### Prices

- **Source:** AzerothAuctions' published price files, one per auction house. Checked 2026-12-30: no key, about 2.5 MB
  each, gear included, with a 7-day average and estimated sales per day. Of 397 drops from rares, 204 were listed on the
  US PvE Alliance house and 175 on the Horde one.
- **How often:** at most one download per house per day, only while the dashboard is running, and only for the houses
  the player's Camping characters use. The helper downloads; the page never contacts the site itself.
- **What is kept:** a daily price, 7-day average and sales estimate for drops from rares only, for 30 days. The full
  file is not kept, and the data is never published or passed on, in line with the site's terms.
- **Price used:** the median of the last 14 days' prices once at least 7 of those days are saved; before that, the
  site's 7-day average; if the item isn't in the file, the player's Auctionator price for that faction; otherwise none.
  A price from Auctionator has no sales figure, so it is shown but doesn't pass the sales limit by itself.
- **Item variants:** an item can have several rows. The one with the most sales is used.
- **Credit:** the page shows "Data: AzerothAuctions" with a link wherever the prices appear, as the terms require.
- **Region and realm type** are settings. They are suggested from the player's game files where possible and confirmed by
  the player, never assumed silently.
- **Format changes:** if the file's columns aren't as expected, the helper keeps the last good prices and the page says
  the prices couldn't be updated.

### Zones

- A zone can be suggested only if the character has visited it. Enemy home zones are left out even if visited.
- Enemy home zones are a short fixed list kept with the dashboard's zone data, including Forever's new zones.
- Zones are compared as whole zones, so a city or sub-zone counts as the zone it belongs to.
- The distance label compares the character's last logout zone with the spot's zone and continent.
- "Parked" means the last logout zone is the spot's zone. It doesn't check how close the character is to the spawn.

### Visited zones in the addon

- At logout the addon saves a list of zone numbers in the character's record: every zone where the game says any part of
  the map is explored, plus the current zone. The game keeps this itself, so earlier visits count.
- AllTheThings already reads explored areas through the same part of the game's API. It is **not yet known** whether that
  answers correctly during logout, since other calls are known to go wrong while quitting. If it doesn't, the list is
  built during play and only written at logout.
- An empty or failed read never replaces a list saved earlier.
- The new field must be added to the dashboard's file merge check and tested through the served page (project rule 2).
- **Before that login,** a character's visited zones are its last logout zone plus zones where a flight path is known.
  A path counts as known only when it is missing from this character's list but present on that of another character of
  the same faction; otherwise it may just have been filtered out.

### Assignments and settings

- Flags, assignments and settings are one more dashboard store, with the same pattern as the others: a copy in browser
  storage and a file written by the helper. The file is personal data and stays out of the public repository.
- Assignments are keyed by character and rare. A rare with only a name keeps working when its NPC number becomes known.
- One character per spot and one spot per character. Doubling up by hand is allowed after a warning.

### Release order

1. **Dashboard:** the whole page, using the zones that can be worked out from data already saved.
2. **Addon:** visited zones. This needs an addon release and an in-game check first.

### ADR candidate

- Using an outside price site (AzerothAuctions) instead of Blizzard's auction API or the player's own scans: there were
  real alternatives, and the reason (sales estimates, clear terms, no key) isn't obvious later.

## Issues

| Status | # | Issue | Description | Blocked by |
|--------|---|-------|-------------|------------|
| ✅ | 001 | [#0026](https://github.com/Grinamdord/global-alt-helper/issues/26) | Camping page: flag characters and assign a rare by hand | — |
| ✅ | 002 | [#0027](https://github.com/Grinamdord/global-alt-helper/issues/27) | Suggest rares by level and visited zone | [#26](https://github.com/Grinamdord/global-alt-helper/issues/26) |
| ✅ | 003 | [#0028](https://github.com/Grinamdord/global-alt-helper/issues/28) | Look up the remaining rares in the background | [#26](https://github.com/Grinamdord/global-alt-helper/issues/26) |
| ✅ | 004 | [#0029](https://github.com/Grinamdord/global-alt-helper/issues/29) | Rank spots by average gold per kill | [#27](https://github.com/Grinamdord/global-alt-helper/issues/27) |
| ✅ | 005 | [#0030](https://github.com/Grinamdord/global-alt-helper/issues/30) | Smooth prices over 14 days, with Auctionator as backup | [#29](https://github.com/Grinamdord/global-alt-helper/issues/29) |
| ✅ | 006 | [#0031](https://github.com/Grinamdord/global-alt-helper/issues/31) | Addon: save visited zones at logout | [#27](https://github.com/Grinamdord/global-alt-helper/issues/27) |

---

## Issues & Backlog Reconciliation

### Related Open Issues

None. There are no open issue files; all earlier ones are archived.

### Issue Consolidation Notes

None needed. The page builds on finished work: hunting lists with spawn maps, `/way` lines and drop chances, the kill
counter, and the dashboard's stores.

## Testing Decisions

A good test gives a module small, readable data and checks what comes out: which spots are suggested, in which order and
with which value. It doesn't check how the module got there.

- **Camping logic:** level rules at their exact limits, visited and enemy zones, taken rares, value with drops that pass
  or fail each limit, unknown chances, collected items still counted, warnings, parked state, and the reasons given for
  an empty list. Prior art: the tests for hunting lists, estimates and the filter bar.
- **Price logic:** median with odd, even and missing days, the switch from 7-day average to median, each fallback, and
  variants. Prior art: the accuracy and ATT update tests.
- **Price fetcher and Auctionator reader:** with faked downloads and files: one download a day, a failed download or
  changed columns keeping the last good prices, and trimming to 30 days. Prior art: the helper's cached download test.
- **File merge:** the visited zones field survives. Prior art: the merge test.
- **Addon module:** with a stubbed game API: zones saved, an empty read not replacing a saved list. Prior art: the
  world map and kill counter tests.
- **On real data:** the suggestions for the player's own characters, checked by listing the actual rows on both
  factions, and by comparing a few prices with the auction house in game.
- **In game (required before the addon part is called done):** log out on one character and compare the saved zones with
  its world map. Repeat for quitting the game and for `/reload`, since these can behave differently.

## Out of Scope

- Retail.
- Farming ordinary mobs, and drops from chests, fishing or dungeons.
- Drops that aren't wearable (recipes, materials and so on), because the item database doesn't hold them.
- Timers, respawn times, reminders, and recording checks where the rare wasn't up.
- Anything in game beyond saving visited zones, including a login message.
- Assigning all characters at once.
- Posting auctions, tracking sales or income, and rules for mailing the loot.
- Anything that logs in, moves or fights for the player. This stays forbidden by Blizzard's Terms of Service.

## Further Notes

- **Sales are estimates.** The site counts listings that disappear, which probably includes some cancelled ones. With a
  limit of once a week, 202 of the 204 listed Alliance drops passed, so the limit was set to 3 a day (171 pass; 99 also
  average 1g or more).
- **Prices move a lot.** One low-level item was 6.59g in the player's last saved scan and 1.60g on 2026-12-30.
- **Level 1 characters** will mostly be told they are too low. That is expected.
- **Numbers this PRD chose, not discussed in the design session:** 7 saved days before the median is used, 30 days
  of prices kept, and 20 own kills before their drop rate is used.
- **Vendor prices:** where to get them is still open. Wowhead's item data and Auctionator's saved vendor prices are the
  candidates; the first issue that needs them should check both.
- **New players** only see rares once they have run the item scan, because the built-in item catalog doesn't include
  where an item drops. The page needs the same hint the hunting lists show.
- **Privacy text:** the README should mention that the dashboard downloads prices from AzerothAuctions. The request
  contains nothing about the player or their characters.

---

## ADR References

* [ADR-009](../../adr/ADR-009-take-auction-prices-from-azerothauctions.md): Take auction prices from AzerothAuctions'
  published files (issue #29; this PRD's ADR candidate).
* [ADR-010](../../adr/ADR-010-save-visited-zones-read-during-play.md): Save the visited zones, read from the game's map
  during play (issue #31).
