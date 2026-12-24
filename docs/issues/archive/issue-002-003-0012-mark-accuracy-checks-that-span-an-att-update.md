# Issue #12: Mark accuracy checks that span an ATT update

**Status:** closed
**Type:** AFK
**PRD:** [PRD-002](docs/prd/archive/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 003
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/12

## Acceptance Criteria
- [x] A pending check stores its base save's ATT version
- [x] When the check resolves on a save with a different ATT version, the stored check is marked as spanning an ATT update and still counts in the hit rate
- [x] The hover card's last-check line adds "ATT updated in between" for a marked check
- [x] Checks already in the store (no stored version) are treated as not spanning an update
- [x] Tests in the accuracy test file cover the above

## Parallelization

None — every criterion touches an overlapping file, depends on another criterion's output, or there is only one. Work this issue sequentially.

## Blocked by
None - can start immediately

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-24 — Session start (unattended, run-prd agent)
Files explored: web/accuracy.js (record/check/summary/cardRows), tests/js/test-accuracy.js, web/estimate.js and web/model.js (attVersion uses, read only), web/serve.py (/api/accuracy), PRD-002, ADR-001, glossary.
Decisions made (plan): Change only web/accuracy.js and tests/js/test-accuracy.js.
1. record(): the pending check also stores `attVersion` (the base save's raw.attVersion), only when the save has one, so a save without a version doesn't grow a null field.
2. check(): when both the pending check's version and the new save's version are known and differ (plain string compare: any change is an update), the appended check gets `attUpdated: true`; it still adds to predicted/confirmed like any other check. A pending check or save without a version (stored before this issue) never gets the mark.
3. cardRows(): the "Last: ..." line appends " · ATT updated in between" when the last check has `attUpdated`.
4. Tests for each criterion in tests/js/test-accuracy.js (version stored, marked on a different version, not marked on same version, legacy pending/check without a version not marked, marked check counted in the hit rate, card line wording with and without the mark).
Risk: an existing pending check (no version) for the same save is replaced once by record() with the versioned copy; harmless (same base save, same estimate).
Blockers: none

### 2026-12-24 — Implemented and verified (unattended)
What was built: web/accuracy.js — record() keeps the base save's `attVersion` on the pending check (left out when the save has none); check() adds `attUpdated: true` when the pending check's and the new save's versions are both known and differ, and the check counts in predicted/confirmed like any other; cardRows() appends " · ATT updated in between" to the Last: line of a marked check. Legacy pending checks/checks without a version are never marked. tests/js/test-accuracy.js — 9 new assertions (version stored / not stored, marked on a version change, not marked on same version, legacy pending, save without version, marked check in the hit rate, card line with and without the mark through init/update/cardRows); the new tests fail against the old accuracy.js (4 failures) and pass now. Only web/accuracy.js and the test file changed.
Tests: node tests/run-all.js 43/43; --real 43/43 (test-accuracy.js 31 passed).
Self-review (manual substitute for code-review/verify): no findings. Note: a pending check stored before this issue is replaced once by its versioned copy on the next model build (same base save), causing one extra save; harmless.
Browser check: own serve.py on port 8798 (worktree data folder, all non-GET requests aborted), /api/accuracy stubbed; hover card shows "Last: ... (played) · ATT updated in between" for the marked check and the unchanged line for the unmarked one; no script errors.
Blockers: none
