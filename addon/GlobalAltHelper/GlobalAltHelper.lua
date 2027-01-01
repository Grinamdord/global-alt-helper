--[[
GlobalAltHelper — companion addon for AllTheThings (ATT).

WHAT: For the logged-in character, exports ATT completion (progress / total / percent) for:
        - overall (ATT Main List total)
        - every zone in ATT's Zones category (continents, zones, sub-zones)
        - every dungeon / raid in ATT's Instances category
        - every profession the character knows
        - the zone the character is standing in at scan time
      into the GlobalAltHelper SavedVariable, keyed by "Name-Realm".
WHY:  ATT only shows these numbers one window at a time for the current character. Exporting them per
      character lets the web dashboard build a Characters x Zones/Instances/Professions matrix with no manual
      data entry; because ATT computes the numbers, they follow every ATT database update automatically.

How: one call to ATT's own TopLevelUpdateGroup on the Main List root recomputes progress/total for the whole
     database under the current character's filters; we then read the numbers off the zone/instance/
     profession groups. Every zone is exported for every character, whether or not they've been there.

ATT internals used (verified against ATT 5.4.19, identical files in _retail_ and _forever_):
  _G.AllTheThings                          -> ATT's private `app` table (src/base.lua)
  app:GetWindow("Prime", true).data        -> Main List root; falls back to app:GetDatabaseRoot()
  root.g[i].RootCategory                   -> "Zones" / "Instances" / "Professions" (AllTheThings.lua OnDataCached)
  app.TopLevelUpdateGroup(group)           -> recomputes progress/total honoring character filters (DataHandling.lua)
  group.mapID+key=="mapID", group.instanceID/isRaid/expansionID, group.professionID -> row identity
  app.CurrentCharacter.Professions / .ActiveSkills + app.SkillDB.SkillToSpell -> known professions
  app.CurrentMapID                         -> the map ATT considers "current"
  app.Runners.costs / app.UpdateRunner     -> ATT background work; manual scans wait until both are idle

When: the scan runs on PLAYER_LOGOUT (logout, exit, character switch, /reload) — the only moments WoW writes
      SavedVariables — so the file always holds numbers from the end of the session. The minimap button /
      `/gah save` reloads the UI to trigger that on demand.
]]

-- WHAT: Capture this addon's folder name and its private namespace table from the varargs WoW passes to every file.
-- WHY:  The name lets ADDON_LOADED recognise our own load event. The namespace (`ns`) is shared only by this addon's
--       files, so Crafting.lua can reuse InitDB / GetCharacterKey without making them globals.
local ADDON_NAME, ns = ...

-- WHAT: A millisecond clock (debugprofilestop) and this session's load timings, filled as the addon loads:
--       fileStart (this line), filesDone (end of the last file, AltMap.lua), then the ms each startup handler took.
-- WHY:  Players reported slow game loading (2026-12-19). `/gah timings` shows what this addon costs, split into its
--       own code and the game reading its saved file, so the cause can be measured instead of guessed.
local Clock = debugprofilestop or function() return 0 end
ns.Clock = Clock
ns.perf = { fileStart = Clock() }

-- WHAT: Version of the SavedVariables layout written below.
-- WHY:  The dashboard can branch on this; bumped to 2 when zones switched from a configured list to "all zones".
local SCHEMA_VERSION = 2

-- WHAT: Module-local state.
-- WHY:  pendingScan remembers a manual scan requested in combat. Local (not a global) so it can't collide with other
--       addons.
local pendingScan = nil

-- WHAT: State for waiting on ATT's background calculation before a scan starts.
-- WHY:  waitingForATT blocks duplicate scans while a wait timer is pending; the cap guarantees an export happens
--       even if ATT's runner never reports idle.
local waitingForATT = false
local waitedSeconds = 0
local MAX_WAIT_SECONDS = 120

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

-- WHAT: Prints a prefixed message to the default chat frame.
-- WHY:  Keeps all addon output visually identifiable.
local function Print(msg)
	DEFAULT_CHAT_FRAME:AddMessage("|cff66ccffAlt Helper:|r " .. tostring(msg))
end

-- WHAT: Converts progress/total to a percentage TRUNCATED (not rounded) to two decimals, capped at 100 (0 when total is 0).
-- WHY:  Matches what ATT displays: Color.lua GetNumberWithZeros cuts the string after the "Precision" decimals
--       (default 2) and GetProgressColorText caps at 100%. Rounding showed e.g. 83.12 where ATT shows 83.11 (128/154).
--       The tiny epsilon absorbs float error (e.g. 0.29 * 10000 = 2899.9999...) that would otherwise truncate one too low;
--       ATT avoids that because tostring() prints 14 significant digits.
local function Percent(progress, total)
	if not total or total <= 0 then return 0 end
	local ratio = math.min(1, (progress or 0) / total)
	return math.floor(ratio * 10000 + 1e-7) / 100
end

-- WHAT: Strips WoW color/escape codes ("|cffRRGGBB", "|r") from a display string.
-- WHY:  ATT group names are often pre-colored for its UI; the dashboard wants plain text.
local function CleanText(text)
	if type(text) ~= "string" then return nil end
	return (text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""))
end

-- WHAT: Builds the "Name-Realm" key for the current character.
-- WHY:  The same name can exist on several realms; UnitFullName's realm can be nil very early in login,
--       so fall back to the normalized realm name (no spaces), matching WoW's own Name-Realm convention.
local function GetCharacterKey()
	local name, realm = UnitFullName("player")
	if not realm or realm == "" then
		realm = (GetNormalizedRealmName and GetNormalizedRealmName()) or (GetRealmName() or ""):gsub("%s", "")
	end
	return name .. "-" .. realm
end

-- WHAT: Builds the { name, progress, total, percent } record the dashboard consumes.
-- WHY:  One shape for every row type keeps the dashboard parser simple.
local function MakeRecord(name, group)
	local progress, total = group.progress or 0, group.total or 0
	return { name = name, progress = progress, total = total, percent = Percent(progress, total) }
end

-- WHAT: Best display name for an ATT group, falling back to a generic label.
-- WHY:  Some groups only resolve .name lazily or carry colored .text; never export an empty name.
local function GroupName(group, fallback)
	return CleanText(group.name) or CleanText(group.text) or fallback
end

-- ---------------------------------------------------------------------------------------------
-- SavedVariables
-- ---------------------------------------------------------------------------------------------

-- WHAT: Ensures the GlobalAltHelper SavedVariable exists with its config/characters tables.
-- WHY:  WoW restores SavedVariables before ADDON_LOADED; first-ever load gets nil and must be seeded.
local function InitDB()
	GlobalAltHelper = GlobalAltHelper or {}
	local db = GlobalAltHelper
	db.schemaVersion = SCHEMA_VERSION
	db.config = db.config or {}
	-- WHAT: Drop the obsolete configured zone list from schema 1.
	-- WHY:  Zones are now always "all zones in ATT"; a stale list would only confuse anyone reading the file.
	db.config.zones = nil
	-- WHAT: Drop the result of the removed /gah check diagnostic.
	-- WHY:  It described the abandoned Mini List method and would only mislead the dashboard or a reader.
	db.check = nil
	if db.config.autoScan == nil then
		-- WHAT: Recalculate-on-logout defaults to on (config key kept as `autoScan` for existing files).
		-- WHY:  The point is "no manual steps": logging out of each alt refreshes its column.
		db.config.autoScan = true
	end
	db.characters = db.characters or {}
	-- WHAT: Characters excluded from scanning/export, keyed by character key ("Name-Realm") => display name.
	-- WHY:  User has a bank alt that should never appear on the dashboard or pay the logout scan cost.
	db.ignored = db.ignored or {}
	-- WHAT: Progress history per character key: a list of daily snapshots (see RecordHistory).
	-- WHY:  Kept outside `characters` because each save replaces the character entry wholesale; history must survive.
	db.history = db.history or {}
	-- WHAT: `db.account` = { record, history } from logouts in ATT's Account Mode (WriteAccount); not created here.
	-- WHY:  Issue #19: absent means "no Account Mode logout yet", which the dashboard tells the player. Kept outside
	--       `characters` because the map, crafting, mail and upgrade code would all take it for a character.
	-- WHAT: Known recipes per crafting character, keyed by character key (see Crafting.lua).
	-- WHY:  Kept outside `characters` because each logout scan replaces the character entry wholesale, while recipes
	--       are only re-read when a profession window opens.
	db.crafters = db.crafters or {}
	-- WHAT: Bag/bank item counts per character, and material names (see Inventory.lua).
	-- WHY:  The crafting tooltip and the dashboard's mail list need to know who holds which materials.
	db.inventory = db.inventory or {}
	db.itemNames = db.itemNames or {}
	-- WHAT: GearQuest's crafted-gear upgrades per character (see Upgrades.lua).
	-- WHY:  Feeds the dashboard's "Upgrades for alts" list; kept outside `characters` for the same reason as crafters.
	db.upgrades = db.upgrades or {}
	-- WHAT: Heirlooms the account has: { [itemID] = true }, only ever added to (RefreshHeirlooms, MissingList.lua).
	-- WHY:  Issue #25: the game denies them while it is quitting. Saved, so a short session still knows them.
	db.heirlooms = db.heirlooms or {}
	return db
end

-- ---------------------------------------------------------------------------------------------
-- ATT data collection
-- ---------------------------------------------------------------------------------------------

-- WHAT: Checks that the ATT functions/data this addon relies on exist.
-- WHY:  ATT refactors internals often; a clear message beats a Lua error mid-scan.
local function ValidateATT(app)
	if not app then return false, "AllTheThings is not loaded." end
	if type(app.TopLevelUpdateGroup) ~= "function" then
		return false, "ATT API changed: app.TopLevelUpdateGroup is missing. GlobalAltHelper needs an update."
	end
	if not (app.GetWindow or app.GetDatabaseRoot) then
		return false, "ATT API changed: cannot find the Main List root. GlobalAltHelper needs an update."
	end
	return true
end

-- WHAT: Finds a top-level ATT database category by the key ATT assigned it (e.g. "Zones").
-- WHY:  ATT tags each root category with RootCategory = <categories key>; stable across flavors,
--       unlike header IDs or localized names.
local function FindCategory(root, key)
	local g = root and root.g
	if not g then return nil end
	for i = 1, #g do
		if g[i].RootCategory == key then return g[i] end
	end
end

-- WHAT: True if the group is an ATT Map object (not just a header that happens to carry a mapID field).
-- WHY:  Headers like the Zones category itself have mapID set for map-pin purposes; only real Map objects
--       (key == "mapID") are zone rows.
local function IsMapGroup(group)
	return group.mapID and group.key == "mapID"
end

-- WHAT: Recursively collects every map group under the Zones category.
-- WHY:  ATT's layout is Zones > continent map > zone map > sub-zone map (verified in Standard and Vanilla DBs).
--       We record each map's continent, parent and level so the dashboard can group or collapse rows. Non-map
--       groups (headers such as "Achievements", "Quests") are walked through but not recorded.
--       Note: a parent's total already includes its children's totals.
local LEVELS = { "continent", "zone", "subzone" }

-- WHAT: Converts an ATT "added with patch" value (awp, e.g. 100002 = 10.0.2) to an expansion number + name.
-- WHY:  ATT's Zones tree is grouped by continent, not expansion. Every continent and many zones carry awp
--       (e.g. Azuremyst Isle = 20003 although it sits on Kalimdor), so floor(awp / 10000) gives the expansion a
--       zone was introduced in. Names come from WoW's localized EXPANSION_NAME<n-1> globals when available.
local function ExpansionFromAWP(awp)
	awp = tonumber(awp)
	if not awp or awp <= 0 then return nil, nil end
	local exp = math.floor(awp / 10000)
	return exp, _G["EXPANSION_NAME" .. (exp - 1)] or ("Expansion " .. exp)
end

local function CollectZones(node, out, depth, continentID, parentMapID, inheritedAWP)
	local g = node.g
	if not g then return end
	for i = 1, #g do
		local child = g[i]
		if IsMapGroup(child) then
			-- WHAT: Use the map's own awp, else the nearest ancestor map's.
			-- WHY:  Zones without awp were added with their continent (e.g. original Kalimdor zones = Classic).
			--       rawget first (data field on the object); then normal lookup in case ATT exposes it via metatable.
			local awp = rawget(child, "awp") or child.awp or inheritedAWP
			local expansionID, expansionName = ExpansionFromAWP(awp)
			out[#out + 1] = {
				group = child,
				level = LEVELS[depth + 1] or "subzone",
				continentID = continentID or child.mapID,
				parentMapID = parentMapID,
				expansionID = expansionID,
				expansionName = expansionName,
			}
			CollectZones(child, out, depth + 1, continentID or child.mapID, child.mapID, awp)
		elseif not child.instanceID then
			-- WHAT: Descend through headers but not into instances listed under a zone.
			-- WHY:  Instances are exported from the Instances category; recording them here would duplicate rows.
			CollectZones(child, out, depth, continentID, parentMapID, inheritedAWP)
		end
	end
end

-- WHAT: Recommended level range for a map/instance as (min, max), or nil.
-- WHY:  User wants a level column to sort by. ATT's own `lvl` field is rare (0 of _forever_'s zones, 7 of 32 instances),
--       so the game's C_Map.GetMapLevels(uiMapID) is the main source; ATT's lvl (number or {min, max}) is used when the
--       game reports nothing. Zero/absent values mean "unknown" and are dropped.
local function LevelsFromATT(group)
	local lvl = rawget(group, "lvl")
	if type(lvl) == "number" and lvl > 0 then return lvl, lvl end
	if type(lvl) == "table" and tonumber(lvl[1]) then return tonumber(lvl[1]), tonumber(lvl[2]) or tonumber(lvl[1]) end
end
local function LevelsFromMap(mapID)
	if not (mapID and C_Map and C_Map.GetMapLevels) then return nil end
	local ok, minLevel, maxLevel = pcall(C_Map.GetMapLevels, mapID)
	if ok and minLevel and minLevel > 0 then return minLevel, (maxLevel and maxLevel > 0) and maxLevel or minLevel end
end
local function GetLevels(group, mapID)
	local minLevel, maxLevel = LevelsFromMap(mapID)
	if minLevel then return minLevel, maxLevel end
	return LevelsFromATT(group)
end

-- WHAT: Best available name for an instance group.
-- WHY:  For some instances (e.g. two _forever_ raids, IDs 78789/78790) ATT has no name and shows "Map ID #???".
--       Fallbacks, in order: ATT's name → the game's Encounter Journal (where that API exists) → the name of the first
--       achievement listed under the instance (each of those raids has one) → "Instance <id>".
local function FindFirstAchievementID(group, depth)
	if depth > 3 or not group.g then return nil end
	for i = 1, #group.g do
		local child = group.g[i]
		if child.achievementID then return child.achievementID end
		local found = FindFirstAchievementID(child, depth + 1)
		if found then return found end
	end
end
local function InstanceName(group)
	local name = GroupName(group)
	if name and not name:find("%?%?%?") then return name end
	if EJ_GetInstanceInfo then
		local ok, ejName = pcall(EJ_GetInstanceInfo, group.instanceID)
		if ok and type(ejName) == "string" and ejName ~= "" then return ejName end
	end
	local achID = FindFirstAchievementID(group, 0)
	if achID and GetAchievementInfo then
		local _, achName = GetAchievementInfo(achID)
		if achName and achName ~= "" then return achName end
	end
	return "Instance " .. group.instanceID
end

