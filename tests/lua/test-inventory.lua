-- Tests for Inventory.lua + the materials line in Crafting.lua (loaded together, like the game). Run via run.js.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or "")) end
end
unpack = unpack or table.unpack

-- ---- WoW stand-ins ----
local db = { config = {}, crafters = {}, characters = {}, ignored = {}, inventory = {}, itemNames = {} }
local ns = {
	InitDB = function() return db end,
	GetCharacterKey = function() return CURRENT_KEY end,
	Print = function() end,
	GetClassColorHex = function() return "ffffff" end,
}
CURRENT_KEY = "Crafty-Realm"
function GetUnitName() return CURRENT_KEY:match("^[^-]+") end
function UnitName() return GetUnitName() end
function UnitClass() return "Priest", "PRIEST" end
function time() return 1000 end
C_Timer = { After = function(_, fn) fn() end }
local handlers = {}
function CreateFrame() return { RegisterEvent = function() end, SetScript = function(_, _, fn) handlers[#handlers + 1] = fn end } end
local function fire(event, arg) for _, h in ipairs(handlers) do h(nil, event, arg) end end
local tooltipHook
Enum = { TooltipDataType = { Item = 0 }, BagIndex = { ReagentBag = 5, CharacterBankTab_1 = 6, CharacterBankTab_2 = 7 } }
TooltipDataProcessor = { AddTooltipPostCall = function(_, fn) tooltipHook = fn end }

-- Containers: bag -> list of { itemID, count } (nil slot = empty). A container missing from the table has 0 slots.
local containers = {}
C_Container = {
	GetContainerNumSlots = function(bag) return containers[bag] and #containers[bag].slots or 0 end,
	GetContainerItemInfo = function(bag, slot)
		local s = containers[bag] and containers[bag].slots[slot]
		return s and s.id and { itemID = s.id, stackCount = s.n } or nil
	end,
}
local names = { [2318] = "Light Leather", [2320] = "Coarse Thread" }
local nameRequests = {}
C_Item = {
	GetItemNameByID = function(id) return names[id] end,
	RequestLoadItemDataByID = function(id) nameRequests[#nameRequests + 1] = id end,
}
local function bag(slots) return { slots = slots } end

-- Profession window for one Leatherworking recipe: item 4239 needs 6 Light Leather + 2 Coarse Thread (+ 1 item 9001
-- whose name isn't cached yet).
C_TradeSkillUI = {
	GetBaseProfessionInfo = function() return { professionName = "Leatherworking", professionID = 165, skillLevel = 50, maxSkillLevel = 75 } end,
	GetAllRecipeIDs = function() return { 10 } end,
	GetRecipeInfo = function() return { learned = true, name = "Embossed Leather Gloves" } end,
	GetRecipeSchematic = function() return { outputItemID = 4239, quantityMin = 1, reagentSlotSchematics = {
		{ required = true, quantityRequired = 6, reagents = { { itemID = 2318 } } },
		{ required = true, quantityRequired = 2, reagents = { { itemID = 2320 } } } } } end,
}

-- WHAT: SendMail + hooksecurefunc stand-ins: the hook runs after the (empty) original, like the game.
function SendMail() end
function hooksecurefunc(name, fn) local orig = _G[name]; _G[name] = function(...) orig(...); fn(...) end end

-- ---- Load both files with the shared namespace ----
assert(loadfile(ADDON_DIR .. "/Inventory.lua"))("GlobalAltHelper", ns)
assert(loadfile(ADDON_DIR .. "/Crafting.lua"))("GlobalAltHelper", ns)
local function tipLines(itemID)
	local lines = {}
	tooltipHook({ AddLine = function(_, l) lines[#lines + 1] = (l:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")) end }, { id = itemID })
	return lines
end

-- 1. Bags are counted (stacks summed, reagent bag included); a 0-slot read (logout) doesn't wipe them.
containers = { [0] = bag({ { id = 2318, n = 4 }, {}, { id = 2318, n = 1 } }), [5] = bag({ { id = 2320, n = 3 } }) }
fire("BAG_UPDATE_DELAYED")
local r = db.inventory["Crafty-Realm"]
check("bags saved", r and r.bags[2318] == 5 and r.bags[2320] == 3, r and r.bags[2318])
containers = {}
fire("BAG_UPDATE_DELAYED")
check("empty read ignored", db.inventory["Crafty-Realm"].bags[2318] == 5)

-- 2. Bank only while open; tabs 6/7 summed; keyring (-1) not read.
containers = { [0] = bag({ { id = 2318, n = 5 } }), [6] = bag({ { id = 2318, n = 20 } }), [7] = bag({ { id = 2320, n = 2 } }), [-1] = bag({ { id = 7777, n = 1 } }) }
fire("BAG_UPDATE_DELAYED")
check("bank not read while closed", db.inventory["Crafty-Realm"].bank == nil)
fire("BANKFRAME_OPENED")
local bank = db.inventory["Crafty-Realm"].bank
check("bank read when open", bank and bank[2318] == 20 and bank[2320] == 2, bank and bank[2318])
check("keyring not counted", bank and bank[7777] == nil and db.inventory["Crafty-Realm"].bags[7777] == nil)
fire("BANKFRAME_CLOSED")
containers = { [0] = bag({ { id = 2318, n = 5 } }) }
fire("BAG_UPDATE_DELAYED")
check("bank kept after closing", db.inventory["Crafty-Realm"].bank[2318] == 20)

-- 3. Recipe scan saves material names; an uncached name is requested and saved when it arrives.
names[2320] = nil
fire("TRADE_SKILL_SHOW")
check("cached name saved", db.itemNames[2318] == "Light Leather")
check("uncached name requested", nameRequests[1] == 2320, nameRequests[1])
names[2320] = "Coarse Thread"
fire("GET_ITEM_INFO_RECEIVED", 2320)
check("requested name saved on arrival", db.itemNames[2320] == "Coarse Thread")

-- 4. Materials line. Crafty (the crafter) holds 25 Light Leather + 2 Coarse Thread: has them.
local lines = tipLines(4239)
check("craftable line", lines[1] == "Craftable: Crafty (Leatherworking)", lines[1])
check("crafter has them", lines[2] == "   Materials: the crafter has them", lines[2])

-- 5. Crafter short; the bank alt covers it.
db.inventory["Crafty-Realm"].bank = {}
db.inventory["Crafty-Realm"].bags = { [2318] = 1 }
db.inventory["Bank-Realm"] = { name = "Bank", bags = { [2318] = 10, [2320] = 5 }, bank = {}, bankAt = 1 }
db.ignored["Bank-Realm"] = "Bank"
lines = tipLines(4239)
check("covered by bank alt", lines[2] == "   Materials: on Bank", lines[2])

-- 6. Not enough anywhere: missing counts with names.
db.inventory["Bank-Realm"].bags = { [2318] = 2 }
lines = tipLines(4239)
check("missing listed", lines[2] == "   Materials: missing 3 Light Leather, 2 Coarse Thread", lines[2])

-- 7. incident-008: uncounted places are named instead of a bare "missing".
db.inventory["Bank-Realm"].bankAt = nil
db.characters["Alt-Realm"] = { name = "Alt" }
lines = tipLines(4239)
check("uncounted named", lines[2] == "   Materials: missing 3 Light Leather, 2 Coarse Thread (not counted yet: Alt's bags, Bank's bank)", lines[2])

-- 7b. Mail. Bank sends Crafty 6 Light Leather + 2 Coarse Thread; it counts as Crafty's once the server confirms.
db.inventory["Bank-Realm"] = { name = "Bank", bags = {}, bank = {}, bankAt = 1, bagsAt = 1 }
db.inventory["Crafty-Realm"] = { name = "Crafty", bags = {}, bank = {}, bankAt = 1, bagsAt = 1 }
db.characters = {}
local attach = {}
function GetSendMailItem(i) local a = attach[i]; if a then return "x", a[1], "tex", a[2] end end
local function sendTo(who, ok)
	CURRENT_KEY = "Bank-Realm"
	fire("MAIL_SHOW"); fire("MAIL_SEND_INFO_UPDATE")
	SendMail(who, "", "")
	fire(ok and "MAIL_SEND_SUCCESS" or "MAIL_FAILED")
	attach = {}; fire("MAIL_SEND_INFO_UPDATE"); fire("MAIL_CLOSED")
	CURRENT_KEY = "Crafty-Realm"
end
attach = { { 2318, 6 }, nil, { 2320, 2 } }
sendTo("crafty", false)
check("failed send not counted", db.inventory["Crafty-Realm"].incoming == nil)
attach = { { 2318, 6 }, nil, { 2320, 2 } }
sendTo("crafty", true)
local inc = db.inventory["Crafty-Realm"].incoming
check("sent mail noted on recipient (name case ignored)", inc and #inc == 1 and inc[1].items[2318] == 6 and inc[1].items[2320] == 2 and inc[1].from == "Bank-Realm")
check("held counts mail in transit", ns.HeldBy("Crafty-Realm", 2318) == 6, ns.HeldBy("Crafty-Realm", 2318))
lines = tipLines(4239)
check("crafter has them via mail", lines[2] == "   Materials: the crafter has them", lines[2])
-- Slots emptied before the hook runs: the snapshot from MAIL_SEND_INFO_UPDATE is used.
attach = { { 2318, 1 } }
CURRENT_KEY = "Bank-Realm"; fire("MAIL_SHOW"); fire("MAIL_SEND_INFO_UPDATE"); attach = {}
SendMail("Crafty-Realm", "", ""); fire("MAIL_SEND_SUCCESS"); fire("MAIL_CLOSED"); CURRENT_KEY = "Crafty-Realm"
check("snapshot used when slots already empty", #db.inventory["Crafty-Realm"].incoming == 2 and db.inventory["Crafty-Realm"].incoming[2].items[2318] == 1)
-- Mail to someone who isn't one of the user's characters: ignored.
attach = { { 2318, 3 } }
sendTo("Stranger", true)
check("mail to a stranger ignored", db.inventory["Stranger-Realm"] == nil)
-- Crafty opens the mailbox: the inbox replaces the incoming records.
local inbox = { { { 2318, 7 } } }
function GetInboxNumItems() return #inbox end
function GetInboxItem(i, j) local a = inbox[i] and inbox[i][j]; if a then return "x", a[1], "tex", a[2] end end
fire("MAIL_SHOW"); fire("MAIL_INBOX_UPDATE")
local cr = db.inventory["Crafty-Realm"]
check("inbox read", cr.mail and cr.mail[2318] == 7 and cr.mailAt == 1000, cr.mail and cr.mail[2318])
check("incoming cleared by inbox read", cr.incoming == nil)
check("held counts inbox", ns.HeldBy("Crafty-Realm", 2318) == 7)
inbox = {}; fire("MAIL_INBOX_UPDATE")
check("taken mail leaves the count", ns.HeldBy("Crafty-Realm", 2318) == 0)
fire("MAIL_CLOSED")
inbox = { { { 2318, 9 } } }; fire("MAIL_INBOX_UPDATE")
check("inbox not read while closed", ns.HeldBy("Crafty-Realm", 2318) == 0)
-- Old client: no item ID returned, the link gives it.
function GetSendMailItem(i) if i == 1 then return "x", "tex", 4, 1 end end
function GetSendMailItemLink(i) if i == 1 then return "|cff|Hitem:2320::|h[Coarse Thread]|h|r" end end
sendTo("Crafty", true)
check("old-client attachment via link", ns.InMailOf("Crafty-Realm", 2320) == 4, ns.InMailOf("Crafty-Realm", 2320))

-- 8. No inventory saved at all: no materials line (nothing to say yet).
db.inventory = {}
lines = tipLines(4239)
check("no inventory, no line", #lines == 1, #lines)

-- 9. Two factions: the bag record saves the faction; the other side's stock and crafters don't count for this one.
local side = "Horde"
function UnitFactionGroup() return side end
db.inventory = { ["Ally-Realm"] = { name = "Ally", faction = "Alliance", bags = { [2318] = 50, [2320] = 50 } } }
CURRENT_KEY = "Crafty-Realm"
containers = { [0] = bag({ { id = 2318, n = 1 } }) }
fire("BAG_UPDATE_DELAYED")
check("faction saved with the bags", db.inventory["Crafty-Realm"] and db.inventory["Crafty-Realm"].faction == "Horde")
check("other faction isn't a holder", #ns.Holders(2320, "Crafty-Realm") == 0 and #ns.Holders(2320) == 1, #ns.Holders(2320, "Crafty-Realm"))
lines = tipLines(4239)
check("other faction's materials are missing here", lines[2] and lines[2]:find("missing", 1, true) and not lines[2]:find("Ally", 1, true), lines[2])
side = "Alliance"
lines = tipLines(4239)
check("other side's crafter is marked", lines[1] and lines[1]:find("Horde", 1, true), lines[1])
side = "Horde"
lines = tipLines(4239)
check("own side's crafter isn't marked", lines[1] and not lines[1]:find("Horde", 1, true), lines[1])

print(("%d passed, %d failed"):format(passes, fails))
if fails > 0 then os.exit(1) end

