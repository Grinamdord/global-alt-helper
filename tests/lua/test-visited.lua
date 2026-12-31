-- Tests for Visited.lua: which zones count as visited, and what is saved at logout, also through whole logouts.
-- Usage: node tests/lua/run.js test-visited.lua addon/GlobalAltHelper/Visited.lua
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local function text(list) return list and table.concat(list, ",") or "nil" end

-- WHAT: Stand-ins for the game: 947 Azeroth > 1415 Eastern Kingdoms > 1429 Elwynn > 425 Northshire > 7 a cave; 1426 Dun
--       Morogh, 1455 Ironforge, 1436 Westfall; 2521 Zephras Isle, a continent without zones; 291 a dungeon. No map 946.
local maps = { [947] = { 1, 0 }, [1415] = { 2, 947 }, [2521] = { 2, 947 }, [1429] = { 3, 1415 }, [1426] = { 3, 1415 }, [1455] = { 3, 1415 },
	[1436] = { 3, 1415 }, [425] = { 5, 1429 }, [7] = { 5, 425 }, [291] = { 4, 1436 } }
-- WHAT: `parts` = maps with explored parts; `mode` = how the game answers: normally, with nothing, or with an error.
local parts, mode, here, calls, broken = {}, "ok", 1429, 0, nil
local function info(id) return maps[id] and { mapID = id, mapType = maps[id][1], parentMapID = maps[id][2] } end
local function gameMap()
	return {
		GetMapInfo = info,
		GetMapChildrenInfo = function(top)
			if top ~= 947 then error("no such map") end
			local out = {}
			for id in pairs(maps) do if id ~= 947 then out[#out + 1] = info(id) end end
			return out
		end,
		GetBestMapForUnit = function() return here end,
	}
end
local function exploration()
	return { GetExploredMapTextures = function(id)
		calls = calls + 1
		if mode == "error" or id == broken then error("not now") end
		if mode == "empty" then return nil end
		-- WHAT: `true` = one ordinary piece; else the pieces themselves as { width, height, x, y }.
		if parts[id] == true then return { { textureWidth = 256, textureHeight = 256, offsetX = 1, offsetY = 2 } } end
		local out = {}
		for i, p in ipairs(parts[id] or {}) do out[i] = { textureWidth = p[1], textureHeight = p[2], offsetX = p[3], offsetY = p[4] } end
		return out
	end }
end
C_Map, C_MapExplorationInfo = gameMap(), exploration()

AllTheThings = { IsForever = true }

local timers, handler, events = {}, nil, {}
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
local function runTimers() while #timers > 0 do table.remove(timers, 1)() end end
function CreateFrame()
	return { RegisterEvent = function(_, e) events[e] = true end, SetScript = function(_, _, fn) handler = fn end }
end
local clock = 0
local ns
-- WHAT: A fresh login. WHY: What a session found lives in the file's own variables.
local function login()
	timers, clock = {}, 0
	ns = { perf = {}, Clock = function() clock = clock + 1; return clock end }
	assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)
	handler(nil, "PLAYER_ENTERING_WORLD")
end

