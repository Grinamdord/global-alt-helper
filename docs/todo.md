# To do

**On hold since 2026-12-31**, after 0.7.0, until players have sent feedback. The open items (`- [ ]`) are where to pick up.

Ideas picked for upcoming releases (2026-12-05). Each one: what it is, and what it builds on.

## Before releasing 0.3.0
- [x] Check in game: the checklist's Prepare button (items attached, the To: name), the Alts button's position and the
      name it fills in, the update window's wording (user, 2026-12-05).
- [x] Check in game after a full restart (Kills.lua is a new file): kills and drops are counted, and the hunting panel
      shows them (user, 2026-12-05).
- [x] Missing-things lists (click a box on the Table page): zones, dungeons and professions match ATT's counts.
- [x] Update notice (VersionCheck.lua + the dashboard banner).
- [x] Test suite with `tests/run-all.js` (`--real` for the passes on your own saved file).
- [x] README and CurseForge text (`docs/curseforge-description.md`) cover the 0.3.0 features.
- [x] Push the commits, build (`tools/build-release.ps1`), publish the GitHub release `v0.3.0` (both zips), upload the
      addon zip to CurseForge, and paste the new description.

## 0.4.0 (2026-12-14; 0.3.1 was never published and ships inside it)
- [x] Fix: looks collected under Forever's own appearance source numbers count as collected on the 🎯 lists and Sets
      page (ItemScan.lua checks ATT's sources too).
- [x] Alt upgrades on item tooltips (GearQuest), `/gah alts`; checked in game.
- [x] Alt dots on the world map (AltMap.lua, new file: needs a full restart), `/gah map`; checked in game.
- [x] Dashboard: login chip in the toolbar, History legend columns, table scrollbar fix.
- [x] GitHub release `v0.4.0` (both zips).

## 0.4.1 (2026-12-14; replaces 0.4.0 for CurseForge, which never got 0.4.0)
- [x] Dashboard download link in game (options window, first-login message, minimap tooltip, `/gah dashboard`) and at
      the top of the CurseForge description.
- [x] Dashboard restart replaces a running dashboard (serve.py: exclusive port on Windows, stops the old server).
- [x] GitHub release `v0.4.1` (both zips).
- [x] Upload the 0.4.1 addon zip to CurseForge (changelog covers 0.4.0 + 0.4.1) and paste the updated description.
- [x] Check in game: the options window's Dashboard section and `/gah dashboard` window (link box selects and copies)
      (user, 2026-12-29).

## 0.8.0
- [x] Character list file: forgotten and storage characters reach the game without a pasted mail plan.
- [x] Version and in-game change notes.
- Skipped, not passed (user, 2027-01-01): the in-game check of 0.8.0. What it would have been: forget a throwaway character on the dashboard,
      `/reload`, and see the "Removed the saved data of 1 character" chat line and the name gone from Alts; also the
      "what's new" window.
- [x] GitHub release `v0.8.0` (both zips).
- [x] Upload the 0.8.0 addon zip to CurseForge and paste the updated description.

## 0.7.1
- [x] Camping page: explain a picked rare, what to sell, where and for how much; update banner says "restart" when only that is missing.
- [x] Version and in-game change notes.
- [x] Check in game: the "what's new" window after the update (user, 2026-12-31, after the release).
- [x] GitHub release `v0.7.1` (both zips).
- [x] Upload the 0.7.1 addon zip to CurseForge (version and change notes only; the changelog says to update the dashboard).

## 0.7.0
- [x] Version, in-game change notes and CurseForge description (the README already covered Camping).
- [x] History: one line per character with an ATT setting picker, instead of "older saves" and "all expansions" lines.
- [x] Check in game: the "what's new" window after the update, on Forever and Retail (user, 2026-12-31).
- [x] GitHub release `v0.7.0` (both zips).
- [x] New screenshots: Camping, History and the table (`art/screenshots/`).
- [x] Upload the 0.7.0 addon zip to CurseForge and paste the updated description (add the new screenshots).

## 0.6.0 (2026-12-29)
- [x] Version, in-game change notes, README and CurseForge description.
- [x] Check in game: the "what's new" window after the update, on Forever and Retail (user, 2026-12-29).
- [x] GitHub release `v0.6.0` (both zips).
- [x] Upload the 0.6.0 addon zip to CurseForge and paste the updated description.

## 0.5.3 (2026-12-24)
- [x] Item-scan hint on the hunting panel and Sets page; cheaper missing-list walk; `/gah timings` shows ATT's update pass
      and the outside list. Checked in game on Forever (timings lines present); Retail logout not yet measured.
- [x] GitHub release `v0.5.3` (both zips).
- [x] Upload the 0.5.3 addon zip to CurseForge and paste the updated description.

## 0.5.2 (2026-12-24)
- [x] Merge item-catalog: prebuilt item catalog (#9, ADR-003) and the item scan's background retry.
- [x] Check in game on a full restart: Update fills the item list from the catalog without server requests; the options window offers the catalog and then says "from the built-in catalog"; Sets, hunting and crafting pages look right (issue #9's two open criteria).
- [x] GitHub release `v0.5.2` (both zips).
- [x] Upload the 0.5.2 addon zip to CurseForge.

## 0.5.1 (2026-12-24)
- [x] Fix: the dashboard's Retail tab froze (lua-parse kept nil gaps in Retail zone lists as null).
- [x] GitHub release `v0.5.1` (both zips).
- [x] Upload the 0.5.1 addon zip to CurseForge (version bump only; the changelog says to update the dashboard).

## 0.5.0 (2026-12-24)
- [x] Estimates for alts not logged in (PRD-001) and across ATT updates (PRD-002); accuracy track record.
- [x] Expected kills on the hunting panel; `/gah timings`; `/gah lookcheck`; crafting page scores like GearQuest's tooltip.
- [x] README and CurseForge description updated.
- [x] GitHub release `v0.5.0` (both zips).
- [x] Upload the 0.5.0 addon zip to CurseForge and paste the updated description.

## Next release
- [x] Expected kills on the hunting panel (shipped in 0.5.0) (user request, 2026-12-18): Wowhead's drop chance for the item's main mob
      ("about 1 in 23 kills, 9 in 10 hunters have it by 52", plus how lucky your own kills have been); serve.py
      reads it from the item XML it already fetches and refreshes it every 7 days (30 until 2026-12-30). Check it on Dun Morogh's
      Snowy Robe (4.35% from Starving Winter Wolf). World drops still aren't on the hunting lists.

- [x] Slow-loading reports (2026-12-19): `/gah timings` shows the addon's share of loading (its code, reading its
      saved file, startup handlers) and the last logout save. Measure in game, then fix whatever is actually slow.
      Suspects: AllTheThings itself (a required addon, 81 MB, installed by CurseForge for players who didn't have it),
      the 4.6 MB saved file (item database 1.6 MB, per-character missing lists 1.1 MB), and the logout scan.
      2026-12-24: saved timings show Forever logout 0.5 s, Retail 3.7 s (missing lists 1.9 s, outside list 15,314 things).
      The missing-list walk got cheaper (benchmark -34%) and `/gah timings` now splits out ATT's update pass and the
      outside walk. Next: log out on Retail once, read `/gah timings`, and decide whether to trim the outside list.
      2026-12-29, Retail: loading 0.44 s plus 1.2 s unpacking the item database; logout save 3.7 s, of which the outside
      list 0.6 s, plus 3.5 s for the file size check. The outside list stays as it is (user, 2026-12-29).
- [x] Fix: the "Total" in `/gah timings` left out the time spent unpacking the item database at login (1.2 s on Retail).
      Checked in game on Retail (user, 2026-12-29): Total 1.7 s.
- [x] At the next release: raise the version (GlobalAltHelper.lua, the .toc, serve.py) and write its update notes (0.7.0):
      the dashboard's Camping page; the new addon file (Visited.lua) needs a full game restart, not `/reload`;
      log in once per Forever character so its visited zones count in the camping suggestions.
- [x] Log in and out on one Retail character with the visited-zones build (#31): no red errors, and no "Visited zones" line in
      `/gah timings`. Checked in game (user, 2026-12-31).
- [ ] Beta tester's crash (2026-12-19): AllTheThings was new to him. Ask him to log in with only ATT turned on.
      CurseForge description now warns players new to ATT (paste it at the next upload).
- [x] Check in game: the faction banks (user, Forever, 2026-12-29: crafting tooltip and Alts list right on both sides).
- [x] Check in game on Forever: the per-type counts and ATT mode in History saves (#18) and the account record (#19).
      Also check the Account view's History line once there are two real Account Mode saves. (2026-12-29: both saved
      right on Forever; Retail's Account line shows with two saves.)
- [x] Version text: some text said "GAH 0.6" while the addon was 0.5.3. The next release is 0.6.0 (user, 2026-12-29).

## After 0.3.0
- [x] (Fixed by issue #8, shipped in 0.5.0) "Look known through another item" (k = 1) is never set on Forever (0 of 10,841 items). Investigated for
      PRD-001 issue #4 (2026-12-22): the game's data is complete on Forever. In game, GetAllAppearanceSources(65038)
      listed both Brave's Axe (158251) and Worn Battleaxe (160475), the latter collected, and ATT counted Brave's Axe
      as collected through it. So the bug is GAH's own, probably the logout refresh getting an empty list from the
      game. Shared looks for the estimate use the game's data (player's choice). Fix: issue #8.
- [x] Items newer than the last item scan aren't on the 🎯 lists until `/gah scanitems` runs: the hunting panel and
      the Sets page now say so when ATT is newer than the item scan (att-update.js itemScanBehind, 2026-12-24).
- [ ] Check the update notice in game with a guild or group member on another version (needs a second player).
- [ ] 0.4 ideas: an in-game collections window for sets; guild-only, opt-in community features.

## Done and checked in game (0.3.0)
- [x] Alts button moved from the Send Mail tab to the Mail tasks window, which now opens at every mailbox visit
      (picking a name switches to Send Mail and fills To:).
- [x] Kill counts and drop rates (Kills.lua; hunting panel "N kills" and "dropped x in N kills (y%)").
- [x] Dungeon hunting lists (🎯 on dungeon and raid rows; bosses and trash drops, with kill counts).

## Report ATT's missing sources (community)
- [x] No report button (user: don't spam ATT). The Sets page says "N items not in ATT's sources, M not reported"
      with a Review dialog to copy the list and mark items reported.

## Crafting list for missing looks
- [x] Crafting page, "Missing looks you can make": missing looks a crafter has the pattern for, with a Tick button
      and the materials (who holds them, red when short).
- Dropped (user, 2026-12-05): a vendor list by town; the Table view and ATT's window already cover it.

## A nicer dashboard launcher (user idea, 2026-12-05)
- [x] Replace the black console window of "Start Dashboard.cmd": start the server without a window, open the browser,
      and stop it from the dashboard (or a tray icon). Errors go to a log file instead of the console.
