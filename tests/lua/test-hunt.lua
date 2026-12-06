-- Tests for ItemScan.lua's HuntOf (zone drops / rares per zone). Run via run.js with ADDON_FILE = ItemScan.lua.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
GlobalAltHelper = {}
local ns = { InitDB = function() return GlobalAltHelper end, Print = function() end }
function CreateFrame() return { RegisterEvent = function() end, SetScript = function() end } end
local chunk = assert(loadfile(ADDON_FILE))
chunk("GlobalAltHelper", ns)
local H = ns.HuntOf

-- WHAT: Stand-in ATT tree shaped like the real one: root > Zones > Eastern Kingdoms > Dun Morogh (map 27) >
--       Coldridge Valley (map 427) > Zone Drop > item; Dun Morogh > Rare > Hammerspine (npc 1119) > item.
local root = { text = "ROOT" }
local zones = { text = "Zones", parent = root }
local ek = { text = "Eastern Kingdoms", parent = zones, mapID = 13 }
local dun = { text = "|cffffd200Dun Morogh|r", parent = ek, mapID = 27 }
local cold = { text = "Coldridge Valley", parent = dun, mapID = 427 }
local zd = { text = "Zone Drop", parent = cold }
local rareHdr = { text = "Rare", parent = dun }
local hammer = { text = "Hammerspine", parent = rareHdr, npcID = 1119 }
local quests = { text = "Quests", parent = cold }
local quest = { text = "A Quest", parent = quests, questID = 5 }
local world = { text = "World Drop", parent = root }
local cloth = { text = "Cloth", parent = world }
local dungeons = { text = "Dungeons & Raids", parent = root }
local rfk = { text = "Razorfen Kraul", parent = dungeons, instanceID = 234, mapID = 301 }
local rfkzd = { text = "Zone Drop", parent = rfk }

local z = H({ { parent = zd } })
check("zone drop: one entry", z and #z == 1, z and #z)
check("zone drop: innermost map", z and z[1].m == 427 and z[1].t == "z", z and z[1].m)
check("zone drop: no mob", z and z[1].r == nil and z[1].rn == nil)

local r = H({ { parent = hammer } })
check("rare: map of its zone", r and r[1].m == 27 and r[1].t == "r", r and r[1].m)
check("rare: mob number and plain name", r and r[1].r == 1119 and r[1].rn == "Hammerspine", r and r[1].rn)

check("quest reward: none", H({ { parent = quest } }) == nil)
check("world drop: none", H({ { parent = cloth } }) == nil)
check("dungeon zone drop: none (dungeons not included yet)", H({ { parent = rfkzd } }) == nil)
check("no groups: nil", H(nil) == nil)

-- WHAT: Several placements: kept once each, irrelevant ones dropped.
local multi = H({ { parent = zd }, { parent = zd }, { parent = hammer }, { parent = quest }, { parent = cloth } })
check("multi: zone drop + rare, deduped", multi and #multi == 2, multi and #multi)

-- WHAT: An ATT object that errors when read must not break the scan (pcall per placement).
local bad = setmetatable({}, { __index = function() error("boom") end })
check("erroring object: skipped", H({ { parent = bad }, { parent = zd } }) and #H({ { parent = bad }, { parent = zd } }) == 1)

-- WHAT: "Zone Drops" / "Rares" spellings count too.
local zd2 = { text = "Zone Drops", parent = cold }
check("plural header", H({ { parent = zd2 } }) and H({ { parent = zd2 } })[1].t == "z")

print(string.format("%d passed, %d failed", passes, fails))
