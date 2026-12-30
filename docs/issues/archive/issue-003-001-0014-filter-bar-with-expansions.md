# Issue #14: Filter bar with expansions

**Status:** closed
**Type:** AFK
**PRD:** [PRD-003](docs/prd/archive/PRD-003-filter-bar-and-account-mode.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/14

## Acceptance Criteria
- [x] Each game tab has a Filter bar with one checkbox per expansion present in its rows, plus Outside any expansion and Professions.
- [x] The choice is remembered per tab across reloads; Retail and Forever keep separate choices.
- [x] With no expansion filter, every number on the tab is unchanged from today (overall = ATT's own number).
- [x] With an expansion filter, Table rows of unticked expansions are hidden and each character's overall is the total of shown rows (sub-zones not counted twice) plus Outside any expansion and Professions when ticked; the overall is labelled "Total of shown rows".
- [x] Hover cards, the missing panel's rows and History's overall lines use the same filtered numbers; History's "Outside any expansion" share comes from each save's overall minus its rows.
- [x] Estimated characters are filtered the same way.
- [x] The tab shows clearly when a filter is on, and one click clears all filters.
- [x] Filter logic lives in a pure module with JS tests (no filter, one expansion, Outside / Professions on and off, sub-zones), and the page is checked on the user's real Forever and Retail saves through the served page on a test port.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-28 — Plan (unattended run, no approval gate)
Baseline SHA 66557c9. Dashboard only; nothing under addon/.

- **New pure module `web/filter.js` (`AttFilter`)**, window global + module.exports, no DOM:
  - Filter = `{ offExp: [unticked expansion keys], outside: bool, prof: bool }`, stored per tab in `attsum.filter.<tab>`.
    Stored as *unticked* keys so an expansion that appears later starts ticked. Filter is "on" when an available
    expansion is unticked, or Outside / Professions is unticked. Off = every number exactly as today (identity, no
    recomputation).
  - Expansions offered = those of the tab's zone rows (level `zone`; sub-zones follow their zone) and instance rows;
    rows without an expansion go under "Unknown expansion" (Forever's data has almost none recorded).
  - Counting units (no overlap): zone-level rows (they include their sub-zones), instance rows, profession rows.
    Outside any expansion = overall − all those rows (so continent-wide things, which belong to no zone row, land
    there). Filtered overall = ticked rows + Professions (if ticked) + Outside (if ticked); with everything ticked it
    equals ATT's overall exactly.
  - Estimates: rows use the same saved+gain rule as model.js estCell; the outside gain is the overall gain minus the
    counted rows' gains, so an estimated alt filters the same way.
  - History: each save's rows are rebuilt from the first save's full rows plus later changed rows (z/i/p), and each
    point's overall is filtered the same way; the trend (hover card) is rebuilt from the filtered points.
  - `apply(model, filter)` hides unticked rows/groups, recomputes group headers as the sum of their shown zone rows,
    replaces each character's overall and the Total row, and sets `model.filter`.
- **model.js**: keep `rows` on history points, export `trendOf` / `sumCells` (small, no behaviour change).
- **app.js**: Filter bar under the toolbar on Table and History (checkboxes, All / None, Clear filters, "Filter on"
  sign), a mark on the tab button on every view, "Total of shown rows" label in the Table and hover card (plus ATT's
  own overall in the card). Filter applied after accuracy checks so those keep reading ATT's numbers.
- **history.js**: title only ("Total of shown rows") when the filter is on. **missing-view.js**: close the panel when
  its row is hidden. **hunt-view.js**: build hunting lists from the unfiltered rows.
- **Tests**: `tests/js/test-filter.js` (no filter, one expansion, Outside/Professions on/off, sub-zones, estimates,
  history, apply on a model, real-data pass) and an extra case in `test-history.js`. Browser check on port 8811.

### 2026-12-28 — Built, self-reviewed, browser-checked
- **Built:** `web/filter.js` (pure, `AttFilter`) + `tests/js/test-filter.js` (54 checks incl. a --real pass); Filter bar
  in `app.js` (`#filterbar` in index.html, styles in styles.css), "filtered" mark on tab buttons, "Total of shown
  rows" in the Table header, hover card (plus an "ATT overall" line) and History title; `model.js` keeps `rows` on
  history points and exports `trendOf` / `sumCells` / `cell`; `missing-view.js` closes the panel when its row gets
  hidden; `hunt-view.js` builds hunting lists from the unfiltered rows (`model.allSections`). Stored per tab as
  `attsum.filter.<tab>` = `{ offExp, outside, prof }`.
- **Decisions:** counting units are zone rows (level `zone`, including their sub-zones), dungeon/raid rows and
  profession rows. A sub-zone follows its zone's expansion (Retail: Echo Isles, Cataclysm, inside Durotar, Classic).
  Continent-wide things (continent minus its zones) fall into Outside any expansion, and under a filter a continent
  header becomes the sum of its shown zones, so the shown headers + Outside + Professions add up to the overall. Rows
  without a saved expansion get an "Unknown expansion" box (Forever: 48 zones and all 31 dungeons/raids; Forever's
  bar shows Classic + Unknown expansion only).
- **Known limit:** the addon never saves a row's removal, so a History save older than the newest one may still count
  a row the record has since lost (Forever: instance 78789, 0/8, on 18 characters; Retail: 5 characters' 177
  dungeons after the 24 December saves). The newest save uses the record's own rows, so the newest point always
  matches the Table.
- **Self-review (manual; code-review/verify skills not invocable):** 2 findings fixed: a comment block inserted
  between two existing comments in app.js's click handler (moved), and the hover card stayed cached across a filter
  change (render now resets it).
- **Browser check** (served page on port 8811 against an unchanged HEAD copy on 8812, real Forever + Retail saves,
  non-GET requests aborted): no filter = Table text identical to before on both tabs; one expansion (Forever Classic,
  Retail Dragonflight) with Outside/Professions off = every character's overall equals the sum of the shown rows;
  Outside and Professions toggle as expected; hover card shows "Total of shown rows" + ATT overall; the missing panel
  opens on a shown box and closes when its row is filtered out; History title and legend values follow; the choice
  survives a reload and is kept separately per tab; Clear filters gives the before-Table and before-History again;
  no page errors. All 49 test files pass (fixtures and --real).

### 2026-12-29 — Rebuilt on the PRD branch (2c3cd12) and #20 (3a6299f)
- **model.js export conflict:** kept both export lists: `raceLabel` from the PRD branch plus `trendOf` / `sumCells` /
  `cell` for the filter.
- **Top-level zones without zones under them (5669a9a: Zephras Isle, Nazjatar, Arcantina):** `filter.js` now treats a
  "continent" that has no zones under it as a zone row with its own expansion. It is counted, offered as an expansion,
  shown and hidden with that expansion, and kept as a single row in continent grouping (a group with no rows). Without
  this change a filter dropped those zones and moved their numbers into Outside any expansion.
- **app.js conflict with #20:** kept `filterBarHtml` / `tabFiltered` and #20's `deletedSaves`. Dropped my own
  hover-card reset, because #20's `card.model !== model` check already redraws the card after every render.
- **#20 interaction fixes:** `deleted-saves.js` now carries a deleted save's rows (z/i/p) into the next kept save, the
  same way it already carried `v`. Without this, deleting the first save (the only one holding every row) would make
  filtered History lose rows. Filtered History points keep `att` (the save's own numbers): the save card shows an
  "ATT overall" line, and a save deleted under a filter is listed by ATT's numbers, not the filtered ones.
- **Tests:** 51 of 51 test files pass (fixtures and --real). test-filter has 65 checks on real Forever and on real
  Retail, including new cases for top-level zones and a deleted first save.
- **Browser** (port 8811, compared with PRD tip + #20 on 8812, real saves, non-GET requests aborted):
  - Without a filter the Table is identical to the comparison copy, and again after Clear filters; all earlier
    checks pass on both tabs.
  - Top-level zones (Forever Zephras Isle, Retail Arcantina) still show under their expansion's filter, their boxes
    open the missing list, and the overall equals the sum of the shown rows.
  - With a filter on, deleting a History save and then Undo work on both tabs, and the filter stays on.
  - No page errors.
