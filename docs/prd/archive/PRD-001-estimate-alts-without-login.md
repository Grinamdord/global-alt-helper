# PRD-001: Estimate alts' ATT numbers without logging in

**Status:** Complete
**Completed:** 2026-12-23
**Docs Updated:** 2026-12-23
**Date:** 2026-12-21
**Author:** Synthesized from design session with Grinamdord

---

## Problem Statement

The dashboard's numbers for a character are only as fresh as that character's last logout. When another character
collects something account-wide (an appearance, a pet, a mount, a recipe), every alt that can use it is now behind. The
dashboard already notices this and shows a "needs a login" chip, but the only way to fix it is to log into each alt in
turn, wait for ATT to finish its background work and for GAH's scan, and log out again. With 20 characters this is a
chore, and the numbers are wrong until it's done.

An outside program that logs characters in and out automatically was rejected: it breaks Blizzard's Terms of Service.
An in-game addon can't do it either: addons don't run on the character select screen and `Logout()` is protected.

## Solution

The dashboard works out each alt's current numbers itself. An alt's own state (its quests, reputations, level) can't
change while it's logged out; only account-wide collections made on other characters can. GAH already logs those
collections (the account-wide log) and already saves, per character, the list of things ATT still counts as missing in
every zone, dungeon and profession. A logged collection that appears on an alt's missing list moves that row (and its
parent rows, and the overall total) up by one.

So the Table shows, for a stale alt, its saved numbers plus what it has gained since, marked clearly as an estimate.
The player only needs to log into an alt when the dashboard can't estimate it (e.g. after an ATT database update).
Each estimate is kept, and when the alt is next scanned for real the dashboard compares the two, so the player can see
how far off the estimates have been.

## User Stories

1. As a player with many alts, I want the dashboard to show each alt's numbers including what other characters have
   collected since its last login, so that I don't have to log into every alt to see current numbers.
2. As a player, I want estimated numbers to look different from scanned numbers, so that I never mistake a guess for
   ATT's own count.
3. As a player, I want to hover an estimated cell and see the saved number, the gain and what the gain is made of
   ("+2: 1 appearance, 1 pet"), so that I can tell why it changed.
4. As a player, I want the estimate to raise the zone, its parent zone, its continent and the overall total together,
   so that rows stay consistent with each other the way ATT's own numbers are.
5. As a player, I want an appearance collected on my warrior to raise only the alts that can wear that armour type, so
   that a mail piece doesn't raise my mage.
6. As a player using ATT's Unique mode, I want collecting one item to also count every other item with the same look
   on each alt's lists, so that the estimate matches what ATT will show.
7. As a player using ATT's Completionist mode, I want only the item actually collected to count, so that the estimate
   follows my ATT setting.
8. As a player, I want collections that sit outside every zone, dungeon and profession (World Drops, "Sold by vendors
   all over Azeroth") to raise the alt's overall number, so that the overall estimate isn't too low.
9. As a player, I want the "What's still missing" side panel for an estimated row to leave out the things collected
   since the alt's last save, so that the list and the number agree.
10. As a player, I want an alt to keep its "needs a login" chip when the dashboard can't estimate it (a bulk entry from
    an ATT refresh, ATT updated since its scan, or a save from before the account-wide log covered it), so that I know
    which logins are still necessary.
11. As a player, I want the "needs a login" chip to disappear for alts the dashboard has estimated, so that the chip
    only lists the logins that actually matter.
12. As a player, I want a way to see how accurate past estimates were (estimate vs. the next real scan, per alt and per
    row), so that I can decide whether to trust them.
13. As a player, I want the accuracy check to happen without any extra step, whenever I happen to log into an alt that
    had an estimate, so that it costs me nothing.
14. As a player, I want estimates to work for characters on every WoW account and both game flavours the dashboard
    already reads, so that nothing behaves differently by account.
15. As a player, I want ignored characters to be left out of estimates exactly as they are left out of staleness, so
    that the settings I already chose keep working.
16. As a player, I want the History chart to keep showing only real scans, so that estimates never rewrite history.
17. As a player, I want the item scan to remember each item's appearance source, so that shared looks can be matched
    without a new full scan where possible (a full scan only fills it for items saved before this change).
18. As a player, I want flight paths on the missing lists to show as "Flight path …" like the other things, so that
    the side panel reads correctly.
19. As a player, I want the extra "outside any row" list not to make my saved file noticeably bigger or my logout
    noticeably slower, so that this feature doesn't add to the slow-loading problem.
