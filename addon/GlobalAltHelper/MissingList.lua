--[[
MissingList.lua — what each character is still missing in every zone, dungeon/raid and profession, like ATT's list.

WHAT: During the logout scan (GlobalAltHelper.lua ScanDatabase), right after ATT's one update pass that gives the
      percentages, walks each zone's, instance's and profession's ATT groups and records every collectible thing that
      isn't collected yet, under the headings ATT shows (Quests, Zone Drop, Rare > mob, Vendors > vendor ...).
      Saved as:
        characters[key].missing = { z = {[mapID] = list}, i = {[instanceID] = list}, p = {[skillID] = list}, o = list }
          o = things the Main List counts that are under no zone, instance or profession row (issue #3)
          list = "h,k;h,k;..."  h = index into attHeads (0 = straight under the zone), k = thing key ("q:123")
        attThings = { [thing key] = name }     shared by every character (names stored once)
        attHeads  = { "Quests", "Rare > Hammerspine", ... }   shared heading paths
      Thing keys: a letter for ATT's id field (q quest, i item, n NPC, a achievement, s spell, r recipe, f flight
      path ...; any other field keeps its own name) + ":" + the id.
WHY:  User request: click a box on the dashboard's Table page and see the list ATT shows in game. Only missing things
      (user choice; it matches their ATT, which hides collected things). Reading the same update pass the percentages
      come from keeps list and percentage in step: the list's length = total - collected. The walk only reads ATT's
      groups; incident-004 showed that building ATT's own Mini Lists for other zones changes ATT's numbers.
      Names are shared and lists are short codes so a character missing ~8,000 things adds about 100 KB, shrinking as
      things get collected.

ATT rule followed (src/DataHandling.lua UpdateGroup, ATT 5.5.0a): a group that passes the character's filters gets
total + 1 if `collectible`, progress + 1 if also `collected`; its children's numbers are added unless `sourceIgnored`.
Groups the filters skip keep numbers from an earlier pass, so ResetTree zeroes them first (see ScanDatabase).

Also here (PRD-003, issue #16): ns.TypeCounts, collected / total per kind of thing for every row, from the same pass. It
shares the walk helpers and the thing-key codes above. Saved as characters[key].types; format at EncodeCounts below.
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["MissingList.lua"] = true

-- WHAT: Short codes for ATT's id fields. WHY: Thing keys repeat thousands of times in the saved file.
--       flightpathID: ATT's field is spelled with a lowercase p (GlobalAltHelper.lua's FlightPaths fields agree); the
--       old "flightPathID" never matched, so flight paths were saved as "flightpathID:<id>" (the dashboard still
--       reads that spelling from saves made before this fix).
local KEY_CODES = {
	questID = "q", itemID = "i", npcID = "n", creatureID = "n", achievementID = "a", spellID = "s", recipeID = "r",
	flightpathID = "f", sourceID = "v", criteriaID = "c", factionID = "rep", titleID = "t", mountID = "m",
	speciesID = "pet", toyID = "toy", objectID = "o", mapID = "map", explorationID = "x", instanceID = "inst",
}
ns.MissingKeyCodes = KEY_CODES

-- WHAT: Display text without colour codes and texture escapes; nil when empty.
local function Plain(text)
	if type(text) ~= "string" then return nil end
	-- WHAT: Fast path: no escape codes ("|") and no space at either end, so the text is already plain.
	-- WHY:  Most names are plain, and this runs for every group the logout walk visits (Retail: ~1.7 s of logout,
	--       2026-12-24). The full version below runs six gsubs.
	local first, last = text:byte(1), text:byte(-1)
	if first and first > 32 and last > 32 and not text:find("|", 1, true) then return text end
	text = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", ""):gsub("|A.-|a", "")
	text = text:gsub("^%s+", ""):gsub("%s+$", "")
	return text ~= "" and text or nil
end

-- WHAT: The game's (and ATT's) placeholder while a quest or item isn't loaded yet, in this client's language.
-- WHY:  2,051 of the first 4,310 saved names were "Retrieving data": ATT shows it until the server answers, and at
--       logout nothing more gets answered. A placeholder is never saved as a name (see the name fill below).
local function IsPlaceholder(name)
	return name == _G.RETRIEVING_DATA or name == _G.RETRIEVING_ITEM_INFO or name:find("^Retrieving") ~= nil
end

-- WHAT: A group's name (ATT's .name, else .text), nil for none or a placeholder. pcall: some names resolve lazily and
--       may error on odd groups.
-- WHAT: The unchecked lookup NameOf runs under pcall. WHY: A named function instead of a new closure for every group.
local function RawName(group) return Plain(group.name) or Plain(group.text) end
local function NameOf(group)
	local ok, name = pcall(RawName, group)
	if not ok or not name or IsPlaceholder(name) then return nil end
	return name
