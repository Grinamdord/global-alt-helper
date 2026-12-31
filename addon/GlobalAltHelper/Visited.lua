--[[
Visited.lua — which zones this character has been to, for the dashboard's Camping tab (issue #31).

WHAT: Collects, during play, every zone where the game's own map shows an explored part. GlobalAltHelper.lua asks for the
      list at logout (ns.VisitedZones) and saves it in the character's record as `visited` = { map numbers }.
WHY:  PRD-004: a rare is only suggested in a zone the character has been to. The game keeps the explored areas itself, so
      visits from before this file count too. They are read during play because several game calls answer wrongly while
      logging out (gold, equipped items, heirlooms), and nothing says this one is an exception.
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: The "restart the game" check in GlobalAltHelper.lua (WhatsNew).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["Visited.lua"] = true

-- WHAT: Map pieces Forever shows as explored for every character: { [map] = "width:height:x:y" }. They stand for Dalaran,
--       Stormwind City and all of Moonglade (area numbers in Leatrix Maps' discovery data).
-- WHY:  Issue #31, seen in game on 2026-12-31: a level 14 druid, a level 14 Horde paladin and a level 1 rogue who had never
--       been there all had exactly these three. They prove no visit, so they don't count. Moonglade has no other piece, so it
--       is only saved when a character logs out there; Stormwind alone doesn't make Elwynn Forest visited.
local ALWAYS_SHOWN = { [1416] = "426:461:0:207", [1429] = "512:512:0:0", [1450] = "576:512:244:89" }

-- WHAT: The game's map types (Enum.UIMapType): continent, zone and micro (a cave or a starting valley).
-- WHY:  Zephras Isle may be a continent with no zones under it, so continents are read as well; an ordinary continent has no
--       explored parts of its own. Dungeon maps (4) are left out: nobody camps there.
local CONTINENT, ZONE, MICRO = 2, 3, 5
-- WHAT: The top maps: the whole game and Azeroth. WHY: Which one exists differs per client; Forever answers for 947.
local TOP_MAPS = { 946, 947 }
-- WHAT: Seconds after entering the world before the first read, and how many maps are read per frame.
-- WHY:  The loading screen is over by then, and reading every map in one frame could cause a stutter.
local START_DELAY, MAPS_PER_FRAME = 8, 10

-- WHAT: Zones with an explored part found this session: { [map number] = true }.
local explored = {}
-- WHAT: Whether the read of every map finished. WHY: Half a list must not pass for a whole one (see VisitedZones).
local complete = false

-- WHAT: The zone a map belongs to: a micro map's nearest zone or continent above it, else the map itself; nil for others.
-- WHY:  The dashboard knows zones by number; it has no row for most caves. The limit guards against a parent loop.
local function ZoneOf(mapID)
	for _ = 1, 10 do
		local info = mapID and mapID ~= 0 and C_Map.GetMapInfo(mapID)
		if not info then return nil end
		if info.mapType == ZONE or info.mapType == CONTINENT then return mapID end
		if info.mapType ~= MICRO then return nil end
		mapID = info.parentMapID
	end
end

-- WHAT: Whether the game shows a part of this map that only a visit can have uncovered.
local function HasVisitedPart(mapID)
	local parts = C_MapExplorationInfo.GetExploredMapTextures(mapID)
	for _, p in ipairs(type(parts) == "table" and parts or {}) do
		local piece = string.format("%d:%d:%d:%d", p.textureWidth or 0, p.textureHeight or 0, p.offsetX or 0, p.offsetY or 0)
		if piece ~= ALWAYS_SHOWN[mapID] then return true end
	end
	return false
end

-- WHAT: Notes a map's zone when the character has explored any part of that map.
local function ReadMap(mapID)
	local zone = HasVisitedPart(mapID) and ZoneOf(mapID)
	if zone then explored[zone] = true end
end

-- WHAT: Every continent, zone and micro map of this client, each once.
local function AllMaps()
	local out, seen = {}, {}
	for _, top in ipairs(TOP_MAPS) do
		-- WHAT: pcall. WHY: A client may raise an error for a top map it doesn't have.
		local ok, children = pcall(C_Map.GetMapChildrenInfo, top, nil, true)
		for _, info in ipairs(ok and type(children) == "table" and children or {}) do
			local t = info.mapType
			if (t == CONTINENT or t == ZONE or t == MICRO) and not seen[info.mapID] then
				seen[info.mapID] = true
				out[#out + 1] = info.mapID
			end
		end
	end
	return out
end

-- WHAT: Whether this is Forever (ATT's own flag) with the calls used here.
-- WHY:  The Camping page is for Forever only (PRD-004), and which pieces are always shown is only known there.
local function Supported()
	return AllTheThings and AllTheThings.IsForever and C_Map and C_Map.GetMapInfo and C_Map.GetMapChildrenInfo and C_MapExplorationInfo
		and C_MapExplorationInfo.GetExploredMapTextures and true or false
end

-- WHAT: Reads every map, a few per frame; the time it took goes to ns.perf.visitedMs for `/gah timings`.
local function ReadAll()
	if not Supported() then return end
	local t0 = ns.Clock()
	local maps, at = AllMaps(), 1
	local spent = ns.Clock() - t0
	local function step()
		local from = ns.Clock()
		for i = at, math.min(at + MAPS_PER_FRAME - 1, #maps) do
			-- WHAT: pcall per map. WHY: One map the game can't answer for must not lose the others.
			pcall(ReadMap, maps[i])
		end
		at = at + MAPS_PER_FRAME
		spent = spent + (ns.Clock() - from)
		if at <= #maps then return C_Timer.After(0, step) end
		complete = true
		if ns.perf then ns.perf.visitedMs, ns.perf.visitedMaps = spent, #maps end
	end
	step()
end

-- WHAT: Reads only the map the player is on. WHY: A new discovery is always there, and it costs a single call.
local function ReadHere()
	local mapID = Supported() and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
	if mapID then ReadMap(mapID) end
end

-- WHAT: The list to save: the zones saved before, those found this session and the zone the character is in now, as sorted
--       map numbers. Returns the earlier list (or nil) when there is nothing to go on.
-- WHY:  A visit can't be undone, so zones are only ever added, and an empty or failed read can't erase any. Without an earlier
--       list, one is only started after a whole read that found something: the dashboard trusts a saved list over its own
--       guess, so a list of just the current zone would hide zones it had worked out.
function ns.VisitedZones(earlier, current)
	local had = type(earlier) == "table" and #earlier > 0
	if not had and not (complete and next(explored)) then return earlier end
	local set, out = {}, {}
	for _, id in ipairs(had and earlier or {}) do set[id] = true end
	for id in pairs(explored) do set[id] = true end
	if current then set[current] = true end
	for id in pairs(set) do out[#out + 1] = id end
	table.sort(out)
	return out
end

local frame = CreateFrame("Frame")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("ZONE_CHANGED_NEW_AREA")
-- WHAT: pcall. WHY: Registering an event a client doesn't know raises an error.
pcall(frame.RegisterEvent, frame, "MAP_EXPLORATION_UPDATED")
-- WHAT: Whether the whole read was started. WHY: Entering the world also happens at every dungeon door; once is enough.
local started = false
frame:SetScript("OnEvent", function(_, event)
	if event == "PLAYER_ENTERING_WORLD" and not started then
		started = true
		C_Timer.After(START_DELAY, function() pcall(ReadAll) end)
	else
		pcall(ReadHere)
	end
end)
