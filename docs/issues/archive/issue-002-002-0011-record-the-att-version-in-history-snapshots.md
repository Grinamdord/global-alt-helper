# Issue #11: Record the ATT version in history snapshots

**Status:** closed
**Type:** HITL
**PRD:** [PRD-002](docs/prd/archive/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/11

## Acceptance Criteria
- [x] When the addon appends a history snapshot, it adds `v = "<ATT version>"` only when that version differs from the most recent earlier snapshot that records one, or when no earlier snapshot records one; recording stays behind the existing `pcall`
- [x] The dashboard keeps `v` on each snapshot when loading history, including when histories from several saved files are merged by timestamp
- [x] History without `v` still shows unchanged in the hover card, trend line and History chart
- [x] Verified on the real saved file after a login: the newest snapshot has `v`, and a second save on the same ATT version doesn't add it again

## Parallelization

- **Batch 1** (own worktree/sub-agent; do these in order if more than one is listed): When the addon appends a history snapshot, it adds `v`...; Verified on the real saved file after a login...
- **Batch 2** (own worktree/sub-agent; do these in order if more than one is listed): The dashboard keeps `v` on each snapshot when loading history...; History without `v` still shows unchanged...

## Blocked by
None - can start immediately

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-24 — Session start
Files explored: addon/GlobalAltHelper/GlobalAltHelper.lua (RecordHistory ~724, GetATTVersion ~780, WriteCharacter ~1104), web/model.js (historyOf), web/app.js (history merge by ts keeps whole snapshot objects), web/history.js (uses `v` for chart values), tests/js/test-estimate.js (model tests)
Decisions made: in-game check by repointing the AddOns junction to the PRD-002 worktree, then back (user). RecordHistory takes the version from its caller (it is defined above GetATTVersion). Dashboard name for the field is `attVersion`, since history.js already uses `v`.
Blockers: none. Built: RecordHistory(db, key, result, attVersion) adds `v` only on a version change (or first recorded); WriteCharacter passes GetATTVersion() inside the pcall. model.js historyOf keeps it as `attVersion`. Tests: 2 new model tests; 43/43 normal and --real; RecordHistory exercised under fengari (v on first, change, and pre-version history; none on same/unknown). Manual review: no findings. Junction repointed to this worktree for the in-game check (2026-12-24); must be pointed back to C:\Users\mlind\Desktop\GlobalAltHelper\addon\GlobalAltHelper afterwards.
HITL (2026-12-24): user played in game with the junction repointed. Saved file, Humaan-Rowgue: 06:00 no v (old code, before reload), 06:08 v = "5.5.10" (first save on new code), 06:29 no v (same version). Dashboard model on real data reads attVersion 5.5.10 on the 06:08 point. Junction pointed back to the main folder afterwards.
