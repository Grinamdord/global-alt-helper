# ADR-007: Record ATT's settings and changed type counts on every History save

## Status

Accepted. How the dashboard draws the lines was changed by
[ADR-011](ADR-011-match-old-history-saves-to-a-setting-by-total.md); what the addon saves is unchanged.

## Context

ATT's mode and expansion filters change what it counts: the same character has 174,993 things with every expansion on and
12,135 with only Midnight. History joined such saves into one line, and it couldn't follow the Thing type filter (issue #18).
Every logout adds a save, and the game loads the whole file at every login, so a save must stay small.

## Decision

- Every History save holds ATT's mode label (`m`) and its expansion filters (`x`: "all" when ATT filters nothing, else the names
  that are on). The addon only reads these settings.
- Counts per type (`k`) use the text format of ADR-005. The first save with counts holds every row, later ones only what
  changed. After a save whose count failed, the next one holds every row again.
- A row that disappears is saved as 0 / 0, both in `rows` and in `k`.
- The dashboard gives a character one line per combination of mode and expansion filters. Saves without recorded settings
  form a line of their own.
- The hover card's progress still counts those older saves, but never mixes two saves with known, different settings.

## Alternatives Considered

- **Settings only when they change,** as ATT's version is stored. Rejected: deleting a save on the dashboard would lose them for
  every later save, and the repeated text costs next to nothing.
- **Every count on every save.** Rejected: about 26 KB per Retail save.
- **Joining older saves to the "all expansions" line.** Rejected: some of them were made with other filters.

## Consequences

- Each character's line breaks once, at its first save with this version.
- On Retail the first save adds about 26 KB. Switching to one expansion added 3 to 7 KB, and switching back about 32 KB.
- Only the mode label and the expansion filters are compared. Other ATT options that change the counts without changing the
  label still end up on the same line.
- The addon writes these fields and the dashboard rebuilds rows from them, so both must change together.
