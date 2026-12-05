--[[
Kills.lua — counts kills per mob and per zone, and what they dropped, for drop rates on the dashboard.

WHAT: Saves GlobalAltHelper.kills = {
        since = time the counting started,
        npc   = { [npcID] = { n = name, m = map where first killed, k = kills, d = { [itemID] = times dropped } } },
        zone  = { [uiMapID] = { k = kills, d = { [itemID] = times dropped } } },
      }
      A kill = a corpse you loot (once per corpse). A drop = an item seen in a corpse's loot window, once per corpse
      and item, for the items worth a rate: recipes/patterns, uncommon-or-better gear, and anything in the item (look)
      database.
      NOT the combat log: incident-023: Forever 1.60.1 runs on the 12.x engine (same build line as Retail 12.1.7), which
      forbids addons from registering COMBAT_LOG_EVENT_UNFILTERED; registering it showed "Global Alt Helper has been
      blocked from an action" at every login (pcall doesn't stop the popup). Looted corpses are also the right
      denominator for drop rates: a corpse nobody loots can't show a drop.
WHY:  User request: "recording how many times enemies that drop zone wide, rare, or dungeon items [are killed], so you
      can see % how many kills it took to get the pattern". The dashboard's hunting lists show, per mob and item,
      "N kills, dropped x times (y%)". Every mob is counted (not only hunting-list mobs) because zone drops can come
      from any mob in the zone, so the zone total is the right denominator for them. Entries are small (a few numbers).

Game API used (modern client, as Forever 1.60.1): LOOT_READY with GetNumLootItems / GetLootSlotLink /
GetLootSlotInfo / GetLootSourceInfo, UnitGUID / UnitName("target") for the mob's name, C_Map.GetBestMapForUnit.
Loot counting confirmed working on Forever (saved kills, 2026-12-05).
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["Kills.lua"] = true

-- WHAT: How many recent corpses (and corpse+item drops) are remembered to avoid counting one twice.
-- WHY:  The kill event and the loot window both see a corpse, and reopening a loot window shows the same items again.
local MAX_SEEN = 300

-- WHAT: The NPC number in a creature GUID ("Creature-0-<server>-<instance>-<zone>-<npcID>-<spawn>"), or nil for
--       players, objects (herbs, chests) and anything else.
local function NpcOf(guid)
	if type(guid) ~= "string" then return nil end
	local kind, npc = guid:match("^(%a+)%-%d+%-%d+%-%d+%-%d+%-(%d+)%-")
	if kind == "Creature" or kind == "Vehicle" then return tonumber(npc) end
	return nil
end
ns.KillsNpcOf = NpcOf

-- WHAT: A small "seen recently" set (oldest forgotten first).
local seen, order = {}, {}
local function FirstTime(key)
	if seen[key] then return false end
	seen[key] = true
	order[#order + 1] = key
	if #order > MAX_SEEN then seen[table.remove(order, 1)] = nil end
	return true
end

local function Store()
	local db = ns.InitDB()
	db.kills = db.kills or {}
	local k = db.kills
	k.since = k.since or time()
	k.npc = k.npc or {}
	k.zone = k.zone or {}
	return k
end

local function MapNow()
	return C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player") or nil
end

-- WHAT: Counts one kill of the mob with this GUID (once per GUID). `name` when known (from the target, see ReadLoot).
local function CountKill(guid, name)
	local npc = NpcOf(guid)
	if not npc or not FirstTime("k:" .. guid) then return end
	local k, m = Store(), MapNow()
	local e = k.npc[npc] or { d = {} }
	k.npc[npc] = e
	e.k = (e.k or 0) + 1
	if name and name ~= "" then e.n = name end
	e.m = e.m or m
	if m then
		local z = k.zone[m] or { d = {} }
		k.zone[m] = z
		z.k = (z.k or 0) + 1
	end
end
ns.KillsCount = CountKill

-- WHAT: Whether an item's drops are worth counting: recipes/patterns (class 9), uncommon-or-better weapons/armour,
--       or an item in the look database. WHY: Rates for junk and cloth scraps would only fill the saved file.
local function Worth(id, quality)
	local idb = GlobalAltHelper and GlobalAltHelper.itemDB
	if idb and idb.items and idb.items[id] then return true end
	local f = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
	if not f then return false end
	local ok, itemID, _, _, _, _, classID = pcall(f, id)
	if not (ok and itemID) then return false end
	if classID == 9 then return true end
	return (classID == 2 or classID == 4) and (quality or 0) >= 2
end

-- WHAT: Notes one drop of an item from the corpse with this GUID (once per corpse and item); counts the kill first if
--       it wasn't.
local function CountDrop(guid, id, quality, name)
	local npc = NpcOf(guid)
	if not npc or not id or not Worth(id, quality) then return end
	CountKill(guid, name)
	if not FirstTime("d:" .. guid .. ":" .. id) then return end
	local k = Store()
	local e = k.npc[npc]
	if e then e.d = e.d or {}; e.d[id] = (e.d[id] or 0) + 1 end
	local m = (e and e.m) or MapNow()
	local z = m and k.zone[m]
	if z then z.d = z.d or {}; z.d[id] = (z.d[id] or 0) + 1 end
end
ns.KillsDrop = CountDrop

-- WHAT: Reads the open loot window: every item slot's item and the corpses it came from (several when area-looting).
local function ReadLoot()
	if not (GetNumLootItems and GetLootSlotLink and GetLootSourceInfo) then return end
	-- WHAT: The mob's name, when the corpse being looted is the current target (the usual case).
	-- WHY:  The combat log used to give names; it's off limits now (incident-023), and the loot window has none.
	local targetGUID = UnitGUID and UnitGUID("target")
	local targetName = targetGUID and UnitName and UnitName("target")
	local function nameOf(guid) return (guid and guid == targetGUID) and targetName or nil end
	for slot = 1, GetNumLootItems() do
		local link = GetLootSlotLink(slot)
		local id = link and tonumber(link:match("item:(%d+)"))
		local quality = GetLootSlotInfo and select(5, GetLootSlotInfo(slot)) or nil
		local src = { GetLootSourceInfo(slot) }
		for i = 1, #src, 2 do
			local guid = src[i]
			-- WHAT: A corpse with only gold or nothing worth a rate still counts as a kill.
			CountKill(guid, nameOf(guid))
			if id then CountDrop(guid, id, quality, nameOf(guid)) end
		end
	end
end

-- WHAT: Only the loot window is watched (no combat log: incident-023).
local frame = CreateFrame("Frame")
pcall(frame.RegisterEvent, frame, "LOOT_READY")
frame:SetScript("OnEvent", function(_, event)
	if event == "LOOT_READY" then pcall(ReadLoot) end
end)
