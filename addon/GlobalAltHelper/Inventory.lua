--[[
Inventory.lua — remembers what each character carries (bags) and stores (bank), and the names of crafting materials.

WHAT: Saves item counts into GlobalAltHelper.inventory[charKey] = { name, classColor, bags = {[itemID] = n},
      bank = {[itemID] = n}, money (copper, with each bag read), bagsAt, bankAt, bagsBound / bankBound = {[itemID] = true} (soulbound), mail = {[itemID] = n},
      mailAt, incoming = { {from, at, items} } }, plus material names into GlobalAltHelper.itemNames[itemID] and item
      types into GlobalAltHelper.itemInfo[itemID] = { c, sc }. `mail` is the mailbox as last read; `incoming` is what
      the user's other characters mailed to this one since then.
WHY:  The crafting feature has to know who holds the materials: the bank alt mails them to the crafters, and the
      dashboard's Crafting page builds that mail list. The dashboard can't look item names up itself, so the names of
      materials are saved alongside.

When (verified on WoW: Forever 1.60.1, see .claude/memory/decisions.md 2026-11-27):
  - Bags read as EMPTY at logout, so they're saved during play: after login and whenever bags change.
  - The bank can only be listed while the bank window is open; it's saved then, and again on every change while open.
  - Bank = Enum.BagIndex.CharacterBankTab_1..9 (container 6 had 48 slots). Container -1 is the KEYRING on this client.
  - The mailbox, like the bank, can only be read while it's open (MAIL_INBOX_UPDATE); sent mail is noted on the
    recipient when the server confirms it (MAIL_SEND_SUCCESS). Not yet verified on Forever.
Ignored characters are included on purpose: the user's bank alt is ignored on the dashboard but holds the materials.
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["Inventory.lua"] = true

-- WHAT: Wait after the last bag event before re-reading. WHY: Looting/sorting fires bursts of BAG_UPDATE_DELAYED.
local SCAN_DELAY = 1

-- WHAT: The character's own bag containers: backpack + 4 bags (+ the reagent bag where the client has one).
local function BagContainers()
	local list = { 0, 1, 2, 3, 4 }
	if Enum and Enum.BagIndex and Enum.BagIndex.ReagentBag then list[#list + 1] = Enum.BagIndex.ReagentBag end
	return list
end
-- WHAT: Shared with MailTasks.lua. WHY: incident-020: the checklist had its own 0..4 loop and missed the reagent
--       (profession) bag, e.g. a skinning bag's leather; one list keeps "the character's bags" the same everywhere.
ns.BagContainers = BagContainers

-- WHAT: The bank's containers on this client.
-- WHY:  Forever (and current Retail) number the character bank as tabs (Enum.BagIndex.CharacterBankTab_N); older
--       clients used BANK_CONTAINER plus bank bags after the bag slots. Account-wide (warband) tabs are left out: they
--       aren't one character's materials and had no slots on Forever.
local function BankContainers()
	local list = {}
	local idx = Enum and Enum.BagIndex
	for i = 1, 9 do
		local id = idx and idx["CharacterBankTab_" .. i]
		if id then list[#list + 1] = id end
	end
	if #list == 0 and BANK_CONTAINER then
		list[1] = BANK_CONTAINER
		for i = (NUM_BAG_SLOTS or 4) + 1, (NUM_BAG_SLOTS or 4) + (NUM_BANKBAGSLOTS or 0) do list[#list + 1] = i end
	end
	return list
end

-- WHAT: Notes an item's type (item class / subclass, from the game's instant info: no server request) in
--       db.itemInfo[itemID] = { c, sc }, and the names of trade goods.
-- WHY:  The dashboard's storage rules work by type ("Metal & Stone" -> the mining alt), and it can't look types up
--       itself. Names are saved for trade goods (class 7) so the storage mail list can name them.
local function NoteItemType(itemID)
	local db = ns.InitDB()
	db.itemInfo = db.itemInfo or {}
	if db.itemInfo[itemID] then return end
	local f = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
	if not f then return end
	local ok, id, _, _, _, _, classID, subClassID = pcall(f, itemID)
	if ok and id and classID then
		db.itemInfo[itemID] = { c = classID, sc = subClassID }
		if classID == 7 and ns.NoteItemName then pcall(ns.NoteItemName, itemID) end
	end
end

-- WHAT: Totals every item in the given containers: { [itemID] = count }, plus { [itemID] = true } for items that are
--       soulbound in any of their stacks.
-- WHY:  The crafting math only needs "how many of X", not which slot holds them. Soulbound items can't be mailed, so
--       the storage mail list must leave them out.
local function CountContainers(containers)
	local C = C_Container
	local counts, bound, slots = {}, {}, 0
	for _, bag in ipairs(containers) do
		local okN, n = pcall(C.GetContainerNumSlots, bag)
		n = okN and n or 0
		slots = slots + n
		for slot = 1, n do
			local okI, info = pcall(C.GetContainerItemInfo, bag, slot)
			if okI and type(info) == "table" and info.itemID then
				counts[info.itemID] = (counts[info.itemID] or 0) + (info.stackCount or 1)
				if info.isBound then bound[info.itemID] = true end
				pcall(NoteItemType, info.itemID)
			end
		end
	end
	return counts, slots, bound
end

-- WHAT: The current character's inventory record, created with its display name and colour on first use.
-- WHY:  The bank alt may never have a dashboard save (it's ignored), so the record carries its own name.
local function Record()
	local db = ns.InitDB()
	db.inventory = db.inventory or {}
	local key = ns.GetCharacterKey()
	local r = db.inventory[key] or {}
	db.inventory[key] = r
	local _, classFile = UnitClass("player")
	r.name = (GetUnitName and GetUnitName("player")) or UnitName("player")
	r.classColor = ns.GetClassColorHex(classFile)
	-- WHAT: The faction too. WHY: Mail never crosses factions, and a hidden bank alt has no dashboard record to read it from.
	r.faction = (UnitFactionGroup and UnitFactionGroup("player")) or r.faction
	return r
end

-- WHAT: Saves the bags. A read with zero slots is ignored.
-- WHY:  Zero slots means the bags aren't loaded (as at logout); saving it would wipe the real contents.
local function ScanBags()
	local counts, slots, bound = CountContainers(BagContainers())
	if slots == 0 then return end
	local r = Record()
	r.bags, r.bagsAt, r.bagsBound = counts, time(), next(bound) and bound or nil
	-- WHAT: The character's gold (in copper) with each bag read.
	-- WHY:  Hidden (ignored) characters get no dashboard save, so their gold was never recorded and the dashboard's gold
	--       total left out bank alts hidden before their first save (user report). The inventory record is kept for
	--       every character, hidden ones included.
	local okM, money = pcall(GetMoney)
	if okM and type(money) == "number" then r.money = money end
end

local bankOpen = false
-- WHAT: Saves the bank, only while it's open (and only if it reports slots, for the same reason as the bags).
local function ScanBank()
	if not bankOpen then return end
	local counts, slots, bound = CountContainers(BankContainers())
	if slots == 0 then return end
	local r = Record()
	r.bank, r.bankAt, r.bankBound = counts, time(), next(bound) and bound or nil
end

-- ---------------------------------------------------------------------------------------------
-- Mail: what waits in each mailbox, and what was sent but not seen arriving yet
-- ---------------------------------------------------------------------------------------------
-- WHY: User request: once the bank alt has mailed the materials, the dashboard must stop asking for them. Items in a
--      mailbox are in nobody's bags, so without this the list keeps asking until the crafter collects the mail.
-- Saved as inventory[key].mail = {[itemID] = n} + mailAt (read while the mailbox is open), and
-- inventory[recipientKey].incoming = { { from, at, items = {[itemID] = n} } } (written by the sender's session).

-- WHAT: Most incoming records kept per character. WHY: A character that never opens its mailbox mustn't grow forever.
local MAX_INCOMING = 50

-- WHAT: An attachment's item ID and count from a Get*MailItem result, with the item link as fallback.
-- WHY:  Current clients return (name, itemID, texture, count, ...); very old ones (name, texture, count, ...) with no
--       ID, so the ID then comes from the link and the count from the third value.
local function AttachmentOf(name, second, third, fourth, linkFn)
	if not name then return nil end
	if type(second) == "number" then return second, fourth or 1 end
	local link = linkFn and linkFn()
	local id = type(link) == "string" and tonumber(link:match("item:(%d+)"))
	return id, third or 1
end

local mailOpen = false
-- WHAT: Saves every item attached to the mail in the open mailbox, and clears the "sent to this character" records.
-- WHY:  Once the mailbox has been read, anything sent earlier is either in it (counted here) or already collected (now
--       in the bags), so keeping the sent records would count it twice. Only read while open: it lists nothing otherwise.
local function ScanInbox()
	if not mailOpen or not GetInboxNumItems then return end
	local counts = {}
	local perMail = ATTACHMENTS_MAX_RECEIVE or 16
	for i = 1, (GetInboxNumItems() or 0) do
		for j = 1, perMail do
			local ok, name, b, cnt, d = pcall(GetInboxItem, i, j)
			if ok then
				local id, n = AttachmentOf(name, b, cnt, d, GetInboxItemLink and function() return GetInboxItemLink(i, j) end)
				if id then counts[id] = (counts[id] or 0) + n end
			end
		end
	end
	local r = Record()
	r.mail, r.mailAt, r.incoming = counts, time(), nil
end

-- WHAT: The saved key for a typed mail recipient ("Name" or "Name-Realm"), only if it's one of the user's characters.
-- WHY:  Mail to a friend isn't the user's stock. A name without a realm is on the sender's realm; the match ignores
--       case because the recipient box takes "name" as well as "Name".
local function RecipientKey(recipient)
	if type(recipient) ~= "string" or recipient == "" then return nil end
	local name, realm = recipient:match("^([^%-]+)%-?(.*)$")
	if not name then return nil end
	if realm == "" then realm = ns.GetCharacterKey():match("%-(.+)$") or "" end
	local want = (name .. "-" .. realm:gsub("%s", "")):lower()
	local db = ns.InitDB()
	for _, t in ipairs({ db.inventory, db.characters, db.crafters }) do
		for key in pairs(t or {}) do
			if type(key) == "string" and key:lower() == want then return key end
		end
	end
	return nil
end

-- WHAT: The items in the send-mail attachment slots right now, or nil when there are none.
local function ReadAttachments()
	if not GetSendMailItem then return nil end
	local items, any = {}, false
	for i = 1, (ATTACHMENTS_MAX_SEND or 12) do
		local name, b, cnt, d = GetSendMailItem(i)
		local id, n = AttachmentOf(name, b, cnt, d, GetSendMailItemLink and function() return GetSendMailItemLink(i) end)
		if id then items[id] = (items[id] or 0) + n; any = true end
	end
	return any and items or nil
end

-- WHAT: The last non-empty attachment list (updated on every MAIL_SEND_INFO_UPDATE) and the mail waiting for the
--       server's answer. WHY: The SendMail hook runs after the call; if a client empties the slots by then, the
--       snapshot still has what was attached.
local lastAttached, pendingSend = nil, nil
local function CaptureSend(recipient)
	local items = ReadAttachments() or lastAttached
	pendingSend = items and { to = recipient, items = items } or nil
	lastAttached = nil
end

-- WHAT: The mail went out: note its items on the recipient as incoming. WHY: The server only confirms with
--       MAIL_SEND_SUCCESS; a failed send (MAIL_FAILED) must not count.
local function CommitSend()
	local p = pendingSend
	pendingSend = nil
	if not p then return end
	local key = RecipientKey(p.to)
	if not key or key == ns.GetCharacterKey() then return end
	local db = ns.InitDB()
	local r = db.inventory[key]
	if not r then
		-- WHAT: First record for a character never counted: just its name. WHY: Bags stay "not counted yet" (incident-008).
		local ch = db.characters and db.characters[key]
		r = { name = (ch and ch.name) or key:match("^[^-]+"), classColor = ch and ch.classColor, faction = ch and ch.faction }
		db.inventory[key] = r
	end
	r.incoming = r.incoming or {}
	table.insert(r.incoming, { from = ns.GetCharacterKey(), at = time(), items = p.items })
	while #r.incoming > MAX_INCOMING do table.remove(r.incoming, 1) end
end

-- WHAT: SendMail is hooked (runs after it), not replaced. WHY: hooksecurefunc never taints Blizzard's mail frame.
if hooksecurefunc then
	hooksecurefunc("SendMail", function(recipient) pcall(CaptureSend, recipient) end)
end

-- ---------------------------------------------------------------------------------------------
-- Item names (for the dashboard)
-- ---------------------------------------------------------------------------------------------

-- WHAT: Item IDs whose name was requested from the server and hasn't arrived yet.
local pendingNames = {}

-- WHAT: Saves an item's name, asking the game to load it first if it isn't cached yet.
-- WHY:  Names arrive asynchronously for items this session hasn't seen; GET_ITEM_INFO_RECEIVED completes them.
function ns.NoteItemName(itemID)
	if type(itemID) ~= "number" then return end
	local db = ns.InitDB()
	db.itemNames = db.itemNames or {}
	if db.itemNames[itemID] then return end
	local name = (C_Item and C_Item.GetItemNameByID and C_Item.GetItemNameByID(itemID)) or (GetItemInfo and GetItemInfo(itemID))
	if type(name) == "string" and name ~= "" then
		db.itemNames[itemID] = name
	else
		pendingNames[itemID] = true
		if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, itemID) end
	end
end

-- WHAT: An item's display name for the tooltip: saved name, else the game's, else "item <id>".
function ns.ItemName(itemID)
	local db = ns.InitDB()
	local saved = db.itemNames and db.itemNames[itemID]
	if saved then return saved end
	local name = (C_Item and C_Item.GetItemNameByID and C_Item.GetItemNameByID(itemID)) or (GetItemInfo and GetItemInfo(itemID))
	return (type(name) == "string" and name ~= "") and name or ("item " .. itemID)
end

-- ---------------------------------------------------------------------------------------------
-- Who holds what (used by the tooltip in Crafting.lua)
-- ---------------------------------------------------------------------------------------------

-- WHAT: How many of an item waits in one character's mailbox: read there, plus sent to it since.
function ns.InMailOf(key, itemID)
	local inv = ns.InitDB().inventory
	local r = inv and inv[key]
	if not r then return 0 end
	local n = (r.mail and r.mail[itemID]) or 0
	for _, m in ipairs(r.incoming or {}) do n = n + ((m.items and m.items[itemID]) or 0) end
	return n
end

-- WHAT: How many of an item one character has: bags + bank + mailbox.
-- WHY:  Any of these counts as "has it" for crafting; mailed items only need collecting.
function ns.HeldBy(key, itemID)
	local inv = ns.InitDB().inventory
	local r = inv and inv[key]
	if not r then return 0 end
	return ((r.bags and r.bags[itemID]) or 0) + ((r.bank and r.bank[itemID]) or 0) + ns.InMailOf(key, itemID)
end

-- WHAT: A character's faction: dashboard record, else bag record, else the storage role it fills; nil when not known.
function ns.FactionOf(key)
	local db = ns.InitDB()
	local ch, inv = db.characters and db.characters[key], db.inventory and db.inventory[key]
	local f = (ch and ch.faction) or (inv and inv.faction)
	if f then return f end
	for faction, roles in pairs((ns.StorageRoles and ns.StorageRoles(db)) or (db.mailPlan and db.mailPlan.roles) or {}) do
		for _, k in pairs(roles) do if k == key then return faction end end
	end
	return nil
end

-- WHAT: Every character holding an item: list of { key, name, color, count }, largest stack first. With `forKey`, only
--       characters that can mail it (one whose faction isn't known is kept).
-- WHY:  Mail never crosses factions: the other side's stock is no help to this crafter.
function ns.Holders(itemID, forKey)
	local side = forKey and ns.FactionOf(forKey)
	local list = {}
	for key, r in pairs(ns.InitDB().inventory or {}) do
		local n = ns.HeldBy(key, itemID)
		local f = side and ns.FactionOf(key)
		if n > 0 and (not f or f == side) then list[#list + 1] = { key = key, name = r.name or key, color = r.classColor, count = n } end
	end
	table.sort(list, function(a, b) return a.count > b.count end)
	return list
end

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------

local frame = CreateFrame("Frame")
-- NOTE: Registering an event the client lacks raises an error, so each is guarded.
-- WHY (PLAYER_MONEY): Gold changes without a bag change (vendor sale, mail money); it triggers the same bag read,
--       which saves the new amount.
for _, ev in ipairs({ "PLAYER_ENTERING_WORLD", "BAG_UPDATE_DELAYED", "BANKFRAME_OPENED", "BANKFRAME_CLOSED",
	"PLAYERBANKSLOTS_CHANGED", "GET_ITEM_INFO_RECEIVED", "MAIL_SHOW", "MAIL_CLOSED", "MAIL_INBOX_UPDATE",
	"MAIL_SEND_INFO_UPDATE", "MAIL_SEND_SUCCESS", "MAIL_FAILED", "PLAYER_MONEY" }) do
	pcall(frame.RegisterEvent, frame, ev)
end
local scanPending = false
-- WHAT: One bag (and, if open, bank) read after a burst of events. Errors are contained.
local function ScheduleScan()
	if scanPending then return end
	scanPending = true
	C_Timer.After(SCAN_DELAY, function()
		scanPending = false
		pcall(ScanBags)
		pcall(ScanBank)
	end)
end
frame:SetScript("OnEvent", function(_, event, arg1)
	if event == "BANKFRAME_OPENED" then
		bankOpen = true
		ScheduleScan()
	elseif event == "BANKFRAME_CLOSED" then
		-- WHAT: Stop bank reads once it's closed. WHY: The bank's containers read as empty away from it.
		bankOpen = false
	elseif event == "MAIL_SHOW" then
		-- WHAT: Mailbox open. WHY: The inbox list arrives with MAIL_INBOX_UPDATE; reading it now could see it empty.
		mailOpen = true
	elseif event == "MAIL_CLOSED" then
		mailOpen = false
		lastAttached, pendingSend = nil, nil
	elseif event == "MAIL_INBOX_UPDATE" then
		-- WHAT: Inbox listed or changed (mail taken): re-read it. Taken items then show in the bags via BAG_UPDATE.
		pcall(ScanInbox)
	elseif event == "MAIL_SEND_INFO_UPDATE" then
		local ok, items = pcall(ReadAttachments)
		lastAttached = ok and items or nil
	elseif event == "MAIL_SEND_SUCCESS" then
		pcall(CommitSend)
	elseif event == "MAIL_FAILED" then
		pendingSend = nil
	elseif event == "GET_ITEM_INFO_RECEIVED" then
		-- WHAT: A requested material name has loaded: save it.
		if arg1 and pendingNames[arg1] then pendingNames[arg1] = nil; pcall(ns.NoteItemName, arg1) end
	else
		ScheduleScan()
	end
end)
