-- Test harness for Crafting.lua: stand-ins for the WoW API, then scenario checks. Run via run.js.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or "")) end
end

-- ---- WoW stand-ins ----
unpack = unpack or table.unpack
GlobalAltHelper = nil
local db = { config = {}, crafters = {} }
local printed = {}
local ns = {
	InitDB = function() return db end,
	GetCharacterKey = function() return CURRENT_KEY end,
	Print = function(m) printed[#printed + 1] = m end,
	GetClassColorHex = function() return "ffffff" end,
}
CURRENT_KEY = "Crafty-Realm"
function GetUnitName() return CURRENT_KEY:match("^[^-]+") end
function UnitName() return GetUnitName() end
function UnitClass() return "Priest", "PRIEST" end
function time() return 1000 end
C_Timer = { After = function(_, fn) fn() end }
local handlers = {}
function CreateFrame()
	return { RegisterEvent = function() end, SetScript = function(_, _, fn) handlers[#handlers + 1] = fn end }
end
local tooltipHook
Enum = { TooltipDataType = { Item = 0 } }
TooltipDataProcessor = { AddTooltipPostCall = function(_, fn) tooltipHook = fn end }

-- Profession window state the tests change.
local win = { linked = false, npc = false, name = "Tailoring", skill = 60, max = 75, ids = {}, info = {}, schem = {} }
C_TradeSkillUI = {
	IsTradeSkillLinked = function() return win.linked end,
	IsNPCCrafting = function() return win.npc end,
	GetBaseProfessionInfo = function() return { professionName = win.name, professionID = 197, skillLevel = win.skill, maxSkillLevel = win.max } end,
	GetAllRecipeIDs = function() return win.ids end,
	GetRecipeInfo = function(id) return win.info[id] end,
	GetRecipeSchematic = function(id) return win.schem[id] end,
}
local function recipe(id, learned, out, mats, qty)
	win.ids[#win.ids + 1] = id
	win.info[id] = { learned = learned, name = "Recipe " .. id }
	local slots = {}
	for i, m in ipairs(mats) do slots[i] = { required = m[3] ~= false, quantityRequired = m[2], reagents = { { itemID = m[1] } } } end
	win.schem[id] = { outputItemID = out, quantityMin = qty or 1, reagentSlotSchematics = slots }
end
local function fire(event) for _, h in ipairs(handlers) do h(nil, event) end end
local function tip(itemID)
	local lines = {}
	tooltipHook({ AddLine = function(_, l) lines[#lines + 1] = l end }, { id = itemID })
	return lines[1]
end
local function plain(s) return s and (s:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")) end

-- ---- Load the addon file with WoW's (name, namespace) varargs ----
local chunk = assert(loadfile(ADDON_FILE))
chunk("GlobalAltHelper", ns)
check("tooltip hook registered", type(tooltipHook) == "function")

-- 1. Learned recipes are saved with materials; unlearned and optional reagents are skipped.
recipe(1, true, 2996, { { 2589, 2 } })                             -- Bolt of Linen Cloth
recipe(2, true, 4238, { { 2996, 3 }, { 2321, 3 }, { 9999, 1, false } }) -- Linen Bag (+ optional reagent)
recipe(3, false, 5555, { { 2589, 9 } })                            -- not learned
fire("TRADE_SKILL_SHOW")
local p = db.crafters["Crafty-Realm"] and db.crafters["Crafty-Realm"].professions.Tailoring
check("profession saved", p ~= nil)
check("skill saved", p and p.skill == 60 and p.max == 75)
check("only learned recipes", p and p.count == 2 and p.recipes[3] == nil, p and p.count)
check("materials read", p and p.recipes[1].mats[1][1] == 2589 and p.recipes[1].mats[1][2] == 2)
check("optional reagent skipped", p and #p.recipes[2].mats == 2, p and #p.recipes[2].mats)
check("chat confirmation", printed[1] == "Saved 2 Tailoring recipes for Crafty.", printed[1])
-- 1b. incident-009: more list updates in the same window stay quiet; re-opening it confirms once, unchanged.
local n0 = #printed
fire("TRADE_SKILL_LIST_UPDATE")
check("list update in same window is quiet", #printed == n0, printed[#printed])
fire("TRADE_SKILL_SHOW")
check("re-open confirms", #printed == n0 + 1 and printed[#printed] == "Tailoring: 2 recipes saved for Crafty (no change).", printed[#printed])
fire("TRADE_SKILL_LIST_UPDATE")
check("then quiet again", #printed == n0 + 1, printed[#printed])

-- 2. Tooltip: known item names the crafter and profession.
check("known item line", plain(tip(4238)) == "Craftable: Crafty (Tailoring)", plain(tip(4238)))
check("unknown non-crafted item has no line", tip(12345) == nil)

-- 3. GearQuest says crafted, nobody knows it.
GearQuest = { CraftSkills = { [7001] = { profession = "Tailoring", skill = 50 }, [7002] = { profession = "Tailoring", skill = 125 },
	[7003] = { profession = "Blacksmithing", skill = 30 } } }
check("learnable", plain(tip(7001)) == "Crafted: Crafty could learn it (Tailoring 50)", plain(tip(7001)))
check("skill too low", plain(tip(7002)) == "Crafted: Crafty needs Tailoring 125 (has 60)", plain(tip(7002)))
check("no character has it", plain(tip(7003)) == "Crafted: Blacksmithing 30, none of your characters has it", plain(tip(7003)))
-- 3b. A character has the profession (dashboard data) but its window was never opened: say to open it.
db.characters = { ["Smith-Realm"] = { name = "Smith", professions = { [164] = { name = "Blacksmithing", rank = 42 } } },
	["Other-Realm"] = { name = "Other", professions = { [164] = { name = "Blacksmithing", rank = 12 } } } }
check("unscanned crafter named", plain(tip(7003)) == "Crafted: Smith has Blacksmithing 42 (needs 30): open its Blacksmithing window once to save its recipes", plain(tip(7003)))
db.characters = nil

-- 4. A second crafter with the same profession: both listed for a shared recipe; best skill used for "needs".
CURRENT_KEY = "Sewer-Realm"
win.ids, win.info, win.schem, win.skill = {}, {}, {}, 110
recipe(1, true, 2996, { { 2589, 2 } })
fire("TRADE_SKILL_SHOW")
local both = plain(tip(2996))
check("two crafters listed", both and both:find("Crafty %(Tailoring%)") and both:find("Sewer %(Tailoring%)"), both)
check("best skill used", plain(tip(7002)) == "Crafted: Sewer needs Tailoring 125 (has 110)", plain(tip(7002)))

-- 5. Windows that must NOT be saved.
local before = db.crafters["Sewer-Realm"].professions.Tailoring
win.linked = true; win.ids = {}; recipe(50, true, 8888, {}); fire("TRADE_SKILL_SHOW"); win.linked = false
check("linked window ignored", db.crafters["Sewer-Realm"].professions.Tailoring == before and tip(8888) == nil)
win.npc = true; fire("TRADE_SKILL_SHOW"); win.npc = false
check("NPC window ignored", db.crafters["Sewer-Realm"].professions.Tailoring == before)
win.name = ""; fire("TRADE_SKILL_SHOW"); win.name = "Tailoring"
check("not-ready window (no name) ignored", db.crafters["Sewer-Realm"].professions.Tailoring == before)
win.ids, win.info, win.schem = {}, {}, {}
recipe(60, false, 8889, {}); fire("TRADE_SKILL_LIST_UPDATE")
check("still-loading window (0 learned) ignored", db.crafters["Sewer-Realm"].professions.Tailoring == before)

-- 6. Rescan replaces the profession (a recipe no longer known disappears).
win.ids, win.info, win.schem = {}, {}, {}
recipe(2, true, 4238, { { 2996, 3 } })
fire("TRADE_SKILL_SHOW")
local after = plain(tip(2996))
check("rescan replaces old recipes", after == "Craftable: Crafty (Tailoring)", after)

-- 7. Option off hides the line; a failing lookup never errors out of the hook.
db.config.craftTooltip = false
check("option off", tip(4238) == nil)
db.config.craftTooltip = nil
GearQuest = { CraftSkills = setmetatable({}, { __index = function() error("boom") end }) }
local ok = pcall(tip, 424242)
check("errors contained", ok)

-- 8. Enchant (no output item) is saved but makes no tooltip entry.
win.name = "Enchanting"; win.ids, win.info, win.schem = {}, {}, {}
recipe(70, true, nil, { { 10940, 1 } })
GearQuest = nil
fire("TRADE_SKILL_SHOW")
local ench = db.crafters["Sewer-Realm"].professions.Enchanting
check("enchant saved without item", ench and ench.count == 1 and ench.recipes[70].item == nil)

-- 9. /attsummary crafters output.
printed = {}
ns.PrintCrafters()
check("crafters summary", #printed == 2, #printed)

-- 10. Required item level: saved at once when the item is cached, else filled in when its data arrives (once).
local cached = { [3391] = 20 }
local requested = {}
function GetItemInfo(id) if cached[id] then return "Item " .. id, nil, nil, 7, cached[id] end end
C_Item = { RequestLoadItemDataByID = function(id) requested[#requested + 1] = id end }
function GetItemInfoInstant(id) return id, "Consumable", "Food & Drink", "", 0, 0, 5 end
win.name = "Alchemy"; win.ids, win.info, win.schem = {}, {}, {}
recipe(80, true, 3391, { { 2449, 2 } })
recipe(81, true, 2454, { { 765, 1 } })
fire("TRADE_SKILL_SHOW")
local alch = db.crafters["Sewer-Realm"].professions.Alchemy
check("cached item level saved", alch and alch.recipes[80].req == 20, alch and alch.recipes[80].req)
check("item level saved", alch and alch.recipes[80].ilvl == 7, alch and alch.recipes[80].ilvl)
check("item category saved", alch and alch.recipes[80].cls == 0 and alch.recipes[80].sub == 5, alch and alch.recipes[80].sub)
check("uncached item requested", alch and alch.recipes[81].req == nil and requested[#requested] == 2454, requested[#requested])
cached[2454] = 1
for _, h in ipairs(handlers) do h(nil, "GET_ITEM_INFO_RECEIVED", 2454) end
check("level filled when data arrives", alch.recipes[81].req == 1, alch.recipes[81].req)
local before = #requested
cached[9999] = nil
recipe(82, true, 9999, {}); fire("TRADE_SKILL_LIST_UPDATE")
for _, h in ipairs(handlers) do h(nil, "GET_ITEM_INFO_RECEIVED", 9999) end
check("never-loading item not re-requested", #requested == before + 1, #requested - before)
GetItemInfo = nil; C_Item = nil; GetItemInfoInstant = nil

print(("%d passed, %d failed"):format(passes, fails))
if fails > 0 then os.exit(1) end

