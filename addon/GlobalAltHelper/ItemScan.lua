--[[
ItemScan.lua — builds the item database behind the dashboard's Sets page.

WHAT: `/gah scanitems` walks every item ATT knows, keeps the wearable ones (armour, weapons, shirts, tabards),
      and saves for each: name, quality, slot, armour/weapon type, item level, required level, the game's item-set
      number (bonus sets only), icon, transmog appearance, whether the account has collected that appearance, and
      ATT's "where it comes from" path. Progress is printed in chat; there is no window.
WHY:  User request: a database of every item set (including white/green sets without a set bonus) with how much of
      each set the account has collected, shown on the website. Forever has the Retail-style transmog collection, so
      "collected" means the account can transmog to that look (the user's "ever had": selling the item doesn't undo it).
      The user wants nothing visual in game; the addon only gathers data and the dashboard groups items into sets.

Data: GlobalAltHelper.itemDB = {
        items = { [itemID] = { n, q, e, c, sc, il, rl, set, ic, ap, k, from, hunt } },   (see Record for each field)
        scannedAt, collectedAt, attVersion, gameVersion, total, missing,
        dead = { [itemID] = true },   items the server hasn't answered; retried in the background, not the main pass
      }

APIs (Retail-style ones exist on Forever; ATT's own Transmog.lua uses them there, see app.IsForever checks):
  app.SearchForFieldContainer("itemID")                 -> ATT: { [itemID] = { group, ... } } for every item it knows
  C_Item.GetItemInfoInstant(id) / GetItemInfoInstant    -> equipLoc, icon, classID, subClassID (no server round trip)
  C_Item.GetItemInfo(id) / GetItemInfo                  -> name, quality, levels, setID (16th) once the item is cached
  C_Item.RequestLoadItemDataByID(id) + GET_ITEM_INFO_RECEIVED -> asks the server for an uncached item
  C_TransmogCollection.GetItemInfo(id)                  -> appearanceID, sourceID
  C_TransmogCollection.PlayerHasTransmogItemModifiedAppearance(sourceID) -> this exact item's look is collected
  C_TransmogCollection.GetAllAppearanceSources(appearanceID) -> every item sharing the look
Not yet verified on Forever: the setID return, and how fast the server answers item requests (see THROTTLE).
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["ItemScan.lua"] = true

-- ---------------------------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------------------------

-- WHAT: Throttle: at most MAX_INFLIGHT server requests waiting at once, checked every TICK seconds; at most
--       CACHED_PER_TICK already-cached items recorded per tick; a request unanswered after TIMEOUT seconds is not
--       waited for any longer: the item is handed to the background retry.
-- WHY:  Asking the server for thousands of items at once can disconnect the player. A small window of outstanding
--       requests keeps the rate polite, and the per-tick cap keeps the frame rate smooth while it runs.
--       One short try, not several long ones: user report (2026-12-23): a friend's scan sat at 99% so long they killed
--       it. Items the server never answers (73 of 10,901 on the user's account; likely ATT items Forever doesn't
--       have, which sort last by item number) each held a request slot for 3 tries x 8s at the very end.
local MAX_INFLIGHT, TICK, CACHED_PER_TICK, TIMEOUT = 20, 0.1, 100, 6

-- WHAT: Background retry of unanswered items: at most BG_INFLIGHT requests at once, each waited on for BG_TIMEOUT
--       seconds, every item asked once per round, BG_ROUNDS rounds. Items still unanswered are remembered
--       (itemDB.dead) and go straight to the background at the next Update instead of the main pass.
-- WHY:  User request: finish the scan as soon as the items that answer are saved, and keep trying the rest without
--       holding anything up. A small, slow window stays polite to the server while the player plays.
local BG_INFLIGHT, BG_TIMEOUT, BG_ROUNDS = 5, 15, 3

-- WHAT: Equip slots that aren't gear (bags, ammo, quivers, relic-less "non-equip").
-- WHY:  They have an equip slot but no look and never belong to a set.
local SKIP_SLOTS = { [""] = true, INVTYPE_BAG = true, INVTYPE_AMMO = true, INVTYPE_QUIVER = true,
	INVTYPE_NON_EQUIP = true, INVTYPE_NON_EQUIP_IGNORE = true, INVTYPE_PROFESSION_TOOL = true,
	INVTYPE_PROFESSION_GEAR = true }

-- WHAT: Item classes kept: 2 = weapon, 4 = armour (shirts, tabards, cloaks, off-hands and jewellery are armour too).
local KEEP_CLASS = { [2] = true, [4] = true }

-- ---------------------------------------------------------------------------------------------
-- Game API wrappers
-- ---------------------------------------------------------------------------------------------

-- WHAT: Modern C_Item functions first, the old globals as fallback.
-- WHY:  Forever has both; Retail is dropping the globals. Same pattern as Crafting.lua.
local function InfoInstant(id)
	local f = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
	if not f then return nil end
	local ok, itemID, _, _, equipLoc, icon, classID, subClassID = pcall(f, id)
	if ok and itemID then return equipLoc or "", icon, classID, subClassID end
end
-- WHAT: All of GetItemInfo's returns, with pcall's success flag first; nil while the item isn't cached.
local function Info(id)
	local f = (C_Item and C_Item.GetItemInfo) or GetItemInfo
	if not f then return nil end
	local r = { pcall(f, id) }
	if r[1] and r[2] then return r end
end
local function RequestItem(id)
	if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
end

-- WHAT: Counts of Collected()'s shared-look lookups since the last ResetListStats: asked = lists requested, empty =
--       lists that came back empty (or failed), hits = lists with another collected source (k = 1 from the game).
-- WHY:  Issue #8: no item was ever saved with k = 1 on Forever. The logout refresh saves these counts (db.perf
--       .sharedLooks, shown in /gah timings) so the game's logout answers can be compared with /gah lookcheck's
--       answers during play.
local listStats = { asked = 0, empty = 0, hits = 0 }
local function ResetListStats() listStats = { asked = 0, empty = 0, hits = 0 } end

-- WHAT: Whether the account has the item's look: 2 = this item's own look collected, 1 = the same look collected
--       through another item, 0 = not collected. Also returns the appearance ID and the item's source ID (the same
--       number ATT and the missing lists use, "v:<sourceID>"). nil when the item has no look (e.g. a ring), so it
--       can't be transmogged.
-- WHY:  "Can I transmog to it" is what the user means by collected; a look learned from another item counts, but
--       the dashboard can still tell the two apart.
local function Collected(id)
	local T = C_TransmogCollection
	if not (T and T.GetItemInfo) then return nil end
	local ok, appearanceID, sourceID = pcall(T.GetItemInfo, id)
	if not ok or not sourceID then return nil, appearanceID end
	local has = T.PlayerHasTransmogItemModifiedAppearance
	if has and select(2, pcall(has, sourceID)) == true then return 2, appearanceID, sourceID end
	if appearanceID and T.GetAllAppearanceSources and has then
		listStats.asked = listStats.asked + 1
		local ok2, sources = pcall(T.GetAllAppearanceSources, appearanceID)
		if ok2 and type(sources) == "table" and #sources > 0 then
			for _, s in ipairs(sources) do
				if s ~= sourceID and select(2, pcall(has, s)) == true then
					listStats.hits = listStats.hits + 1
					return 1, appearanceID, sourceID
				end
			end
		else
			listStats.empty = listStats.empty + 1
		end
	end
	return 0, appearanceID, sourceID
end
ns.ItemCollected = Collected

-- WHAT: Reads one field of an ATT group. WHY: pcall target without a new closure per call (runs for ~10,000 items
--       at logout); ATT fields can resolve lazily and error on odd groups.
local function GetField(t, k) return t[k] end

-- WHAT: True when ATT's own data says the account has one of the item's appearance sources: ATT lists the item
--       with a `sourceID` (e.g. 158365 for the Thuggish Shield on Forever), and that source is in ATT's saved
--       account collection (ATTAccountWideData.Sources) or the game says it's collected.
-- WHY:  On Forever, ATT tracks looks under Forever's own source numbers. The item-number lookup in Collected()
--       missed looks collected that way: the Thuggish Shield (158365) and the Frostmane Scepter (157185) stayed
--       "not collected" on the 🎯 lists while ATT and the per-character lists showed them collected (2026-12-06).
local function CollectedByATT(groups)
	if type(groups) ~= "table" then return false end
	local wide = _G.ATTAccountWideData
	local sources = type(wide) == "table" and type(wide.Sources) == "table" and wide.Sources or nil
	local T = C_TransmogCollection
	local has = T and T.PlayerHasTransmogItemModifiedAppearance
	for _, g in ipairs(groups) do
		if type(g) == "table" then
			local ok, sid = pcall(GetField, g, "sourceID")
			if ok and type(sid) == "number" and sid > 0 then
				-- WHAT: == 1, exactly as ATT tests it (src/Classes/Transmog.lua). WHY: In Lua a stored 0 would count as true.
				if sources and sources[sid] == 1 then return true end
				if has and select(2, pcall(has, sid)) == true then return true end
			end
		end
	end
	return false
end
ns.ItemCollectedByATT = CollectedByATT

-- ---------------------------------------------------------------------------------------------
-- ATT lookups
-- ---------------------------------------------------------------------------------------------

-- WHAT: Removes colour codes and texture escapes from ATT display text.
local function Plain(text)
	if type(text) ~= "string" then return nil end
	text = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", ""):gsub("|A.-|a", "")
	text = text:gsub("^%s+", ""):gsub("%s+$", "")
	return text ~= "" and text or nil
end

-- WHAT: ATT's "where it comes from" for an item: for each place ATT lists it (max 3), the names of up to 3 groups
--       above it, outermost first, e.g. "Elwynn Forest > Vendors > Some Vendor".
-- WHY:  The dashboard's "where to get it" tooltip. ATT's parent chain already reads like a location (zone, then
--       Vendors / Drops / Quests header, then the NPC or quest), so it needs no source data of our own. Only ATT's root
--       is left out. Its top category stays: for world drops it is the only useful part ("World Drops > Armor >
--       Cloth"; the first real scan, which also dropped it, saved just "Cloth" for the Disciple's pieces).
local function SourceOf(groups)
	if type(groups) ~= "table" then return nil end
	local out, seen = {}, {}
	for _, g in ipairs(groups) do
		local names, p = {}, g.parent
		while p and p.parent and #names < 3 do
			local ok, text = pcall(function() return p.name or p.text end)
			local name = ok and Plain(text)
			if name then table.insert(names, 1, name) end
			p = p.parent
		end
		local line = #names > 0 and table.concat(names, " > ") or nil
		if line and not seen[line] then seen[line] = true; out[#out + 1] = line end
		if #out >= 3 then break end
	end
	return #out > 0 and out or nil
end

-- WHAT: Header names that mark where a zone item comes from (ATT's own headers, as they appear in its lists).
-- WHY:  The dashboard's hunting list wants zone drops and rare mobs only: world drops can drop anywhere, and quest
--       rewards and vendor goods aren't hunted. Names rather than header numbers because the saved source paths
--       show these exact names in this ATT version ("Dun Morogh > Rare > Hammerspine", "... > Zone Drop").
local ZONE_DROP_NAMES = { ["Zone Drop"] = true, ["Zone Drops"] = true }
local RARE_NAMES = { ["Rare"] = true, ["Rares"] = true }

-- WHAT: Where an item can be hunted: for each place ATT lists it under a zone's "Zone Drop" or "Rare" header,
--       { m = map number of the innermost zone, t = "z" (zone drop) or "r" (rare), r = the rare's NPC number,
--       rn = the rare's name }. nil when it has none.
-- WHY:  The dashboard's Table page marks zones with looks still to hunt and lists them by mob. The map number is
--       the same one the Table page's zone rows use, so a zone and its subzones (Dun Morogh / Coldridge Valley) never
--       mix up; the source text alone keeps only three names and can't tell that reliably. World drops and anything
--       inside a dungeon or raid are left out (dungeons aren't part of this list yet).
local function HuntOf(groups)
	if type(groups) ~= "table" then return nil end
	local out, seen = {}, {}
	for _, g in ipairs(groups) do
		local ok, entry = pcall(function()
			local kind, map, npc, npcName
			local p = g.parent
			while p do
				local name = Plain(p.name or p.text)
				if name and name:find("World Drop", 1, true) then return nil end
				if p.instanceID then return nil end
				if not npc and (p.npcID or p.creatureID) then npc = p.npcID or p.creatureID; npcName = name end
				if not kind and name and ZONE_DROP_NAMES[name] then kind = "z" end
				if not kind and name and RARE_NAMES[name] then kind = "r" end
				if not map and p.mapID then map = p.mapID end
				p = p.parent
			end
			if not (kind and map) then return nil end
			-- WHAT: A rare's mob is the NPC between the item and the "Rare" header; a zone drop has no single mob.
			return { m = map, t = kind, r = kind == "r" and npc or nil, rn = kind == "r" and npcName or nil }
		end)
		if ok and entry then
			local key = entry.m .. entry.t .. tostring(entry.r)
			if not seen[key] then seen[key] = true; out[#out + 1] = entry end
		end
	end
	return #out > 0 and out or nil
end
ns.HuntOf = HuntOf

-- ---------------------------------------------------------------------------------------------
-- Scan state
-- ---------------------------------------------------------------------------------------------

local scan        -- the running main pass: { queue, pos, inflight = { [id] = at }, groups, done, total, deferred, dead, ... }
local retry       -- the background retry: { ids, pos, round, inflight = { [id] = at }, pending = { [id] = true }, groups,
                  --   missing = items not saved yet, saved = items saved by the retry }
local ticker      -- C_Timer ticker driving both (one ticker, so it stops only when neither is running)

-- WHAT: Tells the options window something changed (ns.OnItemScanProgress is set by GlobalAltHelper.lua).
-- WHY:  The window's progress bar follows the scan live. pcall: a UI error must never stop the scan.
local function Notify()
	if ns.OnItemScanProgress then pcall(ns.OnItemScanProgress) end
end

-- WHAT: The item database inside the SavedVariable, created on first use.
local function ItemDB()
	local db = ns.InitDB()
	db.itemDB = db.itemDB or {}
	db.itemDB.items = db.itemDB.items or {}
	return db.itemDB
end

-- WHAT: Saves one item from its cached data. Field names are one or two letters because the saved file holds
--       thousands of these:
--       n name, q quality (0 grey .. 5 legendary), e equip slot without "INVTYPE_" (e.g. "HAND"), c / sc item class /
--       subclass (armour type or weapon type), il item level, rl required level, set game item-set ID (bonus sets),
--       ic icon, ap appearance ID, src source ID (PRD-001 issue #4: the dashboard's estimate links a logged look to
--       the other items sharing it), k collected (2 own look, 1 same look via another item, 0 no, nil no look),
--       from ATT's source paths, hunt zone drop / rare placements (HuntOf).
-- WHAT: `groups` = ATT's listings of the item (for `from` / `hunt`); nil leaves them empty.
-- WHY:  Passed in rather than read from the running scan, because the background retry saves items after the main
--       pass has ended.
-- RETURNS true when the item was cached and saved.
local function Record(id, groups)
	local r = Info(id)
	-- WHAT: r = { ok, name, link, quality, itemLevel, minLevel, type, subType, stack, equipLoc, icon, sell, classID,
	--       subClassID, bindType, expansionID, setID, ... } (pcall's ok first, so every index is shifted by one).
	if not r then return false end
	local items = ItemDB().items
	local k, ap, src = Collected(id)
	local setID = tonumber(r[17])
	items[id] = {
		n = r[2], q = r[4], e = (r[10] or ""):gsub("^INVTYPE_", ""), c = r[13], sc = r[14],
		il = r[5], rl = r[6], set = (setID and setID > 0) and setID or nil, ic = r[11],
		ap = ap, src = src, k = k, from = SourceOf(groups), hunt = HuntOf(groups),
	}
	return true
end

-- WHAT: Saves ATT's collection mode in the item database: attCompletionist = true (each item counts on its own),
--       false (Unique: a look counts once, whichever item gave it), nil when ATT or its settings aren't reachable.
-- WHY:  User report: ATT (Completionist) said Infantry Leggings were not collected while the dashboard (counting
--       looks) showed them known through the Hogger reward that shares the look. The dashboard counts the way ATT is
--       set. ATT's setting lives behind its own Settings:Get (src/Settings.lua), so it's read here, in game.
local function SaveATTMode(idb)
	local app = _G.AllTheThings
	if not (app and app.Settings and app.Settings.Get) then return end
	-- WHAT: pcall: a changed ATT must not break the logout save.
	local ok, v = pcall(app.Settings.Get, app.Settings, "Completionist")
	if ok and v ~= nil then idb.attCompletionist = v and true or false end
end

-- WHAT: Marks every saved item whose look is collected through another saved item: k = 0 → 1 when an item with the
--       same appearance ID has k = 2. RETURNS how many items it changed.
-- WHY:  Issue #8: on Forever the game's shared-look check (Collected's GetAllAppearanceSources pass) never gave k = 1,
--       e.g. Brave's Axe stayed 0 beside the collected Worn Battleaxe (same look 65038). The item database holds every
--       wearable item ATT knows, so the shared look can be read from it without asking the game. Same rule the
--       dashboard's sets.js / hunting.js / craft-looks.js apply.
local function ShareKnownLooks(items)
	-- WHAT: Appearance IDs with at least one item whose own look is collected.
	local known = {}
	for _, it in pairs(items) do
		if it.ap and it.k == 2 then known[it.ap] = true end
	end
	local changed = 0
	for _, it in pairs(items) do
		if it.ap and it.k == 0 and known[it.ap] then it.k = 1; changed = changed + 1 end
	end
	return changed
end

-- WHAT: Re-checks the collected state of every saved item that isn't fully collected yet.
--       RETURNS the number of items changed, and { asked, empty, hits, shared } for this pass (see listStats;
--       shared = items ShareKnownLooks marked).
-- WHY:  Collecting a look while playing must show on the dashboard without a new full scan. It only asks the
--       client's own collection (no server requests), so it is cheap enough to run at every logout.
local function RefreshCollected()
	local idb = GlobalAltHelper and GlobalAltHelper.itemDB
	if not (idb and idb.items) then return 0 end
	ResetListStats()
	SaveATTMode(idb)
	-- WHAT: ATT's item list, read once, for the second check below (CollectedByATT). nil when ATT isn't ready.
	local app = _G.AllTheThings
	local container
	if app and app.SearchForFieldContainer then
		local ok, c = pcall(app.SearchForFieldContainer, "itemID")
		if ok and type(c) == "table" then container = c end
	end
	local changed = 0
	local T = C_TransmogCollection
	for id, it in pairs(idb.items) do
		-- WHAT: Items saved before the source ID was recorded get it here, collected or not.
		-- WHY:  PRD-001 issue #4: the estimate needs it for every look, and the game answers this from its own data (no
		--       server request), so it fills in at the next logout instead of waiting for a full item scan.
		if it.ap and not it.src and T and T.GetItemInfo then
			local ok, _, sid = pcall(T.GetItemInfo, id)
			if ok and sid then it.src = sid end
		end
		if it.ap and it.k ~= 2 then
			local k = Collected(id)
			-- WHAT: The game's item-number answer isn't "own look collected": ask ATT's sources too (see CollectedByATT).
			if k ~= 2 and container and CollectedByATT(container[id]) then k = 2 end
			-- WHAT: Only ever raise k. WHY: A collected look stays collected; a game answer of 0 must not undo a
			--       k = 1 that ShareKnownLooks set (issue #8), or the value would flip at every logout.
			--       -1: an item with a look but no k yet (the game gave no source before) still gets its first answer.
			if k and k > (it.k or -1) then it.k = k; changed = changed + 1 end
		end
	end
	local shared = ShareKnownLooks(idb.items)
	idb.collectedAt = time()
	return changed + shared, { asked = listStats.asked, empty = listStats.empty, hits = listStats.hits, shared = shared }
end
ns.RefreshItemCollected = RefreshCollected

local Step   -- the ticker's function, defined below (EnsureTicker needs it first)

-- WHAT: Starts the shared ticker if it isn't running / stops it.
local function EnsureTicker() if not ticker then ticker = C_Timer.NewTicker(TICK, Step) end end
local function StopTicker() if ticker then ticker:Cancel(); ticker = nil end end

-- WHAT: Counts the entries of a table keyed by item number.
local function Count(t) local n = 0; for _ in pairs(t) do n = n + 1 end; return n end

-- WHAT: The background retry saved `id` (or found it cached): no longer pending, no longer dead, one fewer missing.
local function Recovered(id)
	retry.inflight[id], retry.pending[id] = nil, nil
	retry.missing, retry.saved = retry.missing - 1, retry.saved + 1
	local idb = ItemDB()
	if idb.dead then idb.dead[id] = nil end
	idb.missing = retry.missing
end

-- WHAT: Ends the background retry. `stopped` = by the user or a new scan (quiet); otherwise it ran all its rounds and
--       prints one line with the outcome.
-- WHY:  The items still unanswered stay in itemDB.dead, so the next Update sends them straight to the background.
local function EndRetry(stopped)
	local r = retry
	if not r then return end
	retry = nil
	if not stopped then
		-- WHAT: Items saved late still get "known through another item" (issue #8), same as at the end of the main pass.
		if r.saved > 0 then ShareKnownLooks(ItemDB().items) end
		ns.Print(string.format("Item scan: background retry done: %d more item%s saved, %d the server never answered " ..
			"(tried again in the background at the next Update).%s", r.saved, r.saved == 1 and "" or "s", r.missing,
			r.saved > 0 and " /reload or log out to write them to disk." or ""))
	end
	if not scan then StopTicker() end
	Notify()
end

-- WHAT: Starts the background retry for `ids` (item numbers), with ATT's listings in `groups`.
local function StartRetry(ids, groups)
	local pending = {}
	for _, id in ipairs(ids) do pending[id] = true end
	retry = { ids = ids, pos = 1, round = 1, inflight = {}, pending = pending, groups = groups, missing = #ids, saved = 0 }
	ItemDB().missing = #ids
	EnsureTicker()
end

-- WHAT: Ends the main pass (finished, or stopped by the user) and prints the outcome. A finished pass hands the items
--       the server didn't answer to the background retry.
local function Finish(stopped, quiet)
	local s = scan
	if not s then return end
	scan = nil
	local idb = ItemDB()
	-- WHAT: Unanswered items: the ones that timed out in this pass, then the ones already dead before it.
	local later = {}
	if not stopped then
		for _, id in ipairs(s.deferred) do later[#later + 1] = id end
		for _, id in ipairs(s.dead) do later[#later + 1] = id end
		-- WHAT: Item-number order. WHY: s.deferred follows the request table's order, which Lua leaves undefined.
		table.sort(later)
		-- WHAT: total = every wearable item ATT knows (saved before or now). WHY: The dashboard shows "x of y saved".
		idb.total, idb.missing = s.wearable, #later
		idb.scannedAt = time()
		idb.attVersion = (C_AddOns and C_AddOns.GetAddOnMetadata and C_AddOns.GetAddOnMetadata("AllTheThings", "Version")) or nil
		idb.gameVersion = (GetBuildInfo())
		SaveATTMode(idb)
		-- WHAT: Items fetched in this run get "known through another item" now (issue #8), not only at the next
		--       logout. WHY: /gah scanitems status and the options window count k = 1 looks as collected.
		ShareKnownLooks(idb.items)
		if #later > 0 then StartRetry(later, s.groups) end
	end
	-- WHAT: quiet = the caller already said what happened (nothing needed fetching).
	if not quiet then
		ns.Print(string.format("Item scan %s: %d items saved%s. /reload or log out to write them to disk.",
			stopped and "stopped" or "finished", Count(idb.items),
			#later > 0 and string.format(", %d the server hasn't answered yet: retrying those in the background " ..
				"(no need to wait)", #later) or ""))
	end
	if not retry then StopTicker() end
	Notify()
end

-- WHAT: The server didn't answer `id` in time in the main pass: counted as done for the progress bar, kept for the
--       background retry, and marked dead until an answer comes (so a stop or logout before then skips it next time).
local function Defer(id)
	scan.inflight[id] = nil
	scan.done = scan.done + 1
	scan.deferred[#scan.deferred + 1] = id
	ItemDB().dead[id] = true
end

-- WHAT: One step of the main pass: hand timed-out requests to the background, then record cached items and request
--       uncached ones until the per-tick limits are reached.
local function StepScan(now)
	for id, at in pairs(scan.inflight) do
		if now - at > TIMEOUT then
			-- WHAT: The answer may have come without its event: save it now rather than retry it.
			if Record(id, scan.groups[id]) then scan.inflight[id] = nil; scan.done = scan.done + 1 else Defer(id) end
		end
	end
	local recorded, inflight = 0, Count(scan.inflight)
	while scan.pos <= #scan.queue and recorded < CACHED_PER_TICK do
		local id = scan.queue[scan.pos]
		if Record(id, scan.groups[id]) then
			recorded = recorded + 1; scan.done = scan.done + 1
		elseif inflight < MAX_INFLIGHT then
			scan.inflight[id] = now; inflight = inflight + 1
			RequestItem(id)
		else
			break   -- request window full: wait for answers before moving on
		end
		scan.pos = scan.pos + 1
	end
	-- WHAT: Progress in chat at every further 10%.
	local pct = scan.total > 0 and math.floor(scan.done * 100 / scan.total) or 100
	if pct >= scan.nextReport and pct < 100 then
		ns.Print(string.format("Item scan: %d%% (%d / %d)", pct, scan.done, scan.total))
		scan.nextReport = (math.floor(pct / 10) + 1) * 10
	end
	if scan.pos > #scan.queue and not next(scan.inflight) then Finish(false) end
end

-- WHAT: One step of the background retry: forget timed-out requests (asked again next round), ask for more up to the
--       window, and at the end of a round start the next one with what's still pending, or end after BG_ROUNDS.
local function StepRetry(now)
	local r = retry
	for id, at in pairs(r.inflight) do
		if now - at > BG_TIMEOUT then
			r.inflight[id] = nil
			if Record(id, r.groups[id]) then Recovered(id) end
		end
	end
	local inflight = Count(r.inflight)
	while r.pos <= #r.ids and inflight < BG_INFLIGHT do
		local id = r.ids[r.pos]
		r.pos = r.pos + 1
		if r.pending[id] then
			if Record(id, r.groups[id]) then Recovered(id)
			else r.inflight[id] = now; inflight = inflight + 1; RequestItem(id) end
		end
	end
	if r.pos > #r.ids and not next(r.inflight) then
		local left = {}
		for _, id in ipairs(r.ids) do if r.pending[id] then left[#left + 1] = id end end
		r.round = r.round + 1
		if #left == 0 or r.round > BG_ROUNDS then EndRetry(false) else r.ids, r.pos = left, 1 end
	end
end

-- WHAT: The ticker: advances the main pass and the background retry; stops when neither is left.
-- WHY:  One ticker for both, so the main pass can end (and the player see "finished") while the retry carries on.
Step = function()
	local now = GetTime()
	if scan then StepScan(now) end
	if retry then StepRetry(now) end
	if scan or retry then Notify() else StopTicker() end
end

-- WHAT: Starts (or resumes) the scan. `full` forgets the saved items first.
-- WHY:  Resuming skips items already saved, so a stopped or interrupted scan (logout, /reload) picks up where it
--       left off, and a re-run after a game patch only fetches the new items.
local function Start(full)
	if scan then ns.Print("The item scan is already running. /gah scanitems stop to stop it."); return end
	local app = _G.AllTheThings
	local find = app and app.SearchForFieldContainer
	local ok, container = false, nil
	if find then ok, container = pcall(find, "itemID") end
	if not (ok and type(container) == "table") then
		ns.Print("ATT's item list isn't available yet. Wait for ATT to finish loading and try again.")
		return
	end
	-- WHAT: A background retry still running is dropped quietly. WHY: This scan's own list includes its items again.
	EndRetry(true)
	local idb = ItemDB()
	-- WHAT: The previous dead list, rebuilt below from the items still wearable and unsaved. WHY: Items ATT dropped,
	--       or that got saved since, don't linger in it. A full scan forgets it, so every item gets a main-pass try.
	local oldDead = (not full and idb.dead) or {}
	idb.dead = {}
	if full then idb.items = {} end
	scan = { queue = {}, pos = 1, inflight = {}, groups = {}, done = 0, nextReport = 10, deferred = {}, dead = {} }
	-- WHAT: Wearable items only, decided from the instant info (no server request), each item once. Unsaved items the
	--       server didn't answer last time skip the main pass and go straight to the background retry.
	for rawID, groups in pairs(container) do
		local id = tonumber(rawID) and math.floor(tonumber(rawID))
		if id and id > 0 and not scan.groups[id] then
			local equipLoc, _, classID = InfoInstant(id)
			if equipLoc and not SKIP_SLOTS[equipLoc] and KEEP_CLASS[classID] then
				scan.groups[id] = groups
				if not (idb.items[id] and idb.items[id].n) then
					if oldDead[id] then idb.dead[id] = true; scan.dead[#scan.dead + 1] = id
					else scan.queue[#scan.queue + 1] = id end
				end
			end
		end
	end
	-- WHAT: Item numbers in order. WHY: Steady, predictable progress, and items of one era load together.
	table.sort(scan.queue)
	table.sort(scan.dead)
	scan.total = #scan.queue
	local known = 0
	for id in pairs(scan.groups) do if idb.items[id] and idb.items[id].n then known = known + 1 end end
	scan.known, scan.wearable = known, known + scan.total + #scan.dead
	-- WHAT: Saved items get their collected state and source refreshed straight away (no server requests).
	RefreshCollected()
	for id, groups in pairs(scan.groups) do
		local it = idb.items[id]
		if it and it.n then it.from = SourceOf(groups); it.hunt = HuntOf(groups) end
	end
	-- WHAT: Text for the items going straight to the background, or "".
	local later = #scan.dead > 0 and string.format(" %d the server didn't answer last time: retrying those in the " ..
		"background.", #scan.dead) or ""
	if scan.total == 0 then
		ns.Print(string.format("Item scan: all %d wearable items %s saved; collected state refreshed. " ..
			"/reload or log out to write it to disk.%s", known, #scan.dead > 0 and "the server answered are" or "are already", later))
		-- WHAT: Finish starts the background retry for scan.dead (and the ticker with it).
		Finish(false, true)
		return
	end
	ns.Print(string.format("Item scan started: %d wearable items to fetch%s. It runs in the background; " ..
		"/gah scanitems stop to stop (it resumes where it left off).%s", scan.total,
		known > 0 and string.format(" (%d already saved)", known) or "", later))
	EnsureTicker()
	Notify()
end

-- WHAT: Progress for the options window: { running, done, total, looks, scannedAt, retrying }.
--       Running: done = items saved so far (before this run + this run, timed-out ones included), total = saved
--       before + this run's queue (items going straight to the background don't count, so the bar reaches 100%).
--       Idle: done = items saved, total = the last finished scan's total (or done), looks = looks collected.
--       retrying = items the background retry hasn't saved yet (nil when it isn't running).
-- WHY:  The window's progress bar (GlobalAltHelper.lua). While running it is called every tick, so it uses the
--       scan's counters instead of counting thousands of saved items each time.
function ns.ItemScanProgress()
	local retrying = retry and retry.missing or nil
	if scan then
		return { running = true, done = scan.known + scan.done, total = scan.known + scan.total, retrying = retrying }
	end
	local idb = GlobalAltHelper and GlobalAltHelper.itemDB
	local n, looks = 0, 0
	for _, it in pairs(idb and idb.items or {}) do n = n + 1; if it.k == 2 or it.k == 1 then looks = looks + 1 end end
	return { running = false, done = n, total = math.max(n, idb and idb.total or 0), looks = looks,
		scannedAt = idb and idb.scannedAt, retrying = retrying }
end

-- WHAT: Prints the scan's state.
local function Status()
	local idb = GlobalAltHelper and GlobalAltHelper.itemDB
	local n, collected = 0, 0
	for _, it in pairs(idb and idb.items or {}) do n = n + 1; if it.k == 2 or it.k == 1 then collected = collected + 1 end end
	if scan then
		ns.Print(string.format("Item scan running: %d / %d.", scan.done, scan.total))
	end
	if retry then
		ns.Print(string.format("Background retry: %d item%s the server hasn't answered yet (round %d of %d).",
			retry.missing, retry.missing == 1 and "" or "s", math.min(retry.round, BG_ROUNDS), BG_ROUNDS))
	end
	ns.Print(string.format("Item database: %d items saved, %d looks collected%s.", n, collected,
		idb and idb.scannedAt and (", last full pass " .. date("%Y-%m-%d %H:%M", idb.scannedAt)) or ", never finished"))
end

-- WHAT: `/gah scanitems [stop|status|full]`, called from the main slash handler.
function ns.ScanItemsCommand(arg)
	arg = (arg or ""):lower()
	if arg == "stop" then
		-- WHAT: Stops the main pass and the background retry alike.
		if scan or retry then
			if scan then Finish(true) else ns.Print("Item scan: background retry stopped.") end
			EndRetry(true)
		else
			ns.Print("No item scan is running.")
		end
	elseif arg == "status" then
		Status()
	else
		Start(arg == "full")
	end
end

-- WHAT: `/gah lookcheck <itemID>`: prints, for one item, the game's transmog answers right now — its look and source,
--       whether its own source is collected, every source the game lists for the look with the game's and ATT's
--       collected state — then the saved k and the other saved items sharing the look.
-- WHY:  Issue #8: proves in game why k = 1 was never saved (an empty shared-look list, or sources the game doesn't
--       count as collected). Read-only: it changes nothing in the saved data.
function ns.LookCheck(arg)
	local id = tonumber(arg)
	if not id then ns.Print("Usage: /gah lookcheck <itemID> (e.g. /gah lookcheck 5777 for Brave's Axe)."); return end
	local T = C_TransmogCollection
	if not (T and T.GetItemInfo) then ns.Print("This client has no transmog collection API."); return end
	local items = (GlobalAltHelper and GlobalAltHelper.itemDB and GlobalAltHelper.itemDB.items) or {}
	local saved = items[id]
	local ok, ap, src = pcall(T.GetItemInfo, id)
	if not (ok and src) then
		ns.Print(string.format("Item %d: the game gives it no look%s.", id, saved and (" (saved as " .. tostring(saved.n) .. ")") or ""))
		return
	end
	local has = T.PlayerHasTransmogItemModifiedAppearance
	-- WHAT: The game's and ATT's collected state of one source, as text. WHY: Forever tracks some looks under its own
	--       source numbers, which only ATT's saved collection may know (see CollectedByATT).
	local wide = type(_G.ATTAccountWideData) == "table" and _G.ATTAccountWideData.Sources
	local function state(s)
		local g = has and select(2, pcall(has, s))
		local a = type(wide) == "table" and wide[s]
		return string.format("game %s, ATT %s", g == true and "yes" or "no", a == 1 and "yes" or "no")
	end
	ns.Print(string.format("Item %d%s: look %s, source %s (%s). Saved k = %s.", id,
		saved and saved.n and (" " .. saved.n) or "", tostring(ap), tostring(src), state(src), tostring(saved and saved.k)))
	local list
	if ap and T.GetAllAppearanceSources then
		local ok2, l = pcall(T.GetAllAppearanceSources, ap)
		list = ok2 and type(l) == "table" and l or nil
	end
	if not list then
		ns.Print("  The game's shared-look list: not available (no answer).")
	else
		ns.Print(string.format("  The game's shared-look list: %d source%s.", #list, #list == 1 and "" or "s"))
		for _, s in ipairs(list) do ns.Print(string.format("    source %s%s: %s", tostring(s), s == src and " (this item)" or "", state(s))) end
	end
	-- WHAT: The item database's view: other saved items with the same look. WHY: ShareKnownLooks marks k = 1 from it.
	local mates = 0
	for otherID, it in pairs(items) do
		if otherID ~= id and ap and it.ap == ap then
			mates = mates + 1
			ns.Print(string.format("  Saved item %s %s: source %s, k = %s.", tostring(otherID), tostring(it.n), tostring(it.src), tostring(it.k)))
		end
	end
	if mates == 0 then ns.Print("  No other saved item shares this look.") end
end

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------

local frame = CreateFrame("Frame")
frame:RegisterEvent("GET_ITEM_INFO_RECEIVED")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:SetScript("OnEvent", function(_, event, id, success)
	if event == "GET_ITEM_INFO_RECEIVED" then
		-- WHAT: An answer to one of our requests: save it now and free its place in the request window.
		if scan and id and scan.inflight[id] then
			if Record(id, scan.groups[id]) then
				scan.inflight[id] = nil; scan.done = scan.done + 1
			elseif success == false then
				-- WHAT: The server says the item doesn't exist: no more waiting in the main pass; the background retry asks
				--       once more per round. WHY: Cheap (it answers "no" at once) and covers a server that only had a hiccup.
				Defer(id)
			end
		elseif retry and id and retry.inflight[id] then
			if Record(id, retry.groups[id]) then
				Recovered(id)
			elseif success == false then
				-- WHAT: Still doesn't exist: stop asking this run (it stays dead, so the next Update asks again).
				retry.inflight[id], retry.pending[id] = nil, nil
			end
		end
	elseif event == "PLAYER_LOGOUT" then
		-- WHAT: Collected state up to date in the file the dashboard reads. pcall: must never break logging out.
		-- WHAT: Timed for `/gah timings` (db.perf.itemRefreshMs). WHY: It walks every saved item at each logout.
		local t0 = ns.Clock and ns.Clock() or 0
		local ok, _, stats = pcall(RefreshCollected)
		local db = ns.InitDB and ns.InitDB()
		if db and ns.Clock then db.perf = db.perf or {}; db.perf.itemRefreshMs = ns.Clock() - t0 end
		-- WHAT: The game's shared-look answers during this logout refresh (see listStats) and how many items the item
		--       database marked instead. WHY: Issue #8: shows in /gah timings whether the lists come back empty at logout.
		if db and ok and type(stats) == "table" then db.perf = db.perf or {}; db.perf.sharedLooks = stats end
	end
end)
