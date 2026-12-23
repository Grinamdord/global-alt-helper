# Issue #0006: PRD-001: Accuracy log for estimates

**Status:** closed
**Type:** HITL
**PRD:** [PRD-001](docs/prd/archive/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 006
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/6

## Acceptance Criteria
- [x] The player chooses where the accuracy report is shown.
- [x] Each computed estimate is stored through serve.py (data folder) with browser storage as fallback, keeping only the latest per character per base save.
- [x] When a character's save moves past a stored estimate's base, the difference between estimate and real numbers is recorded per row and overall, with rows the alt gained itself flagged.
- [x] The report shows the last comparisons and an overall hit rate per character in the chosen place.
- [x] JS tests cover storing, detecting the next real save, computing the difference and the self-gain flag; `node tests/run-all.js` passes.

## Parallelization
None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-22 — Session start
Files explored: web/serve.py (STORES map + guarded PUT, data/*.json), web/reported.js and forget.js (server store with localStorage fallback pattern), web/model.js (applyEstimates, historyOf: history is overall progress only, no per-row history), web/app.js cardHtml (hover card 'Estimated' row) and the toolbar 'Characters…' dialog (forget.js), web/estimate.js (collectedKeys, rows).
Decisions made: Player chose the hover card for the report (mock-up: 'Accuracy  3 checks · 14 of 15 confirmed (93%)' + last check) and thing-by-thing checking (each thing the estimate counted as collected must be gone from the next scan's lists; est-vs-scan overall shown, marked 'played'). CORTEX skipped (not under ALLOWED_BASE_DIRS). Built: web/accuracy.js (record/check/summary pure + init/save/update/cardRows; store { pending: {tab|char: {base, saved, gain, keys}}, checks: {tab|char: [last 10]} }; canonical flight path spelling; new save without lists drops the check), web/estimate.js keyLists per counted thing, web/serve.py /api/accuracy -> data/estimate-accuracy.json, web/app.js init in 3 startup paths + update after each model build + hover-card Accuracy row, web/index.html script. Tests: tests/js/test-accuracy.js (22 checks). 43/43 and --real 43/43.
Blockers: none. Self-review: no findings (manual). Drove it in Edge via Playwright on my own server (port 8793, stopped after): with the save's 5.5.9 read as 5.5.8 and a sample /api/accuracy record (PUTs captured, not written), 18 alts estimable; Humaan Maige's card shows "1 check · 5 of 6 confirmed (83%)", the last-check line and "Checks 6 things at its next scan"; Dwarph Paladin "Checks 10 things at its next scan"; one save with 15 pending characters kept the sample check. Real data today: Humaan Rawrrior's logout updated ATT to 5.5.9, so every other alt is "ATT updated" (not estimable) until it logs in.
