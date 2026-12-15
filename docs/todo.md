# To do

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
- [ ] Upload the 0.4.1 addon zip to CurseForge (changelog covers 0.4.0 + 0.4.1) and paste the updated description.
- [ ] Check in game: the options window's Dashboard section and `/gah dashboard` window (link box selects and copies).

## After 0.3.0
- [ ] "Look known through another item" (k = 1) is never set on Forever (0 of 10,265 items); look into
      GetAllAppearanceSources there.
- [ ] Items newer than the last item scan aren't on the 🎯 lists until `/gah scanitems` runs; consider a hint.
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
