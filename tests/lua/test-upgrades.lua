-- Tests for Upgrades.lua against a stand-in GearQuest. Run via run.js with ADDON_FILE = Upgrades.lua.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- ---- WoW stand-ins ----
local db = { upgrades = {} }
local noted = {}
local ns = {
	InitDB = function() return db end,
	GetCharacterKey = function() return "Alt-Realm" end,
	GetClassColorHex = function() return "aad372" end,
	NoteItemName = function(id) noted[#noted + 1] = id end,
}
function GetUnitName() return "Alt" end
function UnitName() return "Alt" end
function UnitClass() return "Hunter", "HUNTER" end
function UnitLevel() return 20 end
function time() return 5000 end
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
		{ itemId = 103, gain = 40, compared = true },                                       -- not crafted: skipped
		{ itemId = 107, craft = "", gain = 9, compared = true },                             -- blank profession: skipped
		{ itemId = 104, craft = "Leatherworking", gain = 0, compared = true },               -- already worn: skipped
		{ itemId = 105, craft = "Leatherworking", gain = -3, compared = true },              -- downgrade: skipped
		{ itemId = 106, craft = "Leatherworking", gain = nil },                              -- unknown: kept
		{ itemId = 101, craft = "Leatherworking", gain = 5, compared = true },               -- duplicate band: dropped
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
