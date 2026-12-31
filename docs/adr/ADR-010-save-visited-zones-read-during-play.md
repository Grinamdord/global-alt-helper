# ADR-010: Save the visited zones, read from the game's map during play

## Status

Accepted

## Context

The Camping page only recommends rares in zones a character has been to (PRD-004). Until issue #31 the dashboard worked
those zones out from the logout zone and known flight paths, which finds only some of them. The game keeps every
character's explored areas, so earlier visits count too. Several game calls answer wrongly while logging out (gold,
equipped items, heirlooms: ADR-006), and nobody was found to use this one at that moment.

In the first in-game test the game also showed three map pieces as explored for characters that had never been there:
Stormwind City, Dalaran and Moonglade. Three characters of both factions, levels 1 and 14, all had exactly these.

## Decision

- `Visited.lua` reads `C_MapExplorationInfo.GetExploredMapTextures` for every map a few seconds after entering the world,
  and for the current map on a discovery or zone change. Nothing is read at logout: `GlobalAltHelper.lua` only writes the
  list, plus the logout zone, to `characters[key].visited`.
- The list only grows: a visit can't be undone, and an empty or failed read must not erase anything. Without an earlier
  list, one is started only after a complete read that found something.
- The three pieces shown to everyone are skipped by map, size and position (`ALWAYS_SHOWN`).
- A saved list replaces the dashboard's flight-path guess. Characters without one keep the guess.
- Only on Forever. The Camping page isn't on the Retail tab, and Retail's always-shown pieces aren't known.

## Alternatives Considered

- **Reading at logout.** Rejected: an answer that is wrong at that moment would only show up as missing zones.
- **AllTheThings' own list of explored areas.** Rejected: it mostly fills up as areas are explored with ATT installed, so
  earlier visits can be missing.
- **Counting a zone only from two explored pieces on.** Rejected: a character that has just entered a zone has one.

## Consequences

- Checked in game on Forever after a `/reload`, a logout and a quit. The writing is part of 15 to 39 ms per logout.
- A character that has only been inside Stormwind doesn't get Elwynn Forest, and Moonglade is saved only by logging out
  there. Moonglade has no rares.
- A game update that adds another always-shown piece would put a wrong zone on every character's list, and because the list
  only grows it would have to be removed from the saves as well. A zone that turns up on characters that were never there
  is the sign.
- A character deleted and made again under the same name keeps the old zones until it is forgotten (`/gah forget`).
