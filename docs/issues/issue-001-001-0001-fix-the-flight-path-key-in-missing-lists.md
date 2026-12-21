# Issue #0001: PRD-001: Fix the flight path key in missing lists

**Status:** open
**Type:** AFK
**PRD:** [PRD-001](docs/prd/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/1

## Acceptance Criteria
- [ ] A logout scan saves flight paths on the missing lists as `f:<id>`, covered by a Lua test with an ATT stub group whose field is `flightpathID`.
- [ ] The dashboard treats `flightpathID:<id>` and `f:<id>` as the same thing (name lookup, side panel label "Flight path"), covered by a JS test.
- [ ] `node tests/run-all.js` passes.

## Parallelization
- **Batch 1** (own worktree/sub-agent; do these in order if more than one is listed): A logout scan saves flight paths on the missing lists as `f:<id>`, covered by a Lua test with an ATT stub group whose field is `flightpathID`.
- **Batch 2** (own worktree/sub-agent; do these in order if more than one is listed): The dashboard treats `flightpathID:<id>` and `f:<id>` as the same thing (name lookup, side panel label "Flight path"), covered by a JS test.
- **Batch 3** (own worktree/sub-agent; do these in order if more than one is listed): `node tests/run-all.js` passes (run after batches 1 and 2 merge).

## Working Log
<!-- address-issue appends timestamped entries here -->
