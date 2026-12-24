# PRD-002: Keep estimating alts across ATT updates

**Status:** Complete
**Completed:** 2026-12-24
**Docs Updated:** 2026-12-24
**Date:** 2026-12-23
**Author:** Synthesized from design session with Grinamdord

---

## Problem Statement

PRD-001 lets the dashboard estimate a stale alt's numbers without logging into it. But one rule from that work
(ADR-001, before its 2026-12-23 amendment) stops estimating any alt scanned with an older ATT version than the newest
one any shown character was scanned with. So the moment the player updates ATT and logs into one character, every
other alt drops back to "↻ needs a login" until each one is logged into again, and the chore PRD-001 removed comes
back. After the ATT 5.5.8 → 5.5.9 update, 11 characters were on 5.5.8 and 2 on 5.5.0a, against 7 on 5.5.9.

The rule is also heavier than the risk it guards against. On the player's own data, the 5.5.8 → 5.5.9 update changed
Humaan-Paladin's total by +27 (11,807 → 11,834, 5 rows) and Dwarph-Shamaan's by +29 (10,750 → 10,779, 8 rows):
about 0.25%. An ATT update changes totals slightly, but not which things an alt has collected, so the gains an
Estimate adds stay right.

## Solution

An ATT update never stops an Estimate. An alt last scanned with an older ATT is still estimated and is marked
**Older ATT**:

- It leaves the "↻ N need a login" chip. That chip is kept for alts the dashboard truly can't estimate (a bulk log
  entry, a save from before the log began, no missing lists, no filters).
- A separate note next to the chip reads, for example, "13 on older ATT". Hovering it lists those alts. Their names get
  a dimmer marker than ↻.
- When it's known, the note also gives the update's size, e.g. "ATT 5.5.9 changed Humaan-Paladin's total by +27
  (+0.2%)", so the player can judge whether the older totals matter.
- To measure that size, the addon records the ATT version in a character's history snapshot whenever it changes. The
  dashboard compares a character's first snapshot on the new version with its last on the old one. Older snapshots
  record no version, so no size can be shown for the current 5.5.9 update. Sizes start with the next update.
- An accuracy check whose base save and next scan straddle an ATT update is marked "ATT updated in between" in the
  hover card. It still counts in the hit rate.

## User Stories

1. As a player who just updated ATT, I want my other alts to keep showing estimated numbers, so that I don't have to
   log into every one of them again.
2. As a player, I want the "↻ N need a login" chip to count only alts that truly can't be estimated, so that its number
   means "log into these" and nothing else.
3. As a player, I want a separate "N on older ATT" note next to that chip, so that I can see how many alts were
   scanned before the latest ATT update without mixing them up with alts that need a login.
4. As a player, I want hovering the older-ATT note to list those alts and the ATT version each was scanned with, so
   that I know exactly which ones a login would refresh.
5. As a player, I want older-ATT alts' names to carry a dimmer marker than ↻, so that I can spot them in the table at a
   glance without them looking urgent.
6. As a player, I want the note to say how much the update changed a character's total (count and percent), so that I
   can tell whether an older-ATT alt's totals are worth refreshing.
7. As a player, I want the size measured on a character actually scanned on both versions, so that the number is real
   and not a guess.
8. As a player, I want no size shown when none can be measured (as for the current 5.5.9 update), so that the note
   never shows a made-up number.
9. As a player, I want the size to describe the newest ATT version, so that an older update doesn't overwrite it.
10. As a player, I want an older-ATT alt's hover card to say it was scanned with ATT X and ATT Y is newer, so that I
    understand why it's marked.
11. As a player, I want an alt that is both on an older ATT and unestimable for another reason to stay in the
    needs-a-login chip with that other reason, so that the real blocker is what I see.
12. As a player, I want estimated numbers on older-ATT alts to stay marked as estimates, as they are today, so that I
    never mistake them for ATT's own count.
13. As a player, I want the addon to record the ATT version in a history snapshot only when it changes, so that the
    saved file barely grows.
14. As a player, I want existing history (with no version recorded) to keep working unchanged in the hover card, trend
    line and History chart, so that nothing breaks for old data.
15. As a player, I want an accuracy check that spans an ATT update to say "ATT updated in between" on the hover card's
    last-check line, so that I can see why a check might be off.
16. As a player, I want such checks to still count in the hit rate, so that the hit rate reflects every estimate the
    dashboard actually showed.
17. As a player, I want alts on the newest ATT version to show nothing new, so that the note only appears when it
    applies.
18. As a player who has never updated ATT across characters, I want no older-ATT note at all, so that the toolbar stays
    clean.
19. As a player, I want ignored characters to stay out of the older-ATT note and its count, exactly as they stay out of
    the needs-a-login chip, so that hidden alts don't clutter it.
20. As a player whose characters come from more than one saved file, I want the newest ATT version taken across every
    shown character, as today, so that an alt is compared against the newest ATT I've actually used.

## Implementation Decisions

- **Addon, history snapshot.** When appending a snapshot, the addon adds `v = "<ATT version>"` only when that version
  differs from the character's previous snapshot's version, or when no earlier snapshot records one. A snapshot without
  `v` means "same as the last snapshot that had one, or unknown". Recording stays behind the existing `pcall`, so a
  failure never blocks the save. The saved-data shape becomes `history[key] = [{ ts, d, p, t, rows, v? }]`.
- **Estimate module.** The `version` block reason is removed. An alt scanned with an older ATT than
  `newestAttVersion` is estimated like any other and its result carries an older-ATT flag with its scanned version and
  the newest version. The remaining block reasons (no-log, before-log, no-lists, no-filters, bulk) are unchanged. The
  module keeps plain inputs and outputs.