20. As a developer, I want the estimate logic in one standalone module with plain inputs and outputs, so that it can be
    tested without a browser or the game.

## Implementation Decisions

### Background (research, 2026-12-21)
- ATT 5.5.8 keeps every character's own state (quests, achievements, reputations, spells, titles, flight paths,
  exploration, professions) in the account-wide `ATTCharacterData`. Swapping an alt's data into ATT to have ATT
  recompute it was considered and rejected: ATT caches class/race filter results on every object, keeps profession
  tables it captured at load, reads the live level, and would write any event during the swap into the alt's data.
  That is the same class of bug as incident-004 (ATT numbers wrong until `/reload`).
- Tested on the player's real Forever data (account-wide log: 18 appearances, 1 pet; 18 characters with missing lists):
  the pet matched 15/15 stale alts; appearances matched on 95 pairs, 99 pairs were correctly absent (armour type), and
  76 pairs were things outside every exported row (3 World Drops, and the 6-piece Zephrali set under Azeroth > "Sold by
  vendors all over Azeroth", a header with a mapID field that GAH correctly doesn't treat as a zone).

### A. Item scan saves the appearance source (addon)
- Each item the scan saves also records its sourceID next to the appearance ID it already records. The game call the
  scan already makes returns both.
- Items saved before this change have no sourceID until the next full scan; the estimate treats them as having no
  shared look (only the exact source counts).
- Relates to the open "look known through another item is never set on Forever" item: shared-look matching on Forever
  may need ATT's own source data as well as the game's. The estimate module must not assume the game's
  appearance-source list is complete.

### B. Missing lists: "outside any row" list and flight path key (addon)
- The per-character missing data gains one more list next to zones, instances and professions: things ATT's Main List
  counts that are under no exported row. It is collected in the same update pass and with the same rules as the other
  lists (filters, `sourceIgnored`, the stop-at-container rule), so it stays in step with the overall number.
- Rule to verify while building: zone, instance and profession lists plus the new list should together cover the
  overall total's missing count, allowing for things ATT lists in more than one place.
- File-size budget: measure the new list's size on the real data before shipping. If it's large, store only thing
  keys that account-wide collections can affect (appearances, pets, mounts, toys, recipes, titles, heirlooms,
  illusions) rather than every missing thing.
- Fix the flight path key: ATT's field is `flightpathID` (lowercase p), so flight paths currently save under the long
  field name instead of the short code. Both spellings must be read by the dashboard, since saved files keep the old
  one until the next scan.

### C. Estimate module (dashboard, standalone)
- Pure function module, no DOM. Input: one character's saved record, the account-wide log for its account, the item
  data (item → appearance, sourceID), and the character's ATT count mode. Output, per character:
  - `rows`: per row (kind + id) the gain to add to progress, including gains passed up from child rows to their
    parents (sub-zone lists don't include their parent's things, so the module walks the saved parent IDs);
  - `overall`: gain to the overall progress;
  - `collectedKeys`: the thing keys now counted as collected (for the side panel, story 9);
  - `breakdown`: counts by kind for the hover card;
  - `estimable`: false with a reason when it can't estimate (bulk entry since the save, ATT version older than the
    newest installed, save older than the log's start, no missing lists or filters saved).
- Matching: a log entry counts for the alt when its key (by kind: appearance source, pet, mount, toy, recipe, title,
  achievement, reputation, quest, exploration, flight path) is on one of the alt's missing lists. In Unique mode, any
  other source of the same appearance on the alt's lists counts too. Each matched thing counts once per list it's on.
- Entries not found on any list do nothing (they're filtered out for this alt, or already collected). The existing
  "can this alt use it?" check is kept only for the staleness chip of characters the module can't estimate.
- Totals never change: account-wide collections don't add content.

### D. Table shows estimates (dashboard)
- For an estimable stale character, the Table, totals and the All characters column use estimated progress. Estimated
  cells are styled differently (e.g. italic with a small marker) and the hover card shows saved → estimated and the
  breakdown.
- The "needs a login" chip lists only characters that aren't estimable, with the reason.
- History and the trend line keep using real snapshots only.

### E. Accuracy log (dashboard + serve.py)
- When the dashboard computes an estimate, it stores it (character, the save timestamp it was based on, overall and
  per-row estimated progress) through serve.py in its data folder, with browser storage as the fallback, following
  the existing saved-picks pattern. Only the latest estimate per character per base save is kept.
- When a character's save timestamp moves past a stored estimate's base, the dashboard compares the stored estimate
  with the new real numbers and records the difference. The alt's own play in that session also changes its numbers,
  so the comparison only counts rows where the alt's history shows no own activity, or reports the difference as
  "estimate vs. scan" with that caveat.
- A small report (place to be chosen during the issue: hover card or an options section) shows, per character, the
  last comparisons and an overall hit rate.

## Issues

| Status | # | Issue | Description | Blocked by |
|--------|---|-------|-------------|------------|
| ✅ | 001 | [#1](https://github.com/Grinamdord/global-alt-helper/issues/1) | Fix the flight path key in missing lists | — |
| ✅ | 002 | [#2](https://github.com/Grinamdord/global-alt-helper/issues/2) | Estimate stale alts from today's data | — |
| ✅ | 003 | [#3](https://github.com/Grinamdord/global-alt-helper/issues/3) | Outside-any-row missing list feeds the overall estimate | [#2](https://github.com/Grinamdord/global-alt-helper/issues/2) |
| ✅ | 004 | [#4](https://github.com/Grinamdord/global-alt-helper/issues/4) | Shared looks in Unique mode | [#2](https://github.com/Grinamdord/global-alt-helper/issues/2) |
| ✅ | 005 | [#5](https://github.com/Grinamdord/global-alt-helper/issues/5) | Side panel hides things collected since the save | [#2](https://github.com/Grinamdord/global-alt-helper/issues/2) |
| ✅ | 006 | [#6](https://github.com/Grinamdord/global-alt-helper/issues/6) | Accuracy log for estimates | [#2](https://github.com/Grinamdord/global-alt-helper/issues/2) |

## ADR References

* [ADR-001](../../adr/ADR-001-estimate-alts-from-account-wide-log.md): Estimate alts from the account-wide log and
  missing lists, not by logging in or by swapping ATT state (issue #2; the PRD's core decision).
* [ADR-002](../../adr/ADR-002-known-through-another-item-from-the-item-database.md): Mark "known through another
  item" (k = 1) from the item database, and never lower a saved k (quick issue #8, the "Related Open Items" item below;
  found while building module A in issue #4).

## Related Open Items

This project has no `docs/issues/` yet; related backlog lives in `docs/todo.md`:
- **Slow-loading reports (2026-12-19).** The per-character missing lists are already 1.1 MB of the 4.6 MB saved file.
  Module B adds to it, so B's size budget and that investigation should share measurements. Not part of this PRD.
- **"Look known through another item" (k = 1) never set on Forever.** Same root as module A's shared-look matching.
  If it turns out the game's appearance-source call is incomplete on Forever, module A/C should use ATT's own source
  data instead. Suggest folding that investigation into module A's issue.

### Issue Consolidation Notes
- The two todo items above are separate initiatives; only the shared-look investigation overlaps enough to merge.

## Testing Decisions

- Good tests check behaviour through a module's public inputs and outputs, not its internals: given a saved record
  and a log, which numbers come out; given an ATT group tree, which lists are saved.
- **C. Estimate module:** JS tests in `tests/js` with small hand-built characters and logs: matched/unmatched entries,
  parent propagation, Unique vs. Completionist, outside-row entries raising only the overall number, each
  non-estimable reason, ignored characters. Plus a `--real` pass over the player's saved file (prior art:
  `tests/js/real-data.js` and the existing `--real` passes) that checks every estimate stays within each row's total.
- **A and B. Addon scan and lists:** Lua tests through Fengari with ATT stubs (prior art: `tests/lua/test-itemscan.lua`,
  `tests/lua/test-missinglist.lua`): sourceID saved, outside-row list contents, flight path short code, and the
  coverage rule from B on a stub tree.
- **E. Accuracy log:** JS tests for storing an estimate, detecting the next real save, and computing the difference,
  including the "alt played in between" caveat.
- `tests/run-all.js` runs them all, as now.

## Out of Scope

- Any program or addon that logs characters in or out (Terms of Service).
- Swapping an alt into ATT to have ATT recompute it in game.
- Estimating changes to a character's own state (quests, reputations, level) — they can't change while it's offline.
- Estimating after an ATT database update (totals change); such alts keep the "needs a login" chip.
- The retail client: only Forever has GAH data today; nothing here is Forever-specific, but only Forever is tested.

## Further Notes

- Research notes and real-data numbers are in `.claude/memory/decisions.md` (2026-12-21 entries).
- Issue order suggestion: B and A first (the data has to exist and be saved at a logout before the dashboard can use
  it), then C, then D and E. C can be built and tested on stub data in parallel with A/B.
