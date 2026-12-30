# PRD-003: Filter bar, thing types and Account Mode on the dashboard

**Status:** Complete
**Completed:** 2026-12-29
**Docs Updated:** 2026-12-29
**Date:** 2026-12-28
**Author:** Synthesized from design session with Grinamdord

---

## Problem Statement

On Retail the player has 26 characters. The dashboard shows each one's numbers exactly as ATT counted them at logout,
and the player can't change what is counted afterwards. They want to look at their collection the way ATT's own
options let them in game: leave out Achievements or Reputations, look at one expansion only, or see the account as a
whole instead of character by character.

Today none of that is possible on the dashboard:

- **Everything is always counted.** A cell, a character's overall % and the History chart always include every kind of
  thing ATT counted. There is no way to say "ignore achievements" or "Dragonflight only".
- **Account Mode can't be compared with Solo.** Of the 26 Retail characters, 22 last saved in ATT's Solo Unique Mode
  and four in Account Mode (corrected 2026-12-29). A logout in Account Mode overwrites the character's solo numbers and
  missing lists, and its Table column then holds account numbers next to the others' solo ones.
- **History mixes ATT settings and can't be corrected.** On 24 and 27 December the player had only ATT's Wrath filter
  on (corrected 2026-12-29), so some Retail saves count about 14,700 things and others about 81,000. A save made with settings the
  player no longer uses squashes the History chart's scale, and there is no way to remove one.

The dashboard can't simply copy ATT's options. Most of them change what ATT counts in the first place, and the
dashboard only has what the addon saved. A filter on the dashboard can narrow what ATT counted; it can never bring back
what ATT left out.

## Solution

A **Filter bar** on each game tab (Retail, Forever), remembered per tab, that applies to everything on that tab at once:
the Table, the hover cards, the "What's still missing" panel and History.

- **Expansions:** tick the expansions to count. With any expansion filter on, a character's overall number is the sum
  of the rows shown, plus two extra choices: **Outside any expansion** (things ATT counts under no zone, dungeon or
  profession, such as world drops) and **Professions**. With no expansion filter, the overall number is ATT's own.
- **Thing types:** tick the Thing types to count (Achievements, Quests, Appearances, Mounts, Battle Pets, Toys, Titles,
  Reputations, Recipes, Flight Paths, Decor ...), under ATT's own names. Only types that occur in the tab's data are
  offered. Achievement criteria count as Achievements; anything that matches no ATT type is "Other".
- **Solo | Account:** Solo is the Table as today. Account shows one "Account" column and one History line, from the
  newest logout made with ATT in Account Mode by any character.

The addon saves what the filters need:

- At every logout it also counts collected/total per Thing type, for the overall number and for every zone, dungeon/raid
  and profession row. It saves these in the character's record and in each History save. A History save after the
  first one keeps only the rows that changed, as now.
- Each History save records ATT's mode and which of ATT's expansion filters were on, and History never joins saves
  made with different settings: a character gets a separate line for each.
- A logout in Account Mode is saved to a separate **account record** (numbers, missing lists, History), so it never
  overwrites a character's solo record.
- `/gah timings` shows the per-type count's share of logout. Retail logout may grow by at most 2 seconds (3.7 s today).

A character whose last save has no per-type counts (every character, until it logs out once with this version) shows
"—" while a type filter is on, with "Log in once with GAH 0.6 to filter this character by type" in its hover card. Its
History line starts at its first save with per-type counts. The expansion filter works for it from the start, because
the zone data is already saved. Estimates follow the filters: each estimated gain counts under its own Thing type.

The player can **delete a History save** on the dashboard: click its dot on the chart, then **Delete this save**. The
dashboard keeps a list of deleted saves (with Undo) next to its other choices; the game's saved file keeps every save.
A deleted save is ignored by the History chart, the hover card's trend line and the ATT update-size note. The Table is
not affected, since it shows the character's latest record.

It ships in two releases:

1. **From data already saved:** the Filter bar with expansions (and Outside any expansion / Professions), and a Thing
   type filter for the missing panel.
2. **With new saved data:** per-type counts (Table, hover cards, History), Solo | Account with the account record, and
   deleting History saves.

## User Stories

### Filter bar

1. As a player, I want one Filter bar on each game tab, so that I set my view once and every page on that tab follows it.
2. As a player, I want the Retail and Forever tabs to remember their own filters, so that Retail can show "Midnight,
   quests only" while Forever shows everything.
3. As a player, I want the Filter bar to keep my choices after a reload or a restart of the dashboard, so that I don't
   set it again every time.
4. As a player, I want the Table, the hover cards, the missing panel and History to show the same filtered numbers, so
   that a number never changes just because I switched pages.
5. As a player, I want a clear sign on the tab when a filter is on, so that I don't mistake filtered numbers for ATT's
   own count.
