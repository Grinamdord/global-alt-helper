-- Tests for MissingList.lua: the missing things per zone / sub-zone / instance / profession, read from an ATT-like
-- update pass. Usage: node tests/lua/run.js test-missinglist.lua addon/GlobalAltHelper/MissingList.lua
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local ns = {}
-- WHAT: Stand-ins for the name fill's frame and timer (it starts after entering the world; the test calls its step).
local onEvent
function CreateFrame() return { RegisterEvent = function() end, UnregisterEvent = function() end, SetScript = function(_, _, fn) onEvent = fn end } end
RETRIEVING_DATA = "Retrieving data"
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)

-- WHAT: ATT's counting rule (src/DataHandling.lua UpdateGroup), in small: groups failing the filter (skip) are left
--       alone; collectible +1 total (+1 progress if collected); children add up unless sourceIgnored.
local function Update(group, parent)
	if group.skip then return end
	local total, progress = 0, 0
	if group.collectible then total = 1; if group.collected then progress = 1 end end
	group.total, group.progress = total, progress
	for _, c in ipairs(group.g or {}) do Update(c, group) end
	if parent and not group.sourceIgnored then
		parent.total = parent.total + group.total
		parent.progress = parent.progress + group.progress
	end
end
local function thing(key, id, name, collected, extra)
	local t = { key = key, [key] = id, name = name, collectible = true, collected = collected }
	for k, v in pairs(extra or {}) do t[k] = v end
	return t
end
local function header(name, g) return { name = name, g = g } end

-- WHAT: Zone 1 (with sub-zone 2), an instance 50 and a profession 171.
local skipped = thing("questID", 7, "Other Faction Quest", false, { skip = true, total = 5, progress = 0 }) -- stale numbers
local sub = { key = "mapID", mapID = 2, name = "Sub Zone", g = { header("Zone Drop", { thing("itemID", 300, "Sub Drop", false) }) } }
local zone = { key = "mapID", mapID = 1, name = "Zone", g = {
	header("Quests", {
		thing("questID", 1, "Done Quest", true),
		thing("questID", 2, "|cffffd200Open Quest|r", false),
		skipped,
		thing("questID", 4, "Reward Quest", true, { g = { thing("itemID", 99, "Reward Boots", false) } }),
	}),
	header("Zone Drop", {
		thing("itemID", 2054, "Trogg Hand Axe", false),
		thing("itemID", 61, "Dwarven Leather Pants", true),
		thing("itemID", 62, "Ignored Copy", false, { sourceIgnored = true }),
	}),
	header("Rare", { header("Hammerspine", { thing("itemID", 500, "Rare Drop", false) }) }),
	sub,
} }
local inst = { key = "instanceID", instanceID = 50, name = "Dungeon", g = { header("Boss", { thing("itemID", 600, "Boss Drop", false) }) } }
local prof = { key = "professionID", professionID = 171, name = "Alchemy", g = { thing("recipeID", 2329, "Elixir of the Mongoose", false) } }
local root = { g = { zone, inst, prof } }

ns.MissingReset({ zone, inst, prof })
check("reset zeroes stale numbers", skipped.total == 0 and skipped.progress == 0, skipped.total)
root.total, root.progress = 0, 0
for _, c in ipairs(root.g) do Update(c, root) end

