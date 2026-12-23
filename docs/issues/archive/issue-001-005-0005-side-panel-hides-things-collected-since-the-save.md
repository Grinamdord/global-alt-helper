# Issue #0005: PRD-001: Side panel hides things collected since the save

**Status:** closed
**Type:** AFK
**PRD:** [PRD-001](docs/prd/archive/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 005
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/5

## Acceptance Criteria
- [x] For an estimated row, the side panel leaves out the thing keys the estimate counts as collected, so its item count equals total minus estimated progress for that row.
- [x] The panel shows a short note with how many things were left out for this reason; rows without an estimate are unchanged.
- [x] Covered by a JS test; `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-22 — Plan (run-prd, unattended)
- `web/missing-view.js`: new pure helper `hideCollected(list, est)` — for an estimable character drops every listed
  thing whose canonical key is in `est.collectedKeys` (both flight path spellings match), returns `{ list, hidden }`;
  rows without an estimate (or not estimable) get the list back unchanged with `hidden = 0`.
- Panel: one `shown(cur)` step used by both the summary line and the body, so the count, the "ATT counts N missing"
  gap check and the list agree. For an estimated row the summary uses estimated progress (saved + `est.rows[kind:id]`)
  and a short note says how many things were left out as collected since the save. `sync`'s redraw signature also
  includes the row's gain and the collected keys, so a new log entry redraws an open panel.
- Tests in `tests/js/test-missing.js`: hidden keys, old flight path spelling, sub-zone things in a zone panel, not
  estimable / no estimate = unchanged, and an end-to-end check against `estimate.js` that the list length equals
  total minus estimated progress for a row whose saved list was complete.
- Verify: serve on port 8792, Playwright (Edge) opens an estimated alt's box and a fresh alt's box.

### 2026-12-22 — Implemented and verified (run-prd, unattended)
- `web/missing-view.js`: `hideCollected` + `rowGain` (pure, exported in `_t`), `shown(cur)` feeds summary and list;
  summary shows "≈" estimated progress and "N things collected by other characters since its last save are left out".
- Tests: 9 new checks in `tests/js/test-missing.js` (33 total); `node tests/run-all.js` 41/41, `--real` 41/41.
- Self-review fix: dropped a total cap on estimated progress that would have changed non-estimated rows and
  disagreed with the Table cell (model.js estCell doesn't cap).
- Verify (dashboard on port 8792, Edge via Playwright): real data's only gain is on the Zephras Isle continent row,
  which has no panel, so the data response was patched in flight to add v:302672 and pet:5005 (both logged since
  Humaan Maige's save) to every character's Elwynn Forest list and total. Humaan Maige (estimated): 15 listed =
  142 − (125 + 2), summary "≈127 / 142", note "2 things … left out", neither thing listed. Humaan Huntar (fresh): 21
  listed incl. both things, summary "141 / 162", no note.
- Incident-033: an earlier `python web/serve.py --help` started a server on the default port 8765 and stopped the
  user's running dashboard; that process was stopped, but the user's dashboard needs restarting.
