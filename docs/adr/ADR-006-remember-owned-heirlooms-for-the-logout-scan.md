# ADR-006: Remember owned heirlooms and put them back in ATT's list at logout

## Status

Accepted

## Context

ATT asks the game each time whether an heirloom is unlocked (`C_Heirloom.PlayerHasHeirloom`) and keeps no copy of the
answer. While the game quits or logs out to the character screen it answers "no" for every heirloom, but not during a
`/reload`. The logout scan runs at that moment, so on Retail those saves held 203 fewer collected things than a
`/reload` save (issue #25).

## Decision

- The addon keeps an account-wide list of owned heirlooms, `db.heirlooms = { [itemID] = true }`. It is read 5 seconds
  after entering the world, on `HEIRLOOMS_UPDATED`, and from ATT's own entries whenever the game says yes.
- The list only grows: an heirloom can't be lost, and a "no" may only mean the game's data isn't loaded.
- Just before ATT's update pass, `ResetTree` in `MissingList.lua` sets `collected` on ATT's entry for each heirloom that
  is on the list and that the game denies. ATT then counts it itself, so the percentages, missing lists and counts per
  type stay in step.
- `/gah timings` shows how many entries were put back at the last logout.

## Alternatives Considered

- **Correcting the finished totals.** Rejected: every row, list and type count would need the same correction, and it
  would have to repeat ATT's filter rules.
- **Keeping the previous save's numbers when they drop.** Rejected: real drops happen (an ATT update, changed settings),
  and new things collected in the same session would be lost.
- **Replacing the game's function.** Not possible: ATT keeps its own reference to it from when it loads.

## Consequences

- In game on Retail, a `/reload` save, two quits and one logout to the character screen gave 93,568 / 174,993 each, with
  the same numbers in every row. Forever's `/reload` and quit saves also match; ATT counts no heirlooms there.
- The number in `/gah timings` (268) is higher than the 203 things ATT counts, because ATT's list also has heirloom
  entries that don't count for the character.
- This is one of the few places where the addon writes to ATT's own entries. It only happens for heirlooms the game
  denies.
- On an account whose heirlooms were never read, quitting within about 5 seconds of the first login can still give one low
  save.
- It covers heirlooms only. If ATT starts reading another kind of thing live from the game, a quit save can drop again;
  comparing a quit save with a `/reload` save shows it.
