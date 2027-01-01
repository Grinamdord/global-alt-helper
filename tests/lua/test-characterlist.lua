-- Tests for MailTasks.lua's ApplyCharacterList / StorageRoles: the dashboard's character list (CharacterList.lua).
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
function CreateFrame() return setmetatable({}, { __index = function() return function() end end }) end
function hooksecurefunc() end
local db
local ns = { Print = function() end, InitDB = function() return db end, GetCharacterKey = function() return "Me" end }
-- WHAT: Stands in for GlobalAltHelper.lua's ForgetCharacter. WHY: Same answer: true only when something was there.
ns.ForgetCharacter = function(key)
	local any = db.characters[key] or db.inventory[key] or db.ignored[key]
	db.characters[key], db.inventory[key], db.ignored[key] = nil, nil, nil
	return any and true or false
end
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)

-- WHAT: Old was forgotten after its last play; Back got a new character after; Me is logged in; Gone is long deleted.
local function fresh()
	db = {
		characters = { Me = { name = "Me", lastUpdated = 10, faction = "Alliance" }, Back = { name = "Back", lastUpdated = 900, faction = "Alliance" } },
		inventory = { Old = { name = "Old", bagsAt = 100, faction = "Alliance" }, New = { name = "New Bank", bagsAt = 500, faction = "Alliance" } },
		ignored = { Old = "Old", New = "New Bank" },
		mailPlan = { at = 50, names = {}, rules = {}, items = {}, keep = {}, buys = {}, roles = { Alliance = { general = "Old" } },
			crafts = { { from = "Me", to = "Old", id = 1, n = 1 }, { from = "Me", to = "Back", id = 1, n = 1 } } },
	}
end
fresh()
check("no list: nothing happens", ns.ApplyCharacterList(db, "Me") == 0 and db.inventory.Old ~= nil)
ns.CharacterList = { forgotten = { Old = 200, Back = 200, Me = 200, Gone = 200 }, rolesAt = 300, roles = { Alliance = { general = "New", cloth = "Old" } } }
check("one character deleted", ns.ApplyCharacterList(db, "Me") == 1)
check("its data is gone", db.inventory.Old == nil and db.ignored.Old == nil)
check("played after Forget: kept", db.characters.Back ~= nil)
check("logged-in character kept", db.characters.Me ~= nil)
check("old plan takes the newer roles, without the deleted one", db.mailPlan.roles.Alliance.general == "New" and db.mailPlan.roles.Alliance.cloth == nil)
check("the list itself isn't changed", ns.CharacterList.roles.Alliance.cloth == "Old")
check("mail to the deleted one dropped, other mail kept", #db.mailPlan.crafts == 1 and db.mailPlan.crafts[1].to == "Back")
local names = {}
for i, r in ipairs(ns.MailRecipients(db, "Me", "Alliance", "Realm")) do names[i] = r.name .. (r.roleLabel and "*" or "") end
check("Alts list: new storage alt first, deleted one gone", table.concat(names, ",") == "New Bank*,Back", table.concat(names, ","))
check("second login: nothing left to delete", ns.ApplyCharacterList(db, "Me") == 0)
fresh(); db.mailPlan.at = 400; db.mailPlan.roles.Alliance.general = "Back"
ns.ApplyCharacterList(db, "Me")
check("a plan newer than the list keeps its roles", db.mailPlan.roles.Alliance.general == "Back")
fresh(); db.mailPlan = nil
check("no plan: deletes, and the list's roles are used", ns.ApplyCharacterList(db, "Me") == 1 and ns.StorageRoles(db).Alliance.general == "New")
print(string.format("%d passed, %d failed", passes, fails))
