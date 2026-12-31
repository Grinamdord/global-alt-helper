# ADR-011: Match old History saves to an ATT setting by their total, and show one setting at a time

## Status

Accepted

## Context

Since ADR-007 every History save records ATT's mode and expansion filters, and the chart drew a line per setting. Earlier
saves recorded none and became an "older saves" line. Nearly every character would have ended up with two lines although
its settings never changed: on Forever, all 24 characters' old saves were made with every expansion on. The extra lines
crowded the legend, and lines with another setting squashed the chart's scale.

## Decision

- The dashboard gives a save without recorded settings those its total matches (`guessSettings` in `model.js`): the nearest
  total within 10%. It goes from the newest save back, comparing first with the character's own settings as of the next
  later save, then with settings recorded on any character. A save that matches none stays unknown.
- Matched saves are marked `guessed`, and their card says the setting goes by the total. Nothing is written to a saved file.
- The chart shows one setting at a time, with one line per character. A picker appears when there is more than one; it starts
  on the setting most characters have.
- ATT's Solo label holds the class name ("Priest Unique Mode"). It is read as "Solo", so one setting covers all characters.
- The hover card's progress and ATT's update size compare only saves with the same setting, matched ones included.

## Alternatives Considered

- **Joining every old save to the "all expansions" line.** Rejected, as in ADR-007: four Retail characters have old saves with
  only Wrath counted.
- **All settings on one chart, the others hidden in the legend.** Rejected by the user in favour of the picker.
- **A fixed total per setting.** Rejected: each ATT update moves the totals, by up to 7% between two saves so far.

## Consequences

- In the player's saves the other settings' totals differ by at least 17%, so 10% tells them apart. An old save with
  another setting but a similar total would join the wrong line; it can be deleted from the chart.
- An ATT update that moves a total by more than 10% between two old saves would leave the earlier ones unknown.
- Until some character has a save with recorded settings, nothing is matched and all saves share one line, as before 0.6.
