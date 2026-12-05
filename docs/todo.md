# To do

Ideas picked for upcoming releases (2026-12-05). Each one: what it is, and what it builds on.

## Before releasing 0.3.0
- [ ] Check in game: the checklist's Prepare button (items attached, the To: name), the Alts button's position and the
      name it fills in, the update window's wording.
- [ ] Check in game after a full restart (Kills.lua is a new file): kills and drops are counted (`kills` in the saved
      file after a logout), and the hunting panel shows them.
- [ ] Push the commits, build (`tools/build-release.ps1`), upload the addon zip to CurseForge, update the description.

## Done, not yet checked in game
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
