# Global Alt Helper — Project Summary

## Overview

GlobalAltHelper is for World of Warcraft players who collect with AllTheThings (ATT) and play many characters. In the game, ATT only shows the numbers for the character you're logged into. So to know where each alt stands, in which zones, dungeons and professions, and what it still has to collect, you'd have to log into every one of them.

The project has two parts. A WoW addon saves each character's ATT numbers, along with what it's still missing, its stats, talents and gear, every time that character logs out. A local web dashboard then reads those saved files and shows every character side by side: a table of completion by zone, dungeon and profession, a history chart, a talent planner, collection views for sets, weapons and hunting targets, and what each character still needs.

It follows a few fixed rules. Numbers come from ATT itself, read without changing it, so they match what ATT shows in game. Everything stays on the player's own PC. Nothing logs characters in or out or plays for the player, because that would break Blizzard's Terms of Service. Where a number can only be estimated (an alt that hasn't logged in since another character collected something), the dashboard says so and shows how it got the figure.

The direction is to keep the numbers current with as few extra logins as possible, and to make each number explainable.

---

## Current State

<!-- SUMMARY:current-state:START -->
**The Table.** Every character is a column, grouped by race (Alliance first) and coloured by class; every zone,
dungeon/raid and profession is a row, with ATT's completion % for each character and an "All characters" total. Rows
fold by continent or expansion and can be sorted by level. Hovering a character shows a card with its level, gold,
XP and rested XP, last scan, location, best and worst zones, profession levels, recent gains and a small trend chart.
Clicking a box opens "What's still missing" there, under ATT's own headings, with a search box.

**The Filter bar.** Each game tab has one set of choices for what to count: which expansions, professions, things
outside any expansion, and which of ATT's thing types (quests, mounts, appearances and so on). The Table, hover cards,
missing lists and History all follow it, the tab remembers it, and one click clears it. It can only narrow what ATT
counted at logout. A character saved before counts per type existed shows "—" under a type filter until its next login.

**Solo or Account.** A switch on the Filter bar shows either every character's own numbers or one column for the whole
WoW account, with the account's missing lists and history. The account's numbers come from the last logout made with ATT
in its Account Mode, which leaves the characters' own numbers alone.

**Keeping numbers current.** A character's saved numbers are as fresh as its last logout. When another character
collects something account-wide (an appearance, pet, mount, toy, recipe, title), the dashboard now estimates each alt
that can use it: the affected rows and the overall % go up, the numbers are marked as estimates, and the hover card
shows what the gain is made of. The missing-things panel leaves out what's been collected since. Only alts the
dashboard can't estimate, for example a save from before the log began, keep the "needs a login" chip, with the
reason. Updating ATT doesn't stop the estimates: alts last scanned with an older ATT are listed in a quiet "on older
ATT" note instead, since their totals may be slightly off until their next login, and once a character has been
scanned on both versions the note says how much the update changed its total. When an estimated alt is next logged
in, the dashboard checks the estimate against the real numbers and shows the track record on the alt's hover card,
noting when ATT was updated in between.

**More views.**
- **History:** a chart of every character's progress over time. Saves made with different ATT settings are never
  joined; a switch above the chart chooses which setting to show for everyone. Clicking a save shows its numbers and can delete it from the dashboard, with Undo; the game's file isn't touched.
- **Talents (Forever):** a levelling planner with draft builds per spec, the next talent to take and a build editor.
- **Sets and Weapons:** every item set and weapon look with how much of it the account has, counted the way ATT is
  set up (per look or per item), with a 3D preview.
- **Hunting lists:** the looks still to collect per zone from zone drops and rare mobs, with drop rates from the
  player's own kills.
- **Camping (Forever):** park unused alts where a rare mob spawns that drops something worth selling. For each alt, the page
  recommends up to five rares it can kill easily in zones it has visited, ordered by average gold per kill, or you pick
  any rare by hand. A card shows the rare's drops, spawn map and a `/way` line, and whether the alt is parked there yet.
  Rare details come from Wowhead. Asking prices come from AzerothAuctions once you've confirmed your region and realm
  type, with your own Auctionator scans as backup. There are no timers or reminders.
- **Crafting:** what your crafters can make for your alts.
- **Storage:** which alt stores which materials, and the mail to send.

**In game.** A minimap button and `/gah` commands: save now, ignore characters (e.g. a bank alt), an item scan for the
Sets pages, alts shown on the world map, alt upgrades on item tooltips (with GearQuest), a mail checklist, and a
notice when a newer version is out.

Technical detail is in [Architecture](architecture.md).
<!-- SUMMARY:current-state:END -->

---

## What's in Progress

<!-- SUMMARY:in-progress:START -->
Nothing currently in progress.
<!-- SUMMARY:in-progress:END -->

---

## Further Reading

- [Architecture](architecture.md) — Technical reference: architecture, subsystems, feature inventory, and ADR index.
- [ADRs](adr/) — Architectural decision records: the why behind key technical choices.
- [PRDs](prd/) — Product requirement documents: the history of what was planned and why.