end

-- WHAT: Words for unnamed things in headings ("Quest 1234"). WHY: A heading must say something; "?" told the user nothing.
local CODE_WORDS = { q = "Quest", i = "Item", n = "NPC", a = "Achievement", s = "Spell", r = "Recipe", f = "Flight path",
	o = "Object", map = "Map", inst = "Instance" }

-- WHAT: A name for an ATT automatic header (key "autoHeaderID") whose own name is empty: for a spell header ("s"/"sr"),
--       the spell's name plus its rank text when the game has it ("Blacksmithing (Journeyman)"); nil otherwise.
-- WHY:  ATT src/Classes/Header.lua leaves an "sr" header unnamed until the rank text loads, and at logout it often hasn't,
--       so profession headings showed "autoHeaderID 3100". C_Spell.GetSpellName/GetSpellSubtext: read-only spell data,
--       no restriction in 12.x; pcall in case either is missing on this client.
local function AutoHeaderName(group)
	if group.key ~= "autoHeaderID" then return nil end
	local t, id = rawget(group, "type") or group.type, group.autoHeaderID
	if (t ~= "s" and t ~= "sr") or type(id) ~= "number" or not C_Spell then return nil end
	local okN, name = pcall(C_Spell.GetSpellName, id)
	if not okN or type(name) ~= "string" or name == "" then return nil end
	local okS, sub = pcall(C_Spell.GetSpellSubtext, id)
	sub = okS and type(sub) == "string" and sub:match("^%s*(.-)%s*$") or ""
	return sub ~= "" and (name .. " (" .. sub .. ")") or name
end

-- WHAT: A thing's key ("q:123"), or nil when the group has no id field.
local function ThingKey(group)
	local key = group.key
	if type(key) ~= "string" then return nil end
	local id = group[key]
	if id == nil then return nil end
	return (KEY_CODES[key] or key) .. ":" .. tostring(id)
end
ns.MissingThingKey = ThingKey

-- WHAT: Zeroes progress/total on every group below `group`.
-- WHY:  ATT only writes the numbers on groups that pass this character's filters; a skipped group (e.g. another
--       faction's quest) keeps numbers from an earlier pass and would show up as missing. After zeroing, a group with
--       total > progress was counted in this pass. Same reason the scan already zeroes the zone rows themselves.
--       Also puts back heirlooms the game denies while it is quitting. `heirlooms` = item IDs the account is known to
--       have ({[itemID] = true}, db.heirlooms); returns `kept` plus the number of entries put back below `group`.
-- WHY:  Issue #25: ATT asks the game each time whether an heirloom is unlocked (src/Classes/Heirloom.lua
--       HeirloomUnlock) and keeps no copy, and a save made by quitting had 203 of them as not collected. Setting the
--       field on the entry itself wins over ATT's own answer. An heirloom can't be lost, so a known one stays true.
--       Done here because this walk already visits every entry, right before ATT counts them.
local function ResetTree(group, heirlooms, kept)
	local g = group.g
	if type(g) ~= "table" then return kept end
	for i = 1, #g do
		local c = g[i]
		c.progress, c.total = 0, 0
		local heirloom = heirlooms and c.heirloomUnlockID
		if heirloom then
			-- WHAT: The game says yes: remember it. WHY: Covers heirlooms the login reading didn't list.
			if c.collected then heirlooms[heirloom] = true
			elseif heirlooms[heirloom] then c.collected = true; kept = kept + 1 end
		end
		kept = ResetTree(c, heirlooms, kept)
	end
	return kept
end
-- WHAT: Resets every group in the list; returns how many heirloom entries were put back (0 without `heirlooms`).
function ns.MissingReset(groups, heirlooms)
	local kept = 0
	for _, group in ipairs(groups) do
		-- WHAT: pcall per group. WHY: One odd ATT group must not stop the logout save.
		local ok, n = pcall(ResetTree, group, heirlooms, 0)
		if ok then kept = kept + n end
	end
	return kept