login()
check("file marks itself loaded", ns.loadedFiles["Visited.lua"] == true)
check("listens for discoveries", events.MAP_EXPLORATION_UPDATED and events.ZONE_CHANGED_NEW_AREA)
check("nothing read during the loading screen", calls == 0 and #timers == 1)
check("logout before the read: nothing saved, not even the current zone", ns.VisitedZones(nil, 1429) == nil)
check("logout before the read: an earlier list still gets the current zone", text(ns.VisitedZones({ 1426 }, 1429)) == "1426,1429")

parts = { [1429] = true, [1426] = true, [2521] = true, [291] = true }
runTimers()
check("explored zones and the current one, sorted; no dungeon", text(ns.VisitedZones(nil, 1455)) == "1426,1429,1455,2521", text(ns.VisitedZones(nil, 1455)))
check("no current zone known", text(ns.VisitedZones(nil, nil)) == "1426,1429,2521")
check("earlier zones are kept", text(ns.VisitedZones({ 1436 }, nil)) == "1426,1429,1436,2521")
check("read timed", (ns.perf.visitedMs or 0) > 0 and ns.perf.visitedMaps == 8, ns.perf.visitedMaps)

-- WHAT: A discovery during play: one call, for the map the player is on.
parts[1436], here, calls = true, 1436, 0
handler(nil, "MAP_EXPLORATION_UPDATED")
check("a discovery is added with one read", calls == 1 and text(ns.VisitedZones(nil, nil)) == "1426,1429,1436,2521")
handler(nil, "PLAYER_ENTERING_WORLD")
check("a dungeon door doesn't start the whole read again", #timers == 0)

parts = { [7] = true }
login(); runTimers()
check("a cave in a starting valley counts for its zone", text(ns.VisitedZones(nil, nil)) == "1429", text(ns.VisitedZones(nil, nil)))

-- WHAT: Empty and failed reads. WHY: They must never replace a list saved earlier, nor start one of a single zone.
for _, m in ipairs({ "empty", "error" }) do
	mode = m
	login(); runTimers()
	check(m .. " read: an earlier list stays", text(ns.VisitedZones({ 1426, 1429 }, nil)) == "1426,1429")
	check(m .. " read: no list is started", ns.VisitedZones(nil, 1429) == nil)
	check(m .. " read: an event raises no error", pcall(handler, nil, "MAP_EXPLORATION_UPDATED"))
end
mode, parts, broken = "ok", { [1429] = true, [1426] = true }, 1426
login(); runTimers()
check("one map failing loses only that map", text(ns.VisitedZones(nil, nil)) == "1429")
broken = nil

-- WHAT: More maps than fit in one frame. WHY: The read must go on over several frames and still be complete.
for i = 1, 35 do maps[5000 + i] = { 3, 1415 }; parts[5000 + i] = true end
login()
timers[1]()
check("half a read: no list yet", #timers == 2 and ns.VisitedZones(nil, nil) == nil, #timers)
table.remove(timers, 1)
runTimers()
check("whole read over several frames", #ns.VisitedZones(nil, nil) == 37)
for i = 1, 35 do maps[5000 + i] = nil end

-- WHAT: The game's real answers (2026-12-31): three pieces are shown as explored for everyone, visited or not.
-- WHY:  Incident-044: they put Elwynn Forest, Alterac Mountains and Moonglade on the list of a character that had only been
--       to Zephras Isle, and of a Horde character.
maps[1416], maps[1450], maps[1420] = { 3, 1415 }, { 3, 1414 }, { 3, 1415 }
local function everyone(more)
	parts = { [1450] = { { 576, 512, 244, 89 } }, [1416] = { { 426, 461, 0, 207 } }, [1429] = { { 512, 512, 0, 0 } } }
	for id, p in pairs(more) do parts[id] = p end
	login(); runTimers()
	return text(ns.VisitedZones(nil, nil))
end
check("real: Skyborne-Rowgue, Zephras Isle only", everyone({ [2521] = { { 0, 0, 0, 0 }, { 0, 0, 0, 0 } } }) == "2521")
check("real: Unded-Palydin, Tirisfal Glades only", everyone({ [1420] = { { 256, 256, 335, 139 }, { 256, 256, 630, 326 }, { 256, 288, 584, 139 } } }) == "1420")
check("real: nothing but those pieces starts no list", everyone({}) == "nil")
check("another piece beside the always-shown one counts", everyone({ [1429] = { { 512, 512, 0, 0 }, { 256, 256, 422, 332 } } }) == "1429")
check("logged out in Moonglade: still saved", text(ns.VisitedZones({ 1429 }, 1450)) == "1429,1450")

-- WHAT: Retail: nothing is read or saved. WHY: No Camping page there, and its always-shown pieces aren't known.
AllTheThings.IsForever, calls = false, 0
check("not Forever: no reads, no list", everyone({ [2521] = true }) == "nil" and calls == 0 and ns.perf.visitedMs == nil)
AllTheThings.IsForever = true

C_MapExplorationInfo = nil
login()
check("client without the call: no error, earlier list kept", pcall(runTimers) and text(ns.VisitedZones({ 1429 }, nil)) == "1429")

-- WHAT: Whole logouts through GlobalAltHelper.lua's own event handler, on a small ATT stub.
-- WHY:  The record is replaced at each logout, so carrying the list over is that file's job.
do
	local stub
	stub = setmetatable({}, { __index = function() return stub end, __call = function() return stub end })
	local handlers = {}
	local function widget()
		return setmetatable({}, { __index = function(_, k)
			return function(self, a, b)
				if k == "SetScript" and a == "OnEvent" then handlers[#handlers + 1] = { f = self, fn = b } end
				if k == "CreateFontString" or k == "CreateTexture" then return widget() end
			end
		end })
	end
	CreateFrame = widget
	UISpecialFrames, SlashCmdList, StaticPopupDialogs = {}, {}, {}
	date, time = os.date, os.time
	debugprofilestop = function() clock = clock + 5; return clock end
	C_Timer.NewTicker = function() return stub end
	local printed = {}
	DEFAULT_CHAT_FRAME = { AddMessage = function(_, msg) printed[#printed + 1] = msg end }
	GlobalAltHelper = nil
	setmetatable(_G, { __index = function(_, k) if k == "GlobalAltHelper" then return nil end return stub end })
	local main = {}
	assert(loadfile(ADDON_DIR .. "GlobalAltHelper.lua"))("GlobalAltHelper", main)
	assert(loadfile(ADDON_DIR .. "MissingList.lua"))("GlobalAltHelper", main)
	local function fire(event, arg) for _, h in ipairs(handlers) do pcall(h.fn, h.f, event, arg) end end
	fire("ADDON_LOADED", "GlobalAltHelper")
	local zone = { key = "mapID", mapID = 1429, name = "Elwynn Forest", total = 1, progress = 0, g = { { key = "questID", questID = 9, name = "Q", collectible = true, total = 1, progress = 0 } } }
	local root = { total = 1, progress = 0, g = { { RootCategory = "Zones", total = 1, progress = 0, g = { zone } } } }
	local scanFails = false
	AllTheThings = { TopLevelUpdateGroup = function() if scanFails then error("scan") end end, GetDatabaseRoot = function() return root end, Settings = {}, CurrentMapID = 1429 }
	UnitFullName = function() return "Tester", "Realm" end
	UnitName = UnitFullName
	C_ClassColor, RAID_CLASS_COLORS, C_Heirloom, C_Map = false, {}, false, gameMap()
	UnitXP, UnitXPMax, GetXPExhaustion, GetMaxPlayerLevel = function() return 0 end, function() return 100 end, function() return 0 end, function() return 60 end
	GetInventoryItemLink, GetInventoryItemID, IsResting = function() end, function() end, function() return false end
	GetAverageItemLevel = function() return 0, 0 end
	GetUnitName, UnitClass, UnitRace = nil, function() return "Mage", "MAGE", 8 end, function() return "Gnome", "Gnome", 7 end
	UnitLevel, UnitSex, GetMoney = function() return 10 end, function() return 2 end, function() return 1 end
	GlobalAltHelper.characters, GlobalAltHelper.history, GlobalAltHelper.ignored = {}, {}, {}
	local db = GlobalAltHelper
	-- WHAT: Stands in for Visited.lua's answer and notes the current zone it was given.
	local found, gotHere
	local function answer(earlier, current)
		gotHere = current
		if found == "error" then error("boom") end
		return found or earlier
	end
	local function logout() fire("PLAYER_LOGOUT"); return db.characters["Tester-Realm"] end
	local rec = logout()
	check("logout without Visited.lua: saved, no list", rec ~= nil and rec.visited == nil and rec.currentZone == 1429)
	main.VisitedZones, found = answer, { 1426, 1429 }
	rec = logout()
	check("logout: list saved, current zone passed on", rec and text(rec.visited) == "1426,1429" and gotHere == 1429)
	found = nil
	local before = rec
	rec = logout()
	check("logout: nothing read keeps the list in the new record", rec ~= before and text(rec.visited) == "1426,1429")
	found = "error"
	check("logout: a failure keeps the list and the save", text(logout().visited) == "1426,1429")
	main.VisitedZones = nil
	check("logout: file not loaded keeps the list", text(logout().visited) == "1426,1429")
	main.VisitedZones = answer
	-- WHAT: The saves that keep the old record: Account Mode, a failed scan, an ignored character.
	found, gotHere, AllTheThings.MODE_ACCOUNT = { 1, 1429 }, nil, true
	rec = db.characters["Tester-Realm"]
	check("Account Mode: record kept, list refreshed", logout() == rec and text(rec.visited) == "1,1429" and gotHere == 1429)
	found, AllTheThings.MODE_ACCOUNT, scanFails = { 2, 1429 }, false, true
	check("failed scan: list refreshed", logout() == rec and text(rec.visited) == "2,1429")
	found, scanFails, db.ignored["Tester-Realm"] = { 3, 1429 }, false, "Tester"
	check("ignored character: list refreshed", logout() == rec and text(rec.visited) == "3,1429")
	main.perf.visitedMs, main.perf.visitedMaps = 12, 51
	printed = {}
	SlashCmdList.GLOBALALTHELPER("timings")
	check("timings line", table.concat(printed, "\n"):find("Visited zones, read after the loading screen: 12 ms for 51 maps.", 1, true) ~= nil)
end

print(passes .. " passed, " .. fails .. " failed")
if fails > 0 then os.exit(1) end
