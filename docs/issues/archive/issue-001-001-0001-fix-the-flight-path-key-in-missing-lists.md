# Issue #0001: PRD-001: Fix the flight path key in missing lists

**Status:** closed
**Type:** AFK
**PRD:** [PRD-001](docs/prd/archive/PRD-001-estimate-alts-without-login.md)
**PRD Issue #:** 001
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/1

## Acceptance Criteria
- [x] A logout scan saves flight paths on the missing lists as `f:<id>`, covered by a Lua test with an ATT stub group whose field is `flightpathID`.
- [x] The dashboard treats `flightpathID:<id>` and `f:<id>` as the same thing (name lookup, side panel label "Flight path"), covered by a JS test.
- [x] `node tests/run-all.js` passes.

## Parallelization
- **Batch 1** (own worktree/sub-agent; do these in order if more than one is listed): A logout scan saves flight paths on the missing lists as `f:<id>`, covered by a Lua test with an ATT stub group whose field is `flightpathID`.
- **Batch 2** (own worktree/sub-agent; do these in order if more than one is listed): The dashboard treats `flightpathID:<id>` and `f:<id>` as the same thing (name lookup, side panel label "Flight path"), covered by a JS test.
- **Batch 3** (own worktree/sub-agent; do these in order if more than one is listed): `node tests/run-all.js` passes (run after batches 1 and 2 merge).

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-21 — Session start (unattended, run-prd)
Files explored: addon/GlobalAltHelper/MissingList.lua (KEY_CODES, ThingKey, CODE_WORDS), web/missing-view.js (TYPES,
thingInfo), web/model.js (missing.names = attThings), web/app.js (attThings merge), tests/lua/test-missinglist.lua,
tests/js/test-missing.js, tests/run-all.js.
Plan:
1. MissingList.lua: KEY_CODES key `flightPathID` -> `flightpathID` (ATT's real field), so ThingKey saves `f:<id>` and
   unnamed flight-path headings read "Flight path <id>" (CODE_WORDS already has `f`).
2. missing-view.js: a small `canonicalKey(k)` that turns old long-name keys (`flightpathID:<id>`) into the short code
   (`f:<id>`); thingInfo uses it for the type/label and looks the name up under both the given and the canonical key
   (old saves name it `flightpathID:<id>`, new ones `f:<id>`). Exported in `_t` for later PRD-001 estimate matching.
3. Tests: Lua — a stub group with `key = "flightpathID"` saves as `f:<id>`; JS — both spellings give type
   "Flight path", badge F, same name lookup; canonicalKey leaves other keys alone.
4. `node tests/run-all.js` and `--real`; launch dashboard on port 8790 and check a flight path's label.
Decisions made: Built as planned. MissingList.lua KEY_CODES now maps `flightpathID` -> "f". missing-view.js gained
`canonicalKey` (old long spelling -> short code, table `OLD_CODES = { flightpathID: 'f' }`) and `keySpellings` (all
spellings a name may be saved under); `thingInfo` uses both, and both are exported on `_t` for PRD-001's estimate.
Old headings already saved as "flightpathID <id>" in attHeads stay until the next scan rebuilds the list (not fixed
on the dashboard side: heading text, not a key). Worktree fast-forwarded to prd-001-estimate-alts (631afb1) first so
the issue/PRD files and the committed earlier work are in the base.
Tests: 4 new Lua checks in test-missinglist.lua (fail on the old code, pass now), 8 new JS checks in test-missing.js.
`node tests/run-all.js` 40/40, `node tests/run-all.js --real` 40/40.
Self-review (manual substitute for code-review; no security surface): one wording fix in a comment, no other findings.
Verification: dashboard on port 8790 (`python web/serve.py --port 8790 --no-browser`), driven with Playwright (Edge):
the real save holds 608 `flightpathID:` entries and 0 `f:`; Humaan Huntar's The Barrens panel shows
"Flight path 80" / badge F / "Ratchet, The Barrens", no row shows "flightpathID". Server stopped afterwards.
Not verified: the in-game logout scan writing `f:<id>` (covered by the Lua test only).
Blockers: none
