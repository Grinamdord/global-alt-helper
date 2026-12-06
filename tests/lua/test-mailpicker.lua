-- Tests for MailTasks.lua's recipient picker: the pure list (Recipients / FilterRecipients) and the button + list
-- against recording stand-in frames (no real UI).
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local frames = {}
local function newObj(kind, name)
	local o = { kind = kind, calls = {}, scripts = {}, shown = false, text = "" }
	setmetatable(o, { __index = function(t, k)
		return function(self, ...)
			t.calls[#t.calls + 1] = { k, ... }
			if k == "SetScript" or k == "HookScript" then local a = { ... }; t.scripts[a[1]] = a[2] end
			if k == "Show" then t.shown = true end
			if k == "Hide" then t.shown = false end
			if k == "IsShown" then return t.shown end
			if k == "SetText" then t.text = (...) end
			if k == "GetText" then return t.text end
			if k == "GetStringHeight" then return 12 end
			if k == "CreateFontString" or k == "CreateTexture" then return newObj(k) end
			return nil
		end
	end })
	rawset(o, "objname", name)
	frames[#frames + 1] = o
	return o
end
function CreateFrame(kind, name) return newObj(kind, name) end
UISpecialFrames = {}
C_Timer = { After = function(_, fn) fn() end }
UIParent = newObj("Frame")
MailFrame = newObj("Frame")
SendMailFrame = newObj("Frame")
SendMailNameEditBox = newObj("EditBox")
SendMailSubjectEditBox = newObj("EditBox")
GlobalAltHelper = {}
function UnitFactionGroup() return "Alliance" end
function GetRealmName() return "Realm" end
C_Container = { GetContainerNumSlots = function() return 0 end }
function hooksecurefunc() end
function date() return "12-05 10:00" end

-- WHAT: Saved data: me, two alts with the same first letters, a Horde alt, an other-realm alt, two ignored storage alts
--       known only by inventory/ignore list and placed by the mail plan, one Horde storage alt.
local db = {
	characters = {
		["Me-Realm"] = { name = "Alt One", faction = "Alliance", realm = "Realm", level = 30, classColor = "aaaaaa" },
		["Dw2-Realm"] = { name = "Alt Two", faction = "Alliance", realm = "Realm", level = 12, classColor = "bbbbbb" },
		["Dw3-Realm"] = { name = "Alt Three", faction = "Alliance", realm = "Realm", level = 44 },
		["Orc-Realm"] = { name = "Orc One", faction = "Horde", realm = "Realm", level = 20 },
		["Far-Other"] = { name = "Faraway", faction = "Alliance", realm = "Other", level = 5 },
	},
	inventory = { ["Mine-Realm"] = { name = "Bank Ore", classColor = "cccccc" }, ["HBank-Realm"] = { name = "Horde Bank" } },
	ignored = { ["Cloth-Realm"] = "Bank Cloth", ["Mine-Realm"] = "Bank Ore" },
	mailPlan = { roles = { Alliance = { mining = "Mine-Realm", cloth = "Cloth-Realm" }, Horde = { general = "HBank-Realm" } } },
}
local ns = { InitDB = function() return db end, Print = function() end,
	GetCharacterKey = function() return "Me-Realm" end, ItemName = function(id) return "Item" .. id end }
local chunk = assert(loadfile(ADDON_FILE))
chunk("GlobalAltHelper", ns)

local list = ns.MailRecipients(db, "Me-Realm", "Alliance", "Realm")
local names = {}
for i, r in ipairs(list) do names[i] = r.name end
check("storage alts first in role order, then the rest A-Z; no me, no Horde, no other realm",
	table.concat(names, ",") == "Bank Ore,Bank Cloth,Alt Three,Alt Two", table.concat(names, ","))
check("roles labelled", list[1].roleLabel == "Mining" and list[2].roleLabel == "Cloth" and list[3].roleLabel == nil)
check("colour and level carried", list[1].color == "cccccc" and list[4].level == 12)
local horde = ns.MailRecipients(db, "Orc-Realm", "Horde", "Realm")
check("Horde sees its own storage alt only", #horde == 1 and horde[1].name == "Horde Bank", #horde)

local function namesOf(l) local t = {} for i, r in ipairs(l) do t[i] = r.name end return table.concat(t, ",") end
check("filter by typed letters", namesOf(ns.MailFilterRecipients(list, "alt t")) == "Alt Three,Alt Two")
check("filter any case, mid-name", namesOf(ns.MailFilterRecipients(list, "CLOTH")) == "Bank Cloth")
check("empty text: everyone", #ns.MailFilterRecipients(list, "  ") == 4)
check("a full name already typed: everyone (reopen after picking)", #ns.MailFilterRecipients(list, "Alt Two") == 4)

-- WHAT: Opening the mailbox adds the button beside To:; clicking it lists alts; clicking a row fills To: and closes.
local evf
for _, f in ipairs(frames) do if f.kind == "Frame" and f.scripts.OnEvent and rawget(f, "objname") == nil then evf = f end end
local ok, err = pcall(evf.scripts.OnEvent, evf, "MAIL_SHOW")
check("mailbox opens without errors", ok, err)
local btn
for _, f in ipairs(frames) do if rawget(f, "objname") == "GlobalAltHelperMailToButton" then btn = f end end
check("Alts button created on the Send Mail tab", btn ~= nil)
evf.scripts.OnEvent(evf, "MAIL_SHOW")
local count = 0
for _, f in ipairs(frames) do if rawget(f, "objname") == "GlobalAltHelperMailTo" then count = count + 1 end end
check("button made once", (function() local n = 0 for _, f in ipairs(frames) do if rawget(f, "objname") == "GlobalAltHelperMailToButton" then n = n + 1 end end return n end)() == 1)
SendMailNameEditBox.text = "alt"
local ok2, err2 = pcall(btn.scripts.OnClick)
check("list opens without errors", ok2, err2)
local picker
for _, f in ipairs(frames) do if rawget(f, "objname") == "GlobalAltHelperMailTo" then picker = f end end
check("list shown", picker and picker.shown)
local rowsShown = {}
for _, f in ipairs(frames) do if f.kind == "Button" and f.shown and f.scripts.OnClick and rawget(f, "name") then rowsShown[#rowsShown + 1] = f end end
check("typed 'alt' -> 2 rows", #rowsShown == 2, #rowsShown)
rowsShown[1].scripts.OnClick(rowsShown[1])
check("row click fills To:", SendMailNameEditBox.text == "Alt Three", SendMailNameEditBox.text)
check("row click closes the list", not picker.shown)
btn.scripts.OnClick(); check("reopen shows the list", picker.shown)
evf.scripts.OnEvent(evf, "MAIL_CLOSED"); check("mailbox closing closes the list", not picker.shown)
local esc = false
for _, n in ipairs(UISpecialFrames) do if n == "GlobalAltHelperMailTo" then esc = true end end
check("Escape closes the list", esc)

print(string.format("%d passed, %d failed", passes, fails))