-- WHAT: Recursively collects every instance group under the Instances category, remembering its expansion.
-- WHY:  The layout is Instances > Expansion (expansionID) > Instance (instanceID). We stop at an instance so
--       nested difficulty/encounter groups aren't mistaken for separate instances.
local function CollectInstances(node, out, expansionID, expansionName)
	local g = node.g
	if not g then return end
	for i = 1, #g do
		local child = g[i]
		if child.instanceID then
			out[#out + 1] = { group = child, expansionID = expansionID, expansionName = expansionName }
		else
			local expID, expName = expansionID, expansionName
			if child.expansionID then
				expID, expName = child.expansionID, GroupName(child)
			end
			CollectInstances(child, out, expID, expName)
		end
	end
end

-- WHAT: Returns true if the current character knows the given profession skill line.
-- WHY:  ATT tracks this differently per flavor: Retail uses CurrentCharacter.Professions[skillID] = true,
--       Classic-style flavors use CurrentCharacter.ActiveSkills[spellID] via SkillDB.SkillToSpell
--       (ATT Quests.lua / Filter.lua). Checking both covers Retail and _forever_.
local function KnowsProfession(app, skillID)
	local char = app.CurrentCharacter
	if not char then return false end
	if char.Professions and char.Professions[skillID] then return true end
	local spellID = app.SkillDB and app.SkillDB.SkillToSpell and app.SkillDB.SkillToSpell[skillID]
	return (spellID and char.ActiveSkills and char.ActiveSkills[spellID]) and true or false
end

-- WHAT: Skill line IDs of secondary professions (Cooking, Fishing, First Aid, Archaeology); everything else is primary.
-- WHY:  The dashboard shows Primary 1 / Primary 2 rows plus one row per secondary profession, so each profession
--       record carries kind = "primary" | "secondary".
local SECONDARY_PROFESSIONS = { [185] = true, [356] = true, [129] = true, [794] = true }

-- WHAT: Returns a { [skillLineID] = { rank, maxRank } } table for the current character's professions.
-- WHY:  The dashboard shows "Mining 145/300". Two sources, because flavors differ:
--       - Retail-style API: GetProfessions() + GetProfessionInfo(index) returns skillLevel, maxSkillLevel, skillLine.
--       - Classic-style: ATT's own CurrentCharacter.ActiveSkills[spellID] = { rank, maxRank } (ATT Quests.lua),
--         looked up per profession via SkillDB.SkillToSpell[skillID] in GetProfessionRank below.
local function GetRetailProfessionRanks()
	local ranks = {}
	if not (GetProfessions and GetProfessionInfo) then return ranks end
	-- WHAT: GetProfessions returns up to 5 indices with possible nil gaps (prof1, prof2, archaeology, fishing, cooking).
	-- WHY:  select("#") + explicit indexing keeps the nil gaps from truncating the list like ipairs would.
	local list = { GetProfessions() }
	for i = 1, 5 do
		local index = list[i]
		if index then
			local _, _, skillLevel, maxSkillLevel, _, _, skillLine = GetProfessionInfo(index)
			if skillLine then ranks[skillLine] = { skillLevel, maxSkillLevel } end
		end
	end
	return ranks
end

-- WHAT: Last non-empty profession-rank table seen this session.
-- WHY:  The profession API returns nothing once logout has started, and the scan now runs at logout (in-game data:
--       every character scanned at logout lost its levels). Refreshed shortly after login and whenever a skill
--       changes (SKILL_LINES_CHANGED), then used by the logout scan.
local professionRankCache = {}
local function RefreshProfessionRankCache()
	local ok, ranks = pcall(GetRetailProfessionRanks)
	if ok and ranks and next(ranks) then professionRankCache = ranks end
end

-- WHAT: Rank / max rank for one profession, from the Retail table or ATT's Classic ActiveSkills cache.
-- WHY:  Returns nil, nil when neither source knows it, so the dashboard just omits the level.
local function GetProfessionRank(app, skillID, retailRanks)
	local r = retailRanks[skillID]
	if r then return r[1], r[2] end
	local char = app.CurrentCharacter
	local spellID = app.SkillDB and app.SkillDB.SkillToSpell and app.SkillDB.SkillToSpell[skillID]
	local skill = spellID and char and char.ActiveSkills and char.ActiveSkills[spellID]
	if type(skill) == "table" then return skill[1], skill[2] end
end

-- WHAT: Finds which exported zone row the player is in, walking up Blizzard's map parents if needed.
-- WHY:  The player is often in a micro-map (cave, city district) that ATT doesn't list separately; the nearest
--       listed ancestor is the zone whose % the player cares about.
local function ResolveCurrentZone(app, zones)
	local mapID = (app.CurrentMapID and app.CurrentMapID ~= 0 and app.CurrentMapID) or C_Map.GetBestMapForUnit("player")
	local guard = 0
	while mapID and mapID ~= 0 and guard < 10 do
		if zones[mapID] then return mapID end
		local info = C_Map.GetMapInfo(mapID)
		mapID = info and info.parentMapID
		guard = guard + 1
	end
end

-- WHAT: Whether ATT is counting for the whole account (Account Mode, and not Debug Mode).
-- WHY:  ATT's own flag, not its mode label: the label is translated, and says "Horde" or "Alliance" with the faction
--       option on (ATT src/Settings/Settings.lua UpdateMode).
local function IsAccountMode(app)
	return app.MODE_ACCOUNT and not app.MODE_DEBUG and true or false
end

-- WHAT: One full-database pass producing overall %, every zone %, every dungeon/raid %, and known-profession %.
-- WHY:  TopLevelUpdateGroup over the Main List root computes progress/total for every group in ATT at once,
--       so all rows come from a single update and match ATT's Main List exactly.
--       NOTE: this can hitch the client briefly (~1s) on Retail's large database.
local function ScanDatabase(app)
	local prime = app.GetWindow and app:GetWindow("Prime", true)
	local root = (prime and prime.data) or (app.GetDatabaseRoot and app:GetDatabaseRoot())
	if not root then return nil, "ATT database root not available yet." end

	local zoneEntries, instanceEntries, professionGroups = {}, {}, {}
	local zonesCat = FindCategory(root, "Zones")
	if zonesCat then CollectZones(zonesCat, zoneEntries, 0) end
	local instancesCat = FindCategory(root, "Instances")
	if instancesCat then CollectInstances(instancesCat, instanceEntries) end
	local professionsCat = FindCategory(root, "Professions")
	local account = IsAccountMode(app)
	for _, child in ipairs((professionsCat and professionsCat.g) or {}) do
		-- WHAT: Keep only professions this character has learned.
		-- WHY:  Per the requirement; unlearned professions would just be 0% noise.
		--       In Account Mode all of them: the account's rows must not depend on who logged out last (issue #19).
		if child.professionID and (account or KnowsProfession(app, child.professionID)) then
			professionGroups[#professionGroups + 1] = child
		end
	end

	-- WHAT: Zero the counters on every group we're about to read.
	-- WHY:  ATT's UpdateGroup only writes progress/total on groups that pass the character's filters; a filtered-out
	--       group (e.g. other-faction zone content) would otherwise keep stale numbers from an earlier pass.
	--       After zeroing, total == 0 reliably means "nothing collectible for this character".
	for _, e in ipairs(zoneEntries) do e.group.progress, e.group.total = 0, 0 end
	for _, e in ipairs(instanceEntries) do e.group.progress, e.group.total = 0, 0 end
	for _, g in ipairs(professionGroups) do g.progress, g.total = 0, 0 end
	-- WHAT: Also zero everything below them when the missing lists are collected (MissingList.lua).
	-- WHY:  The lists read the numbers of every group, not just the rows; a group this character's filters skip would
	--       otherwise keep numbers from an earlier pass and be listed as missing. Skipped when the file isn't loaded
	--       (an update adds it; new files load only after a full game restart).
	--       The whole Main List, not only Zones/Instances/professions: the outside-any-row list (issue #3) reads every
	--       group under the root. Timed for `/gah timings` (issue #3 asks what the wider reset costs at logout).
	local missingPerf = {}
	if ns.MissingReset then
		local t0 = Clock()
		-- WHAT: Also puts back heirlooms the game denies while quitting; how many is kept for `/gah timings`.
		-- WHY:  Issue #25; see ResetTree in MissingList.lua.
		missingPerf.heirloomsKept = ns.MissingReset({ root }, InitDB().heirlooms)
		missingPerf.resetMs = Clock() - t0
	end

	-- WHAT: ATT's update pass, timed for `/gah timings` (missingPerf.updateMs).
	-- WHY:  A Retail logout took 3.7 s with only 1.9 s accounted for (2026-12-24); this is the likely rest.
	local tUpdate = Clock()
	local ok, err = pcall(app.TopLevelUpdateGroup, root)
	missingPerf.updateMs = Clock() - tUpdate
	if not ok then return nil, "Database update failed: " .. tostring(err) end
	-- WHAT: In Account Mode, leave out professions with nothing to collect. WHY: Nobody asked for them; an empty row is noise.
	if account then
		local some = {}
		for _, g in ipairs(professionGroups) do if (g.total or 0) > 0 then some[#some + 1] = g end end
		professionGroups = some
	end

	-- WHAT: Zones keyed by UiMapID. Every zone is exported (even total 0) so all characters share identical rows.
	-- WHY:  The user wants every zone listed for every character; the first occurrence wins if ATT lists a
	--       map twice (e.g. a shared city listed under two parents).
	local zones = {}
	for _, e in ipairs(zoneEntries) do
		local group = e.group
		if not zones[group.mapID] then
			local record = MakeRecord(GroupName(group, "Map " .. group.mapID), group)
			record.level = e.level
			record.continentID = e.continentID
			record.parentMapID = e.parentMapID
			-- WHAT: Expansion the zone was introduced in (Retail grouping); continentID covers continent grouping.
			-- WHY:  The dashboard offers "group by continent" or "group by expansion" without re-deriving either.
			record.expansionID = e.expansionID
			record.expansion = e.expansionName
			-- WHAT: Recommended level range (sortable in the dashboard).
			record.levelMin, record.levelMax = GetLevels(group, group.mapID)
			zones[group.mapID] = record
		end
	end

	-- WHAT: Instances keyed by instanceID, skipping ones with nothing collectible for this character.
	-- WHY:  ATT lists ~600 instances in Retail; dropping zero-total ones keeps the file small and the dashboard
	--       renders a missing cell as "n/a".
	local instances = {}
	for _, e in ipairs(instanceEntries) do
		local group = e.group
		if (group.total or 0) > 0 and not instances[group.instanceID] then
			local record = MakeRecord(InstanceName(group), group)
			record.type = group.isRaid and "raid" or "dungeon"
			-- WHAT: Recommended level: game map levels for the instance's first map (ATT `maps` field), else ATT's lvl.
			-- WHY:  Instances are keyed by instanceID, not a map; ATT lists the instance's UiMapIDs in `maps`.
			local maps = group.maps
			record.levelMin, record.levelMax = GetLevels(group, type(maps) == "table" and maps[1] or group.mapID)
			record.expansionID = e.expansionID
			record.expansion = e.expansionName
			instances[group.instanceID] = record
		end
	end

	-- WHAT: Known professions keyed by skill line ID.
	-- WHY:  Numeric IDs are locale-independent so rows merge cleanly across characters.
	local professions = {}
	-- WHAT: Live ranks if the API answers, else the session cache (logout), else the previously exported rank.
	-- WHY:  At logout the API is empty; the cache covers that, and the old value covers a cache that never filled.
	RefreshProfessionRankCache()
	local retailRanks = professionRankCache
	local previous = InitDB().characters[GetCharacterKey()]
	local previousProfs = previous and previous.professions or {}
	for _, group in ipairs(professionGroups) do
		local skillID = group.professionID
		local record = MakeRecord(GroupName(group, "Profession " .. skillID), group)
		-- WHAT: Primary/secondary flag and skill level ("145/300") for the dashboard's profession rows.
		-- WHY:  See SECONDARY_PROFESSIONS and GetProfessionRank.
		record.kind = SECONDARY_PROFESSIONS[skillID] and "secondary" or "primary"
		-- WHAT: No skill level in Account Mode. WHY: It belongs to one character, not to the account.
		if not account then
			record.rank, record.maxRank = GetProfessionRank(app, skillID, retailRanks)
			local old = previousProfs[skillID]
			if record.rank == nil and old and old.rank ~= nil then record.rank, record.maxRank = old.rank, old.maxRank end
		end
		professions[skillID] = record
	end

	-- WHAT: What's still missing in each zone, instance and profession, read from this same update pass.
	-- WHY:  The dashboard's Table page lists them when a box is clicked (user request: "a list like what ATT shows me
	--       in game"). Every zone group is passed, so a zone's list stops at its sub-zones (each has its own list).
	--       pcall: the lists are extra; a failure must never lose the percentages.
	local missing, types
	if ns.MissingCollect then
		local containers = {}
		for _, e in ipairs(zoneEntries) do containers[#containers + 1] = { kind = "z", id = e.group.mapID, group = e.group } end
		for _, e in ipairs(instanceEntries) do
			-- WHAT: Only copies with something to collect. WHY: ATT lists some instances twice (Retail: Zul'Gurub, Zul'Aman,
			--       Naxxramas) and the row above is the first copy with a total. The list was read from the first copy even when it
			--       had none, which leaves the list empty while the row shows things missing (found in issue #16).
			if (e.group.total or 0) > 0 then containers[#containers + 1] = { kind = "i", id = e.group.instanceID, group = e.group } end
		end
		for _, g in ipairs(professionGroups) do containers[#containers + 1] = { kind = "p", id = g.professionID, group = g } end
		-- WHAT: The root as well, for the outside-any-row list (missing.o); the whole collection is timed.
		-- WHY:  Issue #3: the player decides on trimming that list from its size and the logout time it costs.
		local t0 = Clock()
		local okM, m = pcall(ns.MissingCollect, InitDB(), containers, root, missingPerf)
		missingPerf.collectMs = Clock() - t0
		missing = okM and m or nil
		-- WHAT: The outside list's entry count and length in characters (one character = one byte in the saved file).
		local o = missing and missing.o
		missingPerf.outsideCount = o and select(2, o:gsub(";", "")) + 1 or 0
		missingPerf.outsideChars = o and #o or 0
		-- WHAT: Collected / total per kind of thing for the same rows (MissingList.lua TypeCounts), timed on its own.
		-- WHY:  PRD-003 issue #16: the dashboard's Thing type filter needs them, and this walk may add at most 2 s to a
		--       Retail logout. Its own pcall: a failure loses only these counts, and typesFailed says so.
		local tTypes = Clock()
		local okT, counts = pcall(ns.TypeCounts, containers, root, missingPerf)
		missingPerf.typesMs = Clock() - tTypes
		types = okT and counts or nil
		if not okT then missingPerf.typesFailed = tostring(counts) end
	end
	-- WHAT: Kept for `/gah timings`; saved with db.perf at logout (TimedOnEvent).
	ns.perf.missing = missingPerf

	return {
		global = MakeRecord(nil, root),
		zones = zones,
		instances = instances,
		professions = professions,
		missing = missing,
		types = types,
	}
end

-- ---------------------------------------------------------------------------------------------
-- Scan
-- ---------------------------------------------------------------------------------------------

-- WHAT: Returns true while ATT is still running background work that changes collection totals.
-- WHY:  After login/settings changes ATT recalculates "costs" on its private "costs" Runner over many frames; cost
--       results set isCost on groups, and UpdateGroup counts isCost groups even when otherwise filtered. Scanning
--       before it finishes gives timing-dependent numbers.
--       app.UpdateRunner carries window refreshes. Every Runner registers itself in app.Runners (lib/Runner.lua).
local function IsATTBusy(app)
	local runners = app.Runners
	local costs = runners and runners.costs
	if costs and costs.IsRunning and costs.IsRunning() then return true end
	local update = app.UpdateRunner
	if update and update.IsRunning and update.IsRunning() then return true end
	return false
end

-- WHAT: Returns the class colour as "RRGGBB" from the game's own class colour table.
-- WHY:  The dashboard colours character headers by class; reading it in game guarantees the exact colour WoW uses
--       (C_ClassColor on modern clients, RAID_CLASS_COLORS everywhere) instead of a hand-copied list.
local function GetClassColorHex(classFile)
	local c = (C_ClassColor and C_ClassColor.GetClassColor and C_ClassColor.GetClassColor(classFile))
		or (RAID_CLASS_COLORS and RAID_CLASS_COLORS[classFile])
	if not c then return nil end
	return string.format("%02x%02x%02x", math.floor(c.r * 255 + 0.5), math.floor(c.g * 255 + 0.5), math.floor(c.b * 255 + 0.5))
end

-- WHAT: Gold and guild as last seen during this session.
-- WHY:  At logout the game reports 0 money and no guild (in-game check: every character exported 0 copper although
--       all carry silver/copper). Captured shortly after login, on every PLAYER_MONEY and guild update, then used by
--       the logout scan.
local sessionStats = {}

-- WHAT: Average item level of equipped gear, computed from each equipped item's level.
-- WHY:  GetAverageItemLevel doesn't exist on _forever_ (the export never had an item level). Slots 1-18 except shirt (4);
--       tabard (19) excluded. A two-handed weapon counts twice when the off-hand slot is empty (the usual convention).
--       Returns nil if any equipped item's level isn't available yet (item data still loading); the next refresh
--       (equipment change / login timer) retries.
local function ComputeEquippedItemLevel()
	if not GetInventoryItemLink then return nil end
	local sum, count = 0, 0
	local function levelOf(link)
		if GetDetailedItemLevelInfo then
			local lvl = GetDetailedItemLevelInfo(link)
			if lvl then return lvl end
		end
		local _, _, _, lvl = GetItemInfo(link)
		return lvl
	end
	for slot = 1, 18 do
		if slot ~= 4 then
			local link = GetInventoryItemLink("player", slot)
			if link then
				local lvl = levelOf(link)
				if not lvl then return nil end
				sum, count = sum + lvl, count + 1
				-- WHAT: Two-hander with empty off-hand counts twice.
				if slot == 16 and not GetInventoryItemLink("player", 17) then
					local equipLoc = select(9, GetItemInfo(link))
					if equipLoc == "INVTYPE_2HWEAPON" then sum, count = sum + lvl, count + 1 end
				end
			end
		end
	end
	if count == 0 then return nil end
	return math.floor(sum / count * 10 + 0.5) / 10
end

-- WHAT: Remembers the highest character level seen this session (from UnitLevel or PLAYER_LEVEL_UP's new level).
-- WHY:  Verified in the export: a Priest levelled 1→6 was saved as level 1 while its XP bar (3600 to next) was level
--       6's, so UnitLevel can report a stale value at logout. A level never goes down, so the session's highest wins.
local function NoteLevel(level)
	level = tonumber(level)
	if level and level > 0 and level > (sessionStats.level or 0) then sessionStats.level = level end
end

-- WHAT: The level to save: the higher of UnitLevel right now and the highest seen this session.
local function PlayerLevel()
	NoteLevel(UnitLevel("player"))
	return sessionStats.level or UnitLevel("player")
end

-- WHAT: XP into the level, XP needed for the level, rested bonus XP, and whether in an inn/city.
-- WHY:  Rested XP on the dashboard (user request). Kept from the session like gold, in case the logout readings
--       are empty; UnitXPMax > 0 is the sign the values are real. Separate from RefreshSessionStats because XP events
--       fire on every kill and shouldn't recompute item level each time.
local function RefreshXP()
	NoteLevel(UnitLevel("player"))
	local xpMax = UnitXPMax and UnitXPMax("player")
	if xpMax and xpMax > 0 then
		sessionStats.xp = UnitXP("player")
		sessionStats.xpMax = xpMax
		sessionStats.rested = GetXPExhaustion and GetXPExhaustion() or 0
	end
	if IsResting then sessionStats.resting = IsResting() and true or false end
end

local function RefreshSessionStats()
	local money = GetMoney and GetMoney()
	if money and money > 0 then sessionStats.gold = money end
	-- WHAT: Accept a genuine 0 once the session has seen real money data change (spent everything).
	if money == 0 and sessionStats.moneyEventSeen then sessionStats.gold = 0 end
	local guild = GetGuildInfo and GetGuildInfo("player")
	if guild and guild ~= "" then sessionStats.guild = guild end
	local ok, ilvl = pcall(ComputeEquippedItemLevel)
	if ok and ilvl then sessionStats.itemLevel = ilvl end
	-- WHAT: The item in each equipped slot (slot number -> item ID), kept only when at least one slot reads.
	-- WHY:  For the dashboard's 3D viewer (sets shown over the character's own gear). At logout the game no longer
	--       reports equipped items (the first real save came out empty), so it is read during play like gold/guild.
	local gear = {}
	for slot = 1, 19 do
		local id = GetInventoryItemID("player", slot)
		if id then gear[slot] = id end
	end
	if next(gear) then sessionStats.equipped = gear end
	RefreshXP()
end

-- WHAT: Adds every heirloom the game says the account has to db.heirlooms.
-- WHY:  Issue #25: the logout scan needs them, and during a quit the game no longer answers. Never removes one: an
--       heirloom can't be lost, and a "no" may only mean the game's list hasn't loaded yet.
--       C_Heirloom doesn't exist on every client, so both functions are checked first.
local function RefreshHeirlooms()
	if not (C_Heirloom and C_Heirloom.GetHeirloomItemIDs and C_Heirloom.PlayerHasHeirloom) then return end
	local known = InitDB().heirlooms
	for _, itemID in ipairs(C_Heirloom.GetHeirloomItemIDs() or {}) do
		if C_Heirloom.PlayerHasHeirloom(itemID) then known[itemID] = true end
	end
end
-- WHAT: Whether a reading is already due (see HEIRLOOMS_UPDATED). WHY: Several events in a row need only one.
local heirloomRefreshPending = false

-- WHAT: Cheap per-character stats shown when hovering a character in the dashboard.
-- WHY:  Requested "hover stuff": gold, where they are, guild, deaths, item level. All are plain API reads (no ATT
--       database work). Gold/guild prefer the session values above because the logout readings are empty.
local function CollectStats(app)
	local stats = {
		gold = sessionStats.gold or (GetMoney and GetMoney() or nil), -- copper
		zone = GetRealZoneText and GetRealZoneText() or nil,            -- where they are / logged out
		subzone = GetSubZoneText and GetSubZoneText() or nil,
		guild = sessionStats.guild or (GetGuildInfo and GetGuildInfo("player") or nil),
		lastSeen = time(),
	}
	-- WHAT: XP and rested state at logout (live values if valid, else the last session reading).
	-- WHY:  The dashboard estimates rested XP built up since logout: faster in an inn/city (`resting`) than outside.
	--       `maxLevel` lets it skip characters that can't gain XP.
	RefreshXP()
	stats.xp, stats.xpMax, stats.rested, stats.resting = sessionStats.xp, sessionStats.xpMax, sessionStats.rested, sessionStats.resting
	stats.maxLevel = GetMaxLevelForPlayerExpansion and GetMaxLevelForPlayerExpansion()
		or (GetMaxPlayerLevel and GetMaxPlayerLevel()) or nil
	-- WHAT: Deaths as counted by ATT for this character.
	-- WHY:  ATT already tracks it (Classes/Deaths.lua); no reason to count again.
	local char = app and app.CurrentCharacter
	if char and char.Deaths then stats.deaths = char.Deaths end
	-- WHAT: Average item level (overall, equipped), when this client supports it.
	-- WHY:  GetAverageItemLevel doesn't exist on every flavor; guard rather than assume.
	if GetAverageItemLevel then
		local overall, equipped = GetAverageItemLevel()
		if overall and overall > 0 then
			stats.itemLevel = math.floor(overall * 10 + 0.5) / 10
			stats.itemLevelEquipped = equipped and math.floor(equipped * 10 + 0.5) / 10 or nil
		end
	end
	-- WHAT: Otherwise use the self-computed equipped item level from this session.
	-- WHY:  _forever_ has no GetAverageItemLevel; see ComputeEquippedItemLevel.
	if not stats.itemLevel and sessionStats.itemLevel then
		stats.itemLevel = sessionStats.itemLevel
		stats.itemLevelEquipped = sessionStats.itemLevel
	end
	return stats
end

-- ---------------------------------------------------------------------------------------------
-- Progress history
-- ---------------------------------------------------------------------------------------------

-- WHAT: Section letter per result table, used as the key prefix inside a snapshot's `rows`.
-- WHY:  One short letter keeps the SavedVariables file small; the dashboard maps it back (z/i/p).
local HISTORY_SECTIONS = { zones = "z", instances = "i", professions = "p" }

-- WHAT: Copies {progress,total} of every row of a result into { z = {[id]={p,t}}, i = ..., p = ... }.
-- WHY:  Full baseline for a character's very first snapshot, so later per-row changes have a starting value.
local function AllRows(result)
	local rows = {}
	for section, letter in pairs(HISTORY_SECTIONS) do
		local out = {}
		for id, rec in pairs(result[section] or {}) do out[id] = { rec.progress or 0, rec.total or 0 } end
		rows[letter] = out
	end
	return rows
end

-- WHAT: Rows whose progress or total differ between the previous character entry and the new result. A row that is gone
--       from the new result is stored as {0, 0}.
-- WHY:  Most days only a handful of rows change; storing only those keeps years of history small (WoW loads the
--       whole file at every login). Gone rows: ATT's expansion filters drop whole zones and dungeons (Retail: 425 rows
--       become 250), and without a note the dashboard would keep counting their old numbers (issue #18).
local function ChangedRows(previous, result, into)
	for section, letter in pairs(HISTORY_SECTIONS) do
		local old = previous[section] or {}
		local out = into[letter] or {}
		for id, rec in pairs(result[section] or {}) do
			local o = old[id]
			local p, t = rec.progress or 0, rec.total or 0
			if not o or (o.progress or 0) ~= p or (o.total or 0) ~= t then out[id] = { p, t } end
		end
		-- WHAT: Rows only the old entry has, unless they were empty already. WHY: See "Gone rows" above.
		for id, o in pairs(old) do
			if not (result[section] or {})[id] and (o.total or 0) ~= 0 then out[id] = { 0, 0 } end
		end
		into[letter] = out
	end
	return into
end

-- WHAT: One section of saved counts per type ("id:counts;id:counts", MissingList.lua TypeCounts) as { [id] = counts }.
local function CountRows(text)
	local rows = {}
	for id, counts in (text or ""):gmatch("([^:;]+):([^;]*)") do rows[id] = counts end
	return rows
end

-- WHAT: The counts per type for a snapshot: everything when `old` is nil, else only what differs from `old` (both are
--       TypeCounts results): `all` when the overall changed, and per section the changed rows, a gone row as "id:".
--       An empty table means nothing changed. The outside counts (`o`) are left out: they are the overall minus the rows.
-- WHY:  Issue #18: History can follow the Thing type filter. Same rule as the rows above, and in the same text form as
--       the character's record, so the dashboard reads both with one function.
local function ChangedCounts(old, new)
	local out = {}
	if not old or old.all ~= new.all then out.all = new.all or "" end
	for _, letter in pairs(HISTORY_SECTIONS) do
		local was, now = CountRows(old and old[letter]), CountRows(new[letter])
		local parts = {}
		for id, counts in pairs(now) do if was[id] ~= counts then parts[#parts + 1] = id .. ":" .. counts end end
		for id in pairs(was) do if not now[id] then parts[#parts + 1] = id .. ":" end end
		-- WHAT: Sorted. WHY: The same changes always save as the same text, as in TypeCounts.
		table.sort(parts)
		if #parts > 0 then out[letter] = table.concat(parts, ";") end
	end
	return out
end

-- WHAT: ATT's expansion filter settings ("ExpansionFilter:<name>"), oldest expansion first, and how many of them ATT
--       looks at to decide whether the filter is on (ATT src/Modules/Filter.lua: the first 12, not The Last Titan).
local EXPANSION_FILTERS = { "Classic", "TBC", "Wrath", "Cata", "MoP", "WoD", "Legion", "BfA", "SL", "DF", "TWW", "MID", "TLT" }
local EXPANSION_FILTERS_CHECKED = 12

-- WHAT: Which of ATT's expansion filters are on: "all" when ATT filters nothing, else their names ("Classic,MID"; "" for
--       none). nil when ATT's settings can't be read. Only reads; nothing is ever set.
-- WHY:  Issue #18: saves made with different filters count different things, so the dashboard keeps them on separate
--       lines. Outside Retail the settings exist but ATT never uses them (its filter is Retail only), so that is "all".
local function GetExpansionFilters(app)
	if not app.IsRetail then return "all" end
	local on, off = {}, false
	for i, name in ipairs(EXPANSION_FILTERS) do
		if app.Settings:Get("ExpansionFilter:" .. name) then on[#on + 1] = name
		elseif i <= EXPANSION_FILTERS_CHECKED then off = true end
	end
	return off and table.concat(on, ",") or "all"
end

-- WHAT: Appends a snapshot to `list` (a character's or the account's History) at every save: time, overall
--       collected/total, and the rows that changed since the previous save (empty when nothing changed).
-- WHY:  Progress over time (hover card, trend line, History chart). The user asked for a point for every save, even
--       when the numbers didn't change. An unchanged save stores only ts/d/p/t, the settings and an empty `rows` and `k`,
--       so it stays small.
--       Counts (not just %) are stored so ATT adding content (total grows, % drops) isn't mistaken for lost progress.
--       Must run before the entry is replaced, because the diff is taken against that old entry (`previous`, or nil).
--       `attVersion` = ATT's version at this save (GetATTVersion, passed in because it is defined further down), or nil.
--       `mode`, `expansions` = ATT's mode label and expansion filters (GetExpansionFilters) at this save, or nil.
local function RecordHistory(list, previous, result, attVersion, mode, expansions)
	local p, t = result.global.progress or 0, result.global.total or 0
	local rows
	if #list == 0 or not previous then
		-- WHAT: First snapshot (or the entry was forgotten): store every row as the baseline.
		rows = AllRows(result)
	else
		rows = ChangedRows(previous, result, {})
		-- WHAT: Drop empty sections so an unchanged save is just { ts, d, p, t, rows = {} }.
		-- WHY:  Every save is now recorded (user request); keeping no-change entries tiny limits file growth.
		for letter, section in pairs(rows) do if not next(section) then rows[letter] = nil end end
	end
	-- WHAT: `d` (local date) is kept alongside `ts` for readability of the file; the dashboard uses `ts`.
	local snap = { ts = time(), d = date("%Y-%m-%d"), p = p, t = t, rows = rows }
	-- WHAT: ATT's settings on every save: `m` = its mode label, `x` = its expansion filters.
	-- WHY:  Issue #18: the dashboard draws a separate line per combination. On every save, not only on a change, so
	--       deleting a save on the dashboard can't lose them; the same text over and over adds next to nothing.
	snap.m, snap.x = mode, expansions
	-- WHAT: `k` = counts per type (ChangedCounts): all of them unless both the newest snapshot and the character's last
	--       record have some; nil when this logout's count failed.
	-- WHY:  A changed-rows save only makes sense on top of a full one. Records had counts before History did (issue #16).
	if result.types then
		local last = list[#list]
		snap.k = ChangedCounts(last and last.k and previous and previous.types or nil, result.types)
	end
	-- WHAT: Record ATT's version as `v` only when it differs from the newest earlier snapshot that records one (or
	--       none does yet). A snapshot without `v` is on the same version as the last one that has it.
	-- WHY:  PRD-002: the dashboard measures an ATT update's size by comparing a character's last snapshot on the old
	--       version with its first on the new one. Storing it only on change keeps the saved file from growing.
	if attVersion then
		local lastVersion
		for i = #list, 1, -1 do
			if list[i].v then lastVersion = list[i].v; break end
		end
		if attVersion ~= lastVersion then snap.v = attVersion end
	end
	list[#list + 1] = snap
end

-- ---------------------------------------------------------------------------------------------
-- Staleness signals
-- ---------------------------------------------------------------------------------------------

-- WHAT: ATT "AccountWide:<setting>" names mapped to the ATTAccountWideData table that holds those collections.
-- WHY:  Only categories ATT counts account-wide can change a character's numbers while it isn't played; ATT stores
--       some other categories account-wide too (e.g. Quests) for Account Mode, so the setting decides, not the table.
local ACCOUNT_WIDE_TABLES = {
	Transmog = "Sources", Recipes = "Spells", Mounts = "Mounts", BattlePets = "BattlePets", Toys = "Toys",
	Titles = "Titles", Heirlooms = "HeirloomRanks", Illusions = "Illusions", Achievements = "Achievements",
	Reputations = "Factions", Quests = "Quests", Exploration = "Exploration", FlightPaths = "FlightPaths",
}

-- WHAT: Number of things collected account-wide right now, over the categories ATT treats as account-wide.
-- WHY:  The dashboard flags a character as "needs a login" when the account's count has grown since that character's
--       last save: something collected on another character may have raised its %. Returns nil if ATT's data or
--       settings can't be read (the dashboard then simply doesn't use this signal).
local function CountAccountWide(app)
	local data = _G.ATTAccountWideData
	local settings = app and app.Settings
	-- WHAT: ATT's effective flags: settings.AccountWide[thing] (includes forced/Account-Mode overrides) and
	--       settings.Collectibles[thing] (whether the category is tracked at all; untracked ones never affect %).
	local wide, tracked = settings and settings.AccountWide, settings and settings.Collectibles
	if type(data) ~= "table" or type(wide) ~= "table" then return nil end
	local n = 0
	for thing, tableName in pairs(ACCOUNT_WIDE_TABLES) do
		local t = data[tableName]
		local isTracked = type(tracked) ~= "table" or tracked[thing] ~= false
		if wide[thing] and isTracked and type(t) == "table" then
			for _, v in pairs(t) do if v and v ~= 0 then n = n + 1 end end
		end
	end
	return n
end

-- WHAT: ATT's version string, e.g. "5.4.19".
-- WHY:  Stored per character so the dashboard can flag characters scanned before an ATT update (totals may differ).
local function GetATTVersion()
	return (C_AddOns and C_AddOns.GetAddOnMetadata and C_AddOns.GetAddOnMetadata("AllTheThings", "Version"))
		or (GetAddOnMetadata and GetAddOnMetadata("AllTheThings", "Version"))
end

-- ---------------------------------------------------------------------------------------------
-- Account-wide collection log (who does a new collection affect?)
-- ---------------------------------------------------------------------------------------------

-- WHAT: The ATT search field each ATTAccountWideData table is keyed by (first match wins).
-- WHY:  Used to find the collected Thing in ATT's database and read who can use it (armour/weapon type, class, race,
--       faction, profession). A Thing that can't be found is logged without requirements (= affects everyone).
local THING_SEARCH_FIELDS = {
	Sources = { "sourceID" }, Spells = { "spellID" }, Mounts = { "spellID", "mountID" }, BattlePets = { "speciesID" },
	Toys = { "toyID", "itemID" }, Titles = { "titleID" }, HeirloomRanks = { "itemID" }, Illusions = { "illusionID" },
	Achievements = { "achievementID" }, Factions = { "factionID" }, Quests = { "questID" },
	Exploration = { "explorationID" }, FlightPaths = { "flightpathID" },
}

-- WHAT: Most entries one session may log individually; beyond it the session is logged as one "bulk" entry.
-- WHY:  ATT can add hundreds of entries at once (first login after an ATT update, a collection refresh). Listing them
--       would bloat the file; a bulk entry conservatively counts for every character instead.
local LOG_SESSION_CAP = 300
-- WHAT: Most entries kept in the file. WHY: An alt that's never played again would otherwise make the log grow forever.
local LOG_TOTAL_CAP = 3000

-- WHAT: Keys present in each ATTAccountWideData table when this addon loaded (filled at ADDON_LOADED).
-- WHY:  WoW restores ATT's SavedVariable before our ADDON_LOADED (ATT is a dependency) and ATT only touches it at
--       PLAYER_LOGIN, so this is exactly what was on disk: the diff at logout is what this session added.
local sessionBaseline
-- WHAT: The save timestamp chosen at PLAYER_LOGOUT (nil before). WHY: Shared by the log and WriteCharacter.
local logoutTime

-- WHAT: Copies the key sets of the account-wide tables we might log.
local function SnapshotAccountWide()
	local data = _G.ATTAccountWideData
	if type(data) ~= "table" then return nil end
	local snap = {}
	for _, tableName in pairs(ACCOUNT_WIDE_TABLES) do
		local set = {}
		local t = data[tableName]
		if type(t) == "table" then
			for id, v in pairs(t) do if v and v ~= 0 then set[id] = true end end
		end
		snap[tableName] = set
	end
	return snap
end

-- WHAT: Plain copy of a numeric array field (ATT's `c` class list, `races` race list), or nil.
-- WHY:  ATT's tables may carry metatables; the SavedVariable should hold plain numbers only.
local function CopyIDList(list)
	if type(list) ~= "table" then return nil end
	local out = {}
	for i = 1, #list do if type(list[i]) == "number" then out[#out + 1] = list[i] end end
	return #out > 0 and out or nil
end

-- WHAT: Who can use a collected Thing, from ATT's own fields:
--         f / loc = ATT filter IDs (armour or weapon type / equip slot), c = class IDs, races = race IDs,
--         r = faction ID, sk = required profession skill ID.
-- WHY:  These are the fields ATT's own per-character filters check (src/Modules/Filter.lua: FilterID, Class, Race,
--       RequireSkill). Class/race/faction/profession limits are often set on a parent (a class header, a
--       profession), so the parent chain is walked for those; f/loc are the Thing's own.
local function ThingRequirements(app, tableName, id)
	local obj
	for _, field in ipairs(THING_SEARCH_FIELDS[tableName] or {}) do
		obj = app.SearchForObject(field, id, "field") or app.SearchForObject(field, id)
		if obj then break end
	end
	if not obj then return {} end
	local req = { f = obj.f, loc = obj.loc }
	local g, depth = obj, 0
	while g and depth < 40 do
		if req.c == nil then
			req.c = CopyIDList(g.c)
			-- WHAT: A class header (ATT `cl()` group) limits everything under it to that class.
			if req.c == nil and g.key == "classID" and type(g.classID) == "number" then req.c = { math.floor(g.classID) } end
		end
		if req.races == nil then req.races = CopyIDList(g.races) end
		if req.r == nil and type(g.r) == "number" then req.r = g.r end
		if req.sk == nil and type(g.requireSkill) == "number" then req.sk = g.requireSkill end
		g = g.sourceParent or g.parent
		depth = depth + 1
	end
	return req
end

-- WHAT: ATT's account-wide flag per kind of thing, as it is in Solo: { [thing] = true/false }, or nil.
-- WHY:  In Account Mode ATT marks every kind account-wide, quests too. The log is about the alts' solo numbers, which
--       follow the player's own setting (what ATT itself reads outside Account Mode), so a quest done by one
--       character must not be logged as shared (issue #19).
local function SoloAccountWide(app)
	local settings = app.Settings
	local wide = settings and settings.AccountWide
	if type(wide) ~= "table" or not IsAccountMode(app) then return wide end
	local out = {}
	for thing in pairs(ACCOUNT_WIDE_TABLES) do out[thing] = settings:Get("AccountWide:" .. thing) and true or false end
	return out
end

-- WHAT: Appends what this session collected account-wide to db.awLog, then trims entries no character still needs.
-- WHY:  The dashboard flags an alt only for new collections it can actually use. Runs at every logout, even for ignored
--       characters (a bank alt can still learn a mount). `now` is shared with the character's lastUpdated so the
--       collecting character never counts its own collections against itself.
local function LogAccountWide(db, app, now)
	if not sessionBaseline or not (app and app.SearchForObject) then return end
	local current = SnapshotAccountWide()
	if not current then return end
	local wide, tracked = SoloAccountWide(app), app.Settings and app.Settings.Collectibles
	if type(wide) ~= "table" then return end

	local log = db.awLog or { start = now, entries = {} }
	db.awLog = log
	local new = {}
	for thing, tableName in pairs(ACCOUNT_WIDE_TABLES) do
		-- WHAT: Same rule as CountAccountWide: only categories ATT counts account-wide and tracks at all.
		if wide[thing] and (type(tracked) ~= "table" or tracked[thing] ~= false) then
			local before = sessionBaseline[tableName] or {}
			for id in pairs(current[tableName] or {}) do
				if not before[id] then new[#new + 1] = { thing = thing, tableName = tableName, id = id } end
			end
		end
	end
	if #new > LOG_SESSION_CAP then
		log.entries[#log.entries + 1] = { ts = now, bulk = #new }
	else
		for _, n in ipairs(new) do
			local ok, req = pcall(ThingRequirements, app, n.tableName, n.id)
			local e = ok and req or {}
			e.ts, e.k, e.id = now, n.thing, n.id
			log.entries[#log.entries + 1] = e
		end
	end
	-- WHAT: Re-baseline so a second call in the same session (shouldn't happen) can't log the same items twice.
	sessionBaseline = current

	-- WHAT: Drop entries every character has already saved past (they can't make anyone stale any more).
	local oldest
	for key, entry in pairs(db.characters) do
		if not db.ignored[key] and entry.lastUpdated and (not oldest or entry.lastUpdated < oldest) then
			oldest = entry.lastUpdated
		end
	end
	if oldest then
		local kept = {}
		for _, e in ipairs(log.entries) do if e.ts > oldest then kept[#kept + 1] = e end end
		log.entries = kept
	end
	-- WHAT: Hard cap: keep the newest entries and move `start` up. Characters saved before `start` fall back to the
	--       plain account-wide count on the dashboard.
	if #log.entries > LOG_TOTAL_CAP then
		local kept = {}
		for i = #log.entries - LOG_TOTAL_CAP + 1, #log.entries do kept[#kept + 1] = log.entries[i] end
		log.entries = kept
		log.start = kept[1].ts
	end
end

-- WHAT: The item-type filters ATT shows for this character (ATT filter IDs), as a sorted list.
-- WHY:  ATT's Filters setting defaults to the class preset (armour/weapon proficiencies) through a metatable, with any
--       user overrides on top (src/Modules/Filter.lua CacheSettingsData). The dashboard matches logged
--       collections' `f`/`loc` against this list.
local function GetEnabledFilters(app)
	local raw = app.Settings and app.Settings.GetRawSettings and app.Settings:GetRawSettings("Filters")
	if type(raw) ~= "table" then return nil end
	local seen, out = {}, {}
	local function add(k) if type(k) == "number" and not seen[k] then seen[k] = true; if raw[k] then out[#out + 1] = k end end end
	for k in pairs(raw) do add(k) end
	local mt = getmetatable(raw)
	if mt and type(mt.__index) == "table" then for k in pairs(mt.__index) do add(k) end end
	table.sort(out)
	return out
end

-- ---------------------------------------------------------------------------------------------
-- Talents (for the dashboard's levelling plans)
-- ---------------------------------------------------------------------------------------------

-- WHAT: The character's spent talent points per spec: { active = n, groups = { [n] = { [talentName] = rank } },
--       unspent = n }. Talents are keyed by name, which is how the dashboard's trees and plans refer to them.
-- WHY:  The dashboard compares these with the chosen levelling plan to say which talent to take next, for the primary
--       and (once dual spec is learned) the secondary spec. Every API is guarded: Classic-family clients differ in
--       which talent functions exist and whether they take a talent-group argument.
-- WHAT: One talent group's ranks via C_SpecializationInfo (the API newer Classic-family clients use; DataStore_Talents
--       reads Forever this way): walk talentIndex 1.. per tab until it returns nil. Returns { name = rank }, count.
local function ReadGroupModern(classID, g)
	local CSI = C_SpecializationInfo
	local group, count = {}, 0
	local tabs = (CSI.GetNumSpecializationsForClassID and CSI.GetNumSpecializationsForClassID(classID)) or (GetNumTalentTabs and GetNumTalentTabs()) or 0
	for tab = 1, tabs do
		local query = { specializationIndex = tab, talentIndex = 1, target = "player", groupIndex = g }
		local info = CSI.GetTalentInfo(query)
		while info do
			count = count + 1
			if info.name and (info.rank or 0) > 0 then group[info.name] = info.rank end
			query.talentIndex = query.talentIndex + 1
			if query.talentIndex > 60 then break end
			info = CSI.GetTalentInfo(query)
		end
	end
	return group, count
end

-- WHAT: Same with the classic GetTalentInfo(tab, index, isInspect, isPet, group) API.
local function ReadGroupLegacy(g)
	local group, count = {}, 0
	for tab = 1, GetNumTalentTabs() do
		for i = 1, (GetNumTalents(tab) or 0) do
			-- WHAT: Returns name, icon, tier, column, rank, maxRank, ... (talentGroup arg ignored where unsupported).
			local name, _, _, _, rank = GetTalentInfo(tab, i, false, false, g)
			count = count + 1
			if name and rank and rank > 0 then group[name] = rank end
		end
	end
	return group, count
end

-- WHAT: Spell name for a spell ID on any client generation.
local function SpellNameOf(spellID)
	if not spellID then return nil end
	if C_Spell and C_Spell.GetSpellName then return C_Spell.GetSpellName(spellID) end
	if GetSpellInfo then return (GetSpellInfo(spellID)) end
end

-- WHAT: One talent configuration's ranks via the trait system (C_Traits), as WoW Forever implements its Classic-style
--       trees: config → treeIDs → nodes; each node's purchased rank, named by its active entry's definition (override
--       name or spell name). Returns { name = rank }, nodes seen, unspent points (tree currency) or nil.
-- WHY:  The 2026-11-26 in-game probe showed Forever 1.60.1 has none of GetNumTalentTabs / GetTalentInfo /
--       UnitCharacterPoints, and C_SpecializationInfo.GetTalentInfo wants retail-style tier queries; C_ClassTalents and
--       C_Traits exist. Names come from the client's spells, the same source talentsforever.com reads.
local function ReadGroupTraits(configID)
	local cfg = C_Traits.GetConfigInfo(configID)
	if not (cfg and cfg.treeIDs) then return nil, 0 end
	local group, count, unspent = {}, 0, nil
	for _, treeID in ipairs(cfg.treeIDs) do
		for _, nodeID in ipairs(C_Traits.GetTreeNodes(treeID) or {}) do
			local node = C_Traits.GetNodeInfo(configID, nodeID)
			if node and node.ID and node.ID ~= 0 then
				count = count + 1
				local rank = node.ranksPurchased or node.activeRank or 0
				if rank > 0 then
					local entryID = (node.activeEntry and node.activeEntry.entryID) or (node.entryIDs and node.entryIDs[1])
					local entry = entryID and C_Traits.GetEntryInfo(configID, entryID)
					local def = entry and entry.definitionID and C_Traits.GetDefinitionInfo(entry.definitionID)
					local name = def and ((def.overrideName ~= "" and def.overrideName) or SpellNameOf(def.overriddenSpellID or def.spellID))
					if name then group[name] = rank end
				end
			end
		end
		-- WHAT: Unspent talent points = the tree's currency quantity.
		if C_Traits.GetTreeCurrencyInfo then
			local ok, cur = pcall(C_Traits.GetTreeCurrencyInfo, configID, treeID, false)
			if ok and type(cur) == "table" and cur[1] and cur[1].quantity then unspent = cur[1].quantity end
		end
	end
	return group, count, unspent
end

-- WHAT: Trait-system read of every spec group: { active, numGroups, groups, unspent, api } or nil.
local function ReadTalentsTraits()
	if not (C_Traits and C_Traits.GetConfigInfo and C_Traits.GetTreeNodes and C_Traits.GetNodeInfo) then return nil end
	local CSI = C_SpecializationInfo
	local active = (CSI and CSI.GetActiveSpecGroup and CSI.GetActiveSpecGroup()) or 1
	local out = { active = active, numGroups = 0, groups = {}, api = "C_Traits" }
	local seen = 0
	for g = 1, 2 do
		-- WHAT: Config of spec group g; the active one also via C_ClassTalents. A group without a config isn't learned.
		local configID = CSI and CSI.GetCombatConfigIDForSpecGroup and CSI.GetCombatConfigIDForSpecGroup(g)
		if not configID and g == active and C_ClassTalents and C_ClassTalents.GetActiveConfigID then
			configID = C_ClassTalents.GetActiveConfigID()
		end
		if configID then
			local ok, group, n, unspent = pcall(ReadGroupTraits, configID)
			if ok and group then
				out.groups[g] = group
				out.numGroups = g
				seen = seen + (n or 0)
				if g == active then out.unspent = unspent end
			end
		end
	end
	if seen == 0 then return nil end
	return out
end

local function ReadTalents()
	-- WHAT: Trait system first (WoW Forever), then the older APIs for other Classic-family clients.
	local okTraits, traits = pcall(ReadTalentsTraits)
	if okTraits and traits then return traits end
	local CSI = C_SpecializationInfo
	local modern = CSI and CSI.GetTalentInfo
	local legacy = GetNumTalentTabs and GetNumTalents and GetTalentInfo
	if not (modern or legacy) then return nil end
	local numGroups = (CSI and CSI.GetNumSpecGroups and CSI.GetNumSpecGroups()) or (GetNumTalentGroups and GetNumTalentGroups()) or 1
	local active = (CSI and CSI.GetActiveSpecGroup and CSI.GetActiveSpecGroup()) or (GetActiveTalentGroup and GetActiveTalentGroup()) or 1
	local out = { active = active, numGroups = numGroups, groups = {} }
	local any, seen = false, 0
	local _, _, classID = UnitClass("player")
	for g = 1, numGroups do
		-- WHAT: Modern API first; fall back to the classic one if it saw no talents at all (not merely none spent).
		local group, count
		if modern then
			local ok, grp, n = pcall(ReadGroupModern, classID, g)
			if ok and n > 0 then group, count, out.api = grp, n, "C_SpecializationInfo" end
		end
		if not group and legacy then
			local ok, grp, n = pcall(ReadGroupLegacy, g)
			if ok then group, count, out.api = grp, n, "GetTalentInfo" end
		end
		group = group or {}
		seen = seen + (count or 0)
		if next(group) then any = true end
		out.groups[g] = group
	end
	-- WHAT: No talent slots seen at all means neither API worked here; report nothing rather than "0 spent".
	if seen == 0 then return nil end
	-- WHAT: Unspent points of the active spec. UnitCharacterPoints is the Classic call; GetUnspentTalentPoints later.
	if UnitCharacterPoints then out.unspent = UnitCharacterPoints("player")
	elseif GetUnspentTalentPoints then out.unspent = GetUnspentTalentPoints(false, false, active) end
	return out
end

-- WHAT: Last good talent reading this session. WHY: Used if the logout-time read comes back empty.
local sessionTalents
-- WHAT: True while a batched talent re-read is scheduled (see the talent event handler).
local talentRefreshPending = false

-- WHAT: Refreshes sessionTalents (talent events, entering the world).
local function RefreshTalents()
	local ok, t = pcall(ReadTalents)
	if ok and t then sessionTalents = t end
end

-- WHAT: ATT's mode label and expansion filters at this save; either is nil when it can't be read.
-- WHY:  Shared by the character's and the account's save.
local function ReadModeAndExpansions(app)
	-- WHAT: ATT's mode label (e.g. "Unique Mode", "Account Mode") and expansion filters, each read on its own.
	-- WHY:  In Account/Debug mode numbers are not character-specific; the dashboard can flag it. pcall: a change in ATT's
	--       settings may cost these labels, never the save.
	local okMode, mode = pcall(function() return app.Settings.GetModeString and app.Settings:GetModeString() end)
	if not okMode or type(mode) ~= "string" then mode = nil end
	local okExp, expansions = pcall(GetExpansionFilters, app)
	if not okExp then expansions = nil end
	return mode, expansions
end

-- WHAT: The versions the newest save was made with.
local function WriteMeta(db)
	db.meta = {
		attVersion = GetATTVersion(),
		gameVersion = (GetBuildInfo()),
		projectID = WOW_PROJECT_ID,
	}
end

-- WHAT: The chat line after a scan: whose numbers, the overall, and how many rows each section has. `here` = the zone row
--       the character is in, or nil.
-- WHY:  Immediate feedback that each section populated (0 zones would signal an ATT structure change).
local function PrintSaved(who, result, here, reason)
	local nZones, nInst, nProf = 0, 0, 0
	for _ in pairs(result.zones) do nZones = nZones + 1 end
	for _ in pairs(result.instances) do nInst = nInst + 1 end
	for _ in pairs(result.professions) do nProf = nProf + 1 end
	Print(string.format("%s: overall %.2f%%%s | %d zones, %d instances, %d professions%s. /reload or log out to save.",
		who, result.global.percent,
		here and string.format(" | %s %.2f%%", here.name, here.percent) or "",
		nZones, nInst, nProf, reason and (" (" .. reason .. ")") or ""))
end

-- WHAT: The visited zones to save (Visited.lua): the earlier list with this session's zones and the current one added.
-- WHY:  Issue #31. Keeps the earlier list when that file isn't loaded yet (an update without a restart) or fails: an empty
--       or failed read must never replace a saved list.
local function VisitedList(earlier, currentZone)
	if not ns.VisitedZones then return earlier end
	local ok, list = pcall(ns.VisitedZones, earlier, currentZone)
	return ok and list or earlier
end

-- WHAT: Brings the visited zones of an existing entry up to date, for the saves that don't replace the entry.
-- WHY:  The entry's own zone rows stand in for the scan's. pcall: a zone that can't be worked out only loses that zone.
local function RefreshVisited(entry, app)
	local ok, here = pcall(ResolveCurrentZone, app or {}, entry.zones or {})
	entry.visited = VisitedList(entry.visited, ok and here or nil)
end

-- WHAT: Refreshes gold, location, XP, level, talents and visited zones on the character's existing entry; nothing without an entry.
-- WHY:  For saves that don't replace the entry (a failed scan, or an Account Mode logout), so the dashboard's gold total
--       and rested XP stay current. ATT's numbers and lastUpdated are left alone: they belong to the last Solo scan.
local function RefreshCharacterBasics(db, app)
	local entry = db.characters[GetCharacterKey()]
	if not entry then return end
	local okStats, stats = pcall(CollectStats, app)
	if okStats and stats then entry.stats = stats end
	entry.level = PlayerLevel()
	RefreshVisited(entry, app)
	-- WHAT: Talents too. WHY: Cheap, and the dashboard's "next talent" should follow levelling even without a scan.
	RefreshTalents()
	if sessionTalents then entry.talents = sessionTalents end
end

-- WHAT: Saves a scan made in ATT's Account Mode as the account's record, with a History of its own:
--       db.account = { record = { lastUpdated, mode, global, zones, instances, professions, missing, types, attVersion },
--       history = { snapshots as in RecordHistory } }. The character keeps its record, lists and History.
-- WHY:  PRD-003 stories 30-33 / issue #19: Account Mode counts the whole account, and used to overwrite the solo numbers
--       of whoever logged out. One record for every character: the newest logout knows the most.
local function WriteAccount(app, result, reason)
	local db = InitDB()
	local account = db.account or {}
	account.history = account.history or {}
	db.account = account
	local mode, expansions = ReadModeAndExpansions(app)
	-- WHAT: History first, behind pcall. WHY: As in WriteCharacter.
	pcall(function() RecordHistory(account.history, account.record, result, GetATTVersion(), mode, expansions) end)
	account.record = {
		lastUpdated = logoutTime or time(),
		mode = mode,
		global = result.global,
		zones = result.zones,
		instances = result.instances,
		professions = result.professions,
		missing = result.missing,
		types = result.types,
		attVersion = GetATTVersion(),
	}
	-- WHAT: pcall. WHY: The account is saved by now; a failure here must not make the caller treat the save as failed.
	pcall(RefreshCharacterBasics, db, app)
	WriteMeta(db)
	PrintSaved("Whole account (ATT's Account Mode)", result, nil, reason)
end

-- WHAT: Writes the scanned character entry into the SavedVariable and prints a summary line.
-- WHY:  Called once at the end of a scan so a partial scan never overwrites good data.
local function WriteCharacter(app, result, reason)
	local db = InitDB()
	local key = GetCharacterKey()
	local mode, expansions = ReadModeAndExpansions(app)
	-- WHAT: History first, behind pcall. WHY: It diffs against the old entry; a history bug must never block the save.
	--       GetATTVersion is called inside the pcall'd function too, so a failure there can't block the save either.
	pcall(function()
		db.history[key] = db.history[key] or {}
		RecordHistory(db.history[key], db.characters[key], result, GetATTVersion(), mode, expansions)
	end)
	local className, classFile = UnitClass("player")
	local raceName, raceFile = UnitRace("player")
	local currentMapID = ResolveCurrentZone(app, result.zones)

	db.characters[key] = {
		-- WHAT: Display name and realm exactly as the game reports them.
		-- WHY:  The dashboard shows names; splitting the "Name-Realm" key back apart is unreliable (on _forever_ the
		--       key came out as "Some-Name" while the game's own name is "Some Name").
		name = (GetUnitName and GetUnitName("player")) or UnitName("player"),
		realm = GetRealmName and GetRealmName() or nil,
		class = className,
		classFile = classFile,
		-- WHAT: Class colour (RRGGBB), race token + localized race name.
		-- WHY:  Dashboard column colours and the merged race header (shown as e.g. "Night Elf", grouped by token).
		classColor = GetClassColorHex(classFile),
		race = raceFile,
		raceName = raceName,
		faction = UnitFactionGroup("player"),
		-- WHAT: Highest level seen this session (see PlayerLevel). WHY: UnitLevel alone saved a stale 1 at logout once.
		level = PlayerLevel(),
		-- WHAT: At logout this is the same timestamp the account-wide log used (logoutTime), so this character's own
		--       collections from this session are never counted as "made since its last save".
		lastUpdated = logoutTime or time(),
		stats = CollectStats(app),
		mode = mode,
		global = result.global,
		-- WHAT: Pointer to the zone row the character was in at scan time.
		-- WHY:  Its numbers already live in `zones`; storing only the ID avoids duplicating data.
		currentZone = currentMapID,
		-- WHAT: Every zone this character has been to, as map numbers. WHY: Camping suggestions (issue #31); the new entry
		--       replaces the old one, so the earlier list is carried over here.
		visited = VisitedList(db.characters[key] and db.characters[key].visited, currentMapID),
		zones = result.zones,
		instances = result.instances,
		professions = result.professions,
		-- WHAT: Missing things per zone / instance / profession (MissingList.lua); nil until that file is loaded.
		missing = result.missing,
		-- WHAT: Collected / total per kind of thing, overall and per row (MissingList.lua TypeCounts); nil if it failed.
		types = result.types,
		-- WHAT: Staleness signals (see CountAccountWide / GetATTVersion). pcall: a failure only loses the signal.
		attVersion = GetATTVersion(),
		accountWide = (function() local ok, n = pcall(CountAccountWide, app); return ok and n or nil end)(),
		-- WHAT: Who this character is in ATT's terms, plus the item types its ATT filters show.
		-- WHY:  The dashboard matches logged account-wide collections (db.awLog) against these to flag only characters
		--       that can actually use something new (a mail piece doesn't make a mage stale).
		classID = app.ClassIndex or select(3, UnitClass("player")),
		raceID = app.RaceIndex or select(3, UnitRace("player")),
		factionID = app.FactionID,
		filters = (function() local ok, f = pcall(GetEnabledFilters, app); return ok and f or nil end)(),
		-- WHAT: Spent talents per spec (see ReadTalents); live read first, else this session's last good one.
		talents = (function() RefreshTalents(); return sessionTalents end)(),
		-- WHAT: Body type (UnitSex: 2 male, 3 female) and the item in each equipped slot (slot number -> item ID).
		-- WHY:  The dashboard's Sets page shows the character in 3D wearing a set; the model viewer needs race and
		--       body type, and the equipped gear fills the slots the set doesn't cover.
		sex = UnitSex("player"),
		-- WHAT: Read during play (see RefreshSessionStats); refreshed once more here for a manual scan mid-session.
		equipped = (function() RefreshSessionStats(); return sessionStats.equipped end)(),
	}
	WriteMeta(db)
	PrintSaved(key, result, currentMapID and result.zones[currentMapID], reason)
end

-- WHAT: Saves a finished scan where it belongs: the account's record in ATT's Account Mode, else the character's.
-- WHY:  One place decides, so the logout save and /gah agree.
local function WriteScan(app, result, reason)
	if IsAccountMode(app) then WriteAccount(app, result, reason) else WriteCharacter(app, result, reason) end
end

-- WHAT: Scans the logged-in character and replaces its entry in the SavedVariable.
-- WHY:  One read-only pass over ATT's Main List (see ScanDatabase). Zones use Main List numbers, not the Mini List:
--       building Mini Lists for zones the player isn't in changed ATT's own in-game numbers until /reload
--       (docs/incidents/incident-004), and Main List numbers update every zone an item belongs to without visiting it.
--       The entry is replaced only after a successful scan, so a failure never leaves half-written data.
local function RunScan(reason)
	if waitingForATT then
		Print("A scan is already waiting to run.")
		return
	end
	-- WHAT: Ignored characters are never scanned.
	if InitDB().ignored[GetCharacterKey()] then
		Print("This character is ignored (/gah unignore to include it again).")
		return
	end

	local app = _G.AllTheThings
	local ok, err = ValidateATT(app)
	if not ok then
		Print(err)
		return
	end

	-- WHAT: Defer while in combat.
	-- WHY:  The full-database update can hitch the client; the PLAYER_REGEN_ENABLED handler re-triggers it.
	if InCombatLockdown() then
		Print("In combat — scan will run when combat ends.")
		pendingScan = reason or "deferred"
		return
	end

	-- WHAT: Wait (1s polls, up to MAX_WAIT_SECONDS) until ATT's background cost/update runners are idle.
	-- WHY:  Totals read while ATT is still calculating costs are timing-dependent (see IsATTBusy). After the cap we
	--       scan anyway rather than never exporting, and say so.
	if IsATTBusy(app) and waitedSeconds < MAX_WAIT_SECONDS then
		if waitedSeconds == 0 then Print("Waiting for ATT to finish calculating...") end
		waitedSeconds = waitedSeconds + 1
		waitingForATT = true
		C_Timer.After(1, function()
			waitingForATT = false
			RunScan(reason)
		end)
		return
	end
	if waitedSeconds >= MAX_WAIT_SECONDS then
		Print("ATT still busy after " .. MAX_WAIT_SECONDS .. "s; scanning anyway (numbers may be slightly off).")
	end
	waitedSeconds = 0

	-- WHAT: Run the scan behind pcall.
	-- WHY:  Any unexpected ATT error should produce one chat message, not a Lua error popup.
	local okScan, result, why = pcall(ScanDatabase, app)
	if not okScan then why, result = tostring(result), nil end
	if not result then
		Print("Scan failed: " .. tostring(why))
		return
	end
	WriteScan(app, result, reason)
end

-- ---------------------------------------------------------------------------------------------
-- Save: logout recalculation + on-demand save
-- ---------------------------------------------------------------------------------------------

-- WHAT: Recalculates everything right before WoW writes SavedVariables (logout, exit, character switch, /reload).
-- WHY:  WoW only writes SavedVariables at those moments, so this is the one point where a fresh scan is guaranteed to
--       reach the file. It replaces the old login scan (whose numbers were always rescanned before being written).
--       Runs synchronously (PLAYER_LOGOUT can't wait for timers), so ATT's background-runner wait is skipped; at logout
--       ATT is normally idle. On any failure the previous data is kept and only the cheap stats are refreshed.
local function ScanOnLogout()
	local db = InitDB()
	local app = _G.AllTheThings
	-- WHAT: Log this session's account-wide collections first, for every character (ignored ones included).
	-- WHY:  One timestamp for the log and the character entry; see LogAccountWide. pcall: never blocks the save.
	logoutTime = time()
	pcall(LogAccountWide, db, app, logoutTime)
	-- WHAT: Drop the old talent-API diagnostic left in files by pre-release builds.
	-- WHY:  It was only needed to discover Forever's talent API (C_Traits, now used by ReadTalents).
	db.talentProbe = nil
	-- WHAT: Drop the crafting-API diagnostic (removed CraftProbe.lua). WHY: Its answers are recorded; it was ~290 KB.
	db.craftProbe = nil
	-- WHAT: Ignored characters are not scanned (no logout freeze). Their existing data is kept but hidden by the
	--       dashboard, so un-ignoring restores them immediately (user mis-clicks lose nothing).
	if db.ignored[GetCharacterKey()] then
		-- WHAT: Still refresh the cheap stats (gold, location) of an ignored character's existing entry; no scan.
		-- WHY:  User: a hidden bank alt should still count toward the dashboard's gold total, so its money must stay current.
		local hiddenEntry = db.characters[GetCharacterKey()]
		if hiddenEntry then
			local okStats, stats = pcall(CollectStats, app)
			if okStats and stats then hiddenEntry.stats = stats end
			-- WHAT: Visited zones too. WHY: Cheap, and complete at once if the character is un-ignored.
			RefreshVisited(hiddenEntry, app)
		end
		return
	end
	if db.config.autoScan and ValidateATT(app) then
		local ok, result = pcall(ScanDatabase, app)
		if ok and result then
			if pcall(WriteScan, app, result, "logout") then return end
		end
	end
	-- WHAT: Fallback: refresh only gold/location/level on an existing entry.
	RefreshCharacterBasics(db, app)
end

-- WHAT: Saves now: reloads the UI, which triggers ScanOnLogout and makes WoW write the file.
-- WHY:  WoW has no API to write SavedVariables on demand; a UI reload is the only way, so the button does it in one
--       click. Refused in combat so a misclick can't reload the UI mid-fight.
local function SaveNow()
	if InCombatLockdown() then
		Print("Can't save during combat — try again after the fight.")
		return
	end
	ReloadUI()
end

-- WHAT: Yes/Cancel confirmation (standard WoW popup) shown before the button reloads the UI.
-- WHY:  User request: a single click reloading the whole UI is too easy to trigger by accident. hideOnEscape lets Esc
--       cancel; whileDead allows saving while a ghost. The typed `/gah save` skips it (already deliberate).
StaticPopupDialogs["GLOBALALTHELPER_CONFIRM_SAVE"] = {
	text = "Global Alt Helper\n\nSave now for the dashboard?\nThis reloads the UI.",
	button1 = YES or "Yes",
	button2 = CANCEL or "Cancel",
	OnAccept = function() SaveNow() end,
	timeout = 0,
	whileDead = true,
	hideOnEscape = true,
	preferredIndex = 3,
}
local function ConfirmSave()
	if InCombatLockdown() then
		Print("Can't save during combat — try again after the fight.")
		return
	end
	StaticPopup_Show("GLOBALALTHELPER_CONFIRM_SAVE")
end

-- WHAT: Deletes everything saved about a character: its entry and history, recipes, bag/bank counts, upgrade list
--       and its place on the ignore list. Returns true if anything was there. `quiet` skips the chat lines.
-- WHY:  Shared by /gah forget and the mail-plan import (the dashboard's "Forget" travels in the plan), so both clean
--       up exactly the same way. Each part: a deleted character mustn't linger as a column, in tooltips, in mail
--       lists, as crafts to make, or in the options window and the dashboard's character choices.
function ns.ForgetCharacter(key, quiet)
	local db = InitDB()
	local say = function(msg) if not quiet then Print(msg) end end
	local any = false
	if db.characters[key] then
		db.characters[key] = nil
		db.history[key] = nil
		say("Forgot " .. key .. ".")
		any = true
	end
	if db.crafters and db.crafters[key] then db.crafters[key] = nil; say("Forgot " .. key .. "'s recipes."); any = true end
	if db.inventory and db.inventory[key] then db.inventory[key] = nil; say("Forgot " .. key .. "'s bags and bank."); any = true end
	if db.upgrades and db.upgrades[key] then db.upgrades[key] = nil; say("Forgot " .. key .. "'s upgrade list."); any = true end
	-- WHAT: Its world-map dot (AltMap.lua). WHY: A forgotten character shouldn't keep showing on the map.
	if db.altMap and db.altMap[key] then db.altMap[key] = nil; any = true end
	if db.ignored[key] then db.ignored[key] = nil; say("Removed " .. key .. " from the ignore list."); any = true end
	return any
end

-- WHAT: When this session loaded (login or /reload), set when this file runs.
-- WHY:  WoW writes the saved file at logout / reload, so the copy the dashboard reads is the one from just before this
--       session: "the dashboard has your numbers as of <this time>". Anything changed since reaches it at the next
--       logout, /reload or Save now. (A character's lastUpdated isn't used: a /gah scan during play moves it without
--       writing the file.)
local sessionLoadedAt = time()
-- WHAT: Whether this character was already in the saved file when the session loaded (set at PLAYER_LOGIN, before
--       any scan). WHY: A /gah scan during play adds or updates the entry in memory only; the file still lacks it.
local savedAtLoad = false

-- WHAT: The dashboard line for this character: as of when, or "not yet" for a character never saved before.
-- WHY:  The addon can't see whether the dashboard program is running (WoW gives addons no way to talk to other
--       programs); what it can say truthfully is how fresh the data the dashboard reads is.
local function DashboardFreshness()
	if not savedAtLoad then
		return "Dashboard: this character's numbers arrive at your first logout or Save now."
	end
	return "Dashboard has this character's numbers as of " .. date("%H:%M", sessionLoadedAt) .. " (login / reload)."
end
ns.DashboardFreshness = DashboardFreshness

-- WHAT: Where to download the dashboard, and how to open it (options window, first-login hint, /gah dashboard).
-- WHY:  The dashboard isn't on CurseForge (it's a program, not an addon), so a player who installed the addon from the
--       CurseForge app had no way to learn where to get it: the old hint only said "double-click Start Dashboard.cmd
--       in the dashboard folder". WoW can't open web links, so the link is shown in a box the player can copy from.
local DASHBOARD_URL = "https://github.com/Grinamdord/global-alt-helper/releases/latest"
local DASHBOARD_HINT = "Your numbers show on the Global Alt Helper dashboard, a free separate download (not part of the "
	.. "CurseForge install). Get the GlobalAltHelper-Dashboard zip from the link below, unzip it anywhere, and "
	.. "double-click Start Dashboard.cmd (needs Python 3)."

-- WHAT: A one-line box holding the dashboard link, selected when clicked so Ctrl+C copies it; typing can't change it.
local function CreateLinkBox(parent, width)
	local box = CreateFrame("EditBox", nil, parent, "InputBoxTemplate")
	box:SetSize(width, 20)
	box:SetAutoFocus(false)
	box:SetFontObject("GameFontHighlightSmall")
	box:SetText(DASHBOARD_URL)
	box:SetCursorPosition(0)
	box:SetScript("OnEditFocusGained", function(self) self:HighlightText() end)
	box:SetScript("OnEditFocusLost", function(self) self:HighlightText(0, 0) end)
	-- WHAT: Undo any typing at once. WHY: The box exists only to copy from; an edited link would lead nowhere.
	box:SetScript("OnTextChanged", function(self, userInput)
		if userInput then self:SetText(DASHBOARD_URL); self:HighlightText() end
	end)
	box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
	box:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
	return box
end

local linkWin
-- WHAT: /gah dashboard: a small window with the hint and the link box, focused and selected (press Ctrl+C).
local function ShowDashboardLink()
	if not linkWin then
		linkWin = CreateFrame("Frame", "GlobalAltHelperDashboardLink", UIParent, "BasicFrameTemplateWithInset")
		linkWin:SetSize(380, 150)
		linkWin:SetPoint("CENTER", 0, 120)
		linkWin:SetFrameStrata("DIALOG")
		linkWin:SetToplevel(true)
		linkWin:SetMovable(true); linkWin:EnableMouse(true); linkWin:SetClampedToScreen(true)
		linkWin:RegisterForDrag("LeftButton")
		linkWin:SetScript("OnDragStart", linkWin.StartMoving)
		linkWin:SetScript("OnDragStop", linkWin.StopMovingOrSizing)
		local title = linkWin:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
		title:SetPoint("TOP", 0, -5)
		title:SetText("Global Alt Helper dashboard")
		local text = linkWin:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
		text:SetPoint("TOPLEFT", 16, -34)
		text:SetWidth(348)
		text:SetJustifyH("LEFT")
		text:SetText(DASHBOARD_HINT)
		linkWin.box = CreateLinkBox(linkWin, 340)
		linkWin.box:SetPoint("TOPLEFT", text, "BOTTOMLEFT", 6, -8)
		local copyHint = linkWin:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
		copyHint:SetPoint("TOPLEFT", linkWin.box, "BOTTOMLEFT", -6, -4)
		copyHint:SetText("Press Ctrl+C to copy, then paste it into your browser.")
		if UISpecialFrames then table.insert(UISpecialFrames, "GlobalAltHelperDashboardLink") end
	end
	linkWin:Show()
	linkWin:Raise()
	linkWin.box:SetFocus()
	linkWin.box:HighlightText()
end

-- WHAT: Tooltip text shared by the minimap button and the AddOns compartment entry.
local function ShowSaveTooltip(owner)
	GameTooltip:SetOwner(owner, "ANCHOR_LEFT")
	GameTooltip:AddLine("Global Alt Helper")
	GameTooltip:AddLine("Click: options, save now, ignore characters", 1, 1, 1)
	GameTooltip:AddLine(DashboardFreshness(), 0.7, 0.7, 0.7, true)
	GameTooltip:AddLine("Drag to move around the minimap", 0.7, 0.7, 0.7)
	-- WHAT: Where to get the dashboard. WHY: The one place every player sees; the download isn't on CurseForge.
	GameTooltip:AddLine("Dashboard download link: /gah dashboard", 0.7, 0.7, 0.7)
	GameTooltip:Show()
end

-- WHAT: Forward declarations shared by the options window and the minimap button (they reference each other).
local minimapButton, ToggleOptions

-- WHAT: Global hooks for the AddOns compartment (the addon dropdown by the minimap), named in the .toc.
-- WHY:  Clients that have the compartment show "Global Alt Helper" there; others simply ignore the .toc lines.
function GlobalAltHelper_OnCompartmentClick() ToggleOptions() end
function GlobalAltHelper_OnCompartmentEnter(_, button) ShowSaveTooltip(button) end
function GlobalAltHelper_OnCompartmentLeave() GameTooltip:Hide() end

-- ---------------------------------------------------------------------------------------------
-- Options window (opened from the minimap button / AddOns compartment / `/gah options`)
-- ---------------------------------------------------------------------------------------------

-- WHAT: Builds the list shown in the window: every exported or ignored character of this account + the current one.
-- WHY:  The checkbox list is how the user ignores a bank alt; the current character is included even before its
--       first save so it can be ignored right away.
local function CharacterList()
	local db = InitDB()
	local list, seen = {}, {}
	local function add(key, name, color)
		if seen[key] then return end
		seen[key] = true
		list[#list + 1] = { key = key, name = name or key, color = color, ignored = db.ignored[key] and true or false }
	end
	for key, entry in pairs(db.characters) do add(key, entry.name, entry.classColor) end
	-- WHAT: An ignored character usually has no db.characters entry (ignored characters are never scanned at logout),
	--       so its class colour comes from any other record that character saved: bags (Inventory.lua), GearQuest
	--       upgrades (Upgrades.lua) or recipes (Crafting.lua) — all written during play, ignored or not.
	-- WHY:  User report: 3 of 5 ignored bank alts (a mage, a warrior, a rogue) showed in plain white, which reads as
	--       "priest". A colourless name fell back to the font's default white.
	local function knownColor(key)
		for _, section in ipairs({ db.inventory, db.upgrades, db.crafters }) do
			local r = section and section[key]
			if r and type(r.classColor) == "string" then return r.classColor end
		end
		return nil
	end
	for key, name in pairs(db.ignored) do add(key, type(name) == "string" and name or key, knownColor(key)) end
	local _, classFile = UnitClass("player")
	add(GetCharacterKey(), (GetUnitName and GetUnitName("player")) or UnitName("player"), GetClassColorHex(classFile))
	table.sort(list, function(a, b) return a.name:lower() < b.name:lower() end)
	return list
end

local optionsFrame
local rowPool = {}

-- WHAT: Small helper: a checkbox with its own label (template label field names differ between game versions).
local function CreateCheck(parent, label)
	local cb = CreateFrame("CheckButton", nil, parent, "UICheckButtonTemplate")
	cb:SetSize(24, 24)
	cb.label = cb:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	cb.label:SetPoint("LEFT", cb, "RIGHT", 2, 1)
	cb.label:SetText(label)
	return cb
end

-- WHAT: Updates the item database section: button label, bar fill, percentage and the line under it.
-- WHY:  Called when the window opens and by ItemScan.lua on every scan step (only while the window is shown).
local function RefreshItemScan()
	local f = optionsFrame
	if not (f and f:IsShown() and ns.ItemScanProgress) then return end
	local p = ns.ItemScanProgress()
	local frac = (p.total and p.total > 0) and (p.done / p.total) or 0
	f.scanBar:SetValue(frac)
	f.scanButton:SetText(p.running and "Stop" or (p.done > 0 and "Update" or "Scan items"))
	if p.running then
		f.scanBar.text:SetText(string.format("%d%%  (%d / %d)", math.floor(frac * 100), p.done, p.total))
		f.scanInfo:SetText("Scanning… /reload or log out afterwards to save it.")
	elseif p.done == 0 then
		f.scanBar.text:SetText("Not scanned yet")
		-- WHAT: With a usable built-in catalog the first press loads it instead of downloading (issue #9).
		-- WHY:  Only before the first scan: for a filled database the catalog's count isn't how many it would add.
		f.scanInfo:SetText(p.catalogPending
			and string.format("Loads %d items from the built-in catalog; no download.", p.catalogPending)
			or "Takes a few minutes; you can keep playing.")
	elseif p.retrying and p.retrying > 0 then
		-- WHAT: Main pass done, background retry still asking for the items the server didn't answer.
		-- WHY:  User report (2026-12-23): a scan stuck near 99% looked hung. Saying it's done and what's still going on
		--       in the background tells the player they can carry on.
		f.scanBar.text:SetText(string.format("Done  (%d items)", p.done))
		f.scanInfo:SetText(string.format("Retrying %d slow item%s in the background; no need to wait.",
			p.retrying, p.retrying == 1 and "" or "s"))
	else
		f.scanBar.text:SetText(string.format("%d%%  (%d items)", math.floor(frac * 100), p.done))
		-- WHAT: Where the items came from: the last finished scan, else the built-in catalog, else an unfinished scan.
		-- WHY:  Issue #9: a database filled only from the catalog has no scan date, but it isn't an unfinished scan.
		local origin = (p.scannedAt and ("scanned " .. date("%Y-%m-%d %H:%M", p.scannedAt)))
			or (p.fromCatalog and "from the built-in catalog") or "not finished: press Update"
		f.scanInfo:SetText(string.format("%d looks collected · %s", p.looks or 0, origin))
	end
end
ns.OnItemScanProgress = RefreshItemScan

-- WHAT: Re-reads settings and the character list into the window's widgets.
-- WHY:  Called every time the window opens so it always reflects the current saved data.
local function RefreshOptions()
	if not optionsFrame then return end
	local db = InitDB()
	local f = optionsFrame
	f.lastSaved:SetText(DashboardFreshness())
	if f.mailInfo then f.mailInfo:SetText(ns.MailPlanSummary and ns.MailPlanSummary() or "") end
	f.autoCheck:SetChecked(db.config.autoScan and true or false)
	f.minimapCheck:SetChecked(not db.config.minimapHidden)
	f.craftCheck:SetChecked(db.config.craftTooltip ~= false)
	RefreshItemScan()

	local list = CharacterList()
	local current = GetCharacterKey()
	for i, ch in ipairs(list) do
		local row = rowPool[i]
		if not row then
			row = CreateCheck(f.content, "")
			row:SetPoint("TOPLEFT", f.content, "TOPLEFT", 0, -(i - 1) * 24)
			-- WHAT: Checked = included; unchecking ignores the character (kept, but hidden and not scanned).
			row:SetScript("OnClick", function(self)
				local d = InitDB()
				if self:GetChecked() then d.ignored[self.key] = nil else d.ignored[self.key] = self.charName end
			end)
			rowPool[i] = row
		end
		row.key, row.charName = ch.key, ch.name
		-- WHAT: Class colour, or grey when the class isn't known. WHY: Plain white is the priest colour (user report).
		local name = "|cff" .. (ch.color or "9d9d9d") .. ch.name .. "|r"
		row.label:SetText(name .. (ch.key == current and "  |cff888888(this character)|r" or ""))
		row:SetChecked(not ch.ignored)
		row:Show()
	end
	for i = #list + 1, #rowPool do rowPool[i]:Hide() end
	f.content:SetHeight(math.max(1, #list * 24))
end

-- WHAT: Creates the options window once.
-- WHY:  Plain frame + standard templates (BasicFrameTemplateWithInset, UIPanelButtonTemplate, UICheckButtonTemplate,
--       UIPanelScrollFrameTemplate) exist on both Retail and Classic-era clients, unlike the newer menu APIs.
local function CreateOptions()
	local f = CreateFrame("Frame", "GlobalAltHelperOptions", UIParent, "BasicFrameTemplateWithInset")
	-- WHAT: Room for the item database, dashboard (hint + link box) and mail tasks sections above the character list.
	f:SetSize(330, 700)
	f:SetPoint("CENTER")
	f:SetFrameStrata("DIALOG")
	f:SetClampedToScreen(true)
	f:SetMovable(true)
	f:EnableMouse(true)
	f:RegisterForDrag("LeftButton")
	f:SetScript("OnDragStart", f.StartMoving)
	f:SetScript("OnDragStop", f.StopMovingOrSizing)
	f:Hide()
	-- WHAT: Esc closes the window (standard UISpecialFrames mechanism).
	table.insert(UISpecialFrames, "GlobalAltHelperOptions")

	local title = f:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	title:SetPoint("TOP", f, "TOP", 0, -5)
	title:SetText("Global Alt Helper")

	-- WHAT: Save/export button (Yes/Cancel confirmation, then UI reload).
	local save = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
	save:SetSize(200, 26)
	save:SetPoint("TOP", f, "TOP", 0, -36)
	save:SetText("Save now for dashboard")
	save:SetScript("OnClick", function() ConfirmSave() end)

	-- WHAT: How fresh the dashboard's copy is (DashboardFreshness); up to two lines, wrapped to the window.
	f.lastSaved = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
	f.lastSaved:SetPoint("TOP", save, "BOTTOM", 0, -6)
	f.lastSaved:SetWidth(296)

	f.autoCheck = CreateCheck(f, "Recalculate on logout")
	f.autoCheck:SetPoint("TOPLEFT", f, "TOPLEFT", 16, -96)
	f.autoCheck:SetScript("OnClick", function(self) InitDB().config.autoScan = self:GetChecked() and true or false end)

	f.minimapCheck = CreateCheck(f, "Show minimap button")
	f.minimapCheck:SetPoint("TOPLEFT", f.autoCheck, "BOTTOMLEFT", 0, -2)
	f.minimapCheck:SetScript("OnClick", function(self)
		local db = InitDB()
		db.config.minimapHidden = not self:GetChecked()
		if minimapButton then minimapButton:SetShown(not db.config.minimapHidden) end
		if db.config.minimapHidden then Print("Minimap button hidden. Reopen this window with /gah options.") end
	end)

	-- WHAT: Turns the "Craftable: ..." item tooltip line on/off (Crafting.lua reads db.config.craftTooltip).
	-- WHY:  Some players run several tooltip addons and want fewer lines. Stored as false only when turned off, so the
	--       default (nil) means on.
	f.craftCheck = CreateCheck(f, "Crafting line in item tooltips")
	f.craftCheck:SetPoint("TOPLEFT", f.minimapCheck, "BOTTOMLEFT", 0, -2)
	f.craftCheck:SetScript("OnClick", function(self) InitDB().config.craftTooltip = self:GetChecked() and true or false end)

	-- WHAT: Item database section: Scan / Stop button and a progress bar with the percentage (ItemScan.lua).
	-- WHY:  User request: start the item scan and watch its progress from this window instead of typing the command
	--       and reading chat. The bar follows the scan live through ns.OnItemScanProgress.
	local itemsHeader = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
	itemsHeader:SetPoint("TOPLEFT", f.craftCheck, "BOTTOMLEFT", 2, -12)
	itemsHeader:SetText("Item database (Sets page)")

	f.scanButton = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
	f.scanButton:SetSize(90, 22)
	f.scanButton:SetPoint("TOPLEFT", itemsHeader, "BOTTOMLEFT", -2, -6)
	f.scanButton:SetScript("OnClick", function()
		if not ns.ScanItemsCommand then return end
		local p = ns.ItemScanProgress and ns.ItemScanProgress()
		ns.ScanItemsCommand((p and p.running) and "stop" or "")
	end)

	-- WHAT: Progress bar: standard status-bar texture over a dark background, text centred on top.
	f.scanBar = CreateFrame("StatusBar", nil, f)
	f.scanBar:SetPoint("LEFT", f.scanButton, "RIGHT", 8, 0)
	f.scanBar:SetSize(190, 18)
	f.scanBar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
	f.scanBar:SetStatusBarColor(0.25, 0.6, 1)
	f.scanBar:SetMinMaxValues(0, 1)
	local bg = f.scanBar:CreateTexture(nil, "BACKGROUND")
	bg:SetAllPoints()
	bg:SetColorTexture(0, 0, 0, 0.5)
	f.scanBar.text = f.scanBar:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	f.scanBar.text:SetPoint("CENTER")

	-- WHAT: One line under the bar: what's saved and when.
	f.scanInfo = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
	f.scanInfo:SetPoint("TOPLEFT", f.scanButton, "BOTTOMLEFT", 2, -4)

	-- WHAT: Dashboard section: where to see the numbers. WHY: User request: help players who don't know the dashboard
	--       is a separate program (the addon can't check whether it's running, so it explains how to start it).
	local dashHeader = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
	dashHeader:SetPoint("TOPLEFT", f.scanInfo, "BOTTOMLEFT", 0, -12)
	dashHeader:SetText("Dashboard (web page)")
	local dashText = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	dashText:SetPoint("TOPLEFT", dashHeader, "BOTTOMLEFT", 0, -4)
	dashText:SetWidth(296)
	dashText:SetJustifyH("LEFT")
	dashText:SetText(DASHBOARD_HINT)
	local dashBox = CreateLinkBox(f, 290)
	dashBox:SetPoint("TOPLEFT", dashText, "BOTTOMLEFT", 6, -6)

	-- WHAT: Mail tasks section: import the dashboard's mail plan, show this character's mail checklist (MailTasks.lua).
	-- WHY:  User request: a list of mails to send (crafting and storage) to tick off at the mailbox; the plan arrives
	--       by pasting the dashboard's "Copy for game" text.
	local mailHeader = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
	mailHeader:SetPoint("TOPLEFT", dashBox, "BOTTOMLEFT", -6, -12)
	mailHeader:SetText("Mail tasks (crafting & storage)")
	local importBtn = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
	importBtn:SetSize(90, 22)
	importBtn:SetPoint("TOPLEFT", mailHeader, "BOTTOMLEFT", -2, -6)
	importBtn:SetText("Import…")
	importBtn:SetScript("OnClick", function() if ns.ShowMailImport then ns.ShowMailImport() end end)
	local showBtn = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
	showBtn:SetSize(90, 22)
	showBtn:SetPoint("LEFT", importBtn, "RIGHT", 6, 0)
	showBtn:SetText("Show list")
	showBtn:SetScript("OnClick", function() if ns.ToggleMailTasks then ns.ToggleMailTasks() end end)
	f.mailInfo = f:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
	f.mailInfo:SetPoint("TOPLEFT", importBtn, "BOTTOMLEFT", 2, -4)
	f.mailInfo:SetWidth(296)
	f.mailInfo:SetJustifyH("LEFT")

	local header = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
	header:SetPoint("TOPLEFT", f.mailInfo, "BOTTOMLEFT", 0, -12)
	header:SetText("Characters (uncheck to ignore)")

	-- WHAT: Scrollable character list.
	local scroll = CreateFrame("ScrollFrame", nil, f, "UIPanelScrollFrameTemplate")
	scroll:SetPoint("TOPLEFT", header, "BOTTOMLEFT", -2, -6)
	scroll:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -32, 14)
	f.content = CreateFrame("Frame", nil, scroll)
	f.content:SetSize(260, 1)
	scroll:SetScrollChild(f.content)

	f:SetScript("OnShow", RefreshOptions)
	optionsFrame = f
end

-- WHAT: Opens/closes the options window.
ToggleOptions = function()
	if not optionsFrame then CreateOptions() end
	if optionsFrame:IsShown() then optionsFrame:Hide() else optionsFrame:Show() end
end

-- ---------------------------------------------------------------------------------------------
-- Minimap button
-- ---------------------------------------------------------------------------------------------

-- WHAT: Places the button on the minimap ring at the saved angle (degrees).
-- WHY:  Same look/behaviour as the common LibDBIcon buttons, without pulling in a library.
local function PositionMinimapButton()
	local angle = math.rad(InitDB().config.minimapAngle or 200)
	local radius = (Minimap:GetWidth() / 2) + 10
	minimapButton:ClearAllPoints()
	minimapButton:SetPoint("CENTER", Minimap, "CENTER", math.cos(angle) * radius, math.sin(angle) * radius)
end

-- WHAT: Creates the round minimap button (scroll icon, standard tracking border).
-- WHY:  Requested on-demand save control. A scroll icon keeps it distinct from ATT's own minimap button.
local function CreateMinimapButton()
	if minimapButton or not Minimap then return end
	local b = CreateFrame("Button", "GlobalAltHelperMinimapButton", Minimap)
	b:SetSize(31, 31)
	b:SetFrameStrata("MEDIUM")
	b:SetFrameLevel(8)
	b:RegisterForClicks("AnyUp")
	b:RegisterForDrag("LeftButton")
	b:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")
	local bg = b:CreateTexture(nil, "BACKGROUND")
	bg:SetSize(20, 20)
	bg:SetTexture("Interface\\Minimap\\UI-Minimap-Background")
	bg:SetPoint("TOPLEFT", 7, -5)
	local icon = b:CreateTexture(nil, "ARTWORK")
	icon:SetSize(17, 17)
	-- WHAT: The addon's own icon (media/icon.tga, built from art/icon.svg), cropped inside its gold rim.
	-- WHY:  Own identity for the public release; the round minimap border replaces the square tile's rim.
	icon:SetTexture("Interface\\AddOns\\GlobalAltHelper\\media\\icon")
	icon:SetTexCoord(0.1, 0.9, 0.1, 0.9)
	icon:SetPoint("TOPLEFT", 7, -6)
	local border = b:CreateTexture(nil, "OVERLAY")
	border:SetSize(53, 53)
	border:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
	border:SetPoint("TOPLEFT")

	b:SetScript("OnClick", function() ToggleOptions() end)
	b:SetScript("OnEnter", function(self) ShowSaveTooltip(self) end)
	b:SetScript("OnLeave", function() GameTooltip:Hide() end)
	-- WHAT: Drag along the ring: angle from minimap centre to the cursor, saved per account.
	b:SetScript("OnDragStart", function(self)
		self:SetScript("OnUpdate", function()
			local mx, my = Minimap:GetCenter()
			local cx, cy = GetCursorPosition()
			local scale = Minimap:GetEffectiveScale()
			InitDB().config.minimapAngle = math.deg(math.atan2(cy / scale - my, cx / scale - mx))
			PositionMinimapButton()
		end)
	end)
	b:SetScript("OnDragStop", function(self) self:SetScript("OnUpdate", nil) end)

	minimapButton = b
	PositionMinimapButton()
	if InitDB().config.minimapHidden then b:Hide() end
end

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------
-- What's new after an update (and "restart the game" when part of it didn't load)
-- ---------------------------------------------------------------------------------------------
-- WHY: User request: on upgrade, a window telling what changed and whether to restart the client.

-- WHAT: This code's version. Keep equal to the .toc's "## Version" (tools/build-release.ps1 checks).
-- WHY:  WoW reads .toc files only at client start: after an update and a /reload, the game's metadata still reports
--       the old version while the new code runs, so the code carries its own.
local ADDON_VERSION = "0.8.0"

-- WHAT: Every Lua file the .toc lists; each marks itself in ns.loadedFiles.
-- WHY:  A file added by an update loads only after a full client restart, not /reload. A file on this list that
--       didn't mark itself = the update is only half loaded, so the window says to restart. Works for any future
--       release without a per-release "restart needed" flag. Keep in step with the .toc (build-release.ps1 checks).
local ADDON_FILES = { "GlobalAltHelper.lua", "Inventory.lua", "Crafting.lua", "Upgrades.lua", "ItemCatalog.lua", "ItemScan.lua", "MailTasks.lua", "Kills.lua", "MissingList.lua", "VersionCheck.lua", "Visited.lua", "AltMap.lua", "SaveGuard.lua", "CharacterList.lua" }
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["GlobalAltHelper.lua"] = true

-- WHAT: Change notes per version, newest first: { version, { line, ... } }.
local CHANGES = {
	{ "0.8.0", {
		"Needs a full game restart (new file), and the new dashboard: /gah dashboard shows the download link.",
		"Characters you forget on the dashboard now leave the game too, with nothing to paste: at your next login or /reload they are gone from the Alts list and their saved data is deleted. A new character that reuses an old name is kept once you have played it.",
		"Storage characters you choose on the dashboard reach the game the same way, so an old mail plan no longer sends mail to a character you deleted. The mail plan you paste is now only the list of mails to send.",
		"Dashboard: the Characters... window shows each character's faction and what it stores.",
	} },
	{ "0.7.1", {
		"This update is for the dashboard: /gah dashboard shows the download link. In the game, nothing else has changed since 0.7.0.",
		"Dashboard (WoW: Forever): the Camping page now explains the rare you pick: what it can drop, whether to sell each item on the auction house or to a vendor and for how much, what to expect per kill on average, and what to do step by step.",
		"Dashboard: if you update its files while it is running, its update message now says to restart it instead of asking you to download it again. This works from the next update on.",
	} },
	{ "0.7.0", {
		"Needs a full game restart (new file), and the new dashboard: /gah dashboard shows the download link. On WoW: Forever, then log in and out once per character, so the Camping page knows which zones each one has visited.",
		"Dashboard (WoW: Forever): a Camping page for parking alts at rares that drop something worth selling. Add a character and it recommends up to five rares it can kill easily in zones it has visited, ordered by average gold per kill, or pick any rare yourself. Each card shows the rare's drops, spawn map and a /way line.",
		"Camping prices come from AzerothAuctions once you choose your region and realm type on the page. Your own Auctionator scans fill in drops it doesn't list.",
		"Dashboard: History shows one line per character again. If you've saved with different ATT settings, a switch above the chart chooses which ones to show for everyone. Saves from before 0.6 join the setting their total matches, instead of a separate \"older saves\" line.",
		"Hunting lists: the /way line and its Copy button are above the spawn map, the drop odds are easier to read, and Wowhead's drop chances are refreshed weekly instead of monthly.",
		"Fix: /gah forget left out a space in its message about the ignore list.",
	} },
	{ "0.6.0", {
		"Needs a full game restart (new file), and the new dashboard: /gah dashboard shows the download link. Then log in and out once per character, so its numbers can be filtered by type.",
		"Dashboard: a Filter bar chooses what to count: expansions, professions and types of things (quests, mounts, appearances...). The table, hover cards, missing lists and History follow it.",
		"Dashboard: a Solo | Account switch. Log out once with ATT in Account Mode to fill the Account view; that logout no longer replaces the character's own numbers.",
		"Dashboard: History draws a separate line for each ATT mode and expansion filter, groups its legend by race, faction or class, and lets you delete a save (with Undo).",
		"Horde and Alliance alts are kept apart: mail and crafting plans use each side's own bank alt, and the crafting line on item tooltips lists this character's side first and marks the other.",
		"Fix (Retail): a full item scan could make the saved file too big for the game to load, losing all saved data. The addon now checks the size at each logout and packs the item list when needed.",
		"Fix (Retail): quitting the game no longer saves fewer collected heirlooms than /reload.",
		"Fixes: item sets that share a name can be told apart on the Sets page; Skyborne helms and faces show correctly in the 3D preview, which also fails less often; /gah timings counts unpacking the item list in its total.",
	} },
	{ "0.5.3", {
		"Dashboard: when AllTheThings is newer than your last item scan, the hunting panel and the Sets page say so; press Update in the addon's window to add the items it brought.",
		"Logout: the missing lists are built with less work, and /gah timings now also shows ATT's own update pass and the outside-any-row list's share.",
	} },
	{ "0.5.2", {
		"Built-in item catalog (WoW: Forever, English clients): the Sets and Weapons pages' item list now comes with the addon, so the first Update fills it straight away without asking the server; Update then only fetches items the catalog doesn't have. Needs a full game restart (new file).",
		"Item scan: it no longer sits at 99%. Items the server is slow to answer are retried in the background while you play; the window says \"Done\" and how many are still being retried.",
	} },
	{ "0.5.1", {
		"Fix: the dashboard froze when you switched to the Retail tab (it read some Retail zones as empty). The addon itself is unchanged; update the dashboard.",
	} },
	{ "0.5.0", {
		"Dashboard: alts you haven't logged in lately get estimated numbers. When another character collects something account-wide an alt can use (a look, mount, pet, toy, recipe, title), its rows and overall % go up, marked as estimates; the hover card shows what the gain is made of and, after the alt's next login, how close past estimates were.",
		"Dashboard: updating ATT no longer stops the estimates. Alts last saved on an older ATT get a quiet \"on older ATT\" note, which also says how much the update changed a character's total.",
		"Dashboard: the missing-things panel leaves out what other characters have collected since that alt's last save.",
		"Hunting lists: expected kills from Wowhead's drop chance (\"about 1 in 23 kills, 9 in 10 hunters have it by 52\"), next to your own kill counts.",
		"Crafting page: every gear piece your crafters can make is scored the way GearQuest's tooltip scores it, so the page and the tooltip's +N agree. The Talents view warns when a build's spec differs from GearQuest's.",
		"/gah timings shows how much of the loading screen and the last logout this addon took. /gah lookcheck <itemID> shows what the game says about one item's look.",
		"Fixes: looks you have through another item are now recognised on WoW: Forever (Unique mode counts them); flight paths in the missing lists save under the right name.",
	} },
	{ "0.4.1", {
		"Where to get the dashboard: the options window, the first-login message and the new /gah dashboard show its download link, ready to copy (it's a separate download, not part of the CurseForge install).",
		"Dashboard: starting it again (Start Dashboard.cmd) now replaces a dashboard that is already running, so an update takes effect instead of the old one staying open.",
	} },
	-- WHAT: 0.3.1 was never published; its fix is listed here, in the release that ships it.
	{ "0.4.0", {
		"Alt upgrades on item tooltips: with GearQuest installed, an unbound item's tooltip lists your other characters (same realm and faction) it would upgrade, with their spec, the slot and GearQuest's score gain. Each alt's list is saved as you play it. /gah alts explains what it found.",
		"Alts on the world map: a small class-coloured dot where each of your other characters logged out, on its zone, continent and world map. Hover for names, levels and how long ago. Turn it off with the \"Alts\" box in the map's corner or /gah map.",
		"Dashboard: the \"needs a login\" list is a small chip in the toolbar instead of a bar above the table; the History legend lines up in columns; the table's left/right scrollbar stays on screen.",
		"Fix: the options window showed some hidden bank alts in white (the priest colour) whatever their class.",
		"Fix: looks collected under WoW: Forever's own appearance numbers now count as collected on the dashboard's hunting lists and Sets page (some stayed \"missing\" while ATT showed them collected).",
	} },
	{ "0.3.0", {
		"Click a character's box on the dashboard's Table page to see what ATT still lists as missing there (zones, dungeons, professions). Saved at each logout.",
		"Update notice: a chat line when a guild or group member has a newer Global Alt Helper; the dashboard checks for new releases too.",
		"Hunting lists: zones on the dashboard show how many looks are left from zone drops and rare mobs; click for the list with each mob's map.",
		"Kill counts: the addon counts the mobs you loot and what dropped, so the hunting lists show kills and drop rates per mob.",
		"Storage alts: set a character per material type on the dashboard's Storage page; it lists what to mail where.",
		"Mail checklist: paste the plan in game (/gah import); at a mailbox a list shows each mail to send, with Prepare and tick boxes.",
		"Vendor materials (flux, thread, vials, dyes...) are bought by the crafter instead of mailed; the mail window lists what to buy.",
		"Alts button in the Mail tasks window beside the mailbox: pick an alt instead of typing the name in To:.",
		"Dashboard counts collected items like ATT does (Completionist: per item; Unique: per look).",
		"Forget deleted characters from the dashboard (Characters... button), or with /gah forget.",
		"Fixes: the mail checklist reads the reagent/profession bag and closes with the mailbox; hidden bank alts' gold counts in the dashboard's gold total.",
	} },
}

-- WHAT: -1 / 0 / 1 comparing "a.b.c" version strings by number.
local function CompareVersions(a, b)
	local pa, pb = {}, {}
	for n in tostring(a or "0"):gmatch("%d+") do pa[#pa + 1] = tonumber(n) end
	for n in tostring(b or "0"):gmatch("%d+") do pb[#pb + 1] = tonumber(n) end
	for i = 1, math.max(#pa, #pb) do
		local x, y = pa[i] or 0, pb[i] or 0
		if x ~= y then return x < y and -1 or 1 end
	end
	return 0
end

-- WHAT: The .toc's files that didn't load this session (empty when all did).
local function MissingFiles()
	local out = {}
	for _, f in ipairs(ADDON_FILES) do if not ns.loadedFiles[f] then out[#out + 1] = f end end
	return out
end

-- WHAT: The window's text: notes for versions after `from` up to this one (all of this version's when `from` is nil),
--       with the restart warning first when files are missing.
local function WhatsNewText(from, missing)
	local parts = {}
	if #missing > 0 then
		parts[#parts + 1] = "|cffff5555Restart the game (quit fully, not /reload):|r part of this update hasn't loaded yet ("
			.. table.concat(missing, ", ") .. "). Until then some features won't work."
	end
	for _, entry in ipairs(CHANGES) do
		local v = entry[1]
		if CompareVersions(v, ADDON_VERSION) <= 0 and (from == nil and v == ADDON_VERSION or from ~= nil and CompareVersions(v, from) > 0) then
			local lines = {}
			for _, l in ipairs(entry[2]) do lines[#lines + 1] = "- " .. l end
			parts[#parts + 1] = "|cffffd200Version " .. v .. "|r\n" .. table.concat(lines, "\n")
		end
	end
	if #parts == 0 then parts[1] = "No notes for this version." end
	return table.concat(parts, "\n\n")
end

local newsWin
-- WHAT: Shows the window. `from` = the version updated from (nil: just this version's notes); `manual` = opened with
--       /gah news (the title says "What's new" instead of "updated").
local function ShowWhatsNew(from, manual)
	local missing = MissingFiles()
	if not newsWin then
		newsWin = CreateFrame("Frame", "GlobalAltHelperWhatsNew", UIParent, "BasicFrameTemplateWithInset")
		newsWin:SetSize(400, 340)
		newsWin:SetPoint("CENTER", 0, 80)
		newsWin:SetFrameStrata("DIALOG")
		newsWin:SetToplevel(true)
		newsWin:SetMovable(true); newsWin:EnableMouse(true); newsWin:SetClampedToScreen(true)
		newsWin:RegisterForDrag("LeftButton")
		newsWin:SetScript("OnDragStart", newsWin.StartMoving)
		newsWin:SetScript("OnDragStop", newsWin.StopMovingOrSizing)
		newsWin.title = newsWin:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
		newsWin.title:SetPoint("TOP", 0, -5)
		local scroll = CreateFrame("ScrollFrame", nil, newsWin, "UIPanelScrollFrameTemplate")
		scroll:SetPoint("TOPLEFT", 12, -32)
		scroll:SetPoint("BOTTOMRIGHT", -32, 44)
		newsWin.content = CreateFrame("Frame", nil, scroll)
		newsWin.content:SetSize(350, 1)
		scroll:SetScrollChild(newsWin.content)
		newsWin.text = newsWin.content:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
		newsWin.text:SetPoint("TOPLEFT")
		newsWin.text:SetWidth(350)
		newsWin.text:SetJustifyH("LEFT")
		newsWin.text:SetSpacing(2)
		local ok = CreateFrame("Button", nil, newsWin, "UIPanelButtonTemplate")
		ok:SetSize(90, 22)
		ok:SetPoint("BOTTOM", 0, 12)
		ok:SetText("OK")
		ok:SetScript("OnClick", function() newsWin:Hide() end)
		-- WHAT: Escape closes it, like the addon's other windows.
		if UISpecialFrames then table.insert(UISpecialFrames, "GlobalAltHelperWhatsNew") end
	end
	newsWin.title:SetText(#missing > 0 and "Global Alt Helper: restart needed"
		or (manual or not from) and ("Global Alt Helper " .. ADDON_VERSION .. ": what's new")
		or ("Global Alt Helper updated: " .. from .. " to " .. ADDON_VERSION))
	newsWin.text:SetText(WhatsNewText(from, missing))
	newsWin.content:SetHeight(math.max(1, newsWin.text:GetStringHeight() or 1))
	newsWin:Show()
	newsWin:Raise()
end

-- WHAT: At login: show the window once after an update (or every login while files are missing), and remember this
--       version. Fresh installs get the welcome hint instead.
-- WHY:  config.lastVersion is new in 0.3.0; an existing player without it (welcomed already) came from 0.2.0.
local function CheckWhatsNew(db)
	local last = db.config.lastVersion or (db.config.welcomed and "0.2.0") or nil
	local missing = MissingFiles()
	db.config.lastVersion = ADDON_VERSION
	if #missing > 0 then
		ShowWhatsNew(last ~= ADDON_VERSION and last or nil)
	elseif last and CompareVersions(last, ADDON_VERSION) < 0 then
		ShowWhatsNew(last)
	end
end
ns._WhatsNew = { CompareVersions = CompareVersions, WhatsNewText = WhatsNewText, MissingFiles = MissingFiles,
	CheckWhatsNew = CheckWhatsNew, VERSION = ADDON_VERSION, FILES = ADDON_FILES }

-- WHAT: Helpers shared with this addon's other files (Crafting.lua) through the private namespace.
-- WHY:  One definition of the saved-data layout, character key and chat prefix for every file.
ns.InitDB = InitDB
ns.GetCharacterKey = GetCharacterKey
ns.Print = Print
ns.GetClassColorHex = GetClassColorHex

-- WHAT: Event frame for WoW events.
-- WHY:  Standard addon pattern; WoW only delivers events to frames.
local frame = CreateFrame("Frame")
frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_LOGIN")
frame:RegisterEvent("PLAYER_REGEN_ENABLED")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("SKILL_LINES_CHANGED")
frame:RegisterEvent("PLAYER_MONEY")
frame:RegisterEvent("PLAYER_GUILD_UPDATE")
frame:RegisterEvent("PLAYER_EQUIPMENT_CHANGED")
-- WHAT: XP / rested changes. WHY: Keep the session's XP reading current for the logout save (RefreshXP).
frame:RegisterEvent("PLAYER_XP_UPDATE")
frame:RegisterEvent("UPDATE_EXHAUSTION")
frame:RegisterEvent("PLAYER_UPDATE_RESTING")
frame:RegisterEvent("PLAYER_LEVEL_UP")
-- WHAT: Talent changes. WHY: Keep the session's talent reading current for the logout save (RefreshTalents).
-- NOTE: Registering an event the client doesn't have raises an error, so each is guarded.
-- WHY (trait events): WoW Forever's talents run on the trait system, which raises TRAIT_CONFIG_UPDATED instead.
local TALENT_EVENTS = { "CHARACTER_POINTS_CHANGED", "PLAYER_TALENT_UPDATE", "ACTIVE_TALENT_GROUP_CHANGED", "TRAIT_CONFIG_UPDATED", "ACTIVE_COMBAT_CONFIG_CHANGED" }
for _, ev in ipairs(TALENT_EVENTS) do
	pcall(frame.RegisterEvent, frame, ev)
end
-- WHAT: An heirloom was learned or the game's list loaded. WHY: Keeps db.heirlooms current (issue #25); guarded like
--       the talent events, because not every client has it.
pcall(frame.RegisterEvent, frame, "HEIRLOOMS_UPDATED")

-- WHAT: Wraps the event handler below to note how long the startup events (ADDON_LOADED, PLAYER_LOGIN, the first
--       PLAYER_ENTERING_WORLD) and PLAYER_LOGOUT took, in ns.perf (this session) and db.perf (logout, saved).
-- WHY:  `/gah timings` (slow-loading reports). Logout matters too: character switches and /reload wait for it.
local OnEvent
local function TimedOnEvent(self, event, arg1, ...)
	local key = (event == "ADDON_LOADED" and arg1 == ADDON_NAME and "addonLoadedMs") or (event == "PLAYER_LOGIN" and "loginMs")
		or (event == "PLAYER_ENTERING_WORLD" and not ns.perf.worldMs and "worldMs") or (event == "PLAYER_LOGOUT" and "logoutMs")
	if not key then return OnEvent(self, event, arg1, ...) end
	local t0 = Clock()
	if key == "addonLoadedMs" then ns.perf.loadedAt = t0 end
	-- WHAT: Timed even when the handler fails; the error is then raised again unchanged.
	-- WHY:  A failing handler is exactly the kind worth seeing in the timings, and the game still reports the error.
	local ok, err = pcall(OnEvent, self, event, arg1, ...)
	ns.perf[key] = Clock() - t0
	if key == "logoutMs" then
		-- WHAT: Saved with the file (logout is the last moment before WoW writes it), shown at the next login.
		local db = InitDB()
		db.perf = db.perf or {}
		db.perf.logoutMs, db.perf.at = ns.perf.logoutMs, time()
		-- WHAT: The missing lists' share of this logout (reset, collection, outside list size), when the scan ran.
		-- WHY:  Issue #3: measured on the real data so the player can decide whether to trim the outside list.
		if ns.perf.missing then db.perf.missing = ns.perf.missing end
		-- WHAT: The character save is done: the size check may run (SaveGuard.lua). WHY: Issue #22; nil until a full
		--       game restart has loaded that new file.
		if ns.SaveGuardDone then ns.SaveGuardDone("main") end
	end
	if not ok then error(err, 0) end
end

OnEvent = function(_, event, arg1)
	if event == "ADDON_LOADED" and arg1 == ADDON_NAME then
		InitDB()
		-- WHAT: Remember which account-wide things were already collected when the session started.
		-- WHY:  Logout diffs against this to log the session's new collections (LogAccountWide).
		local ok, snap = pcall(SnapshotAccountWide)
		sessionBaseline = ok and snap or nil

	elseif event == "PLAYER_LOGIN" then
		-- WHAT: Create the minimap button once the UI (and Minimap) exists.
		CreateMinimapButton()
		-- WHAT: One-time hint on the very first login with the addon: the numbers are shown on the dashboard.
		-- WHY:  The addon itself shows no tables; a new player might not know the dashboard is a separate program.
		local db = InitDB()
		savedAtLoad = db.characters[GetCharacterKey()] ~= nil
		-- WHAT: Take over the dashboard's character list (MailTasks.lua). WHY: Characters forgotten there must be gone
		--       before anything shows a list of alts. pcall: a damaged list must not stop the rest of the login.
		if ns.ApplyCharacterList then
			local okList, forgot = pcall(ns.ApplyCharacterList, db, GetCharacterKey())
			if okList and forgot > 0 then
				Print(string.format("Removed the saved data of %d character%s forgotten on the dashboard.", forgot, forgot == 1 and "" or "s"))
			end
		end
		-- WHAT: The "what's new" / "restart needed" window, a moment after login so it opens over a settled UI.
		--       Checked before the welcome below, which marks a fresh install as welcomed.
		local fresh = not db.config.welcomed and not db.config.lastVersion
		if fresh then db.config.lastVersion = ns._WhatsNew.VERSION end
		C_Timer.After(2, function() pcall(CheckWhatsNew, db) end)
		if not db.config.welcomed then
			db.config.welcomed = true
			Print("Saves every character's progress for the Global Alt Helper dashboard when you log out.")
			Print(DASHBOARD_HINT)
			Print("Type /gah dashboard for the download link.")
		end

	elseif event == "PLAYER_ENTERING_WORLD" then
		-- WHAT: Note the level on entering the world. WHY: A known-good reading early, before anything at logout.
		NoteLevel(UnitLevel("player"))
		-- WHAT: Capture profession ranks, gold and guild a few seconds after entering the world (data may not be
		--       ready instantly).
		-- WHAT: Heirlooms on their own timer. WHY: An error in another reading must not leave the logout save without them.
		C_Timer.After(5, RefreshHeirlooms)
		C_Timer.After(5, function()
			RefreshProfessionRankCache()
			RefreshSessionStats()
			RefreshTalents()
		end)

	elseif event == "SKILL_LINES_CHANGED" then
		-- WHAT: A skill went up / was learned: refresh the cached ranks.
		RefreshProfessionRankCache()

	elseif event == "PLAYER_MONEY" then
		-- WHAT: Money changed (loot, vendor, mail...): record the new amount, including a real 0.
		sessionStats.moneyEventSeen = true
		RefreshSessionStats()

	elseif event == "PLAYER_GUILD_UPDATE" or event == "PLAYER_EQUIPMENT_CHANGED" then
		-- WHAT: Guild or gear changed: refresh guild / item level (and gold) in the session values.
		RefreshSessionStats()

	elseif event == "PLAYER_XP_UPDATE" or event == "UPDATE_EXHAUSTION" or event == "PLAYER_UPDATE_RESTING" or event == "PLAYER_LEVEL_UP" then
		-- WHAT: PLAYER_LEVEL_UP's first argument is the new level. WHY: UnitLevel may not have caught up yet when it fires.
		if event == "PLAYER_LEVEL_UP" then NoteLevel(arg1) end
		RefreshXP()

	elseif event == "CHARACTER_POINTS_CHANGED" or event == "PLAYER_TALENT_UPDATE" or event == "ACTIVE_TALENT_GROUP_CHANGED"
		or event == "TRAIT_CONFIG_UPDATED" or event == "ACTIVE_COMBAT_CONFIG_CHANGED" then
		-- WHAT: Coalesce bursts: at most one talent read per second, however many events arrive.
		-- WHY:  The trait system can raise several events per change; each read walks all ~52 talent nodes. The logout
		--       save reads talents again anyway, so a short delay loses nothing.
		if not talentRefreshPending then
			talentRefreshPending = true
			C_Timer.After(1, function() talentRefreshPending = false; RefreshTalents() end)
		end

	elseif event == "HEIRLOOMS_UPDATED" then
		-- WHAT: At most one reading per second. WHY: The event can come in bursts, and each reading asks for every heirloom.
		if not heirloomRefreshPending then
			heirloomRefreshPending = true
			C_Timer.After(1, function() heirloomRefreshPending = false; RefreshHeirlooms() end)
		end

	elseif event == "PLAYER_LOGOUT" then
		ScanOnLogout()

	elseif event == "PLAYER_REGEN_ENABLED" then
		-- WHAT: Run a manual /gah scan that was deferred because we were in combat.
		-- WHY:  RunScan refuses to start in combat; this completes the request afterwards.
		if pendingScan then
			local pending = pendingScan
			pendingScan = nil
			RunScan(pending)
		end
	end
end
frame:SetScript("OnEvent", TimedOnEvent)

-- ---------------------------------------------------------------------------------------------
-- Slash commands
-- ---------------------------------------------------------------------------------------------

-- WHAT: `/gah timings`: what this addon cost the last load and logout, in chat.
-- WHY:  Players reported slow game loading (2026-12-19). The loading screen loads every addon; this addon requires
--       AllTheThings, which is far bigger, so a player can't tell which one is slow. These numbers are this addon's own
--       share: its code, the game reading its saved file, its startup handlers, and its logout save.
local function ShowTimings()
	local p = ns.perf or {}
	local function ms(v) return v and (v >= 1000 and string.format("%.1f s", v / 1000) or string.format("%d ms", math.floor(v + 0.5))) or "not measured" end
	local files = p.filesDone and p.fileStart and (p.filesDone - p.fileStart)
	local read = p.loadedAt and p.filesDone and (p.loadedAt - p.filesDone)
	local mem
	if UpdateAddOnMemoryUsage and GetAddOnMemoryUsage then
		pcall(UpdateAddOnMemoryUsage)
		local ok, kb = pcall(GetAddOnMemoryUsage, ADDON_NAME)
		if ok and type(kb) == "number" then mem = string.format("%.1f MB", kb / 1024) end
	end
	-- WHAT: Every part of the loading screen measured above and below, with the item database's unpacking (SaveGuard.lua).
	-- WHY:  Unpacking runs in SaveGuard's own handler, so the startup numbers don't hold it: 1.2 s on a full Retail save.
	local total = (files or 0) + (read or 0) + (p.addonLoadedMs or 0) + (p.loginMs or 0) + (p.worldMs or 0)
		+ (p.unpackMs or 0)
	Print("Load timings for this session (Global Alt Helper's share of the loading screen):")
	Print("  Addon code: " .. ms(files) .. ". Reading its saved file: " .. ms(read) .. (mem and (" (" .. mem .. " in memory)") or "") .. ".")
	Print("  Startup: " .. ms(p.addonLoadedMs) .. " loaded, " .. ms(p.loginMs) .. " login, " .. ms(p.worldMs) .. " entering the world" ..
		(p.unpackMs and (", " .. ms(p.unpackMs) .. " unpacking the item database") or "") .. ".")
	Print("  Total: " .. ms(total) .. ".")
	-- WHAT: The visited-zones read (Visited.lua); no line before it has finished.
	-- WHY:  Issue #31. It runs a few seconds after the loading screen, so it isn't part of the total above.
	if p.visitedMs then
		Print("  Visited zones, read after the loading screen: " .. ms(p.visitedMs) .. " for " .. (p.visitedMaps or 0) .. " maps.")
	end
	local saved = InitDB().perf
	if saved and saved.logoutMs then
		Print("  Last logout save: " .. ms(saved.logoutMs) .. " (+ " .. ms(saved.itemRefreshMs) .. " item refresh)" ..
			(saved.at and (", " .. date("%Y-%m-%d %H:%M", saved.at)) or "") .. ". Logouts, character switches and /reload wait for it.")
		-- WHAT: The size check of that save (SaveGuard.lua): how full the file is, and the time packing took there.
		--       WHY: Issue #22: Lua loads at most 262,144 different values.
		local g = saved.guard
		if g then
			local how = g.how == "packed" and ", item database packed" or g.how == "trimmed" and ", some data left out"
				or g.how == "failed" and ", check failed" or ""
			Print("  Saved file size check: " .. ms(g.ms) .. ", about " .. (g.values or "?") .. " of 262144 values" .. how .. ".")
		end
		-- WHAT: The missing lists' part of that save: the stale-number reset, the list collection, and the
		--       outside-any-row list's size (entries and KB of list text; names are stored once and not counted).
		-- WHY:  Issue #3: the numbers the player needs to decide whether to trim the outside list.
		local mp = saved.missing
		if mp then
			-- WHAT: The outside list's own share of the collection, when this save measured it (0.5.3 and later).
			local outside = mp.outsideMs and (" (" .. ms(mp.outsideMs) .. " of it for the outside list)") or ""
			Print("  Missing lists in it: " .. ms(mp.resetMs) .. " reset, " .. ms(mp.collectMs) .. " collecting" .. outside ..
				". Outside any row: " .. (mp.outsideCount or 0) .. " things, " .. string.format("%.1f KB", (mp.outsideChars or 0) / 1024) .. " per character.")
			-- WHAT: ATT's own update pass at that logout (the percentages come from it), when measured.
			-- WHY:  Usually the biggest part of the logout; it is ATT's work, which this addon asks for once.
			if mp.updateMs then Print("  ATT's update pass: " .. ms(mp.updateMs) .. ".") end
			-- WHAT: Heirlooms the game denied at that logout and the addon put back; no line when there were none.
			-- WHY:  Issue #25: expected after quitting, not after /reload, so this shows where the numbers came from.
			if (mp.heirloomsKept or 0) > 0 then
				Print("  Heirlooms the game no longer reported at that logout: " .. mp.heirloomsKept .. ", counted as collected.")
			end
			-- WHAT: The counts per kind of thing (TypeCounts): their time, and a failure or things without a kind if any.
			-- WHY:  PRD-003 story 46: the player sees what the type filter's data costs at logout.
			if mp.typesMs then
				Print("  Counting per thing type: " .. ms(mp.typesMs) .. (mp.typesFailed and (", failed: " .. mp.typesFailed)
					or (mp.typesOdd or 0) > 0 and (", " .. mp.typesOdd .. " things without a type") or "") .. ".")
			end
		end
		-- WHAT: The item refresh's shared-look answers from the game, and the items the item database marked instead.
		-- WHY:  Issue #8: compares the game's logout answers with /gah lookcheck's during play.
		local sl = saved.sharedLooks
		if sl then
			Print(string.format("  Shared-look lists at that logout: %d of %d empty, %d with another collected source; " ..
				"%d items marked known through another item from the item database.", sl.empty or 0, sl.asked or 0, sl.hits or 0, sl.shared or 0))
		end
	end
	Print("  Everything else on the loading screen is the game and other addons (AllTheThings is the biggest). To compare, " ..
		"turn off only Global Alt Helper on the AddOns screen and log in again.")
end

-- WHAT: Register /gah and the long form /globalalthelper (not /attexport).
-- WHY:  ATT itself registers /attexport for its Export window (src/UI/Windows/Export.lua), which shadowed ours.
SLASH_GLOBALALTHELPER1 = "/gah"
SLASH_GLOBALALTHELPER2 = "/globalalthelper"
SlashCmdList.GLOBALALTHELPER = function(msg)
	local db = InitDB()
	-- WHAT: Split "command argument" and normalise case.
	-- WHY:  A simple two-token grammar is all the commands need.
	local cmd, arg = (msg or ""):match("^%s*(%S*)%s*(.-)%s*$")
	cmd = (cmd or ""):lower()

	if cmd == "" or cmd == "scan" then
		-- WHAT: Recalculate now and print the numbers in chat (not written to disk until logout/reload).
		RunScan("manual")

	elseif cmd == "save" then
		SaveNow()

	elseif cmd == "options" or cmd == "config" then
		-- WHAT: Open the options window (also reachable when the minimap button is hidden).
		ToggleOptions()

	elseif cmd == "auto" then
		-- WHAT: Toggle or set the recalculation on logout.
		-- WHY:  Lets the user skip the short logout freeze; the button/`save` then still refreshes cheap stats only.
		if arg == "on" then db.config.autoScan = true
		elseif arg == "off" then db.config.autoScan = false
		else db.config.autoScan = not db.config.autoScan end
		Print("Recalculate on logout: " .. (db.config.autoScan and "ON" or "OFF"))

	elseif cmd == "minimap" then
		-- WHAT: Show/hide the minimap button.
		db.config.minimapHidden = not db.config.minimapHidden
		if minimapButton then minimapButton:SetShown(not db.config.minimapHidden) end
		Print("Minimap button: " .. (db.config.minimapHidden and "hidden" or "shown"))

	elseif cmd == "ignore" or cmd == "unignore" then
		-- WHAT: Exclude (or re-include) a character: the current one, or one named as "Name-Realm" or by its display
		--       name (e.g. "My Bank Alt"), matched case-insensitively against the export.
		-- WHY:  Bank alts etc. shouldn't appear on the dashboard or be scanned at logout. The data is kept (the dashboard
		--       hides ignored characters), so unignore restores the column straight away.
		local key, display = GetCharacterKey(), (GetUnitName and GetUnitName("player")) or UnitName("player")
		if arg ~= "" then
			key, display = nil, arg
			local wanted = arg:lower()
			for k, entry in pairs(db.characters) do
				if k:lower() == wanted or (entry.name and entry.name:lower() == wanted) then key, display = k, entry.name or k end
			end
			for k, name in pairs(db.ignored) do
				if k:lower() == wanted or (type(name) == "string" and name:lower() == wanted) then key, display = k, name end
			end
			if not key then
				Print("No exported character named '" .. arg .. "'. Log into it and type /gah " .. cmd .. " instead.")
				return
			end
		end
		if cmd == "ignore" then
			db.ignored[key] = display or key
			Print("Ignoring " .. (display or key) .. ": not scanned, hidden from the dashboard after the next save (its gold still counts in the total).")
		else
			db.ignored[key] = nil
			Print("No longer ignoring " .. (display or key) .. ". It will be scanned at its next logout.")
		end

	elseif cmd == "ignored" then
		-- WHAT: List ignored characters.
		local any = false
		for k, name in pairs(db.ignored) do Print("Ignored: " .. tostring(name) .. " (" .. k .. ")"); any = true end
		if not any then Print("No characters are ignored.") end

	elseif cmd == "forget" then
		-- WHAT: Remove a character's saved data ("forget Name-Realm", default current character).
		-- WHY:  Deleted/renamed alts would otherwise linger as dashboard columns forever.
		local key = (arg ~= "" and arg) or GetCharacterKey()
		if not ns.ForgetCharacter(key, false) then Print("No data for " .. key .. ".") end

	elseif cmd == "crafters" then
		-- WHAT: List every saved crafter, profession, skill and recipe count (Crafting.lua).
		-- WHY:  Lets the user check in-game what the tooltip line knows, without opening the dashboard.
		if ns.PrintCrafters then ns.PrintCrafters() end

	elseif cmd == "scanitems" then
		-- WHAT: Build or refresh the item database for the dashboard's Sets page (ItemScan.lua).
		if ns.ScanItemsCommand then ns.ScanItemsCommand(arg) end
	elseif cmd == "lookcheck" then
		-- WHAT: The game's transmog answers for one item and the saved items sharing its look (ItemScan.lua).
		-- WHY:  Issue #8: checks in game why an item isn't marked "known through another item".
		if ns.LookCheck then ns.LookCheck(arg) end
	elseif cmd == "mail" then
		-- WHAT: Show / hide this character's mail checklist (MailTasks.lua).
		if ns.ToggleMailTasks then ns.ToggleMailTasks() end
	elseif cmd == "import" then
		-- WHAT: The box to paste the dashboard's mail plan into (MailTasks.lua).
		if ns.ShowMailImport then ns.ShowMailImport() end
	elseif cmd == "news" then
		-- WHAT: Reopen the "what's new" window for this version (WhatsNew).
		ShowWhatsNew(nil, true)
	elseif cmd == "alts" then
		-- WHAT: Explain the alt-upgrade tooltip lines (Upgrades.lua): saved lists, filters, test links, last check;
		--       or, with an item link / id, which alts it would upgrade.
		if ns.DiagnoseAlts then ns.DiagnoseAlts(arg ~= "" and arg or nil) end
	elseif cmd == "dashboard" then
		-- WHAT: A window with the dashboard's download link, ready to copy.
		ShowDashboardLink()
	elseif cmd == "map" then
		-- WHAT: Turn the alt dots on the world map on or off (AltMap.lua; same as the map's "Alts" checkbox).
		if ns.ToggleAltMap then ns.ToggleAltMap() end
	elseif cmd == "timings" then
		-- WHAT: This addon's share of the loading screen and the last logout save (ShowTimings).
		ShowTimings()

	else
		Print("Commands: /gah [scan] | options | save | auto [on|off] | minimap | ignore [name] | unignore [name] | ignored | forget [Name-Realm] | crafters | scanitems [stop|status|full] | lookcheck <itemID> | mail | import | news | alts [item] | map | dashboard | timings")
	end
end
