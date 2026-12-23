# Issue #0002: PRD-001: Estimate stale alts from today's data

**Status:** closed
**Type:** AFK
**PRD:** [PRD-001](docs/prd/archive/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/2

## Acceptance Criteria
- [x] A standalone estimate module returns per-row gains, overall gain, collected thing keys, a by-kind breakdown and `estimable` + reason for one character, from its saved record, the account-wide log and its count mode.
- [x] A logged collection newer than the character's last save that is on one of its zone/instance/profession missing lists adds 1 to that row, to every ancestor row, and to the overall progress; one that is on no list adds nothing; totals are unchanged.
- [x] A bulk entry since the save, an older ATT version than the newest installed, a save older than the log's start, or no saved missing lists/filters each make the character not estimable with that reason.
- [x] JS tests cover the points above with hand-built characters and logs, including a sub-zone > zone > continent chain, ignored characters, and a second WoW account's log not affecting the first.
- [x] A `--real` pass over the player's saved file checks that no estimated row's progress exceeds its total.
- [x] The Table, totals and the All characters column use estimated progress for estimable stale alts; estimated cells are visibly styled differently; the hover card shows saved → estimated and the breakdown.
- [x] The "needs a login" chip lists only alts that can't be estimated, each with its reason; History and the trend line are unchanged.
- [x] `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-21 - Plan (run-prd agent, unattended; no plan-approval gate)
Explored: `web/model.js` (markStale, usableBy, row builders), `web/app.js` (pctCell/profCell, cardHtml, staleChipHtml,
sumCells), `web/missing-view.js` (list format), `web/styles.css`, `addon/GlobalAltHelper/MissingList.lua` (KEY_CODES),
`GlobalAltHelper.lua` (LogAccountWide, ACCOUNT_WIDE_TABLES), ATT 5.5.8 class keys (Mount = mountID, Toy = toyID,
FlightPath = flightpathID, Illusion = illusionID, Heirloom = heirloomUnlockID), tests/js patterns, the real saved file.
1. New `web/estimate.js` (AttEstimate, no DOM): `estimateCharacter(raw, log, { newestAttVersion })` ->
   `{ estimable, reason, reasonText, rows: {'z:<id>'|'i:<id>'|'p:<id>': gain}, rowKinds, overall, collectedKeys,
   breakdown, countMode, matched, unmatched }`. Log kind -> thing-key prefixes: Transmog v, BattlePets pet, Mounts m,
   Toys toy, Titles t, Achievements a, Reputations rep, Quests q, Exploration x, FlightPaths f + flightpathID (old key),
   Recipes r + s, Illusions illusionID. Heirlooms: not matched (ATT keys them by heirloomUnlockID, the log by itemID).
   Zone gains climb parentMapID (continentID fallback) to every ancestor row. Exact items only (Unique-mode shared
   looks = #4), zone/instance/profession lists only (outside-any-row = #3).
2. `web/model.js`: after markStale, run the estimate per shown (non-ignored) character with its own account's log;
   zone/instance/profession cells, ch.global (Total row) and all sums use estimated progress, each estimated cell
   carrying `est: { saved, gain }`. Estimable characters lose their stale flag; non-estimable stale ones keep it plus
   `stale.blocked` (the reason). History/trend untouched (they read ch.history only).
3. `web/app.js`: estimated cells get class `est` and a "saved -> estimated (+n: ...)" tooltip; the character hover card
   shows Overall saved -> estimated and the breakdown; "≈" header marker; chip lists only non-estimable alts with reason.
   `web/styles.css`: italic + small "≈" marker for `.est` cells. `web/index.html`: load estimate.js before model.js.
4. Tests: new `tests/js/test-estimate.js` (module + model wiring + --real pass that no estimated row exceeds its total).

### 2026-12-21 - Implemented and verified (run-prd agent)
Decisions made:
- `web/estimate.js` (AttEstimate) is standalone: `estimateCharacter(raw, log, { newestAttVersion, countMode })`.
  Block reasons, first that applies: no-log, before-log, no-lists, no-filters, version, bulk. Heirlooms are not matched
  (log = itemID, ATT key = heirloomUnlockID); every other logged kind maps to its missing-list prefix (flight paths
  accept `f:` and the old `flightpathID:`). A thing logged twice counts once; it counts once per list it's on.
- `web/model.js` applyEstimates: estimated cells carry `est = { saved, gain, kinds }`; sums are marked estimated when
  any part is; estimable characters drop their stale flag; non-estimable stale ones get `stale.blocked`.
  The Table shows one sub-zone level, so a deeper sub-zone's gain shows in its ancestors' rows only.
- Styling: estimated cells are italic with a small raised "≈" and a thin dark inner edge; the header gets a blue "≈"
  before the name; cell tooltips read "Estimated 512 / 7466 — saved 506, +6 since (5 appearances, 1 pet)"; the hover
  card has an "Estimated: 506 saved → 512 estimated, +6: 5 appearances, 1 pet" line.
Self-review (manual substitution for code-review; no security boundary touched): 2 small findings fixed (a wrong
comment in estTip; count mode now overridable through opts as the AC describes). Tests: run-all 41/41, --real 41/41.
Verification on real Forever data (port 8791, headless Edge): 15 of 18 shown alts estimated (+6 to +10 each, 95
appearances + 15 pets in total, all on Zephras Isle's own list), 32 estimated cells, no estimated row over its total,
"needs a login" chip gone (was 15). With one character's ATT version patched newer in the browser, the chip lists 17
alts with "ATT updated" first.
