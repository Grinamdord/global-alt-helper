--[[
Upgrades.lua — asks GearQuest which crafted items would upgrade the current character, and saves the list.

WHAT: A few seconds after login, and after any gear change or level-up, walks GearQuest's candidate list for every
      gear slot of this character, keeps the pieces a profession makes (GearQuest's craft data) that can be traded
      (not Bind on Pickup) and score above what is worn, and saves them to GlobalAltHelper.upgrades[character].
WHY:  The user has one crafter per profession and many alts. GearQuest knows each alt's best gear; this addon knows
      what each crafter can make. Saving GearQuest's crafted upgrades per alt lets the dashboard's Crafting page list
      "what to craft to make each alt better" and pre-fill the craft ticks that drive the mail list.

Alt upgrades on item tooltips (same scan, second list):
WHAT: The scan also saves every tradeable (not Bind on Pickup) piece GearQuest lists for this character that beats
      what is worn, crafted or not, as rec.wants[itemId] = { { slot, gain, nm, sid }, ... }. On any other character,
      hovering an unbound item adds "Alt upgrades" lines under GearQuest's block naming the alts it would upgrade.
WHY:  User request: when a BoE drops or sits on the auction house, see which alt it is for, with the spec GearQuest
      uses for that alt. GearQuest can only score the logged-in character (it reads live equipped gear and loads one
      class's data), so each alt's answer is taken while it is logged in and read back later — no other class's
      5 MB GearQuest data is ever loaded. The gain saved is GearQuest's own green tooltip number (GearScoreArrowDelta).

GearQuest functions used (read from GearQuestForever's own code; all optional — no GearQuest, no list):
  GQ.Data:GetSlotsForClass(classFile)        -> the slot names GearQuest hunts for this character
  GQ.Data:GetCandidatesForSlot(slot)         -> the entries GearQuest lists for the slot (class/level/spec filtered)
  GQ.Data:GearScoreUpgradeDelta(entry, slot) -> (raw gain over worn, compared?)
  GQ.Log:RankListContext(entry) + GQ.Data:GearScoreContext(slot, hand) + GQ.Data:GearScoreArrowDelta(entry, ctx)
                                             -> the green "+N" GearQuest's item tooltip prints
  GQ.Log:CraftedProfession(entry) / CraftSkillNeeded(entry) / CraftBindsOnPickup(entry)
  GQ.Data:GetEntryDisplayName / NormalizeItemName / ItemLinkFullName / SuffixIdFromLink -> "of the Bear" rolls
  GQ.Data:GearScoreTooltipEnabled()          -> GearQuest's own "show score on item tooltips" setting
The scan runs during play, not at logout: equipped gear reads as empty at PLAYER_LOGOUT (step 1 check), and
GearScoreUpgradeDelta compares against the live equipped items.
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["Upgrades.lua"] = true

-- WHAT: Delay after login / gear change before scanning.
-- WHY:  GearQuest builds its own lists just after login, and swapping several pieces fires many events; one scan
--       after things settle is enough. Kept short because the user swaps alts quickly.
local SCAN_DELAY = 3
-- WHAT: Most upgrades kept per slot (best gain first). WHY: The dashboard needs the best few, not GearQuest's whole list.
local PER_SLOT = 5

-- WHAT: Returns GearQuest's add-on table, or nil when it isn't loaded or lacks the functions used here.
-- WHY:  GearQuest is optional; a version without these functions must make this file do nothing rather than error.
local function GearQuest()
	local GQ = _G.GearQuest
	local D, L = GQ and GQ.Data, GQ and GQ.Log
	if not (D and L and D.GetSlotsForClass and D.GetCandidatesForSlot and D.GearScoreUpgradeDelta and L.CraftedProfession) then
		return nil
	end
	return GQ
end

-- WHAT: True while GearQuest is previewing another class, level or faction.
-- WHY:  Its lists then describe the previewed character; saving them would give this alt someone else's upgrades.
local function Previewing(GQ)
	local _, classFile = UnitClass("player")
	local ok, effClass = pcall(GQ.GetEffectiveClass, GQ)
	if ok and effClass and effClass ~= classFile then return true end
	local okL, effLevel = pcall(GQ.GetEffectiveLevel, GQ)
	if okL and effLevel and effLevel ~= UnitLevel("player") then return true end
	return false
end

-- WHAT: The green "+N" GearQuest's own item tooltip would print for this entry on this character, or nil when
--       GearQuest lacks the functions or couldn't compare.
-- WHY:  The alt tooltip lines must show the same number the user is used to from GearQuest. GearScoreUpgradeDelta
--       is the raw pipeline difference (0.04 at low level), a different scale from the tooltip's 0-100 index.
local function ShownGain(GQ, e)
	local D, L = GQ.Data, GQ.Log
	if not (D.GearScoreArrowDelta and D.GearScoreContext) then return nil end
	-- WHAT: Same slot/hand context GearQuest's tooltip uses (weapons share one merged scale).
	local slotName, handKind = e.slot, nil
	if L and L.RankListContext then slotName, handKind = L:RankListContext(e) end
	local ctx = D:GearScoreContext(slotName, handKind)
	local gain = ctx and D:GearScoreArrowDelta(e, ctx)
	return type(gain) == "number" and gain or nil
end

-- WHAT: True unless the entry is known to bind on pickup (or be a quest item).
-- WHY:  The alt tooltip is only for items that can be mailed or bought. Crafts ask GearQuest; other items ask the
--       game (bindType 1 = on pickup, 4 = quest). An item the client hasn't cached yet is kept: the tooltip only ever
--       shows for items whose own tooltip says they are unbound, so a BoP that slips in here is never displayed.
local function Tradeable(GQ, e, crafted)
	if crafted then
		local okB, bop = pcall(GQ.Log.CraftBindsOnPickup, GQ.Log, e)
		return not (okB and bop)
	end
	local getInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo
	if not getInfo then return true end
	local bindType = select(14, getInfo(e.itemId))
	return bindType ~= 1 and bindType ~= 4
end

-- WHAT: Adds one entry to the "wants" list (itemId -> rows) if it is a tradeable upgrade for this character.
-- WHY:  One row per roll of the item: a random-enchant green ("of the Bear") is a different piece from "of the
--       Falcon", so the roll's full name (nm) and suffix id (sid) are kept to match the hovered link later. The same
--       item listed under two slots (main hand / off hand) keeps its best gain.
local function NoteWant(GQ, wants, e, slot, crafted)
	if not Tradeable(GQ, e, crafted) then return end
	local gain = ShownGain(GQ, e)
	if gain == nil then
		-- WHAT: No tooltip number available: fall back to the raw delta just to decide "is it an upgrade".
		-- WHY:  Older GearQuest builds or an uncomparable slot; the line then says "upgrade" without a number.
		local okD, raw = pcall(GQ.Data.GearScoreUpgradeDelta, GQ.Data, e, slot)
		if not (okD and type(raw) == "number" and raw > 0) then return end
	elseif gain <= 0 then
		-- WHY: 0 = wearing it (or a tie, GearQuest prints nothing), negative = downgrade.
		return
	end
	local nm, sid
	if type(e.suffix) == "string" and e.suffix ~= "" then
		local D = GQ.Data
		local okN, name = pcall(D.GetEntryDisplayName, D, e)
		if okN and type(name) == "string" then
			local okZ, norm = pcall(D.NormalizeItemName, D, name)
			nm = ((okZ and type(norm) == "string") and norm or name):lower()
		end
		sid = tonumber(e.suffixId)
		-- WHAT: A roll we can't identify is left out. WHY: Matching it to every roll of the base item would be wrong.
		if not nm and not sid then return end
	end
	local rows = wants[e.itemId]
	if not rows then rows = {}; wants[e.itemId] = rows end
	for _, w in ipairs(rows) do
		if w.nm == nm and w.sid == sid then
			if gain and (not w.gain or gain > w.gain) then w.gain, w.slot = gain, slot end
			return
		end
	end
	rows[#rows + 1] = { slot = slot, gain = gain, nm = nm, sid = sid }
end

-- WHAT: Builds this character's crafted-upgrade list (and the tradeable "wants" list) from GearQuest. Returns the
--       record, or nil if GearQuest is missing or previewing.
-- WHY:  Each slot is wrapped in pcall so one failing lookup can't lose the rest of the list.
local function BuildUpgrades(GQ)
	local D, L = GQ.Data, GQ.Log
	local _, classFile = UnitClass("player")
	local okSlots, slots = pcall(D.GetSlotsForClass, D, classFile)
	if not okSlots or type(slots) ~= "table" then return nil end

	local items, wants, errors = {}, {}, 0
	for _, slot in ipairs(slots) do
		local ok, list = pcall(D.GetCandidatesForSlot, D, slot)
		if ok and type(list) == "table" then
			local found = {}
			for _, e in ipairs(list) do
				local okP, prof = pcall(L.CraftedProfession, L, e)
				local crafted = okP and type(prof) == "string" and prof ~= ""
				-- WHAT: Every listed piece is checked for the alt tooltip, crafted or not (own pcall: a bad entry only
				--       loses itself).
				if e.itemId then pcall(NoteWant, GQ, wants, e, slot, crafted) end
				-- WHAT: Only crafts with a named profession. WHY: GearQuest files a few odd items (e.g. "The 1 Ring") as
				--       profession sources with a blank profession; no crafter could ever make those.
				if crafted and e.itemId then
					-- WHAT: Bind-on-pickup crafts can't be mailed from the crafter to the alt, so they're skipped.
					local okB, bop = pcall(L.CraftBindsOnPickup, L, e)
					if not (okB and bop) then
						local okD, gain, compared = pcall(D.GearScoreUpgradeDelta, D, e, slot)
						-- WHAT: Keep real upgrades (gain > 0) and pieces GearQuest couldn't compare (gain nil).
						-- WHY:  0 is "already wearing it"; negative is a downgrade. Unknown stays, shown as "?".
						if okD and (gain == nil or gain > 0) then
							local okS, skill = pcall(L.CraftSkillNeeded, L, e)
							found[#found + 1] = {
								slot = slot,
								item = e.itemId,
								prof = prof,
								skill = okS and skill or nil,
								-- WHAT: Two decimals. WHY: Low-level gains are tiny (0.04); one decimal saved real upgrades as 0.
								gain = gain and math.floor(gain * 100 + 0.5) / 100 or nil,
								empty = (gain ~= nil and compared == false) or nil, -- WHY: "fills an empty slot"
							}
						end
					end
				end
			end
			-- WHAT: Best gain first; unknown gains after known ones. Then keep the top PER_SLOT.
			table.sort(found, function(a, b)
				if (a.gain == nil) ~= (b.gain == nil) then return a.gain ~= nil end
				if a.gain and b.gain and a.gain ~= b.gain then return a.gain > b.gain end
				return a.item < b.item
			end)
			-- WHAT: The same item can be listed for one slot twice (level bands); keep its first (best) row.
			local seen, kept = {}, 0
			for _, u in ipairs(found) do
				if not seen[u.item] and kept < PER_SLOT then
					seen[u.item] = true
					kept = kept + 1
					items[#items + 1] = u
					if ns.NoteItemName then pcall(ns.NoteItemName, u.item) end
				end
			end
		else
			errors = errors + 1
		end
	end
	return { items = items, wants = wants, slots = #slots, errors = errors > 0 and errors or nil }
end

-- WHAT: Saves this character's upgrade list (with name, colour, level and time) into GlobalAltHelper.upgrades.
local function ScanUpgrades()
	local GQ = GearQuest()
	if not GQ or Previewing(GQ) then return end
	local started = debugprofilestop and debugprofilestop()
	local rec = BuildUpgrades(GQ)
	if not rec then return end
	local db = ns.InitDB()
	local _, classFile = UnitClass("player")
	rec.name = (GetUnitName and GetUnitName("player")) or UnitName("player")
	rec.classColor = ns.GetClassColorHex(classFile)
	rec.level = UnitLevel("player")
	-- WHAT: Realm and faction. WHY: The alt tooltip only names characters the item can be mailed to (same realm and
	--       faction, user choice).
	rec.realm = GetRealmName and GetRealmName() or nil
	rec.faction = UnitFactionGroup and UnitFactionGroup("player") or nil
	-- WHAT: The class and the spec GearQuest is using (e.g. "fury", "holy", "bear").
	-- WHY:  The dashboard suggests elixirs by spec (user request): a holy paladin wants mana, a retribution one strength.
	rec.classFile = classFile
	local okSpec, spec = pcall(GQ.GetEffectiveSpec, GQ)
	rec.spec = okSpec and type(spec) == "string" and spec or nil
	rec.scanned = time()
	-- WHAT: How long the scan took, in ms. WHY: Lets a slow scan be spotted from the saved file without in-game tools.
	if started then rec.ms = math.floor(debugprofilestop() - started + 0.5) end
	db.upgrades[ns.GetCharacterKey()] = rec
end
ns.ScanUpgrades = ScanUpgrades

-- ---------------------------------------------------------------------------------------------
-- Alt upgrades on item tooltips
-- ---------------------------------------------------------------------------------------------

-- WHAT: The game's own "this item is bound" tooltip lines (localized globals; ones a client lacks are skipped).
-- WHY:  User choice: unbound items only. Reading the item's own tooltip covers bags, bank, auction house, vendors and
--       loot alike, including a BoE already equipped once (it then says "Soulbound"). BoP loot says "Binds when
--       picked up" and is skipped too: it can never reach an alt.
local BOUND_TEXT = {}
for _, g in ipairs({ "ITEM_SOULBOUND", "ITEM_BIND_ON_PICKUP", "ITEM_ACCOUNTBOUND", "ITEM_BNETACCOUNTBOUND",
	"ITEM_BIND_TO_ACCOUNT", "ITEM_BIND_TO_BNETACCOUNT", "ITEM_BIND_QUEST" }) do
	local text = _G[g]
	if type(text) == "string" and text ~= "" then BOUND_TEXT[text] = true end
end

-- WHAT: True when any line of the tooltip is one of the bound texts.
-- WHY:  The post-call data carries the lines (data.lines[i].leftText); older hooks fall back to the named font strings.
local function TooltipSaysBound(tooltip, data)
	if data and type(data.lines) == "table" then
		for _, line in ipairs(data.lines) do
			if line.leftText and BOUND_TEXT[line.leftText] then return true end
		end
		return false
	end
	local name = tooltip.GetName and tooltip:GetName()
	for i = 1, (tooltip.NumLines and tooltip:NumLines() or 0) do
		local fs = name and _G[name .. "TextLeft" .. i]
		local text = fs and fs:GetText()
		if text and BOUND_TEXT[text] then return true end
	end
	return false
end

-- WHAT: Display label for GearQuest's spec id ("marksmanship" -> "Marksmanship"), using GearQuest's own labels.
local function SpecLabel(GQ, classFile, spec)
	if not spec then return nil end
	if GQ and GQ.Spec and GQ.Spec.GetOptions and classFile then
		local ok, opts = pcall(GQ.Spec.GetOptions, GQ.Spec, classFile)
		if ok and type(opts) == "table" then
			for _, o in ipairs(opts) do
				if o.id == spec and type(o.label) == "string" then return o.label end
			end
		end
	end
	-- WHAT: Fallback: "beast_mastery" -> "Beast Mastery".
	return (spec:gsub("_", " "):gsub("(%a)(%w*)", function(a, b) return a:upper() .. b end))
end

-- WHAT: Display label for GearQuest's slot name ("Finger" -> GearQuest's own label when it has one).
local function SlotLabel(GQ, slot)
	if GQ and GQ.Data and GQ.Data.SlotLabel then
		local ok, label = pcall(GQ.Data.SlotLabel, GQ.Data, slot)
		if ok and type(label) == "string" and label ~= "" then return label end
	end
	return slot
end

-- WHAT: True when a saved wants row is the same piece as the hovered link (same roll for random-enchant greens).
-- WHY:  Rows without a roll match any link of the item; a rolled row needs the link's full name or suffix id.
local function RowMatchesLink(GQ, w, link)
	if not w.nm and not w.sid then return true end
	if not link then return false end
	local D = GQ and GQ.Data
	if w.nm and D and D.ItemLinkFullName then
		local ok, full = pcall(D.ItemLinkFullName, D, link)
		if ok and type(full) == "string" and full:lower() == w.nm then return true end
	elseif w.nm then
		local full = link:match("%[(.-)%]")
		if full and full:lower() == w.nm then return true end
	end
	if w.sid and D and D.SuffixIdFromLink then
		local ok, sid = pcall(D.SuffixIdFromLink, D, link)
		if ok and sid == w.sid then return true end
	end
	return false
end

-- WHAT: The alts (other than the current character) this item would upgrade: same realm and faction, not ignored,
--       best matching row each. Returns a list of { name, color, spec, slot, gain } sorted best gain first.
-- WHY:  Same realm + faction = can be mailed (user choice); ignored characters (bank alts) are left out (user choice).
--       Realm/faction fall back to the character's dashboard entry for lists saved before they were recorded.
-- anyRoll: match every roll of the item (for `/gah alts <id>`, where there is no link to tell rolls apart).
local function AltsWanting(GQ, itemId, link, anyRoll)
	local db = ns.InitDB()
	local me = ns.GetCharacterKey()
	local myRealm = GetRealmName and GetRealmName() or nil
	local myFaction = UnitFactionGroup and UnitFactionGroup("player") or nil
	local out = {}
	for key, rec in pairs(db.upgrades) do
		local rows = key ~= me and not db.ignored[key] and type(rec.wants) == "table" and rec.wants[itemId]
		if rows then
			local char = db.characters[key] or {}
			local realm, faction = rec.realm or char.realm, rec.faction or char.faction
			if realm == myRealm and faction == myFaction then
				local best
				for _, w in ipairs(rows) do
					if (anyRoll or RowMatchesLink(GQ, w, link)) and (not best or (w.gain or 0) > (best.gain or 0)) then best = w end
				end
				if best then
					out[#out + 1] = { name = rec.name or key, color = rec.classColor, gain = best.gain, roll = best.nm,
						spec = SpecLabel(GQ, rec.classFile, rec.spec), slot = SlotLabel(GQ, best.slot) }
				end
			end
		end
	end
	table.sort(out, function(a, b)
		if (a.gain or 0) ~= (b.gain or 0) then return (a.gain or 0) > (b.gain or 0) end
		return a.name < b.name
	end)
	return out
end

-- WHAT: Adds the "Alt upgrades" lines to an item tooltip: "Name (Spec)" in class colour on the left, "Slot +N" in
--       green on the right. Nothing is added when no alt wants the item.
-- WHY:  Placed right after GearQuest's own block (GearQuest loads first, so its post-call runs first) and only when
--       GearQuest's "show score on item tooltips" is on, so the alt lines appear exactly when GearQuest's do (user
--       choice). Compare tooltips (the equipped piece shown beside) are skipped. Errors are swallowed by the caller.
-- WHAT: Where the last item tooltip's alt check stopped ({ item, reason }), for `/gah alts`.
-- WHY:  The tooltip hook fails silently by design (pcall, no chat spam); this lets the user see why no lines showed.
local lastCheck = { reason = "no item tooltip seen since login" }

local function AddAltLines(tooltip, data)
	local function stop(reason, item) lastCheck = { reason = reason, item = item } end
	if ns.InitDB().config.altUpgradeTooltip == false then return stop("turned off (config.altUpgradeTooltip)") end
	if not tooltip.AddLine then return stop("tooltip can't take lines") end
	local GQ = GearQuest()
	if not GQ then return stop("GearQuest not loaded") end
	local D = GQ.Data
	if D.GearScoreTooltipEnabled and not D:GearScoreTooltipEnabled() then return stop("GearQuest's score tooltips are off") end
	if D.IsShoppingTooltip and D:IsShoppingTooltip(tooltip) then return stop("compare tooltip (skipped)") end
	local link = D.LinkFromTooltipData and D:LinkFromTooltipData(data)
	if (not link or link == "") and tooltip.GetItem then link = select(2, tooltip:GetItem()) end
	local itemId = (data and type(data.id) == "number" and data.id) or (link and tonumber(link:match("item:(%d+)")))
	if not itemId then return stop("no item id on the tooltip") end
	if TooltipSaysBound(tooltip, data) then return stop("item is bound", link or itemId) end
	local alts = AltsWanting(GQ, itemId, link)
	if #alts == 0 then return stop("no alt's list has this item", link or itemId) end
	stop("shown for " .. #alts .. " alt(s)", link or itemId)
	tooltip:AddLine(" ")
	tooltip:AddLine("|cffffd100Alt upgrades|r")
	for _, a in ipairs(alts) do
		local who = (a.color and ("|cff" .. a.color .. a.name .. "|r") or a.name) .. (a.spec and (" |cffb0b0b0(" .. a.spec .. ")|r") or "")
		local what = (a.slot or "") .. "  " .. (a.gain and string.format("|cff00ff00+%d|r", math.floor(a.gain + 0.5)) or "|cff00ff00upgrade|r")
		tooltip:AddDoubleLine(who, what, 1, 1, 1, 1, 1, 1)
	end
end
ns._AltUpgrades = { AltsWanting = AltsWanting, AddAltLines = AddAltLines, TooltipSaysBound = TooltipSaysBound }

-- WHAT: A clickable chat link for an item id (the real link when the client has the item cached).
-- WHY:  Clicking it opens the item's tooltip (ItemRefTooltip), which runs the same hook as hovering, so the user can
--       test the alt lines without owning the item.
local function ChatLink(itemId)
	local getInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo
	local link = getInfo and select(2, getInfo(itemId))
	return link or ("|cffffffff|Hitem:" .. itemId .. "|h[item " .. itemId .. "]|h|r")
end

-- WHAT: `/gah alts [item link or id]`: explains the alt-upgrade tooltip from the current character. Without an item:
--       each saved list and whether it counts here (and why not), a few test links, and where the last tooltip check
--       stopped. With an item: which alts it would upgrade, or why none.
-- WHY:  User report: no alt lines seen in game. The hook is silent by design, so this is the in-game way to see
--       whether the lists exist, which filter drops an alt, and whether the tooltip hook runs at all.
local function DiagnoseAlts(arg)
	local P = ns.Print
	local GQ = GearQuest()
	if not GQ then P("Alt upgrades: GearQuest isn't loaded (or lacks the functions used), so nothing can be shown.") return end
	local D = GQ.Data
	if not (TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall) then
		P("Alt upgrades: this client has no TooltipDataProcessor, so the lines can't be added to tooltips.")
	end
	if D.GearScoreTooltipEnabled and not D:GearScoreTooltipEnabled() then
		P("Alt upgrades: GearQuest's score tooltips are turned off; alt lines follow that setting.")
	end
	if ns.InitDB().config.altUpgradeTooltip == false then P("Alt upgrades: turned off (config.altUpgradeTooltip = false).") end

	local itemId = arg and (tonumber(arg) or tonumber(arg:match("item:(%d+)")))
	if itemId then
		local link = arg:find("|H", 1, true) and arg or nil
		-- WHAT: A bare id has no roll, so every roll counts and each line names the roll the alt wants.
		local alts = AltsWanting(GQ, itemId, link, not link)
		if #alts == 0 then
			P("Alt upgrades: no alt (same realm and faction, not ignored) has " .. (link or ChatLink(itemId)) ..
				(link and " (this roll)" or "") .. " on its list.")
		end
		for _, a in ipairs(alts) do
			P(string.format("  %s (%s): %s %s%s", a.name, a.spec or "?", a.slot or "?",
				a.gain and ("+" .. math.floor(a.gain + 0.5)) or "upgrade", a.roll and (" — wants \"" .. a.roll .. "\"") or ""))
		end
		return
	end

	local db = ns.InitDB()
	local me = ns.GetCharacterKey()
	local myRealm = GetRealmName and GetRealmName() or nil
	local myFaction = UnitFactionGroup and UnitFactionGroup("player") or nil
	local samples, any = {}, false
	for key, rec in pairs(db.upgrades) do
		any = true
		local char = db.characters[key] or {}
		local n, best, bestGain = 0, nil, -1
		for id, rows in pairs(type(rec.wants) == "table" and rec.wants or {}) do
			n = n + 1
			for _, w in ipairs(rows) do
				if not w.nm and not w.sid and (w.gain or 0) > bestGain then best, bestGain = id, w.gain or 0 end
			end
		end
		local why
		if key == me then why = "this character"
		elseif db.ignored[key] then why = "ignored"
		elseif type(rec.wants) ~= "table" then why = "no list yet: log in to it once"
		elseif (rec.realm or char.realm) ~= myRealm then why = "other realm"
		elseif (rec.faction or char.faction) ~= myFaction then why = "other faction"
		end
		P(string.format("  %s: %d items%s", rec.name or key, n, why and (" — not used: " .. why) or ""))
		if not why and best and #samples < 3 then samples[#samples + 1] = ChatLink(best) end
	end
	if not any then P("Alt upgrades: no lists saved yet. Log in to each alt (with GearQuest) and wait a few seconds.") end
	if #samples > 0 then P("Test: click one of these, its tooltip should list alts: " .. table.concat(samples, " ")) end
	P("Last item tooltip: " .. lastCheck.reason .. (lastCheck.item and (" — " .. (type(lastCheck.item) == "number" and ChatLink(lastCheck.item) or lastCheck.item)) or ""))
end
ns.DiagnoseAlts = DiagnoseAlts

-- WHAT: Hook item tooltips with the modern post-call (same hook Crafting.lua and GearQuest use on Forever).
-- WHY:  OnTooltipSetItem taints bag buttons (GearQuest's own note: vendor right-click sells get blocked), so the
--       post-call is the only hook used; clients without it simply get no alt lines.
if TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall and Enum and Enum.TooltipDataType then
	TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, function(tooltip, data)
		-- WHAT: An error never reaches the game's tooltip; it is kept for `/gah alts` instead.
		local ok, err = pcall(AddAltLines, tooltip, data)
		if not ok then lastCheck = { reason = "error: " .. tostring(err) } end
	end)
end

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------

-- WHAT: Event frame: rescan after login, gear changes, level-ups and spec changes.
local frame = CreateFrame("Frame")
for _, ev in ipairs({ "PLAYER_ENTERING_WORLD", "PLAYER_EQUIPMENT_CHANGED", "PLAYER_LEVEL_UP",
	"ACTIVE_TALENT_GROUP_CHANGED", "CHARACTER_POINTS_CHANGED" }) do
	pcall(frame.RegisterEvent, frame, ev)
end
-- WHAT: One pending scan at a time; a newer event pushes it back. WHY: Equipping a set fires one event per piece.
local token = 0
frame:SetScript("OnEvent", function()
	token = token + 1
	local mine = token
	C_Timer.After(SCAN_DELAY, function()
		if mine == token then pcall(ScanUpgrades) end
	end)
end)