6. As a player, I want one click to clear all filters, so that I can get back to ATT's own numbers at once.

### Expansions

7. As a player, I want to tick the expansions to count, so that I can look at one expansion's progress across my
   characters.
8. As a player, I want rows from unticked expansions hidden from the Table, so that the Table only shows what I asked
   for.
9. As a player, I want a character's overall number under an expansion filter to be the sum of the rows shown, so that
   the overall matches what I see.
10. As a player, I want "Outside any expansion" as a choice of its own, so that I decide whether world drops, crafted
    items and other things outside every row count in a filtered overall.
11. As a player, I want "Professions" as a choice of its own, so that profession rows, which have no expansion, can be
    included or left out.
12. As a player, I want the overall's label to change to "Total of shown rows" while an expansion filter is on, so that
    I don't take it for ATT's number.
13. As a player, I want the overall to be exactly ATT's own number when no expansion filter is on, so that nothing
    changes for me until I use a filter.
14. As a player, I want the expansion filter to work for every character straight away, so that I can use it before
    logging into anyone with the new version.

### Thing types

15. As a player, I want to untick Achievements, so that my numbers ignore achievements and their criteria.
16. As a player, I want to untick Reputations (or any other type), so that I can count only the kinds of things I care
    about.
17. As a player, I want the types under ATT's own names, so that they match what I see in ATT's settings.
18. As a player, I want only the types that occur in that tab's data offered, so that Forever doesn't show checkboxes
    for things Forever doesn't have.
19. As a player, I want achievement criteria to count as Achievements, so that unticking Achievements removes both.
20. As a player, I want things that match no ATT type grouped as "Other", so that nothing is lost or counted twice.
21. As a player, I want type filters applied to every cell, every character's overall %, the hover cards and History,
    so that "quests only" means quests only everywhere.
22. As a player, I want type filters applied to the missing panel, so that the list only shows the kinds of things I'm
    hunting.
23. As a player, I want the missing panel's type filter in the first release, so that I can use it before any
    character has per-type counts.
24. As a player, I want a character without per-type counts to show "—" while a type filter is on, so that I'm never
    shown an unfiltered number as if it were filtered.
25. As a player, I want that character's hover card to say "Log in once with GAH 0.6 to filter this character by type",
    so that I know how to fill the gap.
26. As a player, I want a character's History line under a type filter to start at its first save with per-type
    counts, so that the line never mixes filtered and unfiltered points.
27. As a player, I want estimated characters to follow the type filter, so that an alt's estimate only adds gains of
    the types I'm counting.
28. As a player, I want a type that ATT itself doesn't track (switched off in ATT's settings) to count nothing, so that
    the dashboard never claims numbers ATT didn't count.

### Solo | Account

29. As a player, I want a Solo | Account switch in the Filter bar, so that I can look at my characters one by one or my
    account as a whole.
30. As a player, I want a logout in ATT's Account Mode saved separately from the character's solo record, so that
    trying Account Mode never costs me a character's solo numbers or missing lists.
31. As a player, I want Account to show one "Account" column, so that an account-wide count isn't copied onto every
    character.
32. As a player, I want the Account column to come from the newest Account Mode logout by any character, so that it's
    always the latest account count.
33. As a player, I want one History line for Account, built from every Account Mode logout, so that I can follow the
    account's progress over time.
34. As a player, I want the missing panel under Account to show the account's missing lists, so that I can see what
    the whole account still lacks.
35. As a player, I want the Filter bar's expansion and type filters to work under Account too, so that "account,
    Dragonflight, mounts only" is possible.
36. As a player, I want a clear message under Account when no Account Mode logout exists yet, so that I know to log out
    once with ATT in Account Mode.
37. As a player, I want each History save to record ATT's mode and expansion filters, so that saves made with
    different ATT settings (solo and account, all expansions and current expansion only) are never drawn on the same
    line.

### History saves

38. As a player, I want to click a dot on the History chart and see that save's date and numbers, so that I can tell
    whether it looks wrong.
39. As a player, I want a "Delete this save" button there, so that I can remove a save I don't want on the chart, such as one made with ATT settings I no longer use.
40. As a player, I want deleting a save to change only the dashboard, so that my game's saved file keeps everything.
41. As a player, I want a line under the chart ("3 saves deleted · Show") listing deleted saves with Undo, so that a
    mistake is easy to undo.
42. As a player, I want deleted saves ignored by the hover card's trend line too, so that a wrong save doesn't show up
    there either.
43. As a player, I want deleted saves ignored by the "ATT X changed Y's total by N" note, so that a wrong save never
    produces a wrong update size.
44. As a player, I want deleting a save to leave the Table unchanged, so that a character's latest numbers stay ATT's.
45. As a player, I want the deleted-saves list kept with the dashboard's other choices, so that it survives a reload
    and a browser change.

