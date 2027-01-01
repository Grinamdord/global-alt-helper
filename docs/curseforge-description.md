# Global Alt Helper

**Everything about all your alts on one page: AllTheThings progress, transmog sets and weapons in 3D, crafting for your alts, gold, rested XP and talent plans.**

> **You also need the free dashboard to see your numbers.** It's a small program for your PC, so CurseForge can't install it: [download the *GlobalAltHelper-Dashboard* zip from GitHub](https://github.com/Grinamdord/global-alt-helper/releases/latest), unzip it anywhere and double-click **Start Dashboard.cmd** (Windows, needs [Python 3](https://www.python.org/downloads/)). In game, `/gah dashboard` shows the link too.

AllTheThings shows the character you're logged in on. Global Alt Helper saves each character's progress when you log out. A companion dashboard on your own PC then puts them all together: every zone, dungeon, raid and profession, one column per character, plus pages for item sets, weapons and crafting.

> Unofficial companion addon. It isn't made by or affiliated with the AllTheThings team. **AllTheThings is required.**
>
> **New to AllTheThings?** It's a big addon (its database covers every collectible in the game), and CurseForge installs it along with this one. Expect longer loading screens and more memory use than with small addons. If you haven't used it before, try AllTheThings on its own first and make sure your PC handles it well.

## What you get

- **One table for all your alts.** Completion % for every zone, dungeon/raid and profession, with characters grouped by race and coloured by class. Hover a name for level, gold, location, item level, deaths and recent gains.
- **Count only what you care about.** Tick the expansions and the types of things (quests, mounts, appearances...) you want. The table, hover cards, missing lists and history all follow, and one click brings back ATT's own numbers.
- **Solo or whole account.** Switch between one column per character and one column for your whole WoW account. Log out once with AllTheThings in Account Mode to fill it; your characters' own numbers stay as they are.
- **What's still missing, like ATT's list.** Click any character's box (a zone, dungeon, raid or profession) to see everything ATT still counts as missing there, under ATT's own headings (Quests, Zone Drop, Rare mobs, Recipes...), with a search box. The list always matches the box's numbers.
- **Estimates for alts you haven't logged in.** When one character collects something account-wide that another can use (armour type, class, race, faction and profession all count), the other character's numbers go up as an estimate, with a track record of how close past estimates were. Updating ATT doesn't stop them. Only alts it can't estimate are flagged "needs a login".
- **History chart.** Progress over time for every character, from the last 24 hours to all time. If you've saved with different AllTheThings settings, a switch chooses which ones the chart shows, and you can remove a save you don't want on the chart.
- **Gold total** across the account, including hidden bank alts.
- **Update notice.** The dashboard tells you when a new version is out, and in game you get a chat line when a guildmate or group member has a newer version.
- **Rested XP** at a glance, estimated up to the present, including when it will be full.
- **Talent planner (WoW: Forever).** Choose a levelling build per character, primary and secondary. The dashboard highlights the next talent to take, with full trees and an editor for your own builds.
- **Optional character renders.** Your character's armory image on its talent page, using your own free Battle.net API key.

### Transmog: sets and weapons (WoW: Forever)

- **Every item set**, with or without a set bonus: white, green, blue and purple sets, Tier 0.5 styles included. Each set shows which looks your account has collected (looks are account-wide, so one scan covers everyone), its level range and armour type. Hover a piece to see where it drops.
- **Every weapon, shield and off-hand look**, collected or not, with a filter for what each class can use. Items that share a look are grouped, since you only need one of them.
- **Filters** for character, quality, level, set bonus, completed / not completed, and a search box.
- **Counts like your ATT.** In ATT's Unique mode (the default), items that share a look count once; in Completionist mode ("+Sources"), each item counts. The dashboard follows whichever your ATT uses.
- **Hunting lists per zone and dungeon.** A 🎯 marker next to a zone or dungeon in the main table shows how many looks are still to collect there from drops and rare mobs. Click it for the list grouped by the mob to kill, each with a map of where it spawns, a TomTom `/way` line to copy, and how many of that mob you've killed and how often it dropped what you need (the addon counts the mobs you loot), plus Wowhead's drop chance as expected kills ("Wowhead: 1 in 23 kills"). After an AllTheThings update, the list tells you when to press Update so new items show up.

### Camping rares for gold (WoW: Forever)

- **Park spare alts where the money is.** Add a character to the Camping page and it recommends up to five rares that alt can kill easily, in zones it has visited, ordered by average gold per kill. Or pick any rare yourself.
- **Everything on one card.** The rare's level and drops with their prices, a map of where it spawns, a TomTom `/way` line to copy, and whether your alt is parked there yet.
- **Real asking prices.** Choose your region and realm type once, and the dashboard downloads auction prices from [AzerothAuctions](https://azerothauctions.com) at most once a day. Drops that hardly sell count at their vendor price. If you use Auctionator, your own scans fill in what's missing.

### 3D preview (WoW: Forever)

- **See any of your characters in a set.** Their own race (Skyborne included) and body type, on the high-resolution models, with the set over their current gear or on its own.
- **Try on any weapon or off-hand** over whatever is showing, to plan a whole outfit. Pick versions of a piece, hide the helm or cloak, or switch to another alt.
- **Weapons on their own**, turnable and zoomable, for a close look at daggers, wands and off-hands.

### Crafting for your alts

- **Who can make what.** Each crafter's recipes are saved when you open the profession window. Any item tooltip, on any character, then says which of your characters can craft it, or why not yet (recipe not learned, skill too low).
- **What to craft.** With the GearQuest addon installed, each alt's crafted gear upgrades are listed so you can tick them.
- **Which alt wants that drop.** With GearQuest installed, an unbound item's tooltip lists your other characters it would upgrade, with their spec, the slot and GearQuest's score gain. Bind-on-Equip greens go straight to the right alt.
- **Who mails what.** Tick crafts and the dashboard works out the materials from every character's bags, bank and mailbox, and the fewest mails to get them to the crafter. Anything nobody has is listed as missing. Horde and Alliance characters are planned separately, since mail can't cross factions.

### Storage alts and a mail checklist

- **Rules for storage alts.** Give storage roles (mining, herbalism, skinning, cloth, general) to characters per faction, and choose where each kind of material belongs: ore and bars to the miner, herbs to the herbalist, and so on. The dashboard lists what every character should mail where, after what crafting needs.
- **A checklist at the mailbox.** Copy the plan from the dashboard and paste it into the game once. At a mailbox, each character gets its list of mails to tick off, and a **Prepare** button fills in the recipient and attaches the items; you press Send. An **Alts** button fills in any of your characters' names; characters you forget on the dashboard leave it at the next login or `/reload`.
- **Vendor materials stay put.** Flux, thread, vials and dyes are bought by the crafter instead of being mailed around; the checklist says what to buy.

## How it works

1. The addon recalculates each character's numbers at logout and saves them with WoW's normal SavedVariables. There's no extra load while you play.
2. The dashboard is a small local program. It reads those saved files and shows them in your browser. Nothing is uploaded anywhere; it only listens on your own PC (127.0.0.1). On its own it only asks the internet for GitHub's "latest release" page (the update notice) and, once you use the Camping page, for rare and item details from Wowhead and auction prices from AzerothAuctions. Those requests hold item and creature numbers, or your region, realm type and faction; nothing else about you or your characters. A light in its toolbar shows whether it's running; it runs without a window and has a Stop button; when it's stopped, the page says so and reconnects by itself when you start it again. In game, the minimap button's tooltip shows how up to date the dashboard's copy of your character is.
3. For the Sets and Weapons pages, press **Scan items** once in the addon's window (minimap button). On an English WoW: Forever client it loads the addon's built-in item catalog straight away; otherwise it reads every item AllTheThings knows, which takes a few minutes. Slow items are retried in the background while you play. It only needs repeating after big game patches; collected looks update at every logout.
4. The 3D preview uses Wowhead's model viewer and needs an internet connection. The dashboard fetches the models for you and keeps a copy, so a look you've viewed opens instantly next time. Only item numbers are sent, nothing about you or your characters.

## Installing

**Addon:** install from CurseForge as usual. Make sure AllTheThings is installed too. If AllTheThings is new to you, log in once with only AllTheThings turned on to see how your PC handles it, then turn this addon on.

**Dashboard (Windows):**
1. Install [Python 3](https://www.python.org/downloads/) and tick *Add python.exe to PATH*.
2. Download the dashboard zip: [latest release on GitHub](https://github.com/Grinamdord/global-alt-helper/releases/latest) (the *GlobalAltHelper-Dashboard* zip). Unzip it anywhere.
3. Double-click **Start Dashboard.cmd**. Your browser opens the dashboard. No window stays open; stop it with the Stop button on the dashboard's toolbar.
4. Log out of each character once, so the addon saves its numbers.

If WoW isn't in `C:\Program Files (x86)\World of Warcraft`, copy `data\settings.example.json` to `data\settings.json` and enter your WoW folder.

## In game

- **Minimap button:** options, **Save now** (reloads the UI so the dashboard updates straight away), **Scan items** with a progress bar, and a list where you can hide characters such as bank alts.
- `/gah options`: the same window, even when the minimap button is hidden.
- `/gah save`: save now.
- `/gah ignore [name]` and `/gah unignore [name]`: hide or show a character. A hidden character's gold still counts in the total.
- `/gah forget Name-Realm`: delete a character's saved data (or use **Characters...** on the dashboard).
- `/gah scanitems`: the item scan (`stop`, `status`, `full` to redo everything).
- `/gah lookcheck <itemID>`: what the game says about one item's look, and which saved items share it.
- `/gah import` and `/gah mail`: paste the dashboard's mail plan, and show the mail checklist.
- **Alts on the world map:** a small dot where each of your other characters logged out; hover for names and levels. Turn it off with the **Alts** box in the map's corner, or `/gah map`.
- `/gah alts`: what the alt-upgrade tooltip found, and why.
- `/gah timings`: how much of the last loading screen and logout this addon took.
- `/gah news`: what's new in this version.
- `/gah dashboard`: the dashboard's download link, ready to copy.

## Supported versions

Retail and WoW: Forever, the same as AllTheThings. The talent planner, the Sets and Weapons pages, the Camping page and the 3D preview are for Forever only.

## Credits

- [AllTheThings](https://www.curseforge.com/wow/addons/all-the-things), which provides all the collection data. This addon only reads it.
- Talent tree data for WoW: Forever comes from [talentsforever.com](https://talentsforever.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Icons load from Wowhead's icon server.
- Draft levelling builds are partly based on Method.gg's WoW: Forever guides. They're editable, so check them against a current guide.
- 3D models and the model viewer are [Wowhead](https://www.wowhead.com/forever)'s, loaded at run time for personal viewing; nothing of theirs is included in this download.
- Auction prices on the Camping page come from [AzerothAuctions](https://azerothauctions.com), or from your own Auctionator scans.
- Crafted-upgrade suggestions come from the GearQuest addon, when installed.

Author: Grinamdord · Source and issues: [github.com/Grinamdord/global-alt-helper](https://github.com/Grinamdord/global-alt-helper)
