# Issue #20: Delete History saves on the dashboard

**Status:** closed
**Type:** AFK
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 007
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/20

## Acceptance Criteria
- [x] Clicking a save's dot shows its date and numbers and a Delete this save button.
- [x] A deleted save disappears from the chart, the trend line and the update-size calculation; the Table is unchanged.
- [x] The deleted list is stored through the helper (and browser storage when the helper isn't running), survives a reload, and is per tab.
- [x] The line under the chart lists deleted saves with Undo, and Undo brings the save back everywhere.
- [x] The game's saved file is never written.
- [x] JS tests (chart series, trend line, update size skip deleted saves; Undo), plus a check through the served page on a test port, never 8765.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-28 — Plan (run-prd, unattended)
- New `web/deleted-saves.js` (AttDeletedSaves), copying forget.js's pattern: list per tab
  (`{ tabs: { <tab>: { <charKey>: { <saveId>: { name, p, total, t, at } } } } }`) kept through a new serve.py STORES
  route `/api/deleted-saves` (data/deleted-saves.json, git-ignored), browser storage (`attsum.deletedSaves`) as fallback.
- Pure `filter(data, tabId)` removes deleted saves from `data.history` before `buildModel` (after the forget filter),
  so the History chart, the hover card's trend line (app.js sparkline + ch.trend) and model.attUpdate all skip them;
  `data.characters` (the Table) is never touched. A deleted save's recorded ATT version (`v`) carries to the next kept
  save so the update size still knows when the version changed. Save id = the merge key (`ts`, or `d` for very old saves).
- model.js historyOf keeps that id on each point (`id`); history.js: click a dot (nearest real save within a few px)
  opens a card with date, numbers, gain and Delete this save; a line under the chart ("N saves deleted · Show") lists
  them with Undo. app.js: init the module (3 startup paths), filter in render, one click-handler line.
- Tests: new tests/js/test-deleted-saves.js (filter, chart series, trend, update size, Undo, storage reload, --real).

### 2026-12-28 — Built (run-prd, unattended)
- `web/deleted-saves.js` (new): per-tab list, `/api/deleted-saves` -> `data/deleted-saves.json` (git-ignored; same
  STORES route and X-AttSum/JSON guard as the forgotten list), `attsum.deletedSaves` in browser storage as fallback.
  `filter(data, tabId)` drops deleted saves from `history` only (version tag `v` carried to the next kept save).
- `web/model.js`: history points carry `id` (the save's `ts`, or `d`). `web/history.js`: click a dot -> card (date,
  items, %, change since the save before, ATT version, Delete this save); line under the chart "N saves deleted ·
  Show" with Undo. `web/app.js`: filter after the forget filter in render, init on all three startup paths, one click
  line; plus the Table hover card is now rebuilt when the model changes (it kept the old trend line for the same column
  after a re-render). `web/serve.py`: one STORES entry. `web/styles.css`: card and list styles.
- Tests: `tests/js/test-deleted-saves.js` (37 fixture checks + 4 on real data): filter, chart series and y scale,
  trend line/gains, update size (incl. the version carried past a deleted save), line + Undo, reload from storage.
  `node tests/run-all.js` 49/49, `--real` 49/49 (real pass also run on the Retail file).
- Browser check (own serve.py on 8812, Playwright): Retail, Grinamdord only shown, Items collected. Clicked the 14,370
  dot -> card "14,370 / 14,699, 97.76%"; Delete -> "1 save deleted · Show", file written in the worktree's data/ only,
  hover-card trend line 8 -> 7 points. Deleted the 5,886 save too -> y axis 0..60,000 became 10,000..60,000, trend 6
  points; reload kept both; Undo x2 -> list empty (`{"tabs":{}}`), axis and trend (8) back. No console errors. Test
  data removed afterwards. Note: on Retail with every character shown, the axis doesn't move, since other characters'
  values set it.
