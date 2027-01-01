--[[
MailTasks.lua — the in-game mail checklist: what this character should mail where, for crafting and for storage.

WHAT: The dashboard's Storage page copies a "mail plan" as text (storage roles per faction, rules by item type, item
      exceptions, what each crafter keeps, and the Crafting page's mail list). Pasted into the Import box, it's saved in
      GlobalAltHelper.mailPlan. At a mailbox a window lists this character's mails:
        Crafting  — as the dashboard planned them (materials to crafters, finished items to alts);
        Organize  — worked out live from the bags: every item a rule sends to another storage character (minus what
                    crafting still needs here). Items in the bank are listed as "take out of the bank first".
      Each mail has a tick box and a Prepare button: it switches to Send Mail, fills in the recipient and attaches the
      stacks (up to 12); the player presses Send. A prepared crafting mail ticks itself once the server confirms it.
WHY:  User request: storage alts per material type replace the bank alt, "a list of mailing tasks that I can click
      off as I do it", for crafting and for organizing. The game can't read the dashboard's files, but text can be
      pasted into it, so the plan travels by copy and paste.

APIs (Classic-style mail frame, also on Forever):
  C_Container.GetContainerNumSlots / GetContainerItemInfo (itemID, stackCount, isBound, isLocked) / PickupContainerItem
  ClickSendMailItemButton(i) attaches the cursor's item to send slot i; GetSendMailItem(i) reads a send slot
  SendMailNameEditBox / SendMailSubjectEditBox, MailFrameTab2 (the Send Mail tab)
Checked in game on Forever (2026-12-05): Prepare attaches items from addon code and the "To:" box takes the names as
saved (the Alts button fills them in the same way).
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["MailTasks.lua"] = true

-- ---------------------------------------------------------------------------------------------
-- Plan text (pure: tested outside the game)
-- ---------------------------------------------------------------------------------------------

-- WHAT: Splits "a|b|c" into { "a", "b", "c" } (empty fields kept).
local function Split(line)
	local t = {}
	for f in (line .. "|"):gmatch("([^|]*)|") do t[#t + 1] = f end
	return t
end

-- WHAT: The plan from the pasted text, or nil and a reason. Format: see web/storage.js exportText.
-- WHY:  Lines before the header (stray text pasted along) are skipped; a newer format version is refused rather
--       than half-understood.
local function Parse(text)
	if type(text) ~= "string" or text == "" then return nil, "nothing pasted" end
	-- WHAT: Undo WoW's escaping: edit boxes turn every "|" in pasted or typed text into "||".
	-- WHY:  The plan's fields are separated by "|"; read escaped, every field shifted and the import saved a garbled
	--       plan (incident-019). Names never contain "|", so turning "||" back into "|" is always safe.
	text = text:gsub("||", "|")
	local plan = { names = {}, roles = {}, rules = {}, items = {}, keep = {}, crafts = {}, forget = {}, buys = {} }
	local header = false
	for raw in text:gmatch("[^\r\n]+") do
		local line = raw:gsub("^%s+", ""):gsub("%s+$", "")
		local f = Split(line)
		local kind = f[1]
		if kind == "GAH-MAIL" then
			header = true
			plan.version, plan.at = tonumber(f[2]), tonumber(f[3])
		elseif header then
			if kind == "name" and #f >= 3 then
				plan.names[f[2]] = f[3]
			elseif kind == "role" and #f >= 4 then
				plan.roles[f[2]] = plan.roles[f[2]] or {}
				plan.roles[f[2]][f[3]] = f[4]
			elseif kind == "rule" and #f >= 4 then
				plan.rules[f[2] .. "/" .. f[3]] = f[4]
			elseif kind == "item" and #f >= 3 and tonumber(f[2]) then
				plan.items[tonumber(f[2])] = f[3]
			elseif kind == "keep" and #f >= 4 and tonumber(f[3]) then
				local k = plan.keep[f[2]] or {}
				plan.keep[f[2]] = k
				k[tonumber(f[3])] = (k[tonumber(f[3])] or 0) + (tonumber(f[4]) or 0)
			elseif kind == "craft" and #f >= 5 and tonumber(f[4]) then
				plan.crafts[#plan.crafts + 1] = { from = f[2], to = f[3], id = tonumber(f[4]), n = tonumber(f[5]) or 0, step = tonumber(f[6]) or 2 }
			elseif kind == "buy" and #f >= 4 and tonumber(f[3]) then
				-- WHAT: A vendor material a crafter buys itself (flux, thread…). WHY: Buying beats mailing (user).
				plan.buys[#plan.buys + 1] = { key = f[2], id = tonumber(f[3]), n = tonumber(f[4]) or 0 }
			elseif kind == "forget" and #f >= 2 and f[2] ~= "" then
				plan.forget[#plan.forget + 1] = f[2]
			end
		end
	end
	if not header then return nil, "this isn't a Global Alt Helper mail plan (copy it with the dashboard's Copy for game button)" end
	if plan.version == nil then return nil, "the pasted text is damaged (no format version); copy it again" end
	if plan.version > 1 then return nil, "this plan was made by a newer dashboard; update the addon" end
	-- WHAT: A plan must say something: storage roles or crafting mail. WHY: A damaged paste must fail loudly
	--       instead of "importing" an empty plan that silently lists nothing (incident-019).
	if not next(plan.roles) and #plan.crafts == 0 and #plan.forget == 0 and #plan.buys == 0 then
		return nil, "no storage characters or crafting mail in it; choose storage characters on the dashboard's Storage page first"
	end
	return plan
end

-- WHAT: Where an item goes: its exception, else the rule for its type, else its class's catch-all (as the dashboard).
local function RoleFor(plan, id, classID, subClassID)
	local own = plan.items[id]
	if own and own ~= "" then return own end
	if not classID then return nil end
	return plan.rules[classID .. "/" .. tostring(subClassID)] or plan.rules[classID .. "/*"]
end

-- WHAT: The character filling a role for a faction; an empty role falls back to General (as the dashboard).
local function HolderFor(plan, faction, role)
	local r = plan.roles[faction] or {}
	return r[role] or r.general
end

local function sortedIds(t)
	local ids = {}
	for id in pairs(t) do ids[#ids + 1] = id end
	table.sort(ids)
	return ids
end

-- WHAT: This character's tasks: crafting = { { id, kind = "craft", to, step, items = { [itemID] = n } } },
--       organize = same with kind = "org". slots = { { bag, slot, id, count, bound } } (the bags right now);
--       classOf(id) -> classID, subClassID.
-- WHY:  Crafting mails come as planned; organizing is worked out from the bags so it's always exact. What crafting
--       needs here (as a crafter, or to send for crafting) stays out of the organizing mails.
local function TasksFor(plan, me, faction, slots, classOf)
	local crafting, organize, reserve = {}, {}, {}
	for id, n in pairs(plan.keep[me] or {}) do reserve[id] = (reserve[id] or 0) + n end
	local byKey = {}
	for _, c in ipairs(plan.crafts) do
		if c.from == me and c.id and c.n > 0 then
			local key = "c|" .. c.to .. "|" .. c.step
			local t = byKey[key]
			if not t then
				t = { id = key, kind = "craft", to = c.to, step = c.step, items = {} }
				byKey[key] = t
				crafting[#crafting + 1] = t
			end
			t.items[c.id] = (t.items[c.id] or 0) + c.n
			reserve[c.id] = (reserve[c.id] or 0) + c.n
		end
	end
	table.sort(crafting, function(a, b) if a.step ~= b.step then return a.step < b.step end return a.to < b.to end)
	local have = {}
	for _, s in ipairs(slots) do
		if not s.bound then have[s.id] = (have[s.id] or 0) + s.count end
	end
	local byTo = {}
	for _, id in ipairs(sortedIds(have)) do
		local c, sc = classOf(id)
		local role = RoleFor(plan, id, c, sc)
		if role and role ~= "keep" then
			local to = HolderFor(plan, faction, role)
			local spare = have[id] - (reserve[id] or 0)
			if to and to ~= me and spare > 0 then
				local t = byTo[to]
				if not t then
					t = { id = "o|" .. to, kind = "org", to = to, items = {} }
					byTo[to] = t
					organize[#organize + 1] = t
				end
				t.items[id] = spare
			end
		end
	end
	table.sort(organize, function(a, b) return a.to < b.to end)
	return crafting, organize
end

-- WHAT: Items in this character's bank (as last counted) that a rule sends elsewhere: { { id, n, to } }.
-- WHY:  Mail can't attach from the bank; the window says to take them out first.
local function BankNote(plan, me, faction, bank, classOf)
	local out = {}
	for _, id in ipairs(sortedIds(bank or {})) do
		local c, sc = classOf(id)
		local role = RoleFor(plan, id, c, sc)
		if role and role ~= "keep" then
			local to = HolderFor(plan, faction, role)
			if to and to ~= me then out[#out + 1] = { id = id, n = bank[id], to = to } end
		end
	end
	return out
end

-- WHAT: Which stacks to attach for a task: { { bag, slot, id, count } }, at most `max`.
-- HOW:  Per item, the largest stacks that fit what's still needed; then, for crafting only, the smallest stack that
--       covers the rest (a little extra is fine: anything left on a crafter is organized away later). Organizing never
--       sends more than its spare, so it skips a stack that would overshoot.
local function ChooseStacks(task, slots, max)
	local picks, used = {}, {}
	for _, id in ipairs(sortedIds(task.items)) do
		local need = task.items[id]
		while need > 0 and #picks < max do
			local fit, over
			for i, s in ipairs(slots) do
				if not used[i] and s.id == id and not s.bound and not s.locked then
					if s.count <= need then
						if not fit or s.count > slots[fit].count then fit = i end
					elseif not over or s.count < slots[over].count then
						over = i
					end
				end
			end
			local pick = fit or (task.kind == "craft" and over) or nil
			if not pick then break end
			used[pick] = true
			picks[#picks + 1] = slots[pick]
			need = need - slots[pick].count
		end
	end
	return picks
end

-- WHAT: What this character buys at a vendor for its crafts: { [itemID] = n } (empty when nothing).
-- WHY:  Plans imported before buy lines existed have no `buys`; they simply list nothing.
local function BuysFor(plan, me)
	local out = {}
	for _, b in ipairs(plan.buys or {}) do
		if b.key == me and b.id and b.n > 0 then out[b.id] = (out[b.id] or 0) + b.n end
	end
	return out
end

ns.MailPlanParse, ns.MailTasksFor, ns.MailBankNote, ns.MailChooseStacks, ns.MailBuysFor = Parse, TasksFor, BankNote, ChooseStacks, BuysFor

-- ---------------------------------------------------------------------------------------------
-- Game side
-- ---------------------------------------------------------------------------------------------

-- WHAT: The bags right now as slots (bag, slot, item, count, soulbound, locked), over the same containers the inventory
--       scan reads (Inventory.lua BagContainers: backpack, 4 bags, and the reagent/profession bag where there is one).
-- WHY:  incident-020: a 0..NUM_BAG_SLOTS loop skipped the reagent bag, so a skinning bag's leather was never offered.
local function ReadBags()
	local list, C = {}, C_Container
	if not C then return list end
	-- WHAT: Looked up at call time (load order doesn't matter); the plain 0..4 list if Inventory.lua isn't loaded.
	local bags = (ns.BagContainers and ns.BagContainers()) or { 0, 1, 2, 3, 4 }
	for _, bag in ipairs(bags) do
		local okN, n = pcall(C.GetContainerNumSlots, bag)
		for slot = 1, (okN and n or 0) do
			local ok, info = pcall(C.GetContainerItemInfo, bag, slot)
			if ok and type(info) == "table" and info.itemID then
				list[#list + 1] = { bag = bag, slot = slot, id = info.itemID, count = info.stackCount or 1,
					bound = info.isBound and true or false, locked = info.isLocked and true or false }
			end
		end
	end
	return list
end

local function ClassOf(id)
	local f = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
	if not f then return nil end
	local ok, itemID, _, _, _, _, classID, subClassID = pcall(f, id)
	if ok and itemID then return classID, subClassID end
end

local function Plan() return GlobalAltHelper and GlobalAltHelper.mailPlan end
-- WHAT: A character's name: from the plan, else from what the game saved about it, else its key.
-- WHY:  Storage roles can come from the dashboard's character list, which a plan pasted earlier has no names for.
local function NameOf(plan, key)
	local db = GlobalAltHelper or {}
	local ch, inv, ign = db.characters and db.characters[key], db.inventory and db.inventory[key], db.ignored and db.ignored[key]
	return (plan.names and plan.names[key]) or (ch and ch.name) or (inv and inv.name) or (type(ign) == "string" and ign) or key
end

-- ---------------------------------------------------------------------------------------------
-- The dashboard's character list (CharacterList.lua, written by web/serve.py)
-- ---------------------------------------------------------------------------------------------
-- WHAT: ns.CharacterList = { forgotten = { [key] = when }, rolesAt = when, roles = { [faction] = { [role] = key } } }.
-- WHY:  User request: who can be mailed is separate from the mails to send. Both used to reach the game only inside a
--       pasted mail plan, so deleted characters stayed in the Alts list until the next import.

-- WHAT: Deletes a forgotten character's saved data, unless it was played after it was forgotten (`at`). True if deleted.
-- WHY:  A new character can get a deleted one's name; its data is newer than the Forget click and must stay.
local function ForgetIfOlder(db, key, at)
	local ch, inv = db.characters and db.characters[key], db.inventory and db.inventory[key]
	local seen = math.max((ch and ch.lastUpdated) or 0, (inv and inv.bagsAt) or 0)
	if at and seen > at then return false end
	return (ns.ForgetCharacter and ns.ForgetCharacter(key, true)) or false
end

-- WHAT: The storage roles in use: the plan's (ApplyCharacterList keeps them current), else the character list's.
-- WHY:  The Alts list shows storage characters first even when no mail plan was ever imported.
function ns.StorageRoles(db)
	return (db.mailPlan and db.mailPlan.roles) or (ns.CharacterList and ns.CharacterList.roles) or {}
end

-- WHAT: Takes over the character list: deletes forgotten characters and brings the saved plan in line. Returns how many
--       characters were deleted. `me` = the character logged in, which is never deleted.
function ns.ApplyCharacterList(db, me)
	local list = ns.CharacterList
	if type(list) ~= "table" then return 0 end
	local count, gone = 0, {}
	for key, at in pairs(list.forgotten or {}) do
		if key ~= me then
			if ForgetIfOlder(db, key, at) then count = count + 1 end
			-- WHAT: Nothing saved about it any more. WHY: One that came back under the same name still gets mail.
			if not (db.characters and db.characters[key]) and not (db.inventory and db.inventory[key]) then gone[key] = true end
		end
	end
	local plan = db.mailPlan
	if plan then
		-- WHAT: The newer of the two sets of storage roles counts. WHY: An old plan must not send to an old storage
		--       character, and a plan pasted this session can be newer than the list read at login.
		if (list.rolesAt or 0) > (plan.at or 0) then
			plan.roles = {}
			for faction, roles in pairs(list.roles or {}) do
				plan.roles[faction] = {}
				for role, key in pairs(roles) do plan.roles[faction][role] = key end
			end
		end
		-- WHAT: Drop roles and crafting mails of characters that are gone. WHY: That mail could never arrive.
		for _, roles in pairs(plan.roles or {}) do
			for role, key in pairs(roles) do if gone[key] then roles[role] = nil end end
		end
		for i = #(plan.crafts or {}), 1, -1 do
			if gone[plan.crafts[i].from] or gone[plan.crafts[i].to] then table.remove(plan.crafts, i) end
		end
	end
	return count
end

-- WHAT: Current tasks and bank note for this character, or nil without a plan.
local function CurrentTasks()
	local plan = Plan()
	if not plan then return nil end
	local me, faction = ns.GetCharacterKey(), UnitFactionGroup("player")
	local crafting, organize = TasksFor(plan, me, faction, ReadBags(), ClassOf)
	local inv = GlobalAltHelper.inventory and GlobalAltHelper.inventory[me]
	return crafting, organize, BankNote(plan, me, faction, inv and inv.bank, ClassOf)
end

-- WHAT: The mail that Prepare filled in last: { task id, kind, recipient, complete }. WHY: Ticks it once sent.
local prepared

-- WHAT: Fills in the Send Mail tab for a task: recipient, subject, and up to 12 stacks.
local function Prepare(task)
	local plan = Plan()
	if not (plan and MailFrame and MailFrame:IsShown()) then ns.Print("Open a mailbox first."); return end
	if MailFrameTab2 and not (SendMailFrame and SendMailFrame:IsShown()) then MailFrameTab2:Click() end
	local name = NameOf(plan, task.to)
	if SendMailNameEditBox then SendMailNameEditBox:SetText(name) end
	if SendMailSubjectEditBox and SendMailSubjectEditBox:GetText() == "" then SendMailSubjectEditBox:SetText("Global Alt Helper") end
	-- WHAT: Free send slots (anything already attached stays).
	local free = {}
	for i = 1, (ATTACHMENTS_MAX_SEND or 12) do
		if not (GetSendMailItem and GetSendMailItem(i)) then free[#free + 1] = i end
	end
	local picks = ChooseStacks(task, ReadBags(), #free)
	for i, s in ipairs(picks) do
		ClearCursor()
		pcall(C_Container.PickupContainerItem, s.bag, s.slot)
		if ClickSendMailItemButton then pcall(ClickSendMailItemButton, free[i]) end
		ClearCursor()
	end
	-- WHAT: Whether everything fit (more than 12 stacks needs a second mail: the task stays open).
	local attached = {}
	for _, s in ipairs(picks) do attached[s.id] = (attached[s.id] or 0) + s.count end
	local complete = true
	for id, n in pairs(task.items) do if (attached[id] or 0) < n then complete = false end end
	prepared = { id = task.id, kind = task.kind, to = name, complete = complete }
	if #picks == 0 then ns.Print("Nothing to attach for " .. name .. " (items not in your bags?).") end
end

-- ---------------------------------------------------------------------------------------------
-- Window
-- ---------------------------------------------------------------------------------------------

local win, rows = nil, {}
local Refresh

-- WHAT: One list row: tick box, "To <name>" line, item lines, Prepare button. Reused between refreshes.
local function Row(i)
	if rows[i] then return rows[i] end
	local r = CreateFrame("Frame", nil, win.content)
	r:SetWidth(270)
	r.check = CreateFrame("CheckButton", nil, r, "UICheckButtonTemplate")
	r.check:SetSize(22, 22)
	r.check:SetPoint("TOPLEFT", 0, 0)
	r.title = r:CreateFontString(nil, "OVERLAY", "GameFontNormal")
	r.title:SetPoint("TOPLEFT", r.check, "TOPRIGHT", 2, -4)
	r.title:SetWidth(160)
	r.title:SetJustifyH("LEFT")
	r.prep = CreateFrame("Button", nil, r, "UIPanelButtonTemplate")
	r.prep:SetSize(70, 20)
	r.prep:SetPoint("TOPRIGHT", 0, -1)
	r.prep:SetText("Prepare")
	r.body = r:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	r.body:SetPoint("TOPLEFT", r.check, "BOTTOMLEFT", 24, 0)
	r.body:SetWidth(240)
	r.body:SetJustifyH("LEFT")
	r.check:SetScript("OnClick", function(self)
		local plan = Plan()
		if plan and self.taskId then plan.done = plan.done or {}; plan.done[self.taskId] = self:GetChecked() or nil end
		Refresh()
	end)
	rows[i] = r
	return r
end

-- WHAT: "120 x Silverleaf, 87 x Linen Cloth" as lines.
local function ItemLines(items)
	local out = {}
	for _, id in ipairs(sortedIds(items)) do
		local name = (ns.ItemName and ns.ItemName(id)) or ("item " .. id)
		out[#out + 1] = items[id] .. " x " .. name
	end
	return table.concat(out, "\n")
end

local STEP_LABEL = { [1] = "Crafting: to the source first", [2] = "Crafting: materials", [3] = "Crafting: finished items" }

-- WHAT: Rebuilds the list from the current plan and bags.
Refresh = function()
	if not (win and win:IsShown()) then return end
	local plan = Plan()
	local crafting, organize, bank = CurrentTasks()
	local y, i = 0, 0
	local function header(text)
		i = i + 1
		local r = Row(i)
		r.check:Hide(); r.prep:Hide(); r.body:SetText("")
		r.title:SetText("|cffffd200" .. text .. "|r")
		r:SetPoint("TOPLEFT", win.content, "TOPLEFT", 0, -y)
		r:SetHeight(20); r:Show()
		y = y + 20
	end
	local function task(t)
		i = i + 1
		local r = Row(i)
		local done = plan.done and plan.done[t.id]
		r.check:Show(); r.check:SetChecked(done and true or false); r.check.taskId = t.id
		r.title:SetText((done and "|cff888888" or "") .. "To " .. NameOf(plan, t.to) .. (done and "|r" or ""))
		r.body:SetText(done and "" or ItemLines(t.items))
		r.prep:SetShown(not done)
		r.prep:SetScript("OnClick", function() Prepare(t); Refresh() end)
		r:SetPoint("TOPLEFT", win.content, "TOPLEFT", 0, -y)
		local h = 24 + (done and 0 or (r.body:GetStringHeight() or 0)) + 6
		r:SetHeight(h); r:Show()
		y = y + h
	end
	if not plan then
		header("No mail plan yet")
		i = i + 1
		local r = Row(i)
		r.check:Hide(); r.prep:Hide(); r.title:SetText("")
		r.body:SetText("On the dashboard's Storage page press Copy for game, then here: Import (minimap button window) and paste with Ctrl+V.")
		r:SetPoint("TOPLEFT", win.content, "TOPLEFT", 0, -y); r:SetHeight(60); r:Show()
		y = y + 60
	else
		-- WHAT: Vendor materials this character buys for its own crafts, first (shopping comes before crafting).
		local buys = BuysFor(plan, ns.GetCharacterKey())
		if next(buys) then
			header("Buy at a vendor (trade supplies)")
			i = i + 1
			local r = Row(i)
			r.check:Hide(); r.prep:Hide(); r.title:SetText("")
			r.body:SetText(ItemLines(buys))
			r:SetPoint("TOPLEFT", win.content, "TOPLEFT", 0, -y)
			local h = (r.body:GetStringHeight() or 0) + 26
			r:SetHeight(h); r:Show()
			y = y + h
		end
		local step
		for _, t in ipairs(crafting) do
			if t.step ~= step then step = t.step; header(STEP_LABEL[step] or "Crafting") end
			task(t)
		end
		if #bank > 0 then
			header("Take out of the bank first")
			i = i + 1
			local r = Row(i)
			r.check:Hide(); r.prep:Hide(); r.title:SetText("")
			local byTo = {}
			for _, b in ipairs(bank) do byTo[b.to] = byTo[b.to] or {}; byTo[b.to][b.id] = b.n end
			local lines = {}
			for to, items in pairs(byTo) do lines[#lines + 1] = "For " .. NameOf(plan, to) .. ":\n" .. ItemLines(items) end
			r.body:SetText(table.concat(lines, "\n"))
			r:SetPoint("TOPLEFT", win.content, "TOPLEFT", 0, -y)
			local h = (r.body:GetStringHeight() or 0) + 26
			r:SetHeight(h); r:Show()
			y = y + h
		end
		if #organize > 0 then header("Organize") end
		for _, t in ipairs(organize) do task(t) end
		if #crafting == 0 and #organize == 0 and #bank == 0 then header(next(buys) and "Nothing to mail" or "Nothing to mail from this character") end
	end
	for j = i + 1, #rows do rows[j]:Hide() end
	win.content:SetHeight(math.max(1, y))
end

local function CreateWindow()
	win = CreateFrame("Frame", "GlobalAltHelperMailTasks", UIParent, "BasicFrameTemplateWithInset")
	win:SetSize(310, 420)
	-- WHAT: Same layer as the options window, raised when clicked. WHY: Opened from it ("Show list"), it must not hide
	--       behind it (the import box did, incident-017).
	win:SetFrameStrata("DIALOG")
	win:SetToplevel(true)
	win:SetMovable(true); win:EnableMouse(true); win:SetClampedToScreen(true)
	win:RegisterForDrag("LeftButton")
	win:SetScript("OnDragStart", win.StartMoving)
	win:SetScript("OnDragStop", win.StopMovingOrSizing)
	win.title = win:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	win.title:SetPoint("TOP", 0, -5)
	win.title:SetText("Mail tasks")
	-- WHAT: "Alts" button at the top of this window: opens the list of alts to mail; a click fills the mailbox's To:.
	-- WHY:  User request: it was beside the Send Mail tab's To: box; it belongs with the addon's own mail window.
	--       Called through ns because the list's code comes later in this file.
	win.alts = CreateFrame("Button", "GlobalAltHelperMailToButton", win, "UIPanelButtonTemplate")
	win.alts:SetSize(60, 20)
	win.alts:SetText("Alts")
	win.alts:SetPoint("TOPLEFT", 12, -28)
	win.alts:SetScript("OnClick", function() if ns.ToggleMailPicker then ns.ToggleMailPicker() end end)
	win.alts:SetScript("OnEnter", function(self)
		if not GameTooltip then return end
		GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
		GameTooltip:SetText("Pick an alt to mail")
		GameTooltip:AddLine("Storage alts first. Type a few letters in the mailbox's To: first to narrow the list.", 1, 1, 1, true)
		GameTooltip:Show()
	end)
	win.alts:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
	-- WHAT: Closing this window closes the alts list too. WHY: The list hangs off its button.
	win:HookScript("OnHide", function() if ns.HideMailPicker then ns.HideMailPicker() end end)
	local scroll = CreateFrame("ScrollFrame", nil, win, "UIPanelScrollFrameTemplate")
	scroll:SetPoint("TOPLEFT", 10, -54)
	scroll:SetPoint("BOTTOMRIGHT", -30, 10)
	win.content = CreateFrame("Frame", nil, scroll)
	win.content:SetSize(270, 1)
	scroll:SetScrollChild(win.content)
	win:Hide()
	win:SetScript("OnShow", function() Refresh() end)
	-- WHAT: Escape closes it (WoW's standard list of windows closed by Escape). WHY: User request.
	if UISpecialFrames then table.insert(UISpecialFrames, "GlobalAltHelperMailTasks") end
end

-- WHAT: Shows the window next to the mailbox (or in the middle when there's none).
local function ShowWindow()
	if not win then CreateWindow() end
	win:ClearAllPoints()
	if MailFrame and MailFrame:IsShown() then win:SetPoint("TOPLEFT", MailFrame, "TOPRIGHT", 4, 0)
	else win:SetPoint("CENTER") end
	win:Show()
	win:Raise()
	Refresh()
end
function ns.ToggleMailTasks()
	if win and win:IsShown() then win:Hide() else ShowWindow() end
end

-- ---------------------------------------------------------------------------------------------
-- Import box
-- ---------------------------------------------------------------------------------------------

local importBox
-- WHAT: A window with a large text box: paste the plan (Ctrl+V), press Import.
function ns.ShowMailImport()
	if not importBox then
		local f = CreateFrame("Frame", "GlobalAltHelperMailImport", UIParent, "BasicFrameTemplateWithInset")
		f:SetSize(420, 300)
		f:SetPoint("CENTER")
		-- WHAT: A layer above the options window ("DIALOG") that opens it, and raised when clicked.
		-- WHY:  On the same layer it opened behind the options window (incident-017).
		f:SetFrameStrata("FULLSCREEN_DIALOG")
		f:SetToplevel(true)
		f:SetMovable(true); f:EnableMouse(true)
		f:RegisterForDrag("LeftButton")
		f:SetScript("OnDragStart", f.StartMoving)
		f:SetScript("OnDragStop", f.StopMovingOrSizing)
		local t = f:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
		t:SetPoint("TOP", 0, -5)
		t:SetText("Import mail plan")
		local hint = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
		hint:SetPoint("TOPLEFT", 14, -30)
		hint:SetText("Click in the box, then paste (Ctrl+V) the dashboard's Copy for game text:")
		-- WHAT: A visible, dark field to paste into: background, then a scroll area holding a multi-line edit box that
		--       fills it. A click anywhere on the field puts the cursor in the box.
		-- WHY:  The box had a width but no height, so it couldn't be clicked and Ctrl+V reached the game's key binding
		--       (toggle nameplates) instead (incident-017).
		local field = CreateFrame("Frame", nil, f)
		field:SetPoint("TOPLEFT", 12, -46)
		field:SetPoint("BOTTOMRIGHT", -12, 42)
		local bg = field:CreateTexture(nil, "BACKGROUND")
		bg:SetAllPoints()
		bg:SetColorTexture(0, 0, 0, 0.6)
		local scroll = CreateFrame("ScrollFrame", nil, field, "UIPanelScrollFrameTemplate")
		scroll:SetPoint("TOPLEFT", 6, -6)
		scroll:SetPoint("BOTTOMRIGHT", -26, 6)
		local eb = CreateFrame("EditBox", nil, scroll)
		eb:SetMultiLine(true)
		eb:SetMaxLetters(0)
		eb:SetFontObject(ChatFontNormal)
		eb:SetSize(360, 200)
		eb:SetAutoFocus(false)
		eb:EnableMouse(true)
		eb:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
		scroll:SetScrollChild(eb)
		local focus = function() eb:SetFocus() end
		field:EnableMouse(true)
		field:SetScript("OnMouseDown", focus)
		scroll:EnableMouse(true)
		scroll:SetScript("OnMouseDown", focus)
		f.edit = eb
		local ok = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
		ok:SetSize(100, 24)
		ok:SetPoint("BOTTOMRIGHT", -14, 12)
		ok:SetText("Import")
		ok:SetScript("OnClick", function()
			local plan, err = Parse(eb:GetText())
			if not plan then ns.Print("Import failed: " .. err .. "."); return end
			plan.done = {}
			ns.InitDB().mailPlan = plan
			-- WHAT: Delete the saved data of characters forgotten on the dashboard (never the one logged in).
			-- WHY:  The dashboard can't edit the game's saved file; its "Forget" reaches the game through the plan.
			local forgot, skipped = 0, nil
			for _, key in ipairs(plan.forget or {}) do
				if key == ns.GetCharacterKey() then skipped = key
				elseif ForgetIfOlder(ns.InitDB(), key, plan.at) then forgot = forgot + 1 end
			end
			-- WHAT: The character list again. WHY: The pasted plan may be an old one, naming deleted characters.
			forgot = forgot + ns.ApplyCharacterList(ns.InitDB(), ns.GetCharacterKey())
			if forgot > 0 then ns.Print(string.format("Removed the saved data of %d character%s forgotten on the dashboard.", forgot, forgot == 1 and "" or "s")) end
			if skipped then ns.Print("Not removing " .. skipped .. ": that's the character you're logged in on.") end
			-- WHAT: Say what this character has to mail right now: crafting and storage mails, and bank items.
			-- WHY:  The first message counted only crafting lines ("0 from this character") and never mentioned the
			--       moves to the storage alts, so a plan full of storage mail read as "nothing to do" (incident-018).
			local ok2, crafting, organize, bank = pcall(CurrentTasks)
			if ok2 and crafting then
				local total = #crafting + #organize
				ns.Print(string.format("Mail plan imported. This character has %d mail%s to send (%d for crafting, %d to storage characters)%s. " ..
					"Open a mailbox, or type /gah mail to see the list.", total, total == 1 and "" or "s", #crafting, #organize,
					#bank > 0 and string.format(", and %d kind%s of item to take out of the bank first", #bank, #bank == 1 and "" or "s") or ""))
			else
				ns.Print("Mail plan imported. Open a mailbox, or type /gah mail to see the list.")
			end
			eb:SetText("")
			f:Hide()
			if ns.OnMailPlanChanged then pcall(ns.OnMailPlanChanged) end
			if win and win:IsShown() then Refresh() end
		end)
		local cancel = CreateFrame("Button", nil, f, "UIPanelButtonTemplate")
		cancel:SetSize(80, 24)
		cancel:SetPoint("RIGHT", ok, "LEFT", -6, 0)
		cancel:SetText(CANCEL or "Cancel")
		cancel:SetScript("OnClick", function() f:Hide() end)
		importBox = f
		-- WHAT: Escape closes the import box too (once the text box isn't focused; there Escape just leaves the box).
		if UISpecialFrames then table.insert(UISpecialFrames, "GlobalAltHelperMailImport") end
	end
	importBox:Show()
	importBox:Raise()
	-- WHAT: Focus on the next frame, once the window is laid out. WHY: Focusing during the same click that opened it
	--       could be lost; the cursor must already be in the box when the user presses Ctrl+V.
	if C_Timer and C_Timer.After then C_Timer.After(0, function() importBox.edit:SetFocus() end) else importBox.edit:SetFocus() end
end

-- WHAT: A one-line summary for the options window ("Plan from 12-04 15:40: 5 crafting mail lines" / "No plan").
-- WHY:  Shows this character's mail count too (not only crafting lines), for the same reason as the import message.
function ns.MailPlanSummary()
	local plan = Plan()
	if not plan then return "No mail plan imported yet." end
	local ok, crafting, organize = pcall(CurrentTasks)
	local here = (ok and crafting) and string.format("this character: %d crafting, %d to storage", #crafting, #organize) or ""
	return string.format("Plan from %s; %s.", plan.at and date("%m-%d %H:%M", plan.at) or "?", here)
end

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------

local sentTo
if hooksecurefunc then
	-- WHAT: Who the last mail went to. WHY: A prepared crafting task ticks itself only if that mail was sent.
	hooksecurefunc("SendMail", function(recipient) sentTo = recipient end)
end

-- ---------------------------------------------------------------------------------------------
-- Recipient picker: an "Alts" button in the Mail tasks window that fills the Send Mail "To:" box
-- ---------------------------------------------------------------------------------------------
-- WHY: User request: typing who a mail goes to is a pain when many alts start with the same letters; a list of alts to
--      click in the mailbox. Lives in this file (not a new one) because WoW loads new addon files only after a full
--      client restart.

-- WHAT: Display order and labels of the storage roles (same as the dashboard's storage.js ROLES).
local ROLE_ORDER = { "mining", "herbalism", "skinning", "cloth", "general" }
local ROLE_LABEL = { mining = "Mining", herbalism = "Herbalism", skinning = "Skinning", cloth = "Cloth", general = "General" }

-- WHAT: The alts this character can mail: { {key, name, color, level, role, roleLabel} }, storage alts first (in role
--       order), then the rest by name. `db` = the saved table, `me` = this character's key, `faction` / `realm` = its
--       faction and realm name.
-- WHY:  Sources: characters (name, faction, realm, level, colour), inventory (storage alts are usually ignored, so they
--       may only have bags counted there) and the ignore list's names. Mail never crosses factions: characters of the
--       other faction are left out; without a dashboard record the bag record's faction counts, then the mail plan's
--       roles, else the character is kept.
--       Names come from the saved `name` (splitting "Name-Realm" keys is unreliable on Forever, see GlobalAltHelper.lua).
local function Recipients(db, me, faction, realm)
	db = db or {}
	local chars, inv, ign = db.characters or {}, db.inventory or {}, db.ignored or {}
	local plan = db.mailPlan
	-- WHAT: Storage roles of this faction (key -> role), and every key the plan places in some faction.
	local roleOf, planFaction = {}, {}
	for f, roles in pairs(ns.StorageRoles(db)) do
		for role, key in pairs(roles) do
			planFaction[key] = f
			if f == faction then roleOf[key] = roleOf[key] or role end
		end
	end
	local keys = {}
	for _, t in ipairs({ chars, inv, ign }) do for k in pairs(t) do keys[k] = true end end
	local out, seen = {}, {}
	for key in pairs(keys) do
		local ch, iv = chars[key], inv[key]
		local name = (ch and ch.name) or (iv and iv.name) or (type(ign[key]) == "string" and ign[key])
			or (plan and plan.names and plan.names[key])
		local f = (ch and ch.faction) or (iv and iv.faction) or planFaction[key]
		local otherRealm = ch and ch.realm and realm and ch.realm ~= realm
		if key ~= me and name and name ~= "" and (not f or f == faction) and not otherRealm and not seen[name:lower()] then
			seen[name:lower()] = true
			local role = roleOf[key]
			out[#out + 1] = { key = key, name = name, color = (ch and ch.classColor) or (iv and iv.classColor),
				level = ch and ch.level, role = role, roleLabel = role and ROLE_LABEL[role] or nil }
		end
	end
	local rank = {}
	for i, r in ipairs(ROLE_ORDER) do rank[r] = i end
	table.sort(out, function(a, b)
		local ra, rb = rank[a.role or ""] or 99, rank[b.role or ""] or 99
		if ra ~= rb then return ra < rb end
		return a.name:lower() < b.name:lower()
	end)
	return out
end
ns.MailRecipients = Recipients

-- WHAT: The recipients whose name contains `text` (any case); all of them when `text` is empty or already a full name.
-- WHY:  Typing "Dwa" then opening the list narrows it; reopening after picking shows everyone again.
local function FilterRecipients(list, text)
	text = (text or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
	if text == "" then return list end
	for _, r in ipairs(list) do if r.name:lower() == text then return list end end
	local out = {}
	for _, r in ipairs(list) do if r.name:lower():find(text, 1, true) then out[#out + 1] = r end end
	return out
end
ns.MailFilterRecipients = FilterRecipients

local picker, pickRows = nil, {}
local PICK_ROW_H, PICK_MAX_ROWS = 18, 16

-- WHAT: Fills "To:" with a name and closes the list. WHY: Focus moves to the subject, the next thing to type.
local function PickRecipient(name)
	-- WHAT: Switch the mailbox to its Send Mail tab first. WHY: The button no longer sits on that tab, so the
	--       mailbox may be showing the inbox when a name is picked.
	if MailFrameTab2 and SendMailFrame and not SendMailFrame:IsShown() then MailFrameTab2:Click() end
	if SendMailNameEditBox then
		SendMailNameEditBox:SetText(name)
		SendMailNameEditBox:ClearFocus()
	end
	if SendMailSubjectEditBox and SendMailSubjectEditBox.SetFocus then SendMailSubjectEditBox:SetFocus() end
	if picker then picker:Hide() end
end

local function CreatePicker()
	picker = CreateFrame("Frame", "GlobalAltHelperMailTo", UIParent, "BasicFrameTemplateWithInset")
	picker:SetSize(230, 60)
	-- WHAT: Above the mailbox and the checklist (DIALOG), and closed by Escape like the other windows.
	picker:SetFrameStrata("FULLSCREEN_DIALOG")
	picker:SetToplevel(true)
	picker:EnableMouse(true)
	picker:SetClampedToScreen(true)
	picker.title = picker:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	picker.title:SetPoint("TOP", 0, -5)
	picker.title:SetText("Send to")
	local scroll = CreateFrame("ScrollFrame", nil, picker, "UIPanelScrollFrameTemplate")
	scroll:SetPoint("TOPLEFT", 8, -28)
	scroll:SetPoint("BOTTOMRIGHT", -28, 8)
	picker.content = CreateFrame("Frame", nil, scroll)
	picker.content:SetSize(190, 1)
	scroll:SetScrollChild(picker.content)
	picker.empty = picker:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
	picker.empty:SetPoint("TOPLEFT", 12, -32)
	picker.empty:SetWidth(200)
	picker.empty:SetJustifyH("LEFT")
	picker:Hide()
	if UISpecialFrames then table.insert(UISpecialFrames, "GlobalAltHelperMailTo") end
end

-- WHAT: One clickable row of the list (reused): name in class colour, role or level after it in grey.
local function PickRow(i)
	if pickRows[i] then return pickRows[i] end
	local b = CreateFrame("Button", nil, picker.content)
	b:SetSize(190, PICK_ROW_H)
	b:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
	b.text = b:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	b.text:SetPoint("LEFT", 4, 0)
	b.text:SetWidth(182)
	b.text:SetJustifyH("LEFT")
	b:SetScript("OnClick", function(self) PickRecipient(self.name) end)
	pickRows[i] = b
	return b
end

-- WHAT: Opens (or closes) the list under the window's Alts button, filtered by what's typed in the mailbox's To:.
local function TogglePicker()
	if picker and picker:IsShown() then picker:Hide(); return end
	if not picker then CreatePicker() end
	local db = ns.InitDB()
	local all = Recipients(db, ns.GetCharacterKey(), UnitFactionGroup("player"), GetRealmName and GetRealmName() or nil)
	local list = FilterRecipients(all, SendMailNameEditBox and SendMailNameEditBox:GetText() or "")
	for i, r in ipairs(list) do
		local b = PickRow(i)
		b.name = r.name
		local extra = r.roleLabel and (r.roleLabel .. " storage") or (r.level and ("level " .. r.level)) or ""
		b.text:SetText((r.color and ("|cff" .. r.color) or "") .. r.name .. (r.color and "|r" or "")
			.. (extra ~= "" and ("  |cff888888" .. extra .. "|r") or ""))
		b:SetPoint("TOPLEFT", picker.content, "TOPLEFT", 0, -(i - 1) * PICK_ROW_H)
		b:Show()
	end
	for j = #list + 1, #pickRows do pickRows[j]:Hide() end
	picker.content:SetHeight(math.max(1, #list * PICK_ROW_H))
	picker.empty:SetText(#list == 0 and (#all == 0 and "No alts known yet: log in once on each." or "No alt matches what's typed in To:.") or "")
	picker:SetHeight(36 + math.max(1, math.min(#list, PICK_MAX_ROWS)) * PICK_ROW_H)
	picker:ClearAllPoints()
	if win and win.alts then picker:SetPoint("TOPLEFT", win.alts, "BOTTOMLEFT", -4, -2)
	else picker:SetPoint("CENTER") end
	picker:Show()
	picker:Raise()
end
ns.ToggleMailPicker = TogglePicker
ns.HideMailPicker = function() if picker then picker:Hide() end end

-- WHAT: Mailbox opened: show the Mail tasks window beside it every time.
-- WHY:  It holds the Alts button now, so it must be there even when this character has nothing to mail (it then
--       says so, or explains how to import a plan).
local function OnMailboxOpened()
	ShowWindow()
end
-- WHAT: Mailbox closed: hide the list and forget a half-prepared mail.
local function OnMailboxClosed()
	if win then win:Hide() end
	if picker then picker:Hide() end
	prepared = nil
end

-- WHAT: The mailbox counts as opened/closed from any of: the classic MAIL_SHOW / MAIL_CLOSED, the modern client's
--       interaction manager (PLAYER_INTERACTION_MANAGER_FRAME_SHOW/HIDE with the MailInfo pane), or the mailbox
--       frame's own OnHide. WHY: incident-021: on Forever's modern client the list stayed open after the mailbox closed
--       with MAIL_CLOSED alone; DataStore_Mails (maintained for this client) uses the interaction-manager events. Hiding
--       or showing twice is harmless, so all three are used.
local MAIL_PANE = Enum and Enum.PlayerInteractionType and Enum.PlayerInteractionType.MailInfo
if MailFrame and MailFrame.HookScript then pcall(MailFrame.HookScript, MailFrame, "OnHide", OnMailboxClosed) end

local frame = CreateFrame("Frame")
for _, ev in ipairs({ "MAIL_SHOW", "MAIL_CLOSED", "MAIL_SEND_SUCCESS", "BAG_UPDATE_DELAYED",
	"PLAYER_INTERACTION_MANAGER_FRAME_SHOW", "PLAYER_INTERACTION_MANAGER_FRAME_HIDE" }) do pcall(frame.RegisterEvent, frame, ev) end
frame:SetScript("OnEvent", function(_, event, arg1)
	if event == "MAIL_SHOW" or (event == "PLAYER_INTERACTION_MANAGER_FRAME_SHOW" and MAIL_PANE and arg1 == MAIL_PANE) then
		OnMailboxOpened()
	elseif event == "MAIL_CLOSED" or (event == "PLAYER_INTERACTION_MANAGER_FRAME_HIDE" and MAIL_PANE and arg1 == MAIL_PANE) then
		OnMailboxClosed()
	elseif event == "MAIL_SEND_SUCCESS" then
		local plan = Plan()
		if plan and prepared and prepared.kind == "craft" and prepared.complete and sentTo
			and sentTo:lower() == prepared.to:lower() then
			plan.done = plan.done or {}
			plan.done[prepared.id] = true
		end
		prepared = nil
		Refresh()
	elseif event == "BAG_UPDATE_DELAYED" then
		Refresh()
	end
end)
