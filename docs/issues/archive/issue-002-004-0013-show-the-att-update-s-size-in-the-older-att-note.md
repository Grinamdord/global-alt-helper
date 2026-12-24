# Issue #13: Show the ATT update's size in the older-ATT note

**Status:** closed
**Type:** AFK
**PRD:** [PRD-002](docs/prd/archive/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 004
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/13

## Acceptance Criteria
- [x] A standalone module takes the shown characters' histories and the newest ATT version and returns nothing or `{ from, to, character, delta, percent }`: the change in overall total between a character's last snapshot on an older recorded version and its first on the newest version
- [x] Only the newest version is reported when the history spans several updates, and when several characters qualify one is chosen predictably (the first by character order)
- [x] No size is returned without version-tagged snapshots, or when no character has been scanned on both versions
- [x] The older-ATT note adds "ATT X changed <character>'s total by +N (+P%)" when a size is known, and shows nothing extra when it isn't
- [x] Tests cover the module, including +27 on 11,807 → 11,834 giving +0.2%

## Parallelization

None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Blocked by
- [#10](https://github.com/Grinamdord/global-alt-helper/issues/10)
- [#11](https://github.com/Grinamdord/global-alt-helper/issues/11)

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-24 — Plan (run-prd agent, unattended)
- New standalone module `web/att-update.js` (UMD like estimate.js; global `AttUpdate`): `updateSize(chars, newest)` walks
  each shown character's `history` in model order, carrying the last recorded `attVersion` forward; the first character
  whose first point on `newest` is preceded by a point on a known, different version gives
  `{ from, to, character, delta, percent }` (delta = first-on-newest total minus last-before total; percent = delta / old
  total x 100). Unknown version before → doesn't qualify. `noteText(size)` → "ATT <to> changed <name>'s total by +N (+P%)"
  (signed, toLocaleString thousands separators, one-decimal signed percent) or '' for null.
- `web/model.js`: require it like Est; `buildModel` exposes `model.attUpdate` from the shown characters and
  `newestAttVersion(chars)`.
- `web/app.js`: `olderAttNoteHtml` appends the sentence after "N on older ATT" when known. `web/index.html`: load
  att-update.js before model.js. Small CSS for the size text if needed.
- Tests: new `tests/js/test-att-update.js` (module cases from the issue + model-level note-text check + --real report).

### 2026-12-24 — Built (run-prd agent, unattended)
- `web/att-update.js` (global `AttUpdate`): `updateSize(chars, newest)` and `noteText(size)` as planned. A tiny
  negative change keeps its sign ("-1 (-0.0%)"); an old total of 0 gives `percent: null` and no percent part.
- `web/model.js`: `model.attUpdate` from the shown characters (ignored ones never reach it). `web/app.js`:
  `olderAttNoteHtml` appends " - <sentence>" after "N on older ATT" when known. `web/index.html` loads the module
  before model.js.
- Tests: `tests/js/test-att-update.js` (21 checks with --real). `node tests/run-all.js` 44/44, `--real` 44/44; real
  data has one recorded version (5.5.10 on Humaan Rowgue), so the size is none.
- Browser check (own serve.py on 8797, Playwright): unmodified data shows "13 on older ATT" only; with Rowgue's
  snapshot before its first 5.5.10 point tagged 5.5.9 at total 7,651 in flight, the note reads "13 on older ATT -
  ATT 5.5.10 changed Humaan Rowgue's total by +27 (+0.4%)". No script errors (only the deliberately aborted PUT).
