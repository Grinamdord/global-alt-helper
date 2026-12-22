# Issue #0007: Warn when the dashboard's build spec differs from GearQuest's spec

**Status:** closed
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/7

## Acceptance Criteria
- [x] Each draft build in `web/talents/forever-builds.js` has a `spec` field holding GearQuest's spec id (e.g. `warrior-prot` -> `protection`) — implemented as `gqSpecs` (a list; some builds fit two GearQuest specs)
- [x] The Talents character card warns when the active slot's build spec differs from the spec GearQuest saved for the character (`rec.spec`), naming both specs and saying to change it in GearQuest's options in game (also on the character's Talents page)
- [x] The character's panel in the Crafting view shows the same warning
- [x] No warning when there's no build, the build has no `spec` (custom builds), or GearQuest hasn't checked the character yet
- [x] Tests cover the match, mismatch and missing-data cases

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-22 — Session start
Files explored: web/talents-view.js, web/talents.js, web/talents/forever-builds.js, web/crafting-view.js (SPEC_KINDS, altUpgrades, alt panel), web/app.js (view wiring), web/model.js (model.crafting.upgrades), addon/GlobalAltHelper/Upgrades.lua (rec.spec from GQ:GetEffectiveSpec), tests/run-all.js
Decisions made: Builds get `gqSpecs` (list — e.g. druid-feral fits feral and bear); compare the active slot's build only; warn on Talents card + page and Crafting alt panel; no warning without rec (GearQuest unchecked) or without gqSpecs (custom builds). Saved edits of a draft fall back to the draft's gqSpecs. CORTEX delegation skipped: project not under ALLOWED_BASE_DIRS.
Built: talents.js specMismatch (pure); talents-view.js activeBuildSpecs + specWarning (exported, optional CSS class) on the card and page; crafting-view.js alt panel calls it with its own cr-warn style and exports SPEC_KINDS; gqSpecs on all 27 drafts; tests/js/test-talents.js (43 checks, incl. every gqSpecs id ∈ SPEC_KINDS).
Blockers: Baseline moved mid-session (055ebc0 → 23930a8): another session committed quick issue #8 and is editing ItemScan.lua/model.js/todo.md in this tree. Our files contained only our edits; user said continue.
Self-review (manual; code-review/verify not model-invocable): no correctness findings. Crafting panel's warning first sat flush left — switched to cr-warn (fixed). Noted: warning clears only after the addon rescans (login or /reload), not the moment GearQuest's option changes; specLabel duplicated with crafting-view (one-liner, left).
Browser check (Playwright vs the running serve.py, non-GET requests blocked, none attempted): Rawrrior's real data (Prot build, GearQuest Protection) shows no warning; with Arms set in memory, the warning shows on the card, page and Crafting panel; no page errors. Real data also flags Humaan Paladin, Dwarph Huntar, Dwarph Priezt, Dwarph Rowgue and Dwarph Shamaan (GearQuest still on class defaults).
HITL (user, 2026-12-22): verified — warnings show on the dashboard and clear after changing GearQuest's spec and /reload in game.