end

-- WHAT: A group's children for the walk. For ATT's dynamic categories (key "suffix", e.g. a profession's "All Recipes")
--       these are the children of the hidden window the category counts from; otherwise the group's own `g`.
-- WHY:  ATT 5.5.0a src/Classes/Dynamic Categories.lua: the category's OnUpdate rebuilds window `t.suffix`
--       ("Recipes: Blacksmithing") and copies that window's progress/total; its own `g` stays empty unless the user
--       expanded it. Nearly every missing recipe was there (Blacksmithing 324 of 342 before this; all 411 after).
--       rawget: reading `dynamicWindow` through ATT's class would create and register a window as a side effect;
--       OnUpdate already set it on the group during this pass.
local function Children(group)
	if group.key == "suffix" then
		local w = rawget(group, "dynamicWindow")
		local d = type(w) == "table" and w.data
		if type(d) == "table" and type(d.g) == "table" then return d.g end
	end
	local g = group.g
	if type(g) == "table" then return g end
	-- WHAT: A lazy copy that hasn't been expanded: the children of the group it copies.
	-- WHY:  ATT 5.5.8 src/Classes/Dynamic Categories.lua LazyCopyOnUpdate: an expanded Dynamic Category lists copies
	--       that have no children until the player expands them, but take their numbers from `__lazySource` (and add
	--       them to their parent). Without this, those things would count in ATT's total but be on no list (issue #3).
	--       rawget: a plain field read, nothing created through ATT's class.
	local src = rawget(group, "__lazySource")
	if type(src) == "table" and src ~= group then return Children(src) end
	return nil
end

-- WHAT: Walks one container (zone, instance or profession) and appends its missing things as "h,k" entries.
--       `stop` = groups that are containers of their own (sub-zones): their things go on their own list.
-- WHY:  Verified on real saves: each list's length equals ATT's missing count (zones with their sub-zones, dungeons,
--       professions).
local function Walk(group, path, out, stop, heads, headIndex, things, pending)
	local g = Children(group)
	if not g then return end
	for i = 1, #g do
		local c = g[i]
		-- WHAT: Only groups counted in this pass with something left (total > progress), not ignored for sources, and
		--       not one whose numbers ATT keeps out of its parent's (skipParentTotal).
		-- WHY:  The same three rules ATT's UpdateGroup uses to add a group's numbers to its parent, so each list's length
		--       matches the missing count of the row (or, for the outside list, of the overall total).
		if not stop[c] and not c.sourceIgnored and not c.skipParentTotal and (c.total or 0) > (c.progress or 0) then
			local name = NameOf(c)
			local k = ThingKey(c)
			if c.collectible and not c.collected and k then
				-- WHAT: Heading index for this path (0 = straight under the container), added to the shared list once.
				local h = 0
				if path then
					h = headIndex[path]
					if not h then heads[#heads + 1] = path; h = #heads; headIndex[path] = h end
				end
				out[#out + 1] = h .. "," .. k
				-- WHAT: A real name is saved; a quest or item without one is queued for the name fill (FillNames).
				if name then things[k] = name; pending[k] = nil
				elseif not things[k] and (k:sub(1, 2) == "q:" or k:sub(1, 2) == "i:") then pending[k] = true end
			end
			-- WHAT: Children sit under this group's name ("Quests", then "Quests > The Troll Cave" for a quest's rewards);
			--       an unnamed group shows as its type and number ("Quest 1234").
			-- WHAT: pcall: ATT's class fields resolve lazily; a failing lookup must not lose the whole container's list.
			-- WHAT: AutoHeaderName only for an unnamed automatic header. WHY: It answers nil for anything else, and
			--       skipping the pcall saves a call on every other group of the walk.
			local auto
			if not name and c.key == "autoHeaderID" then
				local okA, a = pcall(AutoHeaderName, c)
				auto = okA and a or nil
			end
			local seg = name or auto or (k and ((CODE_WORDS[k:match("^(%a+):")] or k:match("^(%a+):")) .. " " .. k:match(":(.+)$"))) or "?"
			Walk(c, path and (path .. " > " .. seg) or seg, out, stop, heads, headIndex, things, pending)
		end
	end
end

-- WHAT: The missing lists for one character: containers = { { kind = "z"|"i"|"p", id = number, group = ATT group } }.
--       Returns { z = {[id] = list}, i = {...}, p = {...}, o = list } and updates the shared names and headings in `db`.
--       `root` (optional) = ATT's Main List root: everything it counts that is under no container goes on `o`, the
--       "outside any row" list (World Drops, headers such as Azeroth > "Sold by vendors all over Azeroth", professions
--       this character hasn't learned ...). Its headings start at the top category ("World Drops > ...").
--       `perf` (optional table): gets outsideMs, the outside walk's time, when ns.Clock exists.
-- WHY:  Called once per scan, after ATT's update pass (see the file header). The `o` list lets the dashboard raise
--       the overall estimate for things collected on other characters that are on no row (PRD-001 issue #3). Walked
--       with the same rules and the same `stop` set, so the row lists plus `o` account for the overall missing count.
function ns.MissingCollect(db, containers, root, perf)
	db.attThings = db.attThings or {}
	db.attHeads = db.attHeads or {}
	db.attPending = db.attPending or {}
	local heads, things, pending = db.attHeads, db.attThings, db.attPending
	-- WHAT: Drop placeholder names saved by the first build. WHY: They'd shadow the real name once the fill finds it.
	for k, v in pairs(things) do
		if type(v) ~= "string" or IsPlaceholder(v) then
			things[k] = nil
			if k:sub(1, 2) == "q:" or k:sub(1, 2) == "i:" then pending[k] = true end
		end
	end
	-- WHAT: Heading -> index, rebuilt from the saved list. WHY: The list is shared across characters and scans.
	local headIndex = {}
	for i, h in ipairs(heads) do headIndex[h] = i end
	-- WHAT: Every container group, so a zone's walk stops at its sub-zones (they have their own lists).
	local stop = {}
	for _, c in ipairs(containers) do stop[c.group] = true end
	local result = { z = {}, i = {}, p = {} }
	local done = { z = {}, i = {}, p = {} }
	for _, c in ipairs(containers) do
		-- WHAT: First group per id only. WHY: Same rule as the percentage rows (ATT can list a map twice, e.g. a shared
		--       city under two parents); the second copy still stops the walk above it (it's in `stop`).
		if not done[c.kind][c.id] then
			done[c.kind][c.id] = true
			local out = {}
			-- WHAT: pcall per container. WHY: One odd ATT group must not lose every other list or block the logout save.
			local ok = pcall(Walk, c.group, nil, out, stop, heads, headIndex, things, pending)
			if ok and #out > 0 then result[c.kind][c.id] = table.concat(out, ";") end
		end
	end
	-- WHAT: The outside-any-row list: the whole Main List, stopping at every container (their things are on their own
	--       lists). pcall like each container: a failure here must not lose the row lists.
	if type(root) == "table" then
		local out = {}
		-- WHAT: Timed into perf.outsideMs when the caller passes a perf table and the clock exists.
		-- WHY:  `/gah timings` separates this walk (the whole Main List) from the row lists (2026-12-24).
		local clock = type(perf) == "table" and ns.Clock or nil
		local t0 = clock and clock()
		local ok = pcall(Walk, root, nil, out, stop, heads, headIndex, things, pending)
		if clock then perf.outsideMs = clock() - t0 end
		if ok and #out > 0 then result.o = table.concat(out, ";") end
	end
	return result
end

-- ---------------------------------------------------------------------------------------------
-- Counts per kind of thing (PRD-003, issue #16)
-- ---------------------------------------------------------------------------------------------

-- WHAT: The code for counts that belong to no kind of thing. WHY: The dashboard shows an unknown code as "Other", so
--       nothing is lost and a row's kinds still add up to its total.
local NO_KIND = "?"

-- WHAT: Adds n collected of m to one kind in the tables p (collected) and t (total).
local function AddCount(p, t, code, n, m)
	p[code] = (p[code] or 0) + n
	t[code] = (t[code] or 0) + m
end

-- WHAT: Counts one group and everything below it by kind into p / t. `walk` = { rows = { [group] = row }, odd = number }.
--       sp / st get the counts of rows found below: the same tables inside a row (a zone's numbers include its
--       sub-zones, as ATT's do), separate ones outside every row (so those rows stay out of the outside counts).
--       A group's own share is its total minus what its children added to it; a group without children is all its own.
-- WHY:  ATT already worked out every number in its update pass. Subtracting reads only those numbers, instead of asking
--       ATT again whether each of ~175,000 Retail things is collected (its slow part), and it makes a row's kinds add up
--       to ATT's total, special counts (customTotal) included. Complete branches are walked too, unlike Walk above.
local function CountGroup(group, p, t, sp, st, walk)
	local total, progress = group.total or 0, group.progress or 0
	local g = Children(group)
	if g then
		for i = 1, #g do
			local c = g[i]
			local ct = c.total or 0
			-- WHAT: The same rules by which ATT adds a group's numbers to its parent (see Walk).
			if ct > 0 and not c.sourceIgnored and not c.skipParentTotal then
				total, progress = total - ct, progress - (c.progress or 0)
				local row = walk.rows[c]
				if row then
					walk.count(row, walk)
					for code, m in pairs(row.t) do AddCount(sp, st, code, row.p[code], m) end
				else
					CountGroup(c, p, t, sp, st, walk)
				end
			end
		end
	end
	if total ~= 0 or progress ~= 0 then
		local key = group.key
		local code = type(key) == "string" and (KEY_CODES[key] or key) or NO_KIND
		-- WHAT: A group with children whose leftover isn't one collectible thing of its own goes to NO_KIND and is noted.
		-- WHY:  It means ATT's children and total disagree in a way this walk doesn't know; `/gah timings` shows how many.
		if code == NO_KIND or total < 0 or progress < 0 or (g and (not group.collectible or total > 1 + (group.customTotal or 0))) then
			code = NO_KIND
			walk.odd = walk.odd + math.max(math.abs(total), math.abs(progress))
		end
		AddCount(p, t, code, progress, total)
	end
end

-- WHAT: Fills row.p / row.t once. WHY: A row met inside another row is reused, never walked twice.
local function CountRow(row, walk)
	if row.t then return end
	local p, t = {}, {}
	CountGroup(row.group, p, t, p, t, walk)
	row.p, row.t = p, t
end

-- WHAT: One set of counts as text: "q=5/12,v=3/80" (kind code = collected/total), codes sorted; nil when empty.
-- WHY:  Text, because the game's saved file may hold only 262,144 different values (issue #22) and Retail is at about
--       169,000. Sorted, so the same counts always save as the same text.
local function EncodeCounts(p, t)
	local codes, out = {}, {}
	for code, m in pairs(t) do if m ~= 0 or p[code] ~= 0 then codes[#codes + 1] = code end end
	table.sort(codes)
	for i, code in ipairs(codes) do out[i] = ("%s=%d/%d"):format(code, p[code], t[code]) end
	return #out > 0 and table.concat(out, ",") or nil
end

-- WHAT: Collected / total per kind for the overall number, every row and the things outside every row. Same arguments as
--       MissingCollect. RETURNS { all = counts, o = counts, z = rows, i = rows, p = rows }; counts as in EncodeCounts,
--       rows = "id:counts;id:counts" (one string per section), sections without rows left out.
--       A row's counts include the rows inside it. The rows that are in no other row plus `o` add up to `all`.
--       perf.typesOdd = things counted under NO_KIND.
-- WHY:  The dashboard's Thing type filter needs these for the Table (PRD-003 stories 21, 24). Only the first group of an
--       id is a row, as in MissingCollect; a second copy counts where it sits, so the sums still match ATT's overall.
function ns.TypeCounts(containers, root, perf)
	local walk = { rows = {}, odd = 0, count = CountRow }
	local list, seen = {}, { z = {}, i = {}, p = {} }
	for _, c in ipairs(containers) do
		if not seen[c.kind][c.id] then
			seen[c.kind][c.id] = true
			local row = { kind = c.kind, id = c.id, group = c.group }
			walk.rows[c.group] = row
			list[#list + 1] = row
		end
	end
	local op, ot, ap, at = {}, {}, {}, {}
	CountGroup(root, op, ot, ap, at, walk)
	-- WHAT: Overall = rows + outside.
	for code, m in pairs(ot) do AddCount(ap, at, code, op[code], m) end
	local parts = { z = {}, i = {}, p = {} }
	for _, row in ipairs(list) do
		-- WHAT: Rows the root's walk didn't reach (under a group ATT keeps out of its parent's total) are counted here.
		CountRow(row, walk)
		local text = EncodeCounts(row.p, row.t)
		if text then
			local out = parts[row.kind]
			out[#out + 1] = row.id .. ":" .. text
		end
	end
	local result = { all = EncodeCounts(ap, at), o = EncodeCounts(op, ot) }
	for kind, out in pairs(parts) do if #out > 0 then result[kind] = table.concat(out, ";") end end
	if type(perf) == "table" then perf.typesOdd = walk.odd end
	return result
end

-- ---------------------------------------------------------------------------------------------
-- Name fill: names of missing quests and items that weren't loaded at logout
-- ---------------------------------------------------------------------------------------------

-- WHAT: During play, asks the game for the names in attPending (quests and items saved without a name), two per
--       half second, and saves each into attThings once the game has it. A key is dropped after 3 unanswered asks.
-- WHY:  At logout the game answers nothing new, so a never-seen quest only had ATT's "Retrieving data". Asking slowly
--       in the background fills the names in over a play session without a burst of server requests (Forever
--       throttles fast senders; the user also watches for click lag). Paused in combat. Names are shared by every
--       character, so each is fetched once for the account.
local FILL_EVERY, FILL_PER_TICK, FILL_TRIES, FILL_START = 0.5, 2, 3, 20
local tries = {}

-- WHAT: The game's name for a pending key now, or nil (not loaded yet).
local function LoadedName(k)
	local kind, id = k:match("^(%a+):(%d+)$")
	id = tonumber(id)
	if not id then return nil end
	local ok, name
	if kind == "q" and C_QuestLog and C_QuestLog.GetTitleForQuestID then ok, name = pcall(C_QuestLog.GetTitleForQuestID, id)
	elseif kind == "i" then
		local f = (C_Item and C_Item.GetItemNameByID) or GetItemInfo
		if f then ok, name = pcall(f, id) end
	end
	name = ok and Plain(name) or nil
	if name and IsPlaceholder(name) then return nil end
	return name
end

-- WHAT: Asks the server to load a quest or item (the answer arrives later; LoadedName picks it up on a later tick).
local function Ask(k)
	local kind, id = k:match("^(%a+):(%d+)$")
	id = tonumber(id)
	if not id then return end
	if kind == "q" and C_QuestLog and C_QuestLog.RequestLoadQuestByID then pcall(C_QuestLog.RequestLoadQuestByID, id)
	elseif kind == "i" and C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
end

-- WHAT: The keys to work through, in a fixed order, rebuilt from attPending each time it runs out.
-- WHY:  Round-robin: every key gets asked once before any is asked again (giving the server time to answer), and the
--       pending table isn't changed while it's being looped over (undefined in Lua).
local queue, pos = {}, 1

-- WHAT: One tick: up to FILL_PER_TICK pending keys; returns false when nothing is left (the ticker then stops).
local function FillStep()
	local db = GlobalAltHelper
	local pending = db and db.attPending
	if not pending or not next(pending) then return false end
	if InCombatLockdown and InCombatLockdown() then return true end
	local n = 0
	while n < FILL_PER_TICK do
		if pos > #queue then
			queue, pos = {}, 1
			for k in pairs(pending) do queue[#queue + 1] = k end
			if #queue == 0 then return false end
		end
		local k = queue[pos]
		pos = pos + 1
		-- WHAT: Skip keys named meanwhile (e.g. by a logout scan).
		if pending[k] then
			n = n + 1
			local name = LoadedName(k)
			if name then
				db.attThings = db.attThings or {}
				db.attThings[k] = name
				pending[k], tries[k] = nil, nil
			elseif (tries[k] or 0) >= FILL_TRIES then
				pending[k], tries[k] = nil, nil
			else
				tries[k] = (tries[k] or 0) + 1
				Ask(k)
			end
		end
	end
	return true
end
ns.MissingFillStep = FillStep

-- WHAT: Starts the fill a while after entering the world (the login burst of other addons is over by then).
local fillFrame = CreateFrame("Frame")
fillFrame:RegisterEvent("PLAYER_ENTERING_WORLD")
fillFrame:SetScript("OnEvent", function(self)
	self:UnregisterEvent("PLAYER_ENTERING_WORLD")
	if not (C_Timer and C_Timer.NewTicker) then return end
	C_Timer.After(FILL_START, function()
		local ticker
		ticker = C_Timer.NewTicker(FILL_EVERY, function()
			local ok, more = pcall(FillStep)
			if not ok or not more then ticker:Cancel() end
		end)
	end)
end)
