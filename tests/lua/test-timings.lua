-- Tests for GlobalAltHelper.lua's load timings (ns.perf, db.perf) and `/gah timings`. Game globals are catch-all
-- stand-ins; the frames record their OnEvent scripts so events can be fired through the real handler.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local stub
stub = setmetatable({}, { __index = function() return stub end, __call = function() return stub end })
local handlers = {}
-- WHAT: Delayed calls, run by hand with runTimers(). WHY: The heirloom reading waits a few seconds after login.
local timers = {}
local function runTimers() local due = timers; timers = {}; for _, fn in ipairs(due) do pcall(fn) end end
local function frame()
	local o = {}
	return setmetatable(o, { __index = function(t, k)
		return function(self, a, b)
			if k == "SetScript" and a == "OnEvent" then handlers[#handlers + 1] = { f = self, fn = b } end
			if k == "CreateFontString" or k == "CreateTexture" then return frame() end
			return nil
		end
	end })
end
function CreateFrame() return frame() end
UISpecialFrames, SlashCmdList, StaticPopupDialogs = {}, {}, {}
date, time = os.date, os.time
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end, NewTicker = function() return stub end }
-- WHAT: A clock that moves 5 ms per reading, so every measured span is positive.
local now = 1000
function debugprofilestop() now = now + 5; return now end
GlobalAltHelper = nil
local printed = {}
DEFAULT_CHAT_FRAME = { AddMessage = function(_, msg) printed[#printed + 1] = msg end }
setmetatable(_G, { __index = function(_, k) if k == "GlobalAltHelper" then return nil end return stub end })
local ns = {}
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)
-- WHAT: The last file's end marker (AltMap.lua sets it in the game).
ns.perf.filesDone = ns.Clock()

local function fire(event, arg1)
	for _, h in ipairs(handlers) do pcall(h.fn, h.f, event, arg1) end
end
check("file start noted", type(ns.perf.fileStart) == "number")
fire("ADDON_LOADED", "GlobalAltHelper")
check("saved-file read measurable", ns.perf.loadedAt and ns.perf.loadedAt > ns.perf.filesDone)
check("ADDON_LOADED timed", (ns.perf.addonLoadedMs or 0) > 0, ns.perf.addonLoadedMs)
fire("ADDON_LOADED", "SomeOtherAddon")
fire("PLAYER_LOGIN")
check("login timed", (ns.perf.loginMs or 0) > 0)
fire("PLAYER_ENTERING_WORLD")
local first = ns.perf.worldMs
check("entering the world timed", (first or 0) > 0)
fire("PLAYER_ENTERING_WORLD")
check("only the first entering the world is kept", ns.perf.worldMs == first)
-- WHAT: The size check (SaveGuard.lua, issue #22) is told once the character save and its timings are done.
local guardPart, logoutMsAtGuard
ns.SaveGuardDone = function(part) guardPart = part; logoutMsAtGuard = GlobalAltHelper.perf.logoutMs end
fire("PLAYER_LOGOUT")
check("size check told after the save", guardPart == "main" and (logoutMsAtGuard or 0) > 0, guardPart)
check("logout timed and saved", GlobalAltHelper and GlobalAltHelper.perf and (GlobalAltHelper.perf.logoutMs or 0) > 0 and GlobalAltHelper.perf.at ~= nil)

printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
local all = table.concat(printed, "\n")
check("timings printed", all:find("Load timings") ~= nil and all:find("Reading its saved file: %d+ ms") ~= nil and all:find("Last logout save") ~= nil, all)
check("no shared-look line before ItemScan saved one", all:find("Shared%-look lists") == nil, all)

-- WHAT: Issue #8: the item refresh's shared-look counts (saved by ItemScan.lua at logout) show in /gah timings.
GlobalAltHelper.perf.sharedLooks = { asked = 40, empty = 40, hits = 0, shared = 167 }
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("shared-look counts printed", all:find("Shared%-look lists at that logout: 40 of 40 empty, 0 with another collected source; 167 items marked") ~= nil, all)

-- WHAT: The logout breakdown (2026-12-24): ATT's update pass and the outside-any-row walk show on their own.
-- WHY:  A Retail logout took 3.7 s and only 1.9 s of it was accounted for; these say where the rest goes.
GlobalAltHelper.perf.missing = { resetMs = 226, collectMs = 1670, outsideMs = 900, updateMs = 1500, outsideCount = 15314, outsideChars = 231383 }
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("ATT update pass printed", all:find("ATT's update pass: 1%.5 s") ~= nil, all)
check("outside walk printed", all:find("1%.7 s collecting %(900 ms of it for the outside list%)") ~= nil, all)
-- WHAT: An older save without the new fields still prints the old line, without the new parts.
GlobalAltHelper.perf.missing = { resetMs = 27, collectMs = 288, outsideCount = 2094, outsideChars = 28824 }
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("older save: no update-pass line", all:find("ATT's update pass") == nil and all:find("288 ms collecting%.") ~= nil, all)

-- WHAT: PRD-003 issue #16: the per-type walk's own line; absent on older saves, and it says when something went wrong.
check("older save: no per-type line", all:find("Counting per thing type") == nil, all)
local function typesLine(extra)
	GlobalAltHelper.perf.missing = { typesMs = 1200 }
	for k, v in pairs(extra) do GlobalAltHelper.perf.missing[k] = v end
	printed = {}
	SlashCmdList.GLOBALALTHELPER("timings")
	return table.concat(printed, "\n"):match("Counting per thing type: [^\n]*")
end
check("per-type time printed", typesLine({ typesOdd = 0 }) == "Counting per thing type: 1.2 s.", typesLine({ typesOdd = 0 }))
check("per-type leftovers printed", typesLine({ typesOdd = 3 }) == "Counting per thing type: 1.2 s, 3 things without a type.")
check("per-type failure printed", typesLine({ typesFailed = "boom" }) == "Counting per thing type: 1.2 s, failed: boom.")

check("no size-check line before SaveGuard saved one", all:find("size check") == nil, all)
-- WHAT: Issue #22: how full the saved file is, and that the item database was packed.
GlobalAltHelper.perf.guard = { ms = 1200, values = 154284, how = "packed" }
ns.perf.unpackMs = 800
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("size check printed", all:find("Saved file size check: 1.2 s, about 154284 of 262144 values, item database packed.", 1, true) ~= nil, all)
-- WHAT: The unpacking is on the Startup line and in the Total, which adds up to the parts shown.
-- WHY:  It is part of the loading screen; on Retail the Total said 441 ms while unpacking alone took 1.2 s.
check("unpacking on the startup line", all:find("entering the world, 800 ms unpacking the item database.", 1, true) ~= nil, all)
do
	local p = ns.perf
	local parts = (p.filesDone - p.fileStart) + (p.loadedAt - p.filesDone) + p.addonLoadedMs + p.loginMs + p.worldMs
	check("unpacking is in the total", all:find(string.format("Total: %d ms.", math.floor(parts + 800 + 0.5)), 1, true) ~= nil, all)
	-- WHAT: Nothing to unpack (Forever): no mention, and the total is the other parts only.
	p.unpackMs, printed = nil, {}
	SlashCmdList.GLOBALALTHELPER("timings")
	local plain = table.concat(printed, "\n")
	check("no unpacking, no mention", plain:find("npacking") == nil and
		plain:find(string.format("Total: %d ms.", math.floor(parts + 0.5)), 1, true) ~= nil, plain)
end

-- WHAT: A whole logout through the real event handler on a small ATT stub: the record gets the per-type counts, and an
--       instance ATT lists twice (first copy without anything to collect) gets its numbers and its list from one copy.
-- WHY:  Issue #16: on Retail, Zul'Gurub, Zul'Aman and Naxxramas had a total but an empty missing list.
do
	assert(loadfile(ADDON_DIR .. "MissingList.lua"))("GlobalAltHelper", ns)
	local function boss(id, got) return { key = "sourceID", sourceID = id, name = "Drop " .. id, collectible = true, collected = got } end
	local first = { key = "instanceID", instanceID = 76, name = "Zul'Gurub", g = { boss(1, false) }, filtered = true }
	local second = { key = "instanceID", instanceID = 76, name = "Zul'Gurub", g = { boss(2, false), boss(3, true) } }
	local zone = { key = "mapID", mapID = 5, name = "Zone", g = { { key = "questID", questID = 9, name = "Quest", collectible = true, collected = true } } }
	local root = { g = { { RootCategory = "Zones", g = { zone } }, { RootCategory = "Instances", g = { first, second } } } }
	-- WHAT: ATT's update rule in small; `filtered` groups are left alone, as ATT does.
	local function Update(group)
		local t, p = group.collectible and 1 or 0, group.collected and 1 or 0
		for _, c in ipairs(group.g or {}) do if not c.filtered then Update(c); t, p = t + c.total, p + c.progress end end
		group.total, group.progress = t, p
	end
	AllTheThings = { TopLevelUpdateGroup = Update, GetDatabaseRoot = function() return root end, Settings = {}, CurrentMapID = 5 }
	UnitFullName = function() return "Tester", "Realm" end
	UnitName = UnitFullName
	-- WHAT: No map levels, class colours, XP or gear. WHY: The catch-all stand-in answers with tables where numbers are needed.
	C_Map, C_ClassColor, RAID_CLASS_COLORS = {}, false, {}
	UnitXP, UnitXPMax, GetXPExhaustion, GetMaxPlayerLevel = function() return 0 end, function() return 100 end, function() return 0 end, function() return 60 end
	GetInventoryItemLink, GetInventoryItemID, IsResting = function() return nil end, function() return nil end, function() return false end
	GetAverageItemLevel = function() return 0, 0 end
	GetUnitName, UnitClass, UnitRace = nil, function() return "Mage", "MAGE", 8 end, function() return "Gnome", "Gnome", 7 end
	UnitLevel, UnitSex, GetMoney = function() return 10 end, function() return 2 end, function() return 1 end
	GlobalAltHelper.characters, GlobalAltHelper.history, GlobalAltHelper.ignored = {}, {}, {}
	fire("PLAYER_LOGOUT")
	local rec = GlobalAltHelper.characters["Tester-Realm"]
	check("logout: record written", rec ~= nil)
	if rec then
		check("logout: overall counts by type", rec.types and rec.types.all == "q=1/1,v=1/2", rec.types and rec.types.all)
		check("logout: rows by type", rec.types and rec.types.z == "5:q=1/1" and rec.types.i == "76:v=1/2", rec.types and rec.types.i)
		check("logout: twice-listed instance keeps its list", rec.instances[76].total == 2 and rec.missing.i[76] == "0,v:2", rec.missing and rec.missing.i[76])
		check("logout: walk timed", (GlobalAltHelper.perf.missing.typesMs or 0) > 0 and GlobalAltHelper.perf.missing.typesOdd == 0)
	end
	-- WHAT: A failing count loses only the counts. WHY: They are extra; the percentages and lists must still be saved.
	ns.TypeCounts = function() error("boom", 0) end
	GlobalAltHelper.characters = {}
	fire("PLAYER_LOGOUT")
	rec = GlobalAltHelper.characters["Tester-Realm"]
	check("logout: failed count keeps the save", rec and rec.types == nil and rec.missing.i[76] ~= nil and GlobalAltHelper.perf.missing.typesFailed == "boom")
end

-- WHAT: Issue #25: heirlooms through whole logouts. The entries answer like ATT's: `collected` asks the game each time.
-- WHY:  While quitting, the game denies every heirloom, and the save had 203 fewer collected things than a /reload save.
do
	local quitting, owned = false, { [101] = true, [102] = true }
	C_Heirloom = {
		GetHeirloomItemIDs = function() return { 101, 102, 103 } end,
		PlayerHasHeirloom = function(id) return not quitting and owned[id] or false end,
	}
	local function unlock(id)
		return setmetatable({ key = "heirloomUnlockID", heirloomUnlockID = id, name = "Unlocked Heirloom", collectible = true },
			{ __index = function(_, k) if k == "collected" then return C_Heirloom.PlayerHasHeirloom(id) end end })
	end
	-- WHAT: A fresh ATT database per session, as after every login. WHY: A field set at one logout must not help the next.
	--       The zone sells 101 (twice, like two vendors) and 103 (not owned); 102 is outside any row.
	local function session()
		local zone = { key = "mapID", mapID = 87, name = "Ironforge", g = {
			{ key = "itemID", itemID = 101, name = "Helm", g = { unlock(101) } }, { key = "itemID", itemID = 101, name = "Helm", g = { unlock(101) } },
			{ key = "itemID", itemID = 103, name = "Cloak", g = { unlock(103) } } } }
		local root = { g = { { RootCategory = "Zones", g = { zone } }, { key = "itemID", itemID = 102, name = "Ring", g = { unlock(102) } } } }
		AllTheThings.GetDatabaseRoot, AllTheThings.CurrentMapID = function() return root end, 87
	end
	local function logout(quit)
		session()
		quitting = quit
		fire("PLAYER_LOGOUT")
		quitting = false
		local r = GlobalAltHelper.characters["Tester-Realm"]
		return r.global.progress .. "/" .. r.global.total .. " zone " .. r.zones[87].progress .. " list " .. tostring(r.missing.z[87])
			.. " out " .. tostring(r.missing.o), GlobalAltHelper.perf.missing.heirloomsKept
	end
	local function headless(s) return (s:gsub("%d+,", "")) end
	-- WHAT: The heirloom event goes to the addon's main frame only (the first one made). WHY: As in the game, where a frame
	--       gets only the events it registered; the name-fill frame would start timers of its own here.
	local function heirloomEvent() handlers[1].fn(handlers[1].f, "HEIRLOOMS_UPDATED") end
	GlobalAltHelper.heirlooms, timers = nil, {}
	local text, kept = logout(true)
	check("quit with nothing known yet: nothing put back", text:find("^0/4") ~= nil and kept == 0, text)

	fire("PLAYER_ENTERING_WORLD")
	runTimers()
	local h = GlobalAltHelper.heirlooms
	check("owned heirlooms read after login", h[101] and h[102] and h[103] == nil)

	local reload, reloadKept = logout(false)
	local quit, quitKept = logout(true)
	check("reload: game's own answers", headless(reload) == "3/4 zone 2 list heirloomUnlockID:103 out nil" and reloadKept == 0, reload)
	check("quit: same numbers and lists as reload", quit == reload, quit)
	check("quit: put-back entries counted", quitKept == 3, quitKept)
	printed = {}
	SlashCmdList.GLOBALALTHELPER("timings")
	check("put-back count printed", table.concat(printed, "\n"):find("Heirlooms the game no longer reported at that logout: 3, counted as collected.", 1, true) ~= nil)
	logout(false)
	printed = {}
	SlashCmdList.GLOBALALTHELPER("timings")
	check("no line after a reload", table.concat(printed, "\n"):find("Heirlooms the game", 1, true) == nil)

	-- WHAT: A new heirloom: a burst of events gives one reading, and it survives the next quit.
	owned[103], timers = true, {}
	heirloomEvent(); heirloomEvent()
	check("event burst: one reading", #timers == 1, #timers)
	runTimers()
	text = logout(true)
	check("new heirloom kept on quit", text:find("^4/4") ~= nil, text)

	-- WHAT: The game answering no during play removes nothing. WHY: Its list may simply not have loaded yet.
	quitting = true; heirloomEvent(); runTimers(); quitting = false
	check("a no never removes one", GlobalAltHelper.heirlooms[101] and GlobalAltHelper.heirlooms[103])

	-- WHAT: The scan itself learns from a /reload. WHY: The game's list might leave out one ATT has.
	GlobalAltHelper.heirlooms = {}
	logout(false)
	text = logout(true)
	check("learned during a reload save", text:find("^4/4") ~= nil, text)

	-- WHAT: A client without heirlooms (no C_Heirloom): the login reading does nothing and raises no error.
	C_Heirloom, GlobalAltHelper.heirlooms, timers = false, {}, {}
	heirloomEvent()
	local okRead = #timers == 1 and pcall(timers[1])
	check("client without heirlooms", okRead and next(GlobalAltHelper.heirlooms) == nil)
end

-- WHAT: Issue #18: History saves through whole logouts: ATT's settings, counts per type, changed rows only, gone rows.
do
	assert(loadfile(ADDON_DIR .. "MissingList.lua"))("GlobalAltHelper", ns)
	local got = { [1] = true }
	local function thing(id, key) return { key = key, [key] = id, name = "T" .. id, collectible = true, collected = got[id] or false } end
	local zoneTwo = true
	local function session()
		local zones = { { key = "mapID", mapID = 5, name = "One", g = { thing(1, "questID"), thing(2, "sourceID") } } }
		if zoneTwo then zones[2] = { key = "mapID", mapID = 6, name = "Two", g = { thing(3, "questID") } } end
		local root = { g = { { RootCategory = "Zones", g = zones } } }
		AllTheThings.GetDatabaseRoot, AllTheThings.CurrentMapID = function() return root end, 5
	end
	-- WHAT: ATT's settings; every write is noted. WHY: The addon may only read them.
	local values, writes = {}, 0
	for _, n in ipairs({ "Classic", "TBC", "Wrath", "Cata", "MoP", "WoD", "Legion", "BfA", "SL", "DF", "TWW", "MID" }) do values["ExpansionFilter:" .. n] = true end
	AllTheThings.IsRetail = true
	AllTheThings.Settings = {
		Get = function(_, k) return values[k] or false end, Set = function() writes = writes + 1 end,
		GetModeString = function() return "Solo Mage Unique Mode" end,
	}
	local function logout()
		session()
		fire("PLAYER_LOGOUT")
		local h = GlobalAltHelper.history["Tester-Realm"]
		return h[#h], #h
	end
	local function count(t) local n = 0; for _ in pairs(t) do n = n + 1 end return n end
	GlobalAltHelper.characters, GlobalAltHelper.history = {}, {}

	local a = logout()
	check("history: mode and all expansions", a.m == "Solo Mage Unique Mode" and a.x == "all", tostring(a.m) .. " / " .. tostring(a.x))
	check("history: first save has every count", a.k and a.k.all == "q=1/2,v=0/1" and a.k.z == "5:q=1/1,v=0/1;6:q=0/1", a.k and a.k.z)
	local b = logout()
	check("history: unchanged save adds no counts or rows", b.k and count(b.k) == 0 and count(b.rows) == 0 and b.m == a.m and b.x == "all")
	got[3] = true
	local c = logout()
	check("history: only the changed row", c.k.all == "q=2/2,v=0/1" and c.k.z == "6:q=1/1" and c.rows.z[5] == nil and c.rows.z[6][1] == 1, c.k.z)

	-- WHAT: ATT's "current expansion only" button turns off all but one; zone 6 then vanishes from the record.
	for k in pairs(values) do values[k] = k == "ExpansionFilter:MID" end
	zoneTwo = false
	local d = logout()
	check("history: expansion filters named", d.x == "MID", d.x)
	check("history: gone row saved as nothing", d.k.z == "6:" and d.rows.z[6][1] == 0 and d.rows.z[6][2] == 0 and d.rows.z[5] == nil, d.k.z)
	values["ExpansionFilter:Classic"], values["ExpansionFilter:TLT"] = true, true
	check("history: several filters", logout().x == "Classic,MID,TLT")
	for k in pairs(values) do values[k] = false end
	check("history: every filter off", logout().x == "")
	AllTheThings.IsRetail = false
	check("history: ATT ignores the filters outside Retail", logout().x == "all")
	check("ATT's settings never written", writes == 0)

	-- WHAT: A failed count, then a good one: no counts, then all of them again.
	local real = ns.TypeCounts
	ns.TypeCounts = function() error("boom", 0) end
	check("history: failed count leaves none", logout().k == nil)
	ns.TypeCounts = real
	check("history: every count after a failed one", logout().k.z == "5:q=1/1,v=0/1")
	-- WHAT: A record with counts from before History saved any (issue #16's version).
	local h = GlobalAltHelper.history["Tester-Realm"]
	h[#h].k = nil
	check("history: every count when the save before has none", logout().k.z == "5:q=1/1,v=0/1")
	-- WHAT: Settings that raise errors lose only the labels.
	AllTheThings.Settings.Get, AllTheThings.Settings.GetModeString = function() error("x") end, function() error("x") end
	AllTheThings.IsRetail = true
	local _, before = logout()
	local e, after = logout()
	check("history: unreadable settings still save", after == before + 1 and e.m == nil and e.x == nil and e.k ~= nil)
end

-- WHAT: Issue #19: a logout in ATT's Account Mode goes to one account record; the character's record, missing lists and
--       History stay as the last Solo logout left them. Whole logouts through the real event handler.
do
	assert(loadfile(ADDON_DIR .. "MissingList.lua"))("GlobalAltHelper", ns)
	-- WHAT: A value as text with sorted keys. WHY: "Unchanged" must cover every field, also ones added later.
	local function dump(v)
		if type(v) ~= "table" then return tostring(v) end
		local parts = {}
		for k, x in pairs(v) do parts[#parts + 1] = tostring(k) .. "=" .. dump(x) end
		table.sort(parts)
		return "{" .. table.concat(parts, ",") .. "}"
	end
	local got, gold, player = { [1] = true }, 100, "Tester"
	local function thing(id, key) return { key = key, [key] = id, name = "T" .. id, collectible = true, collected = got[id] or false } end
	-- WHAT: In Account Mode another class's thing (4) counts too. The character knows Mining (186), not Alchemy (171);
	--       profession 999 has nothing to collect.
	local function session(account)
		local zone = { key = "mapID", mapID = 5, name = "One", g = { thing(1, "questID"), thing(2, "sourceID") } }
		if account then zone.g[3] = thing(4, "sourceID") end
		local profs = { { professionID = 186, name = "Mining", g = { thing(5, "spellID") } }, { professionID = 171, name = "Alchemy", g = { thing(6, "spellID") } },
			{ professionID = 999, name = "Empty", g = {} } }
		local root = { g = { { RootCategory = "Zones", g = { zone } }, { RootCategory = "Professions", g = profs } } }
		AllTheThings.GetDatabaseRoot, AllTheThings.CurrentMapID = function() return root end, 5
		AllTheThings.MODE_ACCOUNT = account or nil
	end
	-- WHAT: The label says "Horde", as ATT's does with its faction option on. WHY: The mode must come from ATT's flag.
	AllTheThings.Settings = { Get = function(_, k) return k == "AccountWide:Transmog" end,
		GetModeString = function() return AllTheThings.MODE_ACCOUNT and "|cffff0000Horde|r Unique Mode" or "Solo Mage Unique Mode" end }
	AllTheThings.IsRetail = false
	AllTheThings.CurrentCharacter = { Professions = { [186] = true } }
	UnitFullName = function() return player, "Realm" end
	UnitName, GetMoney = UnitFullName, function() return gold end
	local db = GlobalAltHelper
	db.characters, db.history, db.account = {}, {}, nil
	local function logout(account) session(account); printed = {}; fire("PLAYER_LOGOUT") end

	logout(false)
	local rec = db.characters["Tester-Realm"]
	check("solo: no account record", db.account == nil)
	check("solo: known professions only", rec.professions[186] ~= nil and rec.professions[171] == nil)
	local stats, level, talents = rec.stats, rec.level, rec.talents
	local function solo()
		local r = db.characters["Tester-Realm"]
		local s, l, t = r.stats, r.level, r.talents
		r.stats, r.level, r.talents = nil, nil, nil
		local text = dump(r)
		r.stats, r.level, r.talents = s, l, t
		return text
	end
	local before, histBefore = solo(), dump(db.history)

	gold, got[4], got[6] = 777, true, true
	fire("PLAYER_MONEY")
	logout(true)
	local acc = db.account
	check("account: record written", acc and acc.record and acc.record.global.progress == 3 and acc.record.global.total == 5, acc and acc.record and dump(acc.record.global))
	check("account: solo record unchanged", solo() == before, solo())
	check("account: solo History unchanged", dump(db.history) == histBefore)
	check("account: no character added", dump(db.characters):find("Alchemy") == nil and next(db.characters, next(db.characters)) == nil)
	check("account: gold still refreshed", db.characters["Tester-Realm"].stats.gold == 777, dump(db.characters["Tester-Realm"].stats))
	if acc and acc.record then
		local r = acc.record
		check("account: every profession with something in it", r.professions[186] and r.professions[171] and r.professions[999] == nil)
		check("account: no skill levels", r.professions[186].rank == nil and r.professions[186].maxRank == nil)
		check("account: missing lists", r.missing and r.missing.z[5] ~= nil and r.missing.p[186] ~= nil)
		check("account: counts per type", r.types and r.types.z == "5:q=1/1,v=1/2", r.types and r.types.z)
		check("account: nothing about a character", r.name == nil and r.class == nil and r.stats == nil and r.level == nil and r.currentZone == nil)
		check("account: when and with what", type(r.lastUpdated) == "number" and r.mode == "|cffff0000Horde|r Unique Mode")
		check("account: own History, first save complete", #acc.history == 1 and acc.history[1].rows.z[5][2] == 3 and acc.history[1].x == "all" and acc.history[1].k.all ~= nil)
	end
	check("account: chat line says so", table.concat(printed, "\n"):find("Account Mode") ~= nil, table.concat(printed, "\n"))

	-- WHAT: Another character adds to the same record; it has no solo record yet and gets none.
	player, got[2] = "Second", true
	logout(true)
	check("account: one record for every character", db.account.record.global.progress == 4 and #db.account.history == 2)
	check("account: later save has only the changed row", db.account.history[2].rows.z[5][1] == 3 and db.account.history[2].rows.p == nil, dump(db.account.history[2]))
	check("account: first logout in Account Mode adds no character", db.characters["Second-Realm"] == nil and db.history["Second-Realm"] == nil)

	-- WHAT: Back to Solo: the character's History goes on from its own last save, the account record stays.
	player = "Tester"
	local accBefore = dump(db.account)
	logout(false)
	local h = db.history["Tester-Realm"]
	check("solo again: diff against the solo record", #h == 2 and h[2].rows.z[5][1] == 2 and h[2].rows.z[5][2] == 2, dump(h[2]))
	check("solo again: account record unchanged", dump(db.account) == accBefore)

	-- WHAT: Debug Mode saves as it always did, also when ATT leaves the account flag set.
	session(true)
	AllTheThings.MODE_DEBUG = true
	fire("PLAYER_LOGOUT")
	check("debug: not an account save", dump(db.account) == accBefore and #db.history["Tester-Realm"] == 3)
	AllTheThings.MODE_DEBUG = nil

	-- WHAT: An ignored character is not scanned in Account Mode either.
	db.ignored["Tester-Realm"] = "Tester"
	logout(true)
	check("ignored: no account save", dump(db.account) == accBefore)
	db.ignored["Tester-Realm"] = nil

	-- WHAT: Account Mode marks every category account-wide. Only what the player's own settings share may reach the log.
	-- WHY:  The dashboard adds logged things to every alt's solo numbers; a quest is not shared between them.
	ATTAccountWideData = { Sources = {}, Quests = {} }
	AllTheThings.SearchForObject = function() return nil end
	AllTheThings.Settings.AccountWide = { Transmog = true, Quests = true }
	db.awLog = nil
	-- WHAT: An older last save. WHY: The log drops what every character has saved past, and this test runs within a second.
	db.characters["Tester-Realm"].lastUpdated = 1
	fire("ADDON_LOADED", "GlobalAltHelper")
	ATTAccountWideData.Sources[7], ATTAccountWideData.Quests[8] = 1, 1
	logout(true)
	local kinds = {}
	for _, e in ipairs(GlobalAltHelper.awLog and GlobalAltHelper.awLog.entries or {}) do kinds[#kinds + 1] = e.k end
	check("account: log keeps the player's own account-wide settings", table.concat(kinds, ",") == "Transmog", table.concat(kinds, ","))
	-- WHAT: The control: in Solo with quests really shared, both are logged.
	AllTheThings.Settings.Get = function() return true end
	db.characters["Tester-Realm"].lastUpdated = 1
	fire("ADDON_LOADED", "GlobalAltHelper")
	ATTAccountWideData.Quests[9] = 1
	logout(false)
	local n = 0
	for _, e in ipairs(GlobalAltHelper.awLog.entries) do if e.k == "Quests" then n = n + 1 end end
	check("solo: shared quests still logged", n == 1, n)
end

print(string.format("%d passed, %d failed", passes, fails))
