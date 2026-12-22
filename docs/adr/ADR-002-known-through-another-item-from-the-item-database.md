# ADR-002: Mark "known through another item" (k = 1) from the item database, and never lower a saved k

## Status

Accepted

## Context

The item database saves, for every wearable item, whether its look is collected: `k = 2` for the item's own look,
`k = 1` for the same look collected through another item, `k = 0` for not collected. The addon asked the game for
`k = 1`: it fetched every source of the item's look (`C_TransmogCollection.GetAllAppearanceSources`) and checked each
one with `PlayerHasTransmogItemModifiedAppearance`.

On the player's Forever client no item was ever saved with `k = 1` (0 of 10,841). Brave's Axe stayed at `k = 0` even
though the collected Worn Battleaxe has the same look (appearance 65038). The issue guessed the shared-look lists come
back empty at logout. Counts saved at a real logout (issue #8) showed they don't: 9,358 lists were asked for and none
was empty. Instead, the game never reported another item's source as collected. On Forever the collected check only
recognises an item's own source.

## Decision

After every refresh (at logout and at the end of a scan), the addon marks `k = 1` itself. It gives `k = 1` to every
saved item with `k = 0` that shares an appearance ID with a saved item at `k = 2`. The game's own answer is still asked
for and still counts when it gives `k = 1`.

The refresh now only ever raises a saved `k`. A game answer of 0 does not undo a `k = 1` set from the item database.
Without that rule the value would flip between 0 and 1 at every logout.

## Alternatives Considered

- **Keep trusting the game's answer.** Rejected: it never gives `k = 1` on Forever, so 294 of the player's items were
  undercounted.
- **Fix it only on the dashboard.** `sets.js`, `hunting.js` and `craft-looks.js` already work it out from the
  appearance ID, but the Weapons view and the addon's own counts (`/gah scanitems status`, the options window) read the
  saved `k` directly. Fixing the saved value fixes every reader at once.
- **Ask ATT's saved collection for each source.** ATT's `Sources` table uses Forever's own source numbers and only
  knows sources the player collected. It doesn't list the other sources of a look, so it can't answer the question.

## Consequences

- On the player's data, 294 items became `k = 1`, and collected looks went from 577 to 871.
- `k = 1` is only as complete as the item database: a look collected only through an item the database doesn't hold
  isn't marked.
- A saved `k` never goes down. If a look were ever removed from the collection, the saved value would stay too high
  until a full rescan (`/gah scanitems full`).
- `/gah lookcheck <itemID>` and the shared-look counts in `/gah timings` stay available to recheck the game's answers
  after a client update.
