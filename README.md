# Global Alt Helper

A WoW companion addon for [AllTheThings](https://www.curseforge.com/wow/addons/all-the-things), plus a local web dashboard. It shows ATT completion % for every character, broken down by zone, dungeon/raid, and profession.

## Layout

```
addon/GlobalAltHelper/   WoW addon (copy or junction into Interface/AddOns)
web/                      Dashboard (vanilla HTML/JS + a small Python helper)
art/                      Icon source (icon.svg) and the CurseForge logo
tools/                    build-art.ps1 (icon → in-game TGA, logo PNG), build-release.ps1 (release zips)
```

## Dashboard

Double-click **`Start Dashboard.cmd`**. It starts a small local helper (`web/serve.py`, Python standard library only) and opens the dashboard in your browser. It runs without a window: stop it with the **Stop** button on the dashboard's toolbar. Its messages and any errors go to `data\dashboard.log`.

- The helper finds every `GlobalAltHelper.lua` under `C:\Program Files (x86)\World of Warcraft\<_forever_|_retail_>\WTF\Account\*\SavedVariables\` by itself, for all accounts.
  - WoW installed somewhere else? Copy `data/settings.example.json` to `data/settings.json` and put your WoW folder in `wowRoots`.
- It needs Python 3 (python.org; tick *Add python.exe to PATH*). `Start Dashboard.cmd` tries `python` and then `py`.
- The page checks for changes every 5 seconds, so a `/reload` or logout in game shows up on its own.
- The helper listens only on `127.0.0.1:8765` (your own machine). It serves only the `web/` folder and those export files.

The helper exists because Edge and Chrome won't let a web page open files under Program Files ("system files"). If you open `web/index.html` directly instead, the page falls back to a **Choose file…** button, which only works for a copy of the file kept outside Program Files.

What it shows:
- **Columns:** characters, grouped under a merged race header (Alliance races first, then Horde). Characters are ordered by class within each race and coloured with the in-game class colour.
- **Rows:**
  - **Zones** are grouped by continent. Retail can switch to grouping by expansion.
  - **Dungeons & Raids** are grouped by expansion in Retail, and by Dungeons/Raids in Forever.
  - **Professions** has a Primary row and a Secondary row for each character's two main professions, then one row each for Cooking, Fishing, First Aid and Archaeology. Each profession cell shows the icon, skill level and %.
    - The crafting profession goes in Primary and the gathering one (Herbalism, Mining, Skinning) in Secondary.
    - Two crafting or two gathering professions are placed alphabetically.
    - A character with only one main profession has it in the Primary row.
- **Filter bar:** the boxes above the table choose what to count. The table, hover cards, missing lists and History all follow them, and each game tab remembers its own choice.
  - **Expansions**, plus *Outside any expansion* (things ATT counts in no zone, dungeon/raid or profession row) and *Professions*.
  - **Types:** quests, mounts, appearances and so on, as ATT names them. A character needs one logout with version 0.6 or later before its numbers can be filtered by type; until then it shows "—".
  - With everything ticked, the numbers are ATT's own. **Clear filters** ticks everything again. The bar can only narrow what ATT counted at logout.
- **Solo | Account:** *Solo* shows one column per character. *Account* shows one column for the whole WoW account, with its own missing lists and History. To fill it, log out once with ATT in **Account Mode** (on the Start page of ATT's settings), with any character. That logout leaves the character's own numbers alone.
- **Totals:** each character's total is ATT's overall %. The "All characters" column adds up every character's collected items and totals (weighted, not an average of the %s). The Primary profession rows have no all-characters total, because their characters have different professions.
- **Colours and levels:** cells run red → yellow → green by %. A "—" means nothing in that row is collectible for that character. The recommended level appears next to each zone and instance, and **Sort: Level** orders the rows within each group by level.
- **Layout:** sections and groups are collapsible, and **Collapse all** shows only the group summaries. Thick lines separate race groups and continent/expansion groups. ◉ marks the zone a character was in at their last scan.
- **Gold total:** the "All characters" header shows the gold of every character together, including ignored (hidden) ones such as a bank alt. Hover it to see which hidden characters are included.
- **Rested XP:** a thin blue bar under each levelling character's name shows banked rested XP. A full bar is WoW's cap of 1.5 levels.
  - The addon saves XP and rested XP at logout, and whether the character was in an inn or city.
  - The dashboard estimates what has built up since then: 5% of a level per 8 hours in an inn or city, a quarter of that elsewhere.
  - The hover card shows the % into the level, rested XP as % of a level, and when it will be full.
  - Max-level characters have no bar.
- **Hover card:** hover a character name to see their level, last scan, location, gold, XP and rested XP, guild, deaths, item level, zones and instances at 100%, closest and furthest zone, profession levels, and progress over time (items collected in the last 7 and 30 days, and since tracking began).
- **Estimates for alts you haven't logged in:** a character's saved numbers are only as fresh as its last logout. When another character of the same WoW account collects something account-wide (appearances, recipes, mounts, pets, toys, titles, per ATT's settings) **that this character can use**, the dashboard adds it to this character's numbers as an estimate:
  - The affected rows and the overall % go up and are marked as estimates. The hover card's *Data* line says what the gain is made of, e.g. "+3 since (2 appearances, 1 mount)".
  - "Can use" follows ATT's own filters for that character: armour and weapon types for its class, plus class, race, faction and profession limits. A mail piece doesn't count for a mage, and a Blacksmithing recipe only for blacksmiths.
  - The missing-things panel (below) leaves out what has been collected since.
  - At the character's next login, the dashboard compares the estimate with the real numbers and keeps a track record in the hover card's *Accuracy* row ("4 checks · 9 of 10 confirmed").
- **Needs a login (↻):** an amber chip in the toolbar ("↻ 3 need a login") lists, on hover, the characters the dashboard can't estimate, and their names get a ↻ marker. The hover card's *Data* line says why. For example, a character saved before the addon logged account-wide collections can't be estimated until its next login. Characters saved before staleness tracking show "not checked yet".
- **On older ATT (◦):** after you update AllTheThings, alts last saved with the older ATT keep their estimates. A muted note next to the chip ("2 on older ATT") lists them on hover, and their names get a dim ◦. Their totals may be slightly off until their next login, because an ATT update can add or remove things. Once one character has been saved on both versions, the note says how much the update changed its total ("ATT 5.5.10 changed Name's total by +27 (+0.4%)"). Estimate checks that span an ATT update are marked "ATT updated in between" on the hover card.

  Log in and out with a character to replace its estimates with real numbers.
- **What's still missing (click a box):** click any single character box (a zone, sub-zone, dungeon/raid or profession) to open a side panel listing what ATT still counts as missing there, under ATT's own headings (Quests, Zone Drop, Rare › mob, All Recipes › Classic…), with a search box and foldable headings.
  - The list matches the box's numbers: its length is the total minus what's collected. A zone's list holds its own things; each sub-zone's are on the sub-zone's row.
  - Saved at each logout, so it's as current as the character's last logout. Group-summary boxes don't open a list.
  - Names that the game hadn't loaded at logout (ATT shows "Retrieving data") are fetched slowly in the background while you play.
- **Hunting lists (🎯):** a marker next to a zone counts the looks still to collect there from zone drops and rare mobs. Click it for the list grouped by mob, with a spawn map, a TomTom `/way` line, and your kill count and drop rate for each mob (the addon counts the mobs you loot). Each item also shows Wowhead's drop chance as expected kills: "Wowhead: 1 in 23 kills (4.35%)", "9 in 10 hunters have it by 52". When AllTheThings is newer than your last item scan, the panel says so: items the update added appear after you press **Update** in the addon's window.
- **Camping (Forever):** park alts where a rare spawns that drops something worth selling. Flag a character and the page recommends rares it can kill easily in zones it has visited, ordered by average gold per kill: each drop's chance times its auction price, or its vendor price when it hardly sells. Every rare shows its spawn map and a TomTom `/way` line.
  - **Prices are downloaded from [AzerothAuctions](https://azerothauctions.com)** once you confirm your region and realm type on the page: one file per faction you camp with, at most once a day, while the dashboard runs. The request names the region, realm type and faction, nothing about you or your characters. They are asking prices, before the auction house's cut. Prices are kept for 30 days on your computer; once a drop has 7 days of them, the page uses the median of the last 14 days, before that the site's 7-day average.
  - A drop missing there shows the last price from your own **Auctionator** scans, if you use that addon (its file is only read). It has no sales figure, so it only counts when you set the sales limit to 0.
  - Rare levels, spawn points, drop chances and vendor prices come from Wowhead, looked up slowly in the background while the dashboard is open. Only item and NPC numbers are sent.
- **Character list for the game:** the **Characters…** window lists everyone you can mail, with faction and storage role. Forget a character you deleted, or change a storage character, and the game takes it over at the next login or `/reload`, with nothing to paste. For this the dashboard writes one file in the addon's folder, `CharacterList.lua`; it never writes WoW's own saved files. The mail plan you paste is only the list of mails to send.
- **Update notice:** a green banner when a newer Global Alt Helper is out, for the addon (you update it in the CurseForge app) or the dashboard (download from the GitHub release). The helper asks GitHub's public "latest release" page at most every 6 hours and sends nothing about you. In game, the addon also hears about newer versions from guildmates and group members who use it (see *Update notice in game* below). **Hide** hides the banner until an even newer version comes out.
- **Trend chart:** the hover card ends with a small chart of the character's overall % over time, with its lowest and highest % and the first and latest save dates on the axes.
- **History view:** the **Table | History** switch in the toolbar opens a chart with one line per character, drawn in class colours. Each race has its own line style (solid, dashed, dotted...).
  - Choose the range (24 hours, 7 / 30 / 90 days, all) and the measure (overall %, or items collected).
  - The time axis adapts to the range shown: minutes and hours, then days, months and years.
  - Group the legend by race, faction or class. Click a row's name to hide or show the whole group, or a character's name for just that one.
  - Hover the chart: it snaps to the nearest save and shows every character's value at that moment, with "+N" for that save's gains.
  - Saves made with a different ATT mode or different ATT expansion filters count different things, so they are never joined into one line. If you have saves with several settings, an **ATT setting** switch above the chart chooses which ones to show, for every character at once.
  - Saves from before version 0.6 don't say which settings they were made with. The dashboard goes by their total: a save joins the setting whose total is within 10% of its own, and the save's card says so. Saves that match nothing are under **Unknown**.
  - Click a dot to see that save or delete it. Deleted saves are listed under the chart with **Undo**. This only hides them on the dashboard; the game's saved file isn't changed.

  History starts with the first save after installing this version. The addon records a snapshot at every save (logout, **Save now**, `/reload`), even when nothing changed, so each save shows as a dot on the chart.

### Sets and Weapons: counting like ATT

The Sets and Weapons pages (and the hunting lists) count collected items the way your ATT is set up. The **Count** menu says which:
- **ATT Unique mode** (ATT's default): per look. Items that share an appearance count once, so collecting any of them collects them all.
- **ATT Completionist mode** ("+Sources" in ATT's settings): per item. A piece whose look you have only through another item shows a dim ✓ and still counts as missing until you equip or bind it.

The addon saves ATT's mode at logout. You can also force **Count per item** or **Count per look**.

### Talents (Forever only)

The **Talents** view (third option in the Table | History | Talents switch) tells you which talent to take next while levelling.
- **Pick builds:** each character card has a *Primary* and a *Secondary* build picker. The secondary is for dual spec; until it's learned, the card says so, but you can choose its build in advance.
- **Next talent:** once a character has logged out with this addon version, the card shows its current point split. It also shows **"N points to spend:"** with the next talents and their ranks, or "Next at level N" when no point is waiting, plus the two talents after that.
- **Off-plan points:** points the character has in talents the build doesn't plan are listed as "Not in the plan".
- **Character pages:** a sidebar on the left lists *Overview* (the cards), then the characters grouped by race in the table's order (Alliance races first). Race headings are faction-coloured. Each character shows its level, and ● marks one with a talent point to spend.
  - A character's page shows its three trees for the Primary or Secondary spec (● marks the active one).
  - Talent states: the **next** talent glows gold; **in progress** has a green border; **finished** (every point the plan puts there) is greyed out with ✓; **planned later** is dimmed with a dashed border; points **beyond the plan** have an orange border.
  - Beside the trees is the build's point list by level: done steps are greyed, the next ones highlighted, and it opens scrolled to the next step.
- **Draft builds:** every class has one draft per specialization, three each, all legal 51-point paths in the Forever trees.
  - **From Method.gg's guides** (WoW Forever levelling guides, updated 14–24 Nov 2026): Warrior Arms and Protection, Mage Frost, Hunter Beast Mastery, Paladin Retribution, all three Warlock specs, and Druid Feral and Balance (Method.gg names the talents; the point counts are Claude's). Claude filled in any points the guides didn't name.
  - **Mostly Claude's own**, because no guide covers them: the rest, including all Priest, Rogue and Shaman drafts and Druid Restoration. Check them against a guide.
  - Each draft's note in the editor says which parts came from where.
- **Edit:** opens the build editor, with the three trees and the ordered list of 51 points by level.
  - **Click a talent** to add a point, after the selected step if one is selected. **Right-click** removes its last point.
  - **↑ ↓ ×** on a step move it or remove it.
  - Points that break the tree rules (row not unlocked yet, prerequisite not maxed) are moved to the first legal level and marked ↧.
  - **Save** keeps your version. **Reset to draft** brings back the draft. **Save as new build** keeps both.
- **Where it's saved:** your choices go to `data/talent-plans.json` in the project folder (through the helper), with a copy in the browser.
- **Tree data:** talent trees and icons are WoW Forever 1.60.1 data from [talentsforever.com](https://talentsforever.com/) (CC BY 4.0), stored in `web/talents/`. Talent and profession icons load from Wowhead's icon server (`wow.zamimg.com`) when shown, so they need an internet connection; the project doesn't redistribute Blizzard's art.

### Character renders (what the character looks like)

A character's Talents page can show Blizzard's own render of the character, the image the armory uses. Blizzard updates it each time the character logs out. It comes from the official Battle.net API, so it needs a free API client. One-time setup:

1. Go to <https://develop.battle.net/access/clients> and sign in with your Battle.net account.
2. Click **Create Client**.
   - Any name works (e.g. "ATT dashboard").
   - For **Redirect URLs**, enter `http://localhost`. It isn't used, but the form requires one.
   - Leave **Service URL** empty, and describe the intended use as "personal dashboard".
3. Copy the **Client ID** and **Client Secret**.
4. In the project's `data` folder, copy `blizzard-api.example.json` to **`blizzard-api.json`** and paste both values in.
   - `region` is your WoW region (`us`, `eu`, `kr` or `tw`). Remove the line to have the helper try each one.
   - The file is git-ignored. The secret stays on your PC and is only used by the helper (`serve.py`); the page never sees it.
5. Restart the dashboard (**Stop** on its toolbar, then double-click **Start Dashboard.cmd**).

How it works:
- Forever characters are looked up by name alone, e.g. "Example Name" → `example-name` in namespace `profile-forever-<region>` ([wowdb.dev's Forever API guide](https://wowdb.dev/forever-api)).
- Image links are cached in `data/media-cache.json` for 6 hours ("not found" for 1 hour). The images themselves load from Blizzard's render server.
- A character that has never logged out since Forever launched may have no render yet.
- **Backdrop:** Forever's API gives only the figure, on a transparent background. A **Class | Faction | Scenery** switch on the render chooses what's drawn behind it, and the page remembers the choice:
  - **Class:** a glow in the class colour.
  - **Faction:** blue or red with a simple drawn shield or banner (not Blizzard's crests).
  - **Scenery:** a drawn landscape of the race's home zone: Elwynn, Dun Morogh, Teldrassil, Durotar, Tirisfal or Mulgore.

Firefox has no File System Access API, so the page falls back to a plain file picker there and you have to pick the file again on each visit.

## Install the addon

Link the addon folder into each flavor you play. A junction means edits here apply everywhere. Run in PowerShell:

```powershell
$src = "$env:USERPROFILE\Desktop\GlobalAltHelper\addon\GlobalAltHelper"
foreach ($f in '_retail_','_forever_') {
  New-Item -ItemType Junction -Path "C:\Program Files (x86)\World of Warcraft\$f\Interface\AddOns\GlobalAltHelper" -Target $src
}
```

After moving this folder, re-aim the junctions with `powershell -ExecutionPolicy Bypass -File tools\migrate-to-globalalthelper.ps1 -Relink` (game closed).

## License

MIT, see [LICENSE](LICENSE).

Third-party content, not covered by the MIT license:
- `web/talents/forever-trees.js`: WoW: Forever talent tree data from [talentsforever.com](https://talentsforever.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- World of Warcraft names, icons and character renders belong to Blizzard Entertainment. Icons and renders load from Wowhead's and Blizzard's servers at run time and aren't included in this project.

## Releasing

1. Bump `## Version:` in `addon/GlobalAltHelper/GlobalAltHelper.toc`, `ADDON_VERSION` in `GlobalAltHelper.lua` (add its change notes to `CHANGES`) and `DASHBOARD_VERSION` in `web/serve.py`. The build checks that all three match.
   - Publish the GitHub release with the tag `v<version>` at the same time as the CurseForge upload. The dashboard's update banner reads GitHub's latest release.
   - Run the tests: `node tests/run-all.js --real`. The first time, run `npm install` in `tests/` to get the Lua engine. `--real` adds checks on your own saved file; without it, only the built-in examples run.
2. If `art/icon.svg` changed: `powershell -ExecutionPolicy Bypass -File tools\build-art.ps1`. This writes `addon/GlobalAltHelper/media/icon.tga`, `art/curseforge-logo.png` and `web/icon.svg`.
3. Run `node tools\check-builds.js`. It fails if a class in the tree data has no builds, or if a build has an unknown talent, the wrong number of points, or points out of legal order.
4. Run `powershell -ExecutionPolicy Bypass -File tools\build-release.ps1`. It writes two zips into `dist/`:
   - `GlobalAltHelper-<version>.zip`: the addon. Upload this to CurseForge.
   - `GlobalAltHelper-Dashboard-<version>.zip`: the dashboard, as a separate download.
   - Both are built from an allow-list. The build stops if a private file gets in: `blizzard-api.json`, `media-cache.json`, `talent-plans.json`, `settings.json`, `__pycache__`.
5. The CurseForge page text is in `docs/curseforge-description.md`.

## In-game commands

| Command | Effect |
|---|---|
| Minimap button (ring-and-bars icon) | Opens the **options window**. It has **Save now for dashboard** (asks Yes/Cancel, then recalculates and reloads the UI; not available in combat), *Recalculate on logout*, *Show minimap button*, and a character list where you **uncheck a character to ignore it**. Drag the button to move it around the minimap. |
| `/gah options` | Open the options window (works even when the minimap button is hidden) |
| `/gah save` | Same as the button, without the confirmation |
| `/gah` | Recalculate and print the numbers in chat (written to disk at the next logout/reload) |
| `/gah auto on\|off` | Recalculate on logout (default on) |
| `/gah minimap` | Show or hide the minimap button |
| `/gah ignore [name]` | Ignore a character (e.g. a bank alt): it's no longer scanned and is hidden on the dashboard. Its data is kept, and its gold is still saved at each logout and counted in the gold total. Without a name it applies to the current character. The name can be the in-game name ("My Bank Alt") or `Name-Realm`. |
| `/gah unignore [name]` | Include it again; its kept data reappears straight away |
| `/gah ignored` | List ignored characters |
| `/gah forget [Name-Realm]` | Delete a character's saved data |
| `/gah import` | Paste the mail plan from the dashboard's Storage page ("Copy for game") |
| `/gah mail` | Show or hide this character's mail checklist (it also opens by itself at a mailbox, with an **Alts** button to fill in the recipient) |
| `/gah scanitems [stop\|status\|full]` | Scan every item ATT knows for the Sets and Weapons pages (`full` redoes everything). On an English WoW: Forever client the first scan loads the addon's built-in item catalog instead of asking the server, and only fetches what the catalog lacks. Items the server is slow to answer are retried in the background. |
| `/gah lookcheck <itemID>` | Show what the game says about one item's look (its sources and which are collected) and which saved items share it |
| `/gah crafters` | List your saved crafters: each one's professions, skill and number of known recipes |
| `/gah timings` | How much of the last loading screen and logout this addon took (its code, reading its saved file, its startup work, unpacking a big item list, the logout save, with ATT's own update pass and the missing lists shown separately) |
| `/gah news` | Show this version's "what's new" window again |
| `/gah dashboard` | A window with the dashboard's download link (GitHub, latest release) to copy. The dashboard isn't part of the CurseForge install; the options window and the first-login message show the link too. |
| `/gah map` | Show or hide your other characters as dots on the world map (same as the **Alts** box in the map's bottom-left corner). Each dot is where that character last logged out; hover for names, levels and how long ago. Ignored characters aren't shown. |
| `/gah alts [item]` | Explain the alt-upgrade tooltip lines: each alt's saved upgrade list, and why it is or isn't used. With an item link or ID, which alts that item would upgrade. |

**Alt upgrades on tooltips (needs GearQuest):** hovering an unbound item (Bind on Equip, or no binding) adds an *Alt upgrades* section under GearQuest's lines: each of your other characters on the same realm and faction that it would upgrade, with their spec, the slot and the same score gain GearQuest shows. It appears whenever GearQuest's own tooltip block does. Each alt's list is saved while you play that alt (GearQuest can only score the character you're on), so log each alt in once after installing. Ignored characters and soulbound items are left out.

Don't use `/attexport`: that's ATT's own Export window.

### Update notice in game

The addon sends one tiny addon message with its version number:
- to your guild when you log in;
- to your party or raid when you join a group.

If a guildmate or group member has a newer version, you get one chat line saying so, repeated at each login until you update. If theirs is older, your copy whispers its version back once, so they hear about it too.

Rules it follows:
- It never sends in combat or inside instances.
- It sends at most once per channel every 5 minutes.
- It sends nothing but the version number.

WoW writes SavedVariables only on logout, exit, character switch, or `/reload`. The addon recalculates at exactly that moment, so a normal log-out always saves current numbers. WoW has no way to save without one of those, so the button does a UI reload.

## Output

The scan writes to `WTF/Account/<ACCOUNT>/SavedVariables/GlobalAltHelper.lua`. Retail and `_forever_` each have their own copy of this file.

```lua
GlobalAltHelper = {
  schemaVersion = 2,
  config = { autoScan = true, lastVersion = "0.3.0", newestSeen = "0.4.0" },  -- newestSeen: newer version heard of in game
  meta = { attVersion = "5.4.19", gameVersion = "...", projectID = 1 },
  characters = {
    ["Name-Realm"] = {
      class, classFile, race, faction, level, lastUpdated, mode,
      global      = { progress, total, percent },   -- ATT Main List total
      currentZone = uiMapID,                         -- key into zones (nearest listed ancestor of where the scan ran)
      name, realm, classColor, raceName,                         -- display name, realm, class colour (RRGGBB)
      stats       = { gold, zone, subzone, guild, deaths, itemLevel, itemLevelEquipped, lastSeen,
                      xp, xpMax, rested, resting, maxLevel },  -- refreshed on logout too; resting = in an inn/city
      zones       = { [uiMapID] = { name, level = "continent"|"zone"|"subzone", continentID, parentMapID,
                                    expansionID, expansion, levelMin, levelMax, progress, total, percent } },  -- every zone in ATT
      instances   = { [instanceID]  = { name, type = "dungeon"|"raid", expansionID, expansion, levelMin, levelMax, progress, total, percent } },
      professions = { [skillLineID] = { name, kind = "primary"|"secondary", rank, maxRank, progress, total, percent } },  -- known professions only
      attVersion, accountWide,   -- staleness signals: ATT version at the scan, account-wide collection count at the scan
      classID, raceID, factionID, filters,   -- ATT's class/race/faction IDs and the ATT item-type filter IDs this character shows
      talents     = { active, numGroups, unspent, groups = { [1] = { [talentName] = rank }, [2] = {...} } },  -- spent points per spec
      missing     = { z = { [uiMapID] = list }, i = { [instanceID] = list }, p = { [skillLineID] = list } },
                    -- list = "h,k;h,k": h indexes attHeads (0 = no heading), k = thing key like "q:123" (quest 123)
    },
  },
  attThings  = { ["q:123"] = "Quest name", ... },   -- names of the things in the missing lists, shared by every character
  attHeads   = { "Quests", "Rare > Mob name", ... }, -- the lists' headings, shared
  attPending = { ["i:456"] = true, ... },           -- names still to fetch in the background
  -- Account-wide things collected per session (written at logout). Trimmed once every character has saved past them.
  awLog = {
    start = firstLogTime,
    entries = { { ts = logoutTime, k = "Transmog", id = sourceID, f = filterID, loc, c = { classIDs }, races = { raceIDs }, r = factionID, sk = skillID },
                { ts = logoutTime, bulk = n }, ... },   -- bulk: too many in one session to list (e.g. ATT refresh); counts for everyone
  },
  -- The whole WoW account, from the newest logout with ATT in Account Mode. record = like a character's, without the character details.
  account = { record = { lastUpdated, mode, global, zones, instances, professions, missing, types, attVersion }, history = { ... } },
  -- One snapshot per save, even when nothing changed. rows holds every row in the first snapshot, then only rows that changed (empty when none did).
  history = {
    ["Name-Realm"] = { { ts = saveTime, d = "2026-11-25", p = collected, t = total, rows = { z = { [uiMapID] = { p, t } }, i = {...}, p = {...} }, m = "ATT mode", x = "all" or "Classic,MID" (ATT's expansion filters), k = { counts per type, same text as types } }, ... },
  },
}
```

## Where the numbers come from

- Everything comes from one read-only `TopLevelUpdateGroup` pass over ATT's **main window** (Main List) tree, after ATT finishes its background cost calculation. The overall number is verified against ATT's own saved `PrimeData`.
- **Zone numbers match the Zones section of ATT's main window, not the Mini List.** The Mini List also pulls in content linked to a zone from elsewhere in ATT, so its numbers differ; Elwynn, for example, is 126/155 in the main window and 193/272 in the Mini List.
  - Building Mini Lists for zones the player isn't in changed ATT's own in-game numbers until `/reload` (`docs/incidents/incident-004`), so the addon doesn't do it.
  - A collected item counts in every zone that lists it, so no character needs to visit a zone for its row to stay current.
- Every zone in ATT is exported for every character, including zones the character has never visited. A parent row's total already includes its children's totals.
- `expansionID` is the expansion the zone was introduced in. It comes from ATT's "added with patch" value on the zone or its continent. Group by `continentID` or by `expansionID`.
- All numbers respect the logged-in character's ATT filters. A logout with ATT in Account Mode is saved as the account's record (`account`), not as the character's. In ATT's Debug Mode the numbers are no longer per character, and the `mode` field records that.