- **New ATT-update-size module** (standalone, plain inputs and outputs, like the estimate module). Input: the shown
  characters' histories (with `v` where recorded) and the newest ATT version. Output: either nothing, or
  `{ from, to, character, delta, percent }` for the newest version. A character qualifies when its history has a
  snapshot on the newest version and an earlier one on a different recorded version. The size is the difference in
  overall total (`t`) between the last snapshot on the old version and the first on the new one. When several
  characters qualify, one is chosen predictably (the first by character order) and the others are ignored.
- **Model.** The ATT-version reason no longer marks a character as stale. Each shown character on an older ATT gets an
  older-ATT flag (its version and the newest). The model exposes the list of older-ATT characters and the update size
  from the new module. The history loader keeps `v` on each snapshot, including when histories from several files are
  merged by timestamp. The `newestAttVersion` function stays the single source for "older than the newest".
- **Dashboard.** A new note sits next to the needs-a-login chip, shown only when at least one shown character is on an
  older ATT: "N on older ATT", plus the update size when known. Hovering or focusing it lists those characters with
  their scanned version. Older-ATT characters get a dimmer name marker than ↻. The needs-a-login chip drops its
  "ATT updated" signal text and counts only characters that can't be estimated.
- **Accuracy log.** A pending check stores its base save's ATT version. When the check resolves and the new save's
  ATT version differs, the check is marked as spanning an ATT update. It still counts in the hit rate. The hover card's
  last-check line adds "ATT updated in between" for marked checks. Checks already in the store have no version and are
  treated as not spanning an update.
- **ADR-001** is amended (2026-12-23) rather than superseded. The glossary has a new **Older ATT** entry, and its
  Estimate entry no longer cites an ATT update as a blocker.

## Issues

| Status | # | Issue | Description | Blocked by |
|--------|---|-------|-------------|------------|
| ✅ | 001 | [#10](https://github.com/Grinamdord/global-alt-helper/issues/10) | Older-ATT alts keep their estimate and get their own note | — |
| ✅ | 002 | [#11](https://github.com/Grinamdord/global-alt-helper/issues/11) | Record the ATT version in history snapshots | — |
| ✅ | 003 | [#12](https://github.com/Grinamdord/global-alt-helper/issues/12) | Mark accuracy checks that span an ATT update | — |
| ✅ | 004 | [#13](https://github.com/Grinamdord/global-alt-helper/issues/13) | Show the ATT update's size in the older-ATT note | [#10](https://github.com/Grinamdord/global-alt-helper/issues/10), [#11](https://github.com/Grinamdord/global-alt-helper/issues/11) |

---

## Issues & Backlog Reconciliation

### Related Open Issues

- **#9: Ship a prebuilt item catalog so new players skip the item scan's server fetch** (quick issue, no PRD).
  Unrelated initiative (the item scan, not estimates or ATT versions). No dependency in either direction.

### Issue Consolidation Notes

None. The only open issue belongs to a different initiative and should stay separate.

## Testing Decisions

- A good test drives a module only through its public inputs and outputs (saved records, logs, histories, stores) and
  checks what the player would see (estimable or not, the flags and sizes returned, the hover text). It does not
  check internal helpers.
- **Estimate module.** An older-ATT alt is estimated, with the right gains and the older-ATT flag. Each other block
  reason still blocks, including on an older-ATT alt. An alt on the newest version carries no flag. This replaces the
  existing "older ATT than the newest" test, which expects the `version` block.
- **ATT-update-size module.** The size comes from a qualifying history pair (+27 on 11,807 → 11,834 gives +0.2%). No
  size without version-tagged snapshots. No size when no character has been scanned on both versions. Only the newest
  version is reported when the history spans several updates. Which character is chosen is predictable.
- **Model.** Older-ATT alts are no longer stale and are listed as older-ATT. An alt that is unestimable for another
  reason stays stale with that reason. Ignored characters are excluded. `v` survives history loading and merging.
- **Accuracy log.** A check spanning an ATT update is marked, and the hover line says so. It still counts in the hit
  rate. A check without a stored version is unmarked.
- **Real-data pass.** The existing `--real` pass is extended to report the older-ATT count and confirm that no alt is
  stale only because of its ATT version.
- **Prior art:** the estimate tests and model tests in the existing estimate test file, the accuracy test file, and the
  `--real` mode of the test runner, which loads the player's saved file.
- The addon's snapshot change gets no automated test (by choice). It is verified on real data after a login, by
  checking that the newest snapshot has `v` and an unchanged-version save doesn't add it.

## Out of Scope

- Any auto-logger or in-game automation to refresh alts (Blizzard Terms of Service).
- Correcting an older-ATT alt's totals by the measured update size. The size is shown, never applied.
- Pausing estimates on large updates. Dropped in the design session (see ADR-001's Alternatives Considered).
- Backfilling ATT versions into history saved before this change, so the current 5.5.9 update has no size.
- Showing a size per character, or for updates older than the newest.

## Further Notes

- The design decisions came from a `/grill-with-docs` session on 2026-12-23, started from a quick issue ("ATT update
  pauses every alt's estimate until each logs in") that was stopped because it contradicted ADR-001.
- Humaan-Rawrrior's total flickers between 11,186 and 11,187 without any ATT update. A size check that compared only
  consecutive snapshots would pick up noise like this, which is one reason the size is tied to a recorded version
  change.
- The work was done on branch `prd-002-keep-estimating-across-att-updates` (first named `att-update-rule-docs`), in
  a separate worktree, because the main folder was shared with another session.

## ADR References

* ADR-001: Estimate alts from the account-wide log and missing lists, not by logging in or by swapping ATT state
  (amended 2026-12-23 for this PRD: an ATT update no longer stops an estimate; the alt is marked Older ATT)