local db = {}
local m = ns.MissingCollect(db, {
	{ kind = "z", id = 1, group = zone }, { kind = "z", id = 2, group = sub },
	{ kind = "i", id = 50, group = inst }, { kind = "p", id = 171, group = prof },
	{ kind = "z", id = 1, group = zone }, -- a map listed twice: first one wins
})
local function entries(s) local t = {} for e in (s or ""):gmatch("[^;]+") do t[#t + 1] = e end return t end
local function keys(s) local t = {} for _, e in ipairs(entries(s)) do t[#t + 1] = e:match(",(.+)$") end table.sort(t) return table.concat(t, " ") end

-- WHAT: The zone's own list: open quest, the reward boots, the axe, the rare drop; not the done quest, the collected
--       pants, the source-ignored copy, the skipped quest, or the sub-zone's drop.
check("zone list", keys(m.z[1]) == "i:2054 i:500 i:99 q:2", keys(m.z[1]))
check("sub-zone has its own list", keys(m.z[2]) == "i:300", keys(m.z[2]))
check("zone + sub-zone lists = zone missing (total - progress)", #entries(m.z[1]) + #entries(m.z[2]) == zone.total - zone.progress,
	(zone.total - zone.progress))
check("instance list", keys(m.i[50]) == "i:600", keys(m.i[50]))
check("profession list", keys(m.p[171]) == "r:2329", keys(m.p[171]))

-- WHAT: Headings and names.
local function headOf(s, k) for _, e in ipairs(entries(s)) do local h, kk = e:match("^(%d+),(.+)$") if kk == k then return tonumber(h) end end end
check("heading: Quests", db.attHeads[headOf(m.z[1], "q:2")] == "Quests")
check("heading: quest reward under its quest", db.attHeads[headOf(m.z[1], "i:99")] == "Quests > Reward Quest", db.attHeads[headOf(m.z[1], "i:99")])
check("heading: rare under its mob", db.attHeads[headOf(m.z[1], "i:500")] == "Rare > Hammerspine")
check("heading: straight under a profession = 0", headOf(m.p[171], "r:2329") == 0)
check("names stored once, colour codes removed", db.attThings["q:2"] == "Open Quest" and db.attThings["i:2054"] == "Trogg Hand Axe", db.attThings["q:2"])
check("nothing for collected things", db.attThings["q:1"] == nil and db.attThings["i:61"] == nil)

-- WHAT: A second character reuses the shared headings (no duplicates).
local before = #db.attHeads
ns.MissingCollect(db, { { kind = "z", id = 1, group = zone }, { kind = "z", id = 2, group = sub } })
check("headings shared, not repeated", #db.attHeads == before, #db.attHeads)

-- WHAT: An erroring group doesn't lose the other containers.
local bad = { key = "mapID", mapID = 9, total = 1, progress = 0, g = setmetatable({ { total = 1, progress = 0 } }, {}) }
bad.g[1] = setmetatable({ total = 1, progress = 0 }, { __index = function(_, k) if k == "collectible" then error("boom") end end })
local m2 = ns.MissingCollect(db, { { kind = "z", id = 9, group = bad }, { kind = "i", id = 50, group = inst } })
check("an error in one container keeps the others", m2.i[50] ~= nil and m2.z[9] == nil)

-- WHAT: Placeholders, unnamed headings, costs and keyless things.
local q8 = thing("questID", 8, "Retrieving data", false, { g = { thing("itemID", 801, "Retrieving data", false) } })
local costly = { name = "Reagent", key = "itemID", itemID = 900, customTotal = 2, customProgress = 0 }
local noKey = { name = "Keyless", collectible = true, collected = false }
local recipes = { name = "Recipes", g = { costly, noKey, thing("recipeID", 77, "Good Recipe", false) } }
local zone3 = { key = "mapID", mapID = 3, name = "Zone3", g = { header("Quests", { q8 }), recipes } }
-- WHAT: ATT's rule extended with costs (customTotal adds to total).
local function Update2(group, parent)
	local total, progress = group.customTotal or 0, group.customProgress or 0
	if group.collectible then total = total + 1; if group.collected then progress = progress + 1 end end
	group.total, group.progress = total, progress
	for _, c in ipairs(group.g or {}) do Update2(c, group) end
	if parent then parent.total = parent.total + group.total; parent.progress = parent.progress + group.progress end
end
local r3 = { g = { zone3 } }; r3.total, r3.progress = 0, 0
Update2(zone3, r3)
local db3 = { attThings = { ["q:9"] = "Retrieving data", ["q:10"] = "Real" } }
local m3 = ns.MissingCollect(db3, { { kind = "z", id = 3, group = zone3 } })
check("placeholder names not saved", db3.attThings["q:8"] == nil and db3.attThings["i:801"] == nil)
check("unnamed quest and item queued for the name fill", db3.attPending["q:8"] and db3.attPending["i:801"])
check("old placeholder names dropped and queued", db3.attThings["q:9"] == nil and db3.attPending["q:9"] and db3.attThings["q:10"] == "Real")
check("unnamed parent heading says what it is", db3.attHeads[headOf(m3.z[3], "i:801")] == "Quests > Quest 8", db3.attHeads[headOf(m3.z[3], "i:801")])
-- WHAT: A cost (customTotal, not collectible) and a collectible without an id aren't listed; the recipe beside them is.
check("only things with a key are listed", keys(m3.z[3]) == "i:801 q:8 r:77", keys(m3.z[3]))
check("no diagnostic saved", m3.gaps == nil)

-- WHAT: ATT's dynamic category ("All Recipes", key "suffix"): no children of its own; its count and its recipes live in
--       a hidden window's data (ATT src/Classes/Dynamic Categories.lua).
local winData = { total = 3, progress = 1, g = { header("Weapons", {
	thing("recipeID", 901, "Copper Axe", false), thing("recipeID", 902, "Copper Mace", true), thing("recipeID", 903, "Copper Sword", false) }) } }
Update(winData)
local allRecipes = { key = "suffix", suffix = "Recipes: Smithing", name = "All Recipes", total = 3, progress = 1,
	dynamicWindow = { data = winData } }
local prof2 = { key = "professionID", professionID = 164, name = "Smithing", total = 3, progress = 1, g = { allRecipes } }
local m4 = ns.MissingCollect(db, { { kind = "p", id = 164, group = prof2 } })
check("dynamic category: recipes from its window", keys(m4.p[164]) == "r:901 r:903", keys(m4.p[164]))
check("dynamic category: heading", db.attHeads[headOf(m4.p[164], "r:901")] == "All Recipes > Weapons", db.attHeads[headOf(m4.p[164], "r:901")])
-- WHAT: ATT automatic spell headers without a name get the spell's name and rank; other unnamed headers keep the code.
C_Spell = { GetSpellName = function(id) return id == 3100 and "Smithing" or nil end,
	GetSpellSubtext = function(id) return id == 3100 and " Journeyman " or nil end }
local rankHead = { key = "autoHeaderID", autoHeaderID = 3100, type = "sr", g = { thing("recipeID", 905, "Copper Helm", false) } }
local otherHead = { key = "autoHeaderID", autoHeaderID = 77, type = "z", g = { thing("recipeID", 906, "Copper Belt", false) } }
local prof4 = { key = "professionID", professionID = 166, g = { rankHead, otherHead } }
prof4.total, prof4.progress = 0, 0
for _, c in ipairs(prof4.g) do Update(c, prof4) end
local m5 = ns.MissingCollect(db, { { kind = "p", id = 166, group = prof4 } })
check("auto header: spell name and rank", db.attHeads[headOf(m5.p[166], "r:905")] == "Smithing (Journeyman)", db.attHeads[headOf(m5.p[166], "r:905")])
check("auto header: other types keep the code", db.attHeads[headOf(m5.p[166], "r:906")] == "autoHeaderID 77", db.attHeads[headOf(m5.p[166], "r:906")])

-- WHAT: A flight path as ATT spells its field (flightpathID, lowercase p) saves under the short code "f", and an
--       unnamed one's heading says "Flight path <id>".
-- WHY:  Issue #1: the key table spelled it flightPathID, so flight paths were saved as "flightpathID:<id>".
local fp = thing("flightpathID", 123, "Ironforge", false)
local fpUnnamed = thing("flightpathID", 124, nil, false, { g = { thing("itemID", 950, "Flight Reward", false) } })
local zone5 = { key = "mapID", mapID = 5, name = "Zone5", g = { header("Flight Paths", { fp, fpUnnamed }) } }
local r5 = { g = { zone5 } }; r5.total, r5.progress = 0, 0
Update(zone5, r5)
local m6 = ns.MissingCollect(db, { { kind = "z", id = 5, group = zone5 } })
check("flight path saved as f:<id>", keys(m6.z[5]) == "f:123 f:124 i:950", keys(m6.z[5]))
check("flight path name stored under f:<id>", db.attThings["f:123"] == "Ironforge" and db.attThings["flightpathID:123"] == nil)
check("unnamed flight path heading", db.attHeads[headOf(m6.z[5], "i:950")] == "Flight Paths > Flight path 124", db.attHeads[headOf(m6.z[5], "i:950")])
check("ThingKey: flightpathID -> f", ns.MissingThingKey({ key = "flightpathID", flightpathID = 7 }) == "f:7")

-- WHAT: An ordinary group with key "suffix" but no window falls back to its own children.
local plain = { key = "suffix", suffix = "x", name = "Plain", g = { thing("recipeID", 904, "Copper Dagger", false) } }
Update(plain); local prof3 = { key = "professionID", professionID = 165, g = { plain } }; prof3.total, prof3.progress = plain.total, plain.progress
check("suffix group without a window uses its own children", keys(ns.MissingCollect(db, { { kind = "p", id = 165, group = prof3 } }).p[165]) == "r:904")

-- WHAT: The name fill: asks for unknown names, saves them when the game has them, gives up after 3 asks.
GlobalAltHelper = { attThings = {}, attPending = { ["q:8"] = true, ["i:801"] = true, ["q:99"] = true } }
local loaded, asked = {}, {}
C_QuestLog = { GetTitleForQuestID = function(id) return loaded["q" .. id] end, RequestLoadQuestByID = function(id) asked[#asked + 1] = "q" .. id end }
C_Item = { GetItemNameByID = function(id) return loaded["i" .. id] end, RequestLoadItemDataByID = function(id) asked[#asked + 1] = "i" .. id end }
function InCombatLockdown() return false end
local step = ns.MissingFillStep
for _ = 1, 2 do step() end -- 4 slots: the 3 keys asked once, the first again
check("fill: asks the server for unknown names", #asked >= 3, #asked)
loaded.q8 = "The Real Quest"; loaded.i801 = "Real Boots"
for _ = 1, 4 do step() end
check("fill: saves names once loaded", GlobalAltHelper.attThings["q:8"] == "The Real Quest" and GlobalAltHelper.attThings["i:801"] == "Real Boots")
for _ = 1, 10 do step() end
check("fill: gives up on a name that never loads", GlobalAltHelper.attPending["q:99"] == nil and GlobalAltHelper.attThings["q:99"] == nil)
check("fill: stops when nothing is left", step() == false)
GlobalAltHelper.attPending = { ["q:5"] = true }
function InCombatLockdown() return true end
local n0 = #asked
step()
check("fill: waits in combat", #asked == n0)

print(string.format("%d passed, %d failed", passes, fails))
