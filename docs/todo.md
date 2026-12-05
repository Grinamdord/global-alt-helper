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
- [ ] A "Report to ATT" button: items the Sets page marks "not in ATT's sources", as a ready-to-post list for ATT's
      Discord / GitHub (item, Wowhead's source / mob).
      Checked 2026-12-05: only 22 of 10,265 items have no ATT source (mostly Signet rings), and every gear item the
      characters hold is in ATT's list, so there is little to report today.

## Shopping and crafting list for missing looks
- [ ] Vendors: missing looks sold by a vendor, grouped by vendor and zone, with the price.
- [ ] Crafting: missing looks one of the alts can make from a pattern (recipe) it already knows, with the materials
      and which storage alt holds them. Builds on the crafters' known recipes (Crafting.lua) and the inventory counts.

## A nicer dashboard launcher (user idea, 2026-12-05)
- [x] Replace the black console window of "Start Dashboard.cmd": start the server without a window, open the browser,
      and stop it from the dashboard (or a tray icon). Errors go to a log file instead of the console.
