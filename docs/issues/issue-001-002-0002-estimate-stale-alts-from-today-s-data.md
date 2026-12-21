# Issue #0002: PRD-001: Estimate stale alts from today's data

**Status:** open
**Type:** AFK
**PRD:** [PRD-001](docs/prd/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/2

## Acceptance Criteria
- [ ] A standalone estimate module returns per-row gains, overall gain, collected thing keys, a by-kind breakdown and `estimable` + reason for one character, from its saved record, the account-wide log and its count mode.
- [ ] A logged collection newer than the character's last save that is on one of its zone/instance/profession missing lists adds 1 to that row, to every ancestor row, and to the overall progress; one that is on no list adds nothing; totals are unchanged.
- [ ] A bulk entry since the save, an older ATT version than the newest installed, a save older than the log's start, or no saved missing lists/filters each make the character not estimable with that reason.
- [ ] JS tests cover the points above with hand-built characters and logs, including a sub-zone > zone > continent chain, ignored characters, and a second WoW account's log not affecting the first.
- [ ] A `--real` pass over the player's saved file checks that no estimated row's progress exceeds its total.
- [ ] The Table, totals and the All characters column use estimated progress for estimable stale alts; estimated cells are visibly styled differently; the hover card shows saved → estimated and the breakdown.
- [ ] The "needs a login" chip lists only alts that can't be estimated, each with its reason; History and the trend line are unchanged.
- [ ] `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->
