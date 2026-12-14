-- Tests for AltMap.lua: saving where a character logged out, and which dots a world map shows.
-- Usage: node tests/lua/run.js test-altmap.lua addon/GlobalAltHelper/AltMap.lua
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- WHAT: Stand-ins for the game. Maps: 947 world > 12 Kalimdor > 1 Durotar > 85 Orgrimmar; 13 Eastern Kingdoms (not
--       containing Durotar). Durotar sits in Kalimdor's rectangle x 0.6..0.7, y 0.4..0.5.
function CreateFrame() return { RegisterEvent = function() end, SetScript = function() end } end
C_Timer = { After = function() end }
local now = 100000
function time() return now end
local parents = { [85] = 1, [1] = 12, [12] = 947, [13] = 947 }
local playerMap, playerPos, inside, instName = 1, { x = 0.5, y = 0.25 }, false, nil
C_Map = {
	GetMapInfo = function(m) return { mapID = m, parentMapID = parents[m] or 0 } end,
	GetMapRectOnMap = function(m, top)
		if m == 1 and top == 12 then return 0.6, 0.7, 0.4, 0.5 end
		if m == 1 and top == 947 then return 0.1, 0.12, 0.5, 0.52 end
		return 0, 0, 0, 0
	end,
	GetBestMapForUnit = function() return playerMap end,
	GetPlayerMapPosition = function() return playerPos end,
}
function IsInInstance() return inside end
function GetInstanceInfo() return instName end
local db = { config = {}, ignored = { ["Banker-Rogue"] = "Banker" }, characters = {
	["Alpha-Mage"] = { name = "Alpha", classColor = "3fc7eb", level = 20 },
	["Me-Priest"] = { name = "Me", classColor = "ffffff", level = 30 },
} }
local me = "Me-Priest"
local ns = { InitDB = function() return db end, GetCharacterKey = function() return me end, Print = function() end }
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)
local A = ns._AltMap
check("file marks itself loaded", ns.loadedFiles["AltMap.lua"] == true)

-- WHAT: Saving at logout.
me = "Alpha-Mage"
local rec = A.SaveLocation()
check("outdoor spot saved", rec and rec.map == 1 and rec.x == 0.5 and rec.y == 0.25 and rec.t == now and not rec.inst)
check("stored under the character", db.altMap["Alpha-Mage"] == rec)
A.Sample()
inside, instName, playerPos = true, "Ragefire Chasm", nil
rec = A.SaveLocation()
check("inside an instance: last outdoor spot + instance name", rec and rec.map == 1 and rec.x == 0.5 and rec.inst == "Ragefire Chasm")
inside, instName = false, nil
playerPos = { x = 0, y = 0 }
A.Sample()
rec = A.SaveLocation()
check("0,0 counts as no position: last outdoor spot kept", rec and rec.x == 0.5 and rec.y == 0.25)

-- WHAT: Position math.
local r = { map = 1, x = 0.5, y = 0.5 }
local x, y = A.PositionOn(r, 1)
check("same map: as saved", x == 0.5 and y == 0.5)
x, y = A.PositionOn(r, 12)
check("continent: inside the zone's rectangle", math.abs(x - 0.65) < 1e-9 and math.abs(y - 0.45) < 1e-9, tostring(x) .. "," .. tostring(y))
x = A.PositionOn(r, 947)
check("world map: shown too", x and math.abs(x - 0.11) < 1e-9)
check("other continent: not shown", A.PositionOn(r, 13) == nil)
check("child map (city inside the zone): not shown", A.PositionOn(r, 85) == nil)

-- WHAT: Which dots a map shows.
db.altMap = {
	["Alpha-Mage"] = { map = 1, x = 0.5, y = 0.5, t = now - 7200 },
	["Me-Priest"] = { map = 1, x = 0.4, y = 0.4, t = now },
	["Banker-Rogue"] = { map = 1, x = 0.3, y = 0.3, t = now },
	["Lost-Druid"] = { map = 1, x = 0.2, y = 0.2, t = now },
}
me = "Me-Priest"
local dots = A.DotsFor(1)
local names = {}
for _, d in ipairs(dots) do names[#names + 1] = d.name end
check("you and ignored alts left off, sorted", table.concat(names, ",") == "Alpha,Lost", table.concat(names, ","))
check("class colour and level carried", dots[1].color == "3fc7eb" and dots[1].level == 20)
check("unknown character: grey, name from key", dots[2].color == "9d9d9d" and dots[2].name == "Lost")
check("nothing on an unrelated map", #A.DotsFor(13) == 0)

-- WHAT: "how long ago".
check("ago: minutes", A.Ago(now - 300) == "5m")
check("ago: hours", A.Ago(now - 7200) == "2h")
check("ago: days", A.Ago(now - 3 * 86400) == "3d")

print(passes .. " passed, " .. fails .. " failed")
