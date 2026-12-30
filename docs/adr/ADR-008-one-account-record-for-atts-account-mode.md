# ADR-008: Save Account Mode logouts to one account record, apart from the characters

## Status

Accepted

## Context

In ATT's Account Mode the numbers cover the whole WoW account, not the character that logs out. The addon saved them as that
character's record anyway, so its solo numbers, missing lists and History were overwritten (issue #19). On Retail that means
93,568 / 174,993 instead of 50,599 / 81,623 for the same character.

## Decision

- A logout in Account Mode is saved to `account = { record, history }`, a field of its own in the saved file. The record has the
  same shape as a character's, without anything about a character. The character's record, missing lists and History stay as
  its last Solo logout left them; only its gold, location, XP, level and talents are refreshed.
- The mode is read from ATT's own flag (`app.MODE_ACCOUNT`), never from its label. Debug Mode saves as before.
- The account record holds every profession that has something to collect, without skill levels.
- The account-wide log uses the player's own sharing settings in Account Mode, because ATT marks everything as shared there.
- The dashboard builds the Account view with the same code as a character's column (`accountData` in `web/model.js`). With
  several WoW accounts the newest account record is shown, with its own History.

## Alternatives Considered

- **An "Account" entry among the characters.** Rejected: the map, crafting, inventory, mail and upgrade code read that list and
  would show a character that doesn't exist.
- **Recognising the mode by its label.** Rejected: the label is translated, and says "Horde" or "Alliance" with ATT's faction
  option on.
- **Moving existing Account Mode numbers out of the characters' records.** Rejected: the solo numbers they replaced are gone, so
  the character would be left with none. They keep their warning until the next Solo logout.
- **Counting both modes at every logout.** Rejected in PRD-003: it would double the time a logout takes.

## Consequences

- A character whose first logout is in Account Mode has no column until it logs out in Solo.
- On Retail the first account record made the file about 650 KB bigger. It adds few different values, because the missing lists
  are saved as text (174,005 of 262,144 after it).
- An account's History splits by ATT's settings like a character's (ADR-007), so changing the expansion filters starts a new line.
- The addon writes the field and `web/app.js` must copy it when it merges files, so both must change together.
- Not yet seen with real logouts: the account's History line, which needs a second Account Mode save, and Forever.
