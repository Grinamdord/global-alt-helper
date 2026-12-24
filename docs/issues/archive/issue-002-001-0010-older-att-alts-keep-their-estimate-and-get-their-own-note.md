# Issue #10: Older-ATT alts keep their estimate and get their own note

**Status:** closed
**Type:** AFK
**PRD:** [PRD-002](docs/prd/archive/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/10

## Acceptance Criteria
- [x] An alt scanned with an older ATT version is estimated (same gains as on the newest version) and its result carries an older-ATT flag with its scanned version and the newest version; the other block reasons (no-log, before-log, no-lists, no-filters, bulk) still block, including on an older-ATT alt
- [x] An older-ATT alt is no longer stale and no longer in the "↻ N need a login" chip; an alt unestimable for another reason stays in the chip with that reason, and the chip no longer shows "ATT updated"
- [x] A note next to the chip reads "N on older ATT", shown only when at least one shown, non-ignored character is on an older ATT; hovering or focusing it lists those characters with their scanned ATT version
- [x] Older-ATT characters' names carry a dimmer marker than ↻, and their hover card says they were scanned with ATT X and ATT Y is newer
- [x] Tests cover the estimate and model behaviour above, replacing the existing "older ATT than the newest" test, and the `--real` pass reports the older-ATT count and confirms no alt is stale only because of its ATT version

## Parallelization

None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Blocked by
None - can start immediately

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-24 — Session start (unattended, run-prd)
Files explored: web/estimate.js (blockReason, REASONS, estimateCharacter), web/model.js (newestAttVersion, markStale,
applyEstimates, buildColumns, buildModel), web/app.js (name header markers ~620, cardHtml Data row ~749, staleChipHtml
~805, toolbar render ~875), web/styles.css (stale chip styles), tests/js/test-estimate.js (module + model + --real
pass), docs/glossary.md (Estimate, Older ATT), ADR-001 (amended 2026-12-23), PRD-002.
Decisions made (plan):
1. estimate.js: drop the `version` block reason and its REASONS entry. `estimateCharacter` returns
   `olderAtt: { scanned, newest }` (or null) whenever the character's recorded ATT version is older than
   `opts.newestAttVersion`, whether or not another reason blocks it. A character with no recorded ATT version gets no
   flag (it isn't known to be older; same rule markStale already used for its display signal).
2. model.js: markStale no longer pushes a `version` reason; applyEstimates copies the flag to `ch.olderAtt`;
   buildModel exposes `olderAtt` = the shown (non-ignored) characters with the flag.
3. app.js: chip drops the 'ATT updated' text and version weighting; new "N on older ATT" note next to the chip
   (hover/focus popover listing names + scanned version, same CSS-only pattern as the chip); a dimmer name marker
   for older-ATT characters; hover card Data row adds "Scanned with ATT X; ATT Y is newer".
4. styles.css: muted styles for the note and marker (dimmer than the amber ↻).
5. Tests: replace "older ATT than the newest" with estimate + flag tests (each other block reason still blocks on an
   older-ATT alt); model fixture: Old (older ATT) now estimated and not stale, new Both (older ATT + no lists) stays
   stale with 'no-lists'; ignored older-ATT character excluded; --real reports the older-ATT count and asserts no
   alt is stale only because of its ATT version.
Blockers: none

### 2026-12-24 — Implemented and self-verified (unattended)
Built: the plan above as written. estimate.js has no `version` reason; `estimateCharacter(...).olderAtt` =
`{ scanned, newest }` or null (olderAttOf). model.js: markStale has no version reason, applyEstimates sets
`ch.olderAtt`, buildModel returns `olderAtt` (shown characters only). app.js: chip has no 'ATT updated' text or
version weighting; new `olderAttNoteHtml` ("N on older ATT", popover: name + "ATT x.y.z", oldest version first);
dim "◦" name marker (`older-mark`, tooltip "Scanned with ATT X; ATT Y is newer"); hover card Data row via
`dataRowHtml` adds "◦ Scanned with ATT X; ATT Y is newer, so its totals may be slightly off until its next login".
styles.css: muted `.older-chip` / `.older-pop` / `.older-mark` / `.card .older-text`.
Tests: `node tests/run-all.js` 43/43; `--real` 43/43 (test-estimate 81 checks with real data; real file now has
18 shown characters, newest ATT 5.5.10, 16 on older ATT: 11 on 5.5.8, 5 on 5.5.9; needs a login: 0).
Self-review (manual, code-review/verify skills not invocable): 1 finding fixed — the note's popover heading said
"still estimated", which is wrong for an older-ATT alt that is also blocked; reworded to "totals may be slightly off
until a login". No security surface touched.
Browser check (own serve.py on port 8799, Playwright, non-GET requests aborted): no script errors (only the
deliberately aborted PUT /api/accuracy); "16 on older ATT" note with the right list and versions on hover and on
keyboard focus; ◦ marker on all 16 names in muted grey, normal weight (↻ is amber, bold); hover card shows the
older-ATT line. With one alt's save edited in flight to predate the log: "↻ 1 needs a login" listing it as
"saved before the log, +31" (no "ATT updated"), and it stays in the older-ATT note with both markers.
