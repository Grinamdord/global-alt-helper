-- Smoke test for MailTasks.lua's window code against a recording stand-in for WoW frames (no real UI): every frame
-- method exists and records its calls, so this catches nil calls / typos and checks the incident-017 settings.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local frames, named = {}, {}
local function newObj(kind, name)
	local o = { kind = kind, name = name, calls = {}, scripts = {}, shown = false, text = "" }
	setmetatable(o, { __index = function(t, k)
		return function(self, ...)
			t.calls[#t.calls + 1] = { k, ... }
			if k == "SetScript" then local a = { ... }; t.scripts[a[1]] = a[2] end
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
	frames[#frames + 1] = o
	if name then named[name] = o end
	return o
end
function CreateFrame(kind, name) return newObj(kind, name) end
UISpecialFrames = {}
C_Timer = { After = function(_, fn) fn() end }
UIParent = newObj("Frame")
GlobalAltHelper = {}
local printed = {}
local ns = { InitDB = function() return GlobalAltHelper end, Print = function(m) printed[#printed + 1] = m end,
	GetCharacterKey = function() return "Smith" end, ItemName = function(id) return "Item" .. id end }
function UnitFactionGroup() return "Alliance" end
C_Container = { GetContainerNumSlots = function() return 0 end }
function hooksecurefunc() end
function date() return "12-04 10:00" end
-- WHAT: The modern client's interaction types and the mailbox frame (incident-021).
Enum = { PlayerInteractionType = { MailInfo = 17, Banker = 8 } }
MailFrame = newObj("Frame", "MailFrame")
local chunk = assert(loadfile(ADDON_FILE))
chunk("GlobalAltHelper", ns)

-- WHAT: Open the import box; check layer, top-level, focus, and the edit box's size.
local ok, err = pcall(ns.ShowMailImport)
check("import box opens without errors", ok, err)
local box = named["GlobalAltHelperMailImport"]
local function called(o, m, arg) for _, c in ipairs(o.calls) do if c[1] == m and (arg == nil or c[2] == arg) then return c end end end
check("import box on a layer above DIALOG", called(box, "SetFrameStrata", "FULLSCREEN_DIALOG") ~= nil)
check("import box top-level and raised", called(box, "SetToplevel", true) and called(box, "Raise"))
local eb
for _, f in ipairs(frames) do if f.kind == "EditBox" then eb = f end end
check("edit box has a real height", eb and called(eb, "SetSize") and (called(eb, "SetSize")[3] or 0) > 0)
check("edit box focused after opening", eb and called(eb, "SetFocus") ~= nil)
-- WHAT: A click on the field focuses the box.
local field
for _, f in ipairs(frames) do if f.scripts.OnMouseDown then field = f break end end
check("clicking the field focuses the box", field ~= nil)

-- WHAT: Import a pasted plan through the button.
-- WHAT: As the edit box returns a paste: "|" doubled (incident-019); one bag item the rules send to the General alt.
eb.text = ("GAH-MAIL|1|1000\nname|A-Bank|Bank General\nrole|Alliance|general|A-Bank\nrule|7|*|general\nforget|Old-Bank\nforget|Smith"):gsub("|", "||")
-- WHAT: The forget clean-up (GlobalAltHelper.lua) stands in here; it records who was forgotten.
local forgotten = {}
ns.ForgetCharacter = function(key) forgotten[#forgotten + 1] = key; return true end
C_Container = {
	GetContainerNumSlots = function(bag) return bag == 0 and 1 or 0 end,
	GetContainerItemInfo = function() return { itemID = 2589, stackCount = 20 } end,
}
C_Item = { GetItemInfoInstant = function(id) return id, "Trade Goods", "Cloth", "", 1, 7, 5 end }
local importBtn
for _, f in ipairs(frames) do if f.kind == "Button" then local c = called(f, "SetText", "Import"); if c then importBtn = f end end end
local ok2, err2 = pcall(importBtn.scripts.OnClick)
check("import click runs", ok2, err2)
check("plan saved", GlobalAltHelper.mailPlan and GlobalAltHelper.mailPlan.roles.Alliance.general == "A-Bank")
check("import message printed", printed[#printed] and printed[#printed]:find("imported") ~= nil, printed[#printed])
check("forgotten character removed on import, never the logged-in one", #forgotten == 1 and forgotten[1] == "Old-Bank", table.concat(forgotten, ","))
local saidForgot, saidSkip = false, false
for _, m in ipairs(printed) do if m:find("forgotten on the dashboard") then saidForgot = true end; if m:find("Not removing Smith") then saidSkip = true end end
check("forget reported, logged-in character skipped with a note", saidForgot and saidSkip)
-- WHAT: The message counts this character's storage mail (incident-018): 20 cloth -> General = 1 mail to storage.
check("import message counts storage mail", printed[#printed]:find("1 mail to send %(0 for crafting, 1 to storage") ~= nil, printed[#printed])
check("import message says where the list is", printed[#printed]:find("/gah mail") ~= nil)

-- WHAT: The checklist window opens and draws (no mailbox: centred) without errors, and sits above the options layer.
local ok3, err3 = pcall(ns.ToggleMailTasks)
check("checklist opens without errors", ok3, err3)
local win = named["GlobalAltHelperMailTasks"]
check("checklist on DIALOG, top-level", win and called(win, "SetFrameStrata", "DIALOG") and called(win, "SetToplevel", true))
local esc = {}
for _, n in ipairs(UISpecialFrames) do esc[n] = true end
check("Escape closes the checklist and the import box", esc.GlobalAltHelperMailTasks and esc.GlobalAltHelperMailImport)
check("summary line",ns.MailPlanSummary():find("Plan from") ~= nil, ns.MailPlanSummary())

-- WHAT: incident-021: the list closes with the mailbox through the interaction manager, not for other panes, and the
--       mailbox frame's OnHide is hooked.
local evf
for _, f in ipairs(frames) do if f.kind == "Frame" and f.scripts.OnEvent and rawget(f, "name") == nil then evf = f end end
local function registered(ev) for _, c in ipairs(evf.calls) do if c[1] == "RegisterEvent" and c[2] == ev then return true end end end
check("interaction manager events registered", registered("PLAYER_INTERACTION_MANAGER_FRAME_HIDE") and registered("PLAYER_INTERACTION_MANAGER_FRAME_SHOW"))
win:Show()
evf.scripts.OnEvent(evf, "PLAYER_INTERACTION_MANAGER_FRAME_HIDE", 8)
check("another pane closing leaves the list open", win.shown)
evf.scripts.OnEvent(evf, "PLAYER_INTERACTION_MANAGER_FRAME_HIDE", 17)
check("mailbox closing (interaction manager) hides the list", not win.shown)
win:Show()
evf.scripts.OnEvent(evf, "MAIL_CLOSED")
check("MAIL_CLOSED still hides the list", not win.shown)
local hook = called(MailFrame, "HookScript", "OnHide")
check("mailbox frame OnHide hooked", hook ~= nil)
win:Show(); if hook then hook[3]() end
check("mailbox frame hiding hides the list", not win.shown)

-- WHAT: The Alts button lives in the Mail tasks window (user request), the window opens at every mailbox visit
--       (even with nothing to mail), the list hangs off the button, and closing the window closes the list.
GlobalAltHelper.mailPlan = nil
evf.scripts.OnEvent(evf, "PLAYER_INTERACTION_MANAGER_FRAME_SHOW", 17)
check("mailbox opening shows the window even without tasks", win.shown)
local alts = named["GlobalAltHelperMailToButton"]
check("Alts button created", alts ~= nil)
check("Alts button sits in the Mail tasks window", alts and called(alts, "SetPoint", "TOPLEFT") ~= nil)
local okA, errA = pcall(alts.scripts.OnClick)
check("Alts click opens the list", okA, errA)
local picker = named["GlobalAltHelperMailTo"]
check("list shown", picker and picker.shown)
local anchor = picker and called(picker, "SetPoint", "TOPLEFT")
check("list anchored under the Alts button", anchor and anchor[3] == alts, anchor and tostring(anchor[3]))
local winHide = called(win, "HookScript", "OnHide")
check("window OnHide hooked", winHide ~= nil)
if winHide then winHide[3]() end
check("closing the window closes the list", picker and not picker.shown)
check("no button on the Send Mail tab any more", not called(MailFrame, "HookScript", "OnShow"))

print(string.format("%d passed, %d failed", passes, fails))
