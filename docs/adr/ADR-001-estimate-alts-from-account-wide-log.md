# ADR-001: Estimate alts from the account-wide log and missing lists, not by logging in or by swapping ATT state

## Status

Accepted

Amended 2026-12-23: an ATT update no longer stops an estimate (see Decision and Alternatives Considered).

## Context

The dashboard's numbers for a character are only as fresh as its last logout. When another character collects
something account-wide (an appearance, a pet, a mount, a recipe), every alt that can use it falls behind, and the only
way to refresh it was to log into each alt in turn. The player has around 20 characters.

The player asked whether a program could log each character in and out to refresh the numbers. Research on
2026-12-21 (ATT 5.5.8) found that ATT keeps every character's own state (quests, achievements, reputations, spells,
titles, flight paths, exploration, professions) in its account-wide saved data, so the logged-in character can read
every alt's state. It also found that an alt's own state cannot change while it is logged out; only account-wide
collections made on other characters can, and GlobalAltHelper already logs those, along with every character's
missing lists per zone, dungeon/raid and profession.

## Decision

The dashboard estimates a stale alt's numbers itself. A logged account-wide collection made after the alt's last save
that sits on one of the alt's missing lists raises that row, every ancestor row and the overall progress by one.
Totals never change. Estimated numbers are always marked as estimates, never shown as ATT's own count, and an alt the
dashboard cannot estimate (a bulk log entry, a save from before the log began) keeps the "needs a login" flag. The
estimate lives in one standalone dashboard module with plain inputs and outputs.

An alt last scanned with an older ATT version than the newest one any shown character was scanned with is still
estimated. It is marked as on an older ATT in a separate note next to the "needs a login" count, not counted in it,
and the note gives the update's size when it is known: the change in overall total between a character's last
snapshot on the old version and its first on the new one (the addon records the ATT version in a history snapshot
when it changes). An accuracy check whose base save and next scan straddle an ATT update is marked as such and still
counts in the hit rate.

## Alternatives Considered

- **A program that logs characters in and out automatically.** Rejected: software driving the game client unattended
  breaks Blizzard's Terms of Service and risks the account. An addon cannot do it either: addons do not run on the
  character select screen and logging out is a protected action.
- **Swapping an alt's saved data into ATT so ATT recomputes it in game.** Most of ATT's per-character "collected"
  checks read one table that could be swapped, but ATT caches class and race filter results on every object, captures
  the profession tables at load, reads the live character level, and would write any game event during the swap into
  the alt's data. That is the same class of bug as incident-004 (ATT's numbers wrong until `/reload`). Rejected as too
  fragile; kept only as a fallback if estimates prove too inaccurate.
- **Keep the "needs a login" flag and only make logins faster.** Still one login per alt; doesn't remove the chore.
- **Stop estimating any alt scanned with an older ATT version** (the original rule, dropped 2026-12-23). One ATT
  update on one character paused every other alt until each logged in, which brought the chore back. ATT updates
  change totals slightly, but they don't change which things an alt has collected, so the gains an estimate adds stay
  right. A rule that paused only on large updates was also dropped: the size isn't known until a character has been
  scanned on both versions, so the rule couldn't be applied consistently.

## Consequences

- Most alts no longer need a login to show current numbers; on the player's real data, 15 of 18 shown alts were
  estimated after the first slice.
- Estimates depend on the missing lists and the account-wide log being saved; anything outside them (World Drops,
  vendor groups under no zone, shared looks in Unique mode) needs further work (PRD-001 issues #3 and #4) and is
  undercounted until then.
- Heirlooms cannot be matched yet: the log holds the item ID while ATT keys heirlooms by a different ID.
- An accuracy log (PRD-001 issue #6) compares each estimate with the next real scan, so the decision can be revisited
  with evidence.
- After the amendment, an older-ATT alt's totals can be slightly off until its next login. On the player's data, ATT
  5.5.8 to 5.5.9 changed Humaan-Paladin's total by +27 (5 rows) and Dwarph-Shamaan's by +29 (8 rows), about 0.25%.
  The gains an estimate adds are unaffected.
