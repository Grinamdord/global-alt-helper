-- Tests for Upgrades.lua against a stand-in GearQuest. Run via run.js with ADDON_FILE = Upgrades.lua.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- ---- WoW stand-ins ----
-- WHAT: Saved crafters for the recipe pass: 301 (a Feet candidate past the cap), 401-407 (not on any hunt list).
--       404 is bind-on-pickup and made by someone else; 405 is bind-on-pickup and made by this alt itself.
local db = { upgrades = {}, ignored = {}, characters = {}, config = {}, crafters = {
	["Smith-Realm"] = { professions = { Blacksmithing = { recipes = {
		[1] = { item = 301, cls = 4 }, [2] = { item = 401, cls = 4, req = 15 }, [3] = { item = 402, cls = 4 },
		[4] = { item = 403, cls = 4 }, [5] = { item = 404, cls = 4 }, [6] = { item = 406, cls = 4, req = 30 },
		[7] = { item = 407, cls = 2 }, [8] = { item = 408, cls = 0 }, [9] = { item = 101, cls = 4 } } } } },
	["Alt-Realm"] = { professions = { Leatherworking = { recipes = { [1] = { item = 405, cls = 4 } } } } },
} }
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
-- WHAT: Items 108 / 404 / 405 bind on pickup (bindType 1, the 14th GetItemInfo return); 403 isn't loaded yet
--       (until `loaded403`); everything else is BoE with a link.
local loaded403, requested = false, {}
C_Item = { RequestLoadItemDataByID = function(id) requested[#requested + 1] = id end }
function GetItemInfo(id)
	if id == 403 and not loaded403 then return nil end
	local bind = (id == 108 or id == 404 or id == 405) and 1 or 2
	return "x", "|Hitem:" .. id .. "|h[x]|h", nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, bind
end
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
		{ itemId = 101, craft = "Leatherworking", gain = 12.34, arrow = 11.6, compared = true, skill = 90 },
		{ itemId = 112, craft = "Leatherworking", gain = 5, arrow = -2, compared = true },     -- raw up, tooltip down: skipped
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
for i = 1, 8 do slotLists.Feet[i] = { itemId = 300 + i, craft = "Leatherworking", gain = i, arrow = i, compared = true } end
-- WHAT: GearQuest's entries for the recipe pass's items, as its tooltip finds them (EntryForItemLink).
--       407 is outside this level's band, so its score comes from the item's own stats (CurrentLevelLinkScore).
local hoverEntries = {
	[401] = { itemId = 401, slot = "Wrist", arrow = 6, minLevel = 15, maxLevel = 25 },
	[402] = { itemId = 402, slot = "Wrist", arrow = -1 },
	[403] = { itemId = 403, slot = "Waist", arrow = 4 },
	[404] = { itemId = 404, slot = "Hands", arrow = 5 },
	[405] = { itemId = 405, slot = "Feet", arrow = 4 },
	[406] = { itemId = 406, slot = "Legs", arrow = 9 },
	[407] = { itemId = 407, slot = "MainHand", arrow = 99, minLevel = 1, maxLevel = 10 },
	[101] = { itemId = 101, slot = "Hands", arrow = 50 },
	[408] = { itemId = 408, slot = "Hands", arrow = 7 },   -- not gear (cls 0): never scored
}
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
		-- WHAT: With a score override (an off-band item's own stats) the gap is override - 10.
		GearScoreArrowDelta = function(_, e, _, override) if override then return override - 10 end return e.arrow end,
		EntryForItemLink = function(_, link) return hoverEntries[tonumber(link:match("item:(%d+)"))] end,
		CurrentLevelLinkScore = function() return 13 end,
		NormalizeSlotName = function(_, s) return s end,
		GetEntryDisplayName = function(_, e) return e.name end,
		NormalizeItemName = function(_, s) return s end,
		ItemLinkFullName = function(_, link) return link:match("%[(.-)%]") end,
		GearScoreTooltipEnabled = function() return true end,
	},
	Log = {
		CraftedProfession = function(_, e) return e.craft end,
		CraftBindsOnPickup = function(_, e) return e.bop == true end,
		CraftSkillNeeded = function(_, e) return e.skill or 1 end,
		RankListContext = function(_, e) return e.slot end,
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
check("crafted upgrade kept with GearQuest's tooltip number, rounded", by[101] and by[101].gain == 12 and by[101].prof == "Leatherworking" and by[101].skill == 90, by[101] and by[101].gain)
check("raw delta up but tooltip number down: skipped", by[112] == nil)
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
check("top 5 per slot, best first; makeable ones kept past the cap", #feet == 7 and feet[1] == 308 and feet[5] == 304
	and feet[6] == 405 and feet[7] == 301 and by[302] == nil and by[303] == nil, table.concat(feet, ","))
check("failing slot counted, rest kept", rec.errors == 1 and rec.slots == 4, rec.errors)
-- 1a. Recipe pass: crafts no hunt list had, scored like GearQuest's item tooltip.
check("recipe upgrade added with its tooltip number", by[401] and by[401].gain == 6 and by[401].slot == "Wrist" and by[401].prof == "Blacksmithing", by[401] and by[401].gain)
check("recipe downgrade skipped", by[402] == nil)
check("hunt-list row wins over the recipe pass", by[101].gain == 12)
check("BoP made by another character skipped", by[404] == nil)
check("BoP the alt makes itself kept and flagged", by[405] and by[405].bop == true and by[405].prof == "Leatherworking")
check("recipe above the alt's level skipped", by[406] == nil)
check("off-band item scored from its own stats", by[407] and by[407].gain == 3 and by[407].slot == "MainHand", by[407] and by[407].gain)
check("non-gear recipe ignored", by[408] == nil)
check("unloaded item requested and counted", by[403] == nil and rec.waiting == 1 and requested[1] == 403, rec.waiting)
check("unknown slot sorted last", rec.items[#rec.items].slot == "Wrist" or rec.items[#rec.items].slot == "MainHand", rec.items[#rec.items].slot)check("who/when saved", rec.name == "Alt" and rec.level == 20 and rec.scanned == 5000 and rec.classColor == "aad372")
check("class and spec saved", rec.classFile == "HUNTER" and rec.spec == "marksmanship", rec.spec)
check("item names requested", #noted == #rec.items, #noted)

-- 1b. The tradeable "wants" list for the alt tooltip.
local W = rec.wants or {}
check("realm and faction saved", rec.realm == "Realm" and rec.faction == "Horde")
check("non-crafted BoE upgrade is a want, with GearQuest's tooltip number", W[103] and W[103][1].gain == 7 and W[103][1].slot == "Hands")
check("crafted upgrade without a tooltip number kept as plain upgrade", W[201] and #W[201] == 1 and W[201][1].gain == nil)
check("crafted piece kept on the page with gain ? when GearQuest has no tooltip number", by[201] and by[201].gain == nil)
check("recipe-pass upgrade is a want; BoP self-craft isn't", W[401] and W[401][1].gain == 6 and W[405] == nil)

-- 1d. The one retry after an unloaded item: it's scored once loaded, and no further retry follows.
loaded403 = true
runTimers()
local again = db.upgrades["Alt-Realm"]
local found403
for _, u in ipairs(again.items) do if u.item == 403 then found403 = u end end
check("retry scores the item once loaded", again ~= rec and found403 and found403.gain == 4 and again.waiting == nil)
check("no second retry", #pendingTimers == 0, #pendingTimers)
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
