-- Tests for Kills.lua: kills from looted corpses (no combat log, incident-023), drops once per corpse+item, zone
-- totals, filters, names from the target.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local handler
local registered = {}
function CreateFrame() return { RegisterEvent = function(_, ev) registered[#registered + 1] = ev end, SetScript = function(_, _, fn) handler = fn end } end
function time() return 1000 end
local map = 1426
C_Map = { GetBestMapForUnit = function() return map end }
-- WHAT: Item classes: 100 = recipe, 200 = green sword, 201 = white sword, 300 = cloth scrap; 400 = in the look DB.
local CLASS = { [100] = 9, [200] = 2, [201] = 2, [300] = 7, [400] = 15 }
C_Item = { GetItemInfoInstant = function(id) if CLASS[id] then return id, "", "", "", "", CLASS[id] end end }
GlobalAltHelper = { itemDB = { items = { [400] = { n = "Look item" } } } }
local target
function UnitGUID(u) return u == "target" and target and target.guid or nil end
function UnitName(u) return u == "target" and target and target.name or nil end
local ns = { InitDB = function() return GlobalAltHelper end }
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)

check("only LOOT_READY registered (never the combat log)", #registered == 1 and registered[1] == "LOOT_READY", table.concat(registered, ","))

local G = function(npc, spawn) return "Creature-0-1-2-3-" .. npc .. "-" .. spawn end
check("npc from GUID", ns.KillsNpcOf(G(1234, "00AB")) == 1234)
check("players and objects ignored", ns.KillsNpcOf("Player-1-00ABC") == nil and ns.KillsNpcOf("GameObject-0-1-2-3-55-00A") == nil)

-- WHAT: Loot window: corpse A1 (the target) drops a recipe, a green and a white sword, cloth, a look item; corpse B1
--       (area loot, not the target) drops the recipe too. Reopening adds nothing.
local loot
function GetNumLootItems() return #loot end
function GetLootSlotLink(s) return loot[s].id and ("|Hitem:" .. loot[s].id .. ":0|h") or nil end
function GetLootSlotInfo(s) return "tex", "name", 1, nil, loot[s].q end
function GetLootSourceInfo(s) return table.unpack(loot[s].src) end
target = { guid = G(1234, "A1"), name = "Kobold Worker" }
loot = {
	{ id = 100, q = 1, src = { G(1234, "A1"), 1 } }, { id = 200, q = 2, src = { G(1234, "A1"), 1 } },
	{ id = 201, q = 1, src = { G(1234, "A1"), 1 } }, { id = 300, q = 1, src = { G(1234, "A1"), 3 } },
	{ id = 400, q = 0, src = { G(1234, "A1"), 1 } }, { id = nil, q = 0, src = { G(1234, "A1"), 1 } },
	{ id = 100, q = 1, src = { G(1234, "B1"), 1 } },
}
handler(nil, "LOOT_READY"); handler(nil, "LOOT_READY")
local K = GlobalAltHelper.kills
local d = K.npc[1234].d
check("two looted corpses = 2 kills, reopening adds none", K.npc[1234].k == 2, K.npc[1234].k)
check("name from the target, map saved", K.npc[1234].n == "Kobold Worker" and K.npc[1234].m == 1426)
check("recipe from two corpses = 2", d[100] == 2, d[100])
check("green gear and look-DB item counted once", d[200] == 1 and d[400] == 1)
check("white gear and cloth not counted", d[201] == nil and d[300] == nil)
check("zone kills and drops", K.zone[1426].d[100] == 2 and K.zone[1426].k == 2)
-- WHAT: A corpse with only gold (no item link), not targeted, still counts as a kill (no name).
target = nil
loot = { { id = nil, q = 0, src = { G(77, "C1"), 1 } } }
handler(nil, "LOOT_READY")
check("gold-only corpse counted", K.npc[77] and K.npc[77].k == 1 and K.npc[77].n == nil)
check("since saved", K.since == 1000)
print(string.format("%d passed, %d failed", passes, fails))
