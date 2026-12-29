# Issue #0023: Fix: a 3D preview request can fail when the dashboard saves a downloaded file

**Status:** open
**PRD:** N/A
**GitHub:** https://github.com/Grinamdord/global-alt-helper/issues/23

## Acceptance Criteria
- [ ] The cause is confirmed by reproducing the error on Windows with parallel requests for the same uncached file.
- [ ] Parallel requests for the same uncached or expired file all get the file's content, with no server error, over repeated runs.
- [ ] If the downloaded file can't be saved, the request still returns its content.
- [ ] No `.tmp` files are left in the cache folder after a failed save.
- [ ] A test covers parallel requests and a failed save.

## Working Log
<!-- address-issue appends timestamped entries here -->
