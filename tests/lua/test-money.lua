-- Tests for Inventory.lua saving the character's gold with each bag read (for hidden bank alts' gold on the dashboard).
-- Usage: node tests/lua/run.js test-money.lua addon/GlobalAltHelper/Inventory.lua
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- ---- WoW stand-ins ----
-- WHAT: One hidden bank alt; bags with one stack; a money amount the test changes.
local db = { config = {}, characters = {}, ignored = { ["Bank-Realm"] = "Bank" }, inventory = {}, itemNames = {} }
local ns = {
	InitDB = function() return db end,
	GetCharacterKey = function() return "Bank-Realm" end,
	Print = function() end,
	GetClassColorHex = function() return "ffffff" end,
}
function GetUnitName() return "Bank" end
function UnitName() return "Bank" end
function UnitClass() return "Priest", "PRIEST" end
function time() return 1000 end
local money = 12345
function GetMoney() return money end
C_Timer = { After = function(_, fn) fn() end }
local handlers = {}
function CreateFrame() return { RegisterEvent = function() end, SetScript = function(_, _, fn) handlers[#handlers + 1] = fn end } end
local function fire(event, arg) for _, h in ipairs(handlers) do h(nil, event, arg) end end
Enum = { BagIndex = {} }
local slots = 1
C_Container = {
	GetContainerNumSlots = function(bag) return bag == 0 and slots or 0 end,
	GetContainerItemInfo = function(bag, slot) return bag == 0 and slot == 1 and { itemID = 2589, stackCount = 3 } or nil end,
}
C_Item = { GetItemNameByID = function() return "Linen Cloth" end, RequestLoadItemDataByID = function() end }

assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)

-- WHAT: A bag read saves the gold on the hidden character's inventory record.
fire("PLAYER_ENTERING_WORLD")
local r = db.inventory["Bank-Realm"]
check("gold saved with the bag read", r and r.money == 12345, r and r.money)
check("bags saved too", r and r.bags[2589] == 3)

-- WHAT: Gold changing on its own (vendor sale, mail money) is picked up via PLAYER_MONEY.
money = 50000
fire("PLAYER_MONEY")
check("new gold after PLAYER_MONEY", r.money == 50000, r.money)

-- WHAT: A 0-slot read (logout) doesn't touch the saved gold either.
slots, money = 0, 0
fire("BAG_UPDATE_DELAYED")
check("logout read keeps the gold", r.money == 50000, r.money)

-- WHAT: A client without GetMoney still saves the bags (pcall), with no gold.
slots, GetMoney = 1, nil
db.inventory = {}
fire("BAG_UPDATE_DELAYED")
check("no GetMoney: bags still saved, no gold", db.inventory["Bank-Realm"].bags[2589] == 3 and db.inventory["Bank-Realm"].money == nil)

print(string.format("%d passed, %d failed", passes, fails))
