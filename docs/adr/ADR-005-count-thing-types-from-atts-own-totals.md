# ADR-005: Count Thing types from ATT's own totals, saved as text

## Status

Accepted

## Context

The dashboard's Thing type filter (PRD-003) needs collected / total per type for every zone, dungeon/raid and profession
row, for the things outside every row and for the overall number (issue #16). ATT only gives one number per row. A Retail
save covers about 175,000 things, a logout may grow by at most 2 seconds, and the saved file may hold at most 262,144
different values (ADR-004), of which Retail already uses about 170,000.

## Decision

- Right after ATT's update pass, `TypeCounts` in `MissingList.lua` walks ATT's Main List once, complete branches included.
  A group's own share is its total minus what its children added to it. The walk never asks ATT whether a thing is
  collected.
- A row's counts include the rows inside it, as ATT's own numbers do (a zone includes its sub-zones). The rows inside no
  other row, plus the outside counts, add up to the overall.
- Counts are saved under the missing lists' short id-field codes, not type names. `web/thing-types.js` turns codes into types.
- A share that isn't a thing of its own goes under `?`, which the dashboard shows as "Other". `/gah timings` says how many
  there were, so a change in ATT's counting shows up.
- They are saved in the character's record as text, one string per section:
  `types = { all = "q=5/12,v=3/80", o = "...", z = "mapID:q=5/12;mapID:...", i = "...", p = "..." }`.

## Alternatives Considered

- **Asking ATT for each thing's collected state.** Rejected: that is the slow part of ATT's own pass, and the sums could
  differ from the numbers shown.
- **Counting inside the missing-list walk.** Not needed: that walk skips complete branches, and the separate walk is fast
  enough. It stays the first thing to try if the count gets too slow.
- **Saving type names.** Rejected: correcting the mapping would then need a new logout on every character.
- **Saving tables of numbers.** Rejected: more to write, load and count toward the file's limit.

## Consequences

- In game on Retail the walk took 0.54 to 0.58 s. The logout save averaged 8.0 s over two, against 7.0 s over three before.
- Every row and the overall added up to ATT's numbers on the two characters saved so far, one per game, and what is missing
  per code equals the missing lists exactly.
- A character has no counts until its next logout with this version.
- The counts are only as good as ATT's totals at that moment. Retail saves made by quitting the game held fewer
  collected things than a `/reload` save, a separate and older bug fixed in issue #25 (ADR-006).
- The text format is written in `MissingList.lua` and read on the dashboard, so both must change together.