### Logout cost

46. As a player, I want `/gah timings` to show how long the per-type count took, so that I can see what it costs.
47. As a player, I want the feature to add at most 2 seconds to a Retail logout, so that it doesn't undo the logout
    speedup from 0.5.3.
48. As a player, I want the saved file to grow only with what I collect, so that it doesn't balloon from saves where
    nothing changed.

## Implementation Decisions

### Addon

- **Per-type counter.** During the logout scan, after ATT's one update pass, a walk counts collected and total per
  Thing type for every zone, dungeon/raid and profession row, for the outside-any-row list and for the overall
  number. It follows the same ATT rules as the missing-list walk (a group counts if it is collectible and passes the
  character's filters; children are added unless `sourceIgnored` or `skipParentTotal`; sub-zones are rows of their
  own; lazy copies read their source; dynamic categories read their window), but it also visits complete branches,
  which the missing-list walk skips. Per row, the per-type totals must add up to the row's ATT total; across rows plus
  the outside list they must add up to the overall total. The thing type is taken from the group's id field (the
  same field the missing lists' thing keys use). The mapping from id fields to ATT's Thing type names, including where
  achievement criteria and plain items belong, is checked against ATT's own settings source before it's fixed.
- **Where it's saved.** The character's record gets the per-type counts for the overall number and every row. Each
  History save gets the per-type counts for the overall number and for the rows that changed since the previous save
  (the first save holds every row, as now). Each History save also records ATT's mode string and the list of ATT's expansion filters (one ATT setting per
  expansion) that were on; both are only read, never changed.
- **Account record (ADR candidate).** When ATT is in Account Mode at logout, the scan is saved to one account record
  shared by the whole WoW account: numbers, per-type counts, missing lists and its own History. The character's own
  record, missing lists and History are left untouched. In Solo mode the save is unchanged from today. This changes the
  saved file's layout and is hard to reverse, so it should get an ADR.
- **Timings.** `/gah timings` gains a line for the per-type walk's time. The merge is gated on Retail logout staying
  within +2 s of today's 3.7 s; if it goes over, the walk is trimmed first (for example per-type counts only for the
  overall number).

### Dashboard

- **Thing-type mapping (new, pure).** Turns a thing key's prefix (`q`, `a`, `c`, `v`, `m`, `pet`, `toy`, `t`, `rep`,
  `r`, `f`, `decorID` ...) into an ATT Thing type name, and lists the types present in a tab's data.
- **Filter engine (new, pure).** Input: a tab's filter (ticked expansions, Outside any expansion, Professions, ticked
  types, Solo | Account) and a character's (or the account's) saved numbers. Output: filtered collected/total for a
  row, the overall number with the rules above, and "no per-type data" when a type filter is on and the save has no
  per-type counts. Estimated gains are filtered by their thing key's type. No page code, so it is fully testable.
- **Filter bar (new UI).** One per game tab, at the top of the tab, remembered per tab in browser storage like History's
  options. Shows when a filter is on and has a one-click clear.
- **Table and hover cards.** Use the filter engine's numbers. "—" plus the hover-card reason for characters without
  per-type counts. Under Account, one Account column from the account record.
- **Missing panel.** Filters its entries by Thing type and by the row's expansion; under Account it shows the account
  record's lists.
- **History.** Lines use the filter engine per save. Solo | Account picks character lines or the account line, by the
  mode recorded in each save. Clicking a dot opens a card with the save's numbers and Delete this save.
- **Deleted saves (new).** A list of deleted saves (character key and save time) kept in the dashboard's data folder
  through a new helper endpoint, with browser storage as fallback, the same pattern as the forgotten-characters list.
  The History chart, the trend line and the ATT update-size calculation skip deleted saves.
- **Saved-file merge.** The page that merges the game's saved file must keep the account record, the per-type counts
  and the per-save mode (CLAUDE.md rule 2). This is tested through the served page, not only on a parsed file.

### Releases

- **Release 1 (existing data):** Filter bar with expansions, Outside any expansion and Professions; Thing type filter
  for the missing panel; the overall-number rules.
- **Release 2 (new saved data):** per-type counter and its saved data, type filters on Table/hover cards/History,
  Solo | Account with the account record, deleting History saves, the timings line.
- Both releases cover Forever and Retail.

## Issues

