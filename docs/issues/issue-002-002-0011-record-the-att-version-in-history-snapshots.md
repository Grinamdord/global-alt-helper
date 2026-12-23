# Issue #11: Record the ATT version in history snapshots

**Status:** open
**Type:** HITL
**PRD:** [PRD-002](docs/prd/PRD-002-keep-estimating-across-att-updates.md)
**PRD Issue #:** 002
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/11

## Acceptance Criteria
- [ ] When the addon appends a history snapshot, it adds `v = "<ATT version>"` only when that version differs from the most recent earlier snapshot that records one, or when no earlier snapshot records one; recording stays behind the existing `pcall`
- [ ] The dashboard keeps `v` on each snapshot when loading history, including when histories from several saved files are merged by timestamp
- [ ] History without `v` still shows unchanged in the hover card, trend line and History chart
- [ ] Verified on the real saved file after a login: the newest snapshot has `v`, and a second save on the same ATT version doesn't add it again

## Parallelization

- **Batch 1** (own worktree/sub-agent; do these in order if more than one is listed): When the addon appends a history snapshot, it adds `v`...; Verified on the real saved file after a login...
- **Batch 2** (own worktree/sub-agent; do these in order if more than one is listed): The dashboard keeps `v` on each snapshot when loading history...; History without `v` still shows unchanged...

## Blocked by
None - can start immediately

## Working Log
<!-- address-issue appends timestamped entries here -->
