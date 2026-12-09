-- Tests for Upgrades.lua against a stand-in GearQuest. Run via run.js with ADDON_FILE = Upgrades.lua.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- ---- WoW stand-ins ----
local db = { upgrades = {}, ignored = {}, characters = {}, config = {} }
local noted = {}
local currentKey = "Alt-Realm"
local ns = {
	InitDB = function() return db end,
	GetCharacterKey = function() return currentKey end,
	GetClassColorHex = function() return "aad372" end,
	NoteItemName = function(id) noted[#noted + 1] = id end,
}
function GetUnitName() return "Alt" end
function UnitName() return "Alt" end
function UnitClass() return "Hunter", "HUNTER" end
function UnitLevel() return 20 end
function time() return 5000 end
function GetRealmName() return "Realm" end
local myFaction = "Horde"
function UnitFactionGroup() return myFaction end
-- WHAT: Item 108 binds on pickup (bindType 1, the 14th GetItemInfo return); everything else is BoE / uncached.
function GetItemInfo(id) if id == 108 then return "x", nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, 1 end end
ITEM_SOULBOUND = "Soulbound"
ITEM_BIND_ON_PICKUP = "Binds when picked up"
-- WHAT: Captures the item tooltip post-call Upgrades.lua registers.
local postCall
Enum = { TooltipDataType = { Item = 0 } }
TooltipDataProcessor = { AddTooltipPostCall = function(_, fn) postCall = fn end }
local pendingTimers = {}
C_Timer = { After = function(_, fn) pendingTimers[#pendingTimers + 1] = fn end }
local function runTimers() local t = pendingTimers; pendingTimers = {}; for _, fn in ipairs(t) do fn() end end
local handlers = {}
function CreateFrame() return { RegisterEvent = function() end, SetScript = function(_, _, fn) handlers[#handlers + 1] = fn end } end
local function fire(event) for _, h in ipairs(handlers) do h(nil, event) end end

-- ---- Stand-in GearQuest ----
-- entries per slot: { itemId, craft = prof|nil, bop, gain, compared, skill }
local slotLists = {
	Hands = {
		{ itemId = 101, craft = "Leatherworking", gain = 12.34, compared = true, skill = 90 },
		{ itemId = 102, craft = "Leatherworking", bop = true, gain = 50, compared = true },  -- BoP: skipped
		{ itemId = 103, gain = 40, arrow = 7, compared = true },                            -- not crafted: skipped (but a want)
		{ itemId = 107, craft = "", gain = 9, compared = true },                             -- blank profession: skipped
		{ itemId = 104, craft = "Leatherworking", gain = 0, compared = true },               -- already worn: skipped
		{ itemId = 105, craft = "Leatherworking", gain = -3, compared = true },              -- downgrade: skipped
		{ itemId = 106, craft = "Leatherworking", gain = nil },                              -- unknown: kept
		{ itemId = 101, craft = "Leatherworking", gain = 5, compared = true },               -- duplicate band: dropped
		{ itemId = 108, gain = 30, arrow = 9, compared = true },                              -- BoP drop: not a want
		{ itemId = 109, gain = 3, arrow = 5, compared = true, suffix = "of the Bear", name = "Green Gloves of the Bear" },
		{ itemId = 109, gain = 1, arrow = 2, compared = true, suffix = "of the Owl", name = "Green Gloves of the Owl" },
		{ itemId = 110, gain = 2, arrow = 0, compared = true },                               -- GearQuest shows nothing: not a want
	},
	Shoulder = { { itemId = 201, craft = "Tailoring", gain = 8, compared = false, skill = 40 } }, -- empty slot
	Back = "error",
	Feet = {},
}
for i = 1, 8 do slotLists.Feet[i] = { itemId = 300 + i, craft = "Leatherworking", gain = i, compared = true } end
local previewClass = nil
GearQuest = {
	GetEffectiveClass = function() return previewClass or "HUNTER" end,
	GetEffectiveLevel = function() return 20 end,
	GetEffectiveSpec = function() return "marksmanship" end,
	Data = {
		GetSlotsForClass = function() return { "Hands", "Shoulder", "Back", "Feet" } end,
		GetCandidatesForSlot = function(_, slot)
			if slotLists[slot] == "error" then error("boom") end
			return slotLists[slot]
		end,
		GearScoreUpgradeDelta = function(_, e) return e.gain, e.compared end,
		-- WHAT: The tooltip's green number; nil (e.g. crafts here) makes Upgrades.lua fall back to the raw delta.
		GearScoreContext = function() return {} end,
		GearScoreArrowDelta = function(_, e) return e.arrow end,
		GetEntryDisplayName = function(_, e) return e.name end,
		NormalizeItemName = function(_, s) return s end,
		ItemLinkFullName = function(_, link) return link:match("%[(.-)%]") end,
		GearScoreTooltipEnabled = function() return true end,
	},
	Log = {
		CraftedProfession = function(_, e) return e.craft end,
		CraftBindsOnPickup = function(_, e) return e.bop == true end,
		CraftSkillNeeded = function(_, e) return e.skill or 1 end,
	},
}

local chunk = assert(loadfile(ADDON_FILE))
chunk("AttGlobalSummary", ns)

-- 1. Login schedules one scan; it runs after the delay.
fire("PLAYER_ENTERING_WORLD")
check("not before the delay", db.upgrades["Alt-Realm"] == nil)
runTimers()
local rec = db.upgrades["Alt-Realm"]
check("saved", rec ~= nil)
local by = {}
for _, u in ipairs(rec and rec.items or {}) do by[u.item] = u end
check("crafted upgrade kept, gain rounded", by[101] and by[101].gain == 12.34 and by[101].prof == "Leatherworking" and by[101].skill == 90, by[101] and by[101].gain)
check("BoP skipped", by[102] == nil)
check("not crafted skipped", by[103] == nil)
check("blank profession skipped", by[107] == nil)
check("worn / downgrade skipped", by[104] == nil and by[105] == nil)
check("unknown gain kept", by[106] ~= nil and by[106].gain == nil)
check("empty slot flagged", by[201] and by[201].empty == true and by[201].slot == "Shoulder")
local hands = 0
for _, u in ipairs(rec.items) do if u.slot == "Hands" then hands = hands + 1 end end
check("duplicate band dropped", hands == 2, hands)
check("known before unknown", rec.items[1].item == 101 and rec.items[2].item == 106, rec.items[1].item)
local feet = {}
for _, u in ipairs(rec.items) do if u.slot == "Feet" then feet[#feet + 1] = u.item end end
check("top 5 per slot, best first", #feet == 5 and feet[1] == 308 and feet[5] == 304, #feet)
check("failing slot counted, rest kept", rec.errors == 1 and rec.slots == 4, rec.errors)
check("who/when saved", rec.name == "Alt" and rec.level == 20 and rec.scanned == 5000 and rec.classColor == "aad372")
check("class and spec saved", rec.classFile == "HUNTER" and rec.spec == "marksmanship", rec.spec)
check("item names requested", #noted == #rec.items, #noted)

-- 1b. The tradeable "wants" list for the alt tooltip.
local W = rec.wants or {}
check("realm and faction saved", rec.realm == "Realm" and rec.faction == "Horde")
check("non-crafted BoE upgrade is a want, with GearQuest's tooltip number", W[103] and W[103][1].gain == 7 and W[103][1].slot == "Hands")
check("crafted upgrade without a tooltip number kept as plain upgrade", W[101] and #W[101] == 1 and W[101][1].gain == nil)
check("BoP craft and BoP drop are not wants", W[102] == nil and W[108] == nil)
check("worn / downgrade / tooltip-zero are not wants", W[104] == nil and W[105] == nil and W[110] == nil)
check("each roll kept apart", W[109] and #W[109] == 2 and W[109][1].nm == "green gloves of the bear" and W[109][2].gain == 2)

-- 1c. Tooltip on another character.
local function tip()
	local t = { lines = {} }
	function t:AddLine(s) self.lines[#self.lines + 1] = s end
	function t:AddDoubleLine(a, b) self.lines[#self.lines + 1] = a .. " || " .. b end
	return t
end
local function hover(id, link, bound)
	local t = tip()
	postCall(t, { id = id, hyperlink = link, lines = { { leftText = link and link:match("%[(.-)%]") or "x" }, { leftText = bound or "Binds when equipped" } } })
	return t.lines
end
GearQuest.Data.LinkFromTooltipData = function(_, d) return d.hyperlink end
local function joined(lines) return table.concat(lines, "\n") end
currentKey = "Main-Realm"
db.upgrades["Far-Other"] = { name = "Far", realm = "Other", faction = "Horde", wants = { [103] = { { slot = "Hands", gain = 50 } } } }
db.upgrades["Ally-Realm"] = { name = "Ally", realm = "Realm", faction = "Alliance", wants = { [103] = { { slot = "Hands", gain = 50 } } } }
db.upgrades["Bank-Realm"] = { name = "Bank", realm = "Realm", faction = "Horde", wants = { [103] = { { slot = "Hands", gain = 50 } } } }
db.ignored["Bank-Realm"] = "Bank"
-- WHAT: An older list without realm/faction falls back to the dashboard entry.
db.upgrades["Old-Realm"] = { name = "Old", classFile = "MAGE", spec = "frost", wants = { [103] = { { slot = "Hands", gain = 2 } } } }
db.characters["Old-Realm"] = { realm = "Realm", faction = "Horde" }
check("post-call registered", type(postCall) == "function")
local out = joined(hover(103, "|Hitem:103|h[Plain Gloves]|h"))
check("header and alt line shown", out:find("Alt upgrades", 1, true) and out:find("Alt", 1, true) and out:find("+7", 1, true), out)
check("spec shown", out:find("(Marksmanship)", 1, true) ~= nil, out)
check("best alt first", out:find("+7", 1, true) < out:find("+2", 1, true), out)
check("other realm / other faction / ignored left out", not out:find("Far", 1, true) and not out:find("Ally", 1, true) and not out:find("Bank", 1, true), out)
check("soulbound item: nothing", #hover(103, "|Hitem:103|h[Plain Gloves]|h", "Soulbound") == 0)
check("BoP loot: nothing", #hover(103, "|Hitem:103|h[Plain Gloves]|h", "Binds when picked up") == 0)
check("nobody wants it: nothing", #hover(999, "|Hitem:999|h[Junk]|h") == 0)
local bear = joined(hover(109, "|Hitem:109::::::-12|h[Green Gloves of the Bear]|h"))
check("matching roll shown with its own gain", bear:find("+5", 1, true) ~= nil and not bear:find("+2", 1, true), bear)
check("other roll not matched", #hover(109, "|Hitem:109::::::-99|h[Green Gloves of the Monkey]|h") == 0)
check("plain upgrade wording without a number", joined(hover(101, "|Hitem:101|h[Crafted Gloves]|h")):find("upgrade", 1, true) ~= nil)
check("own character never listed", (function() currentKey = "Alt-Realm"; local n = #hover(101, "|Hitem:101|h[Crafted Gloves]|h"); currentKey = "Main-Realm"; return n == 0 end)())
GearQuest.Data.GearScoreTooltipEnabled = function() return false end
check("GearQuest score tooltips off: nothing", #hover(103, "|Hitem:103|h[Plain Gloves]|h") == 0)
GearQuest.Data.GearScoreTooltipEnabled = function() return true end
db.config.altUpgradeTooltip = false
check("own switch off: nothing", #hover(103, "|Hitem:103|h[Plain Gloves]|h") == 0)
db.config.altUpgradeTooltip = nil
currentKey = "Alt-Realm"
db.upgrades = { ["Alt-Realm"] = rec }

-- 2. A burst of gear changes runs one scan, after the last one.
db.upgrades = {}
fire("PLAYER_EQUIPMENT_CHANGED"); fire("PLAYER_EQUIPMENT_CHANGED"); fire("PLAYER_EQUIPMENT_CHANGED")
local scans = 0
local real = GearQuest.Data.GetSlotsForClass
GearQuest.Data.GetSlotsForClass = function(...) scans = scans + 1; return real(...) end
runTimers()
check("burst -> one scan", scans == 1, scans)

-- 3. GearQuest previewing another class: nothing saved (keeps the old list).
db.upgrades = { ["Alt-Realm"] = { old = true } }
previewClass = "MAGE"; fire("PLAYER_EQUIPMENT_CHANGED"); runTimers(); previewClass = nil
check("preview skipped", db.upgrades["Alt-Realm"].old == true)

-- 4. No GearQuest: nothing happens, no error.
local saved = GearQuest; GearQuest = nil
db.upgrades = {}
fire("PLAYER_ENTERING_WORLD"); runTimers()
check("no GearQuest, no list", next(db.upgrades) == nil)
GearQuest = saved

print(passes .. " passed, " .. fails .. " failed")
