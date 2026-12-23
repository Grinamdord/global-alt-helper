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
ATT's own count. A character that can't be estimated (for example after an ATT update) still "needs a login".

Example:

`
saved 506 / 7466, +6 since (5 appearances, 1 pet)  ->  estimated 512 / 7466
`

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
