# Issue #0023: Fix: a 3D preview request can fail when the dashboard saves a downloaded file

**Status:** closed
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/23

## Acceptance Criteria
- [x] The cause is confirmed by reproducing the error on Windows with parallel requests for the same uncached file.
- [x] Parallel requests for the same uncached or expired file all get the file's content, with no server error, over repeated runs.
- [x] If the downloaded file can't be saved, the request still returns its content.
- [x] No `.tmp` files are left in the cache folder after a failed save.
- [x] A test covers parallel requests and a failed save.

## Working Log
<!-- address-issue appends timestamped entries here -->

### 2026-12-29 — Session start
Files explored: `web/serve.py` (`cached_fetch`, `zam_get`, the `/zam/` and `/wmap/` routes), `tests/run-all.js`, `.gitignore`
Decisions made: Cause confirmed on Windows, Python 3.14, by calling `cached_fetch` in parallel for one file with a fake download. Over 200 rounds each, two runs: 1 thread, no errors; 2 threads, 5-24 rounds with errors; 8 threads, 121-200 rounds with errors. Most are `WinError 5` at `os.replace`, each leaving a `.tmp` file. A second error was found: `PermissionError` when opening the cached copy while another thread swaps it.
Built (plan approved, with the `.gitignore` line for `data/estimate-accuracy.json`): `cached_fetch` takes one lock per cached file, so requests for the same file share one download; a failed save is logged and the content still returned, with the temp file removed; an unreadable copy is downloaded again. New `tests/py/test-cached-fetch.py`, run by `tests/run-all.js` (which now needs Python). Written directly; Cortex's allowed folders don't include this project.
Tests: the new test failed 17 of 20 checks on the old code and passes all 20 on the new. `node tests/run-all.js --real`: 55 of 55 passed.
Self-review (manual): no findings. Driven for real on a scratch copy (port 8799, empty cache): three browser pages opened the same 3D preview together, 45 model files each, no failures; 8 parallel requests for one uncached map image all answered 200; no `.tmp` files left.
Known limit: if a download hangs, requests waiting for the same file wait too, up to 30 seconds per attempt.
Blockers: None