| Status | # | Issue | Description | Blocked by |
|--------|---|-------|-------------|------------|
| ✅ | 001 | [#14](https://github.com/Grinamdord/global-alt-helper/issues/14) | Filter bar with expansions | — |
| ✅ | 002 | [#15](https://github.com/Grinamdord/global-alt-helper/issues/15) | Thing types and a type filter for the missing panel | [#14](https://github.com/Grinamdord/global-alt-helper/issues/14) |
| ✅ | 003 | [#16](https://github.com/Grinamdord/global-alt-helper/issues/16) | Count collected/total per thing type at logout | [#15](https://github.com/Grinamdord/global-alt-helper/issues/15) |
| ✅ | 004 | [#17](https://github.com/Grinamdord/global-alt-helper/issues/17) | Type filters on the Table and hover cards | [#16](https://github.com/Grinamdord/global-alt-helper/issues/16) |
| ✅ | 005 | [#18](https://github.com/Grinamdord/global-alt-helper/issues/18) | Per-type counts, ATT mode and expansion filters in History saves | [#17](https://github.com/Grinamdord/global-alt-helper/issues/17) |
| ✅ | 006 | [#19](https://github.com/Grinamdord/global-alt-helper/issues/19) | Account record and Solo \| Account switch | [#18](https://github.com/Grinamdord/global-alt-helper/issues/18) |
| ✅ | 007 | [#20](https://github.com/Grinamdord/global-alt-helper/issues/20) | Delete History saves on the dashboard | — |

---

## Issues & Backlog Reconciliation

### Related Open Issues

There are no open issue files in `docs/issues/`. Related items in `docs/todo.md`:

- **Slow-loading reports:** the next step there is a Retail logout and `/gah timings` to decide whether to trim the
  outside list. This PRD's per-type walk adds to the same logout, so that measurement should be taken first; it is the
  baseline for the +2 s limit.

### Issue Consolidation Notes

None.

## Testing Decisions

- **What makes a good test:** it checks what a module returns for given input (numbers per type, a filtered total, a
  merged saved file), not how it gets there.
- **Per-type counter (Lua):** stub ATT trees in the style of the existing missing-list tests. Cases: totals per type add
  up to each row's total and to the overall; complete branches are counted; `sourceIgnored` / `skipParentTotal` /
  sub-zones / lazy copies / dynamic categories follow ATT's rules; criteria count as Achievements; unknown id fields go
  to Other.
- **Save layer (Lua):** an Account Mode logout writes the account record and leaves the character's record, missing
  lists and History unchanged; a Solo logout is unchanged from today; History saves keep only changed rows and record
  the mode.
- **Filter engine and type mapping (JS):** expansion filter with and without Outside any expansion and Professions;
  overall equals ATT's number with no filter; type filters; "no per-type data"; Solo | Account; estimated gains
  filtered by type. Prior art: the estimate and ATT-update tests.
- **Saved-file merge (JS, served page):** the new fields survive the dashboard's merge, checked through the served page
  on a test port (never 8765).
- **History deletions (JS):** deleted saves are skipped by the chart's series, the trend line and the update-size note;
  Undo restores them. Prior art: the forget tests.
- **Real data:** every release is also checked on the player's real Forever and Retail saved files.
- **In game:** the per-type counter, the account record and the timings line are game-facing and stay "untested in
  game" until checked there: a Retail logout in Solo and one in Account Mode, then `/gah timings`, with the addon
  folders pointed at the worktree before anything is merged.

## Out of Scope

- ATT's mode, item and unobtainable options as dashboard switches (Unique/Completionist, Main Only, armour/weapon
  filters, unobtainable and shop items, seasonal, PvP, pet battles, BoEs, level filters). The dashboard can only show
  saves made with those settings.
- Counting both Solo and Account Mode at every logout (the addon switching ATT's settings itself).
- Saving every thing with its details so the dashboard could apply any ATT option.
- Deleting saves from the game's saved file.
- Saved filter presets (named filter sets); possible later.
- Per-type counts for saves made before this version.

## Further Notes

- The Account view stays empty until the player logs out once with ATT in Account Mode. (Corrected 2026-12-29: this note
  said all 26 Retail characters last saved in Solo. Four of them held Account Mode numbers, saved in their own records
  before the account record existed.)
- Grinamdord's 14,370/14,699 save (24 December) and the ~14,700 saves of 27 December are real ATT counts with only
  ATT's Wrath filter on, not broken saves. Deleting any of them is the player's call. (Corrected 2026-12-29: this note said
  "the current expansion only". In game, Wrath only gives 14,372/14,699 and Midnight only 4,142/12,135.)

## ADR References

* [ADR-005](../../adr/ADR-005-count-thing-types-from-atts-own-totals.md): Count Thing types from ATT's own totals, saved
  as text (issue #16).
* [ADR-007](../../adr/ADR-007-record-att-settings-on-every-history-save.md): Record ATT's settings and changed type counts
  on every History save (issue #18).
* [ADR-008](../../adr/ADR-008-one-account-record-for-atts-account-mode.md): Save Account Mode logouts to one account
  record, apart from the characters (issue #19; this PRD's ADR candidate).

Related, from issues outside this PRD found during the work: ADR-004 (pack a big item database, #22) and ADR-006
(remember owned heirlooms, #25).
