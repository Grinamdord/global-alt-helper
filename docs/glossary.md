# Glossary

## Missing list

For one character, the things ATT still counts as missing in one zone, dungeon/raid or profession, saved at each
logout under the same headings ATT shows. A sub-zone's things are on the sub-zone's own list, not on its parent's.
One more list, "outside any row", holds what ATT's overall number counts but no row does (World Drops, crafted items,
vendors listed under a continent, professions the character hasn't learned). All of a character's lists together add
up to its overall missing count.

See also: Estimate.

---

## Account-wide log

The record, shared by every character of one WoW account, of what each play session collected in the categories ATT
counts account-wide (appearances, pets, mounts, toys, recipes and so on), with who can use each thing. A session that
collects too much to list (for example an ATT refresh) is recorded as one bulk entry instead.

See also: Estimate.

---

## Estimate

A character's numbers worked out by the dashboard instead of scanned by ATT: its last saved numbers plus every entry in
the Account-wide log since its last save that is on one of its Missing lists. Always shown as an estimate, never as
ATT's own count. A character that can't be estimated (for example a save from before the log began) still "needs a
login". An ATT update does not stop an estimate: the character is marked Older ATT instead.

Example:

`
saved 506 / 7466, +6 since (5 appearances, 1 pet)  ->  estimated 512 / 7466
`

See also: Older ATT.

---

## Older ATT

A character last scanned with an older ATT version than the newest one any shown character was scanned with. Its
Estimate still counts its gains correctly, but its totals may be slightly off, because the update can add or remove
things that only a fresh scan picks up. It is shown with a separate note, not as "needs a login", and the note gives
the update's size when it is known: the change in total for a character scanned on both versions.

Example:

`
13 on older ATT  -  ATT 5.5.9 changed Humaan-Paladin's total by +27 (+0.2%)
`

See also: Estimate.

---

## Shared look

In ATT's Unique mode, one appearance worn by several items: collecting any of them counts the others of the same
armour or weapon type and slot as collected too. In Completionist mode each item counts on its own. An Estimate
credits shared looks only for characters in Unique mode.

See also: Estimate.

---

## Known through another item

An item whose own look isn't collected, but whose look is collected through a different item that shares it (saved
as `k = 1`; `k = 2` means the item's own look is collected). It counts as collected anywhere a Shared look counts.

See also: Shared look.

---

## Item catalog

The list of every wearable item's fixed details (name, slot, levels, look) that ships with the addon, built once from the maintainer's own item scan. It holds nothing about any player's collection. A new player's item database is filled from it instead of being downloaded item by item from the game server, and only items missing from it are fetched.

See also: Known through another item.

---

## Thing type

The kind of thing ATT counts, under ATT's own names: Achievements, Quests, Appearances (Transmog), Mounts, Battle
Pets, Toys, Titles, Reputations, Recipes, Flight Paths, Decor and so on. Achievement criteria count as Achievements;
anything that matches none of ATT's types is "Other". A game tab only offers the types its saved data contains.

See also: Filter bar.

---

## Filter bar

One set of choices per game tab (Retail, Forever): which expansions and which Thing types to count. It applies to
everything on that tab at once (Table, hover cards, missing lists, History), so every page shows the same numbers,
and the tab remembers it. It can only narrow down what ATT counted at logout, never bring back what ATT left out.

See also: Thing type, Outside any expansion.

---

## Outside any expansion

What ATT's overall number counts beyond the zone, dungeon/raid and profession rows: World Drops, things that belong to
a whole continent rather than one of its zones, and so on. It is a choice of its own on the Filter bar, because these
things have no expansion. Rows whose expansion simply wasn't saved are not part of it: they are "Unknown expansion".
The Forever tab has two choices instead: "Classic" is every original zone, dungeon and raid, "Forever" only the ones
added for Forever.

See also: Filter bar.

---

## Deleted save

A History save the user has hidden on the dashboard. It leaves the chart, the hover card's trend line and the update
size, but the game's saved file is never changed, the Table is unchanged, and Undo brings it back. Each game tab keeps
its own list.

See also: Filter bar.

---

## History line

One character's saves made with the same ATT settings (its mode and its expansion filters), joined on the History chart.
The chart shows one line per character, for the ATT setting chosen above it. Saves from before the settings were recorded
join the setting their total matches; those that match none are under "Unknown". The Account record has a History line of
its own.

See also: Deleted save, Filter bar, Account record.

---

## Account record

What ATT counted for the whole WoW account at the newest logout in its Account Mode: overall, rows, Missing lists and a
History of its own. There is one per WoW account, whichever character logged out, and it is never mixed with the
characters' own (Solo) numbers. The Filter bar's Solo | Account switch chooses which of the two is shown.

See also: History line, Filter bar.

---

## Camping spot

The place where one rare mob spawns, picked because the rare is easy to kill for the character and drops things worth
selling. A character is parked (logged out) there; the player logs in, kills the rare if it is up, and moves on. It is
a check of a minute or two, not a place to farm ordinary mobs.

See also: Camping character.

---

## Camping character

A character the player has flagged for camping, usually an alt that isn't being levelled. It has at most one Camping
spot, and each spot normally has one character, since two would be waiting for the same rare. It is "on the way" until it
logs out in the spot's zone, then "parked".

See also: Camping spot.

---

## Visited zone

A whole zone the dashboard knows a character has been in. Camping spots are only recommended in these. What is known can
be less than where the character has really been, so a zone that isn't on the list is "not known to be visited", never
"not visited".

See also: Camping spot.

---

## Gold per kill

What one kill of a rare is worth to a character on average: each drop's chance times what it sells for, added up. A drop that
hardly sells at the character's auction house counts at what a vendor pays. A drop whose chance isn't known is left out, so the
real value can be higher.

See also: Camping spot.
