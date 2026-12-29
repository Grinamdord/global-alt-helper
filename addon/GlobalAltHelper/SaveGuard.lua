--[[
SaveGuard.lua — keeps the saved file small enough for the game to load.

WHAT: At logout, after everything else has saved its data, counts the different numbers and strings in the saved data.
      When there are too many, it packs the item database into long strings. If that isn't enough, it leaves out data
      the addon can collect again (the item database first, then the shared names of the missing lists) and says so in
      chat at the next login. Characters and their history are never touched. At login it unpacks the item database,
      so the rest of the addon only ever sees GlobalAltHelper.itemDB.items.
WHY:  Issue #22: the game loads a saved file as one Lua 5.1 file, which may hold at most 262,144 different numbers and
      strings. A full Retail item scan (110,561 items) made 414,343. The game couldn't load the file, the addon started
      empty, and the next logout overwrote every character. The item numbers and names alone are ~180,000 values, so
      trimming fields can't fix it; as strings of 200 items each, the whole database is ~550 values.

Saved form (only when the plain form is too big; web/item-pack.js reads it too, keep the two in step):
  itemDB.packed      = { chunk, chunk, ... }   each chunk up to PER_CHUNK items, each item ended by ";"
  itemDB.packedCount = number of items in the chunks
  itemDB.items       = items that don't fit the packed form (normally none)
  One item: its number, then the fields in FIELDS order, separated by "^"; an empty field is nil.
    text fields:  %, ^, ;, ~, comma and control characters written as %XX (hexadecimal); an empty text is "%-"
    from:         its lines, separated by "~"
    hunt:         its places, separated by "~", each "m,t,r,rn"
]]

local ADDON_NAME, ns = ...
-- WHAT: Marks this file as loaded. WHY: GlobalAltHelper.lua compares against its file list to tell the user to restart
--       the game when an update added a file that /reload doesn't load (see WhatsNew there).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["SaveGuard.lua"] = true

-- WHAT: PACK_AT: from this many different values the item database is packed. DROP_AT: from this many after packing,
--       data is left out.
-- WHY:  Both stay well under Lua's 262,144, because a few values are still added after the count (AltMap's position,
--       the timings). Forever saves (~72,000) stay in the plain form, which older dashboards can read.
local PACK_AT, DROP_AT = 180000, 235000
local PER_CHUNK = 200

-- ---------------------------------------------------------------------------------------------
-- Counting
-- ---------------------------------------------------------------------------------------------

-- WHAT: The number of different numbers and strings in `root` (keys and values), stopping at `cap`.
-- WHY:  That is what Lua's limit counts. List positions are counted although the game's file doesn't write most of
--       them, so the answer errs on the high side. Stopping at the cap keeps the count cheap on a huge database.
local function CountValues(root, cap)
	local seen, n = {}, 0
	-- WHAT: Adds one key or value; tables are walked. RETURNS false once the cap is reached.
	local function add(v)
		local t = type(v)
		if t == "table" then
			for k, x in pairs(v) do
				if not add(k) or not add(x) then return false end
			end
		elseif (t == "string" or t == "number") and not seen[v] then
			seen[v] = true
			n = n + 1
		end
		return n < cap
	end
	add(root)
	return n
end

-- ---------------------------------------------------------------------------------------------
-- Packing
-- ---------------------------------------------------------------------------------------------

-- WHAT: The packed fields in order, after the item number, with their kind. See ItemScan.lua's Record for meanings.
local FIELDS = { { "n", "text" }, { "q", "number" }, { "e", "text" }, { "c", "number" }, { "sc", "number" },
	{ "il", "number" }, { "rl", "number" }, { "set", "number" }, { "ic", "number" }, { "ap", "number" },
	{ "src", "number" }, { "k", "number" }, { "from", "from" }, { "hunt", "hunt" } }
local KNOWN = {}
for _, f in ipairs(FIELDS) do KNOWN[f[1]] = true end
local HUNT_KNOWN = { m = true, t = true, r = true, rn = true }

-- WHAT: One item as a pattern with a capture for the number and each field. WHY: One gmatch over a chunk is the
--       fastest way to read it back in plain Lua.
local ITEM_PATTERN = "([^%^;]*)" .. ("%^([^%^;]*)"):rep(#FIELDS) .. ";"

local function EscapeByte(c) return ("%%%02X"):format(c:byte()) end
-- WHAT: Text with the separators written as %XX. WHY: Item names hold commas, and any text could hold the others.
local function Escape(s)
	if s == "" then return "%-" end
	return (s:gsub("[%%%^;~,%c]", EscapeByte))
end
local function UnescapeByte(hex) return string.char(tonumber(hex, 16)) end
local function Unescape(s)
	if s == "" then return nil end
	if s == "%-" then return "" end
	if not s:find("%", 1, true) then return s end
	return (s:gsub("%%(%x%x)", UnescapeByte))
end

-- WHAT: True for a whole number that survives being written as text. WHY: Item data is whole numbers; anything else
--       keeps its item in the plain form instead of being rounded.
local function Whole(v) return type(v) == "number" and v % 1 == 0 and v > -1e14 and v < 1e14 end
local function Digits(v) return ("%.0f"):format(v) end

-- WHAT: The length of a plain list (1..n and nothing else), or nil for anything else, an empty table included.
local function ListLength(t)
	if type(t) ~= "table" then return nil end
	local n = 0
	for _ in pairs(t) do n = n + 1 end
	for i = 1, n do if t[i] == nil then return nil end end
	return n > 0 and n or nil
end

-- WHAT: One encoder per field kind: value -> text, or nil when the value doesn't fit the packed form.
local ENCODE = {
	text = function(v) return type(v) == "string" and Escape(v) or nil end,
	number = function(v) return Whole(v) and Digits(v) or nil end,
	from = function(v)
		local n, out = ListLength(v), {}
		if not n then return nil end
		for i = 1, n do
			if type(v[i]) ~= "string" then return nil end
			out[i] = Escape(v[i])
		end
		return table.concat(out, "~")
	end,
	hunt = function(v)
		local n, out = ListLength(v), {}
		if not n then return nil end
		for i = 1, n do
			local h = v[i]
			if type(h) ~= "table" or not Whole(h.m) or type(h.t) ~= "string" or not (h.r == nil or Whole(h.r))
				or not (h.rn == nil or type(h.rn) == "string") then return nil end
			for k in pairs(h) do if not HUNT_KNOWN[k] then return nil end end
			out[i] = Digits(h.m) .. "," .. Escape(h.t) .. "," .. (h.r and Digits(h.r) or "") .. "," .. (h.rn and Escape(h.rn) or "")
		end
		return table.concat(out, "~")
	end,
}

-- WHAT: One item as text, or nil when something in it doesn't fit (it then stays a plain table).
-- WHY:  A field a later version adds must never be lost just because this list doesn't know it yet.
local function EncodeItem(id, it)
	if not Whole(id) or type(it) ~= "table" then return nil end
	for k in pairs(it) do if not KNOWN[k] then return nil end end
	local out = { Digits(id) }
	for i, f in ipairs(FIELDS) do
		local v = it[f[1]]
		local text = ""
		if v ~= nil then
			text = ENCODE[f[2]](v)
			if not text then return nil end
		end
		out[i + 1] = text
	end
	return table.concat(out, "^") .. ";"
end

-- WHAT: The packed "from" and "hunt" texts back to their lists; an empty text is nil. WHY: The reverse of ENCODE.from and
--       ENCODE.hunt: the rest of the addon expects the same tables the item scan made.
local function DecodeFrom(s)
	if s == "" then return nil end
	local out = {}
	for line in (s .. "~"):gmatch("([^~]*)~") do out[#out + 1] = Unescape(line) end
	return out
end
local function DecodeHunt(s)
	if s == "" then return nil end
	local out = {}
	for m, t, r, rn in (s .. "~"):gmatch("([^,~]*),([^,~]*),([^,~]*),([^,~]*)~") do
		out[#out + 1] = { m = tonumber(m), t = Unescape(t), r = tonumber(r), rn = Unescape(rn) }
	end
	return out
end

-- WHAT: Replaces itemDB.items by packed strings. RETURNS true when it packed something.
-- WHY:  Everything is built first and swapped in at the end, so an error halfway leaves the plain items as they were.
local function Pack(idb)
	-- WHAT: `packed` still there = this session couldn't unpack it. WHY: Overwriting it would lose those items.
	if type(idb) ~= "table" or type(idb.items) ~= "table" or idb.packed then return false end
	local chunks, part, plain, n = {}, {}, {}, 0
	for id, it in pairs(idb.items) do
		local text = EncodeItem(id, it)
		if text then
			n = n + 1
			part[#part + 1] = text
			if #part == PER_CHUNK then chunks[#chunks + 1] = table.concat(part); part = {} end
		else
			plain[id] = it
		end
	end
	if #part > 0 then chunks[#chunks + 1] = table.concat(part) end
	if n == 0 then return false end
	idb.packed, idb.packedCount, idb.items = chunks, n, plain
	return true
end

-- WHAT: Turns the packed strings back into itemDB.items. RETURNS true when it did.
-- WHY:  The packed form is only removed once every item came back, so a damaged one is kept rather than thrown away.
local function Unpack(idb)
	if type(idb) ~= "table" or type(idb.packed) ~= "table" then return false end
	local items, n = {}, 0
	for _, chunk in ipairs(idb.packed) do
		for id, name, q, e, c, sc, il, rl, set, ic, ap, src, k, from, hunt in chunk:gmatch(ITEM_PATTERN) do
			n = n + 1
			-- WHAT: tonumber("") is nil, so an empty number field comes back as nil.
			items[tonumber(id)] = { n = Unescape(name), q = tonumber(q), e = Unescape(e), c = tonumber(c), sc = tonumber(sc),
				il = tonumber(il), rl = tonumber(rl), set = tonumber(set), ic = tonumber(ic), ap = tonumber(ap),
				src = tonumber(src), k = tonumber(k), from = DecodeFrom(from), hunt = DecodeHunt(hunt) }
		end
	end
	if n ~= idb.packedCount then return false end
	for id, it in pairs(idb.items or {}) do items[id] = it end
	idb.items, idb.packed, idb.packedCount = items, nil, nil
	return true
end

-- ---------------------------------------------------------------------------------------------
-- The guard
-- ---------------------------------------------------------------------------------------------

-- WHAT: Brings `db` under the limit: pack the item database, then leave out the item database, then the shared names
--       of the missing lists. Notes in db.saveNote what was left out, for the chat message at the next login.
--       RETURNS the final count and what it did ("plain", "packed" or "trimmed").
-- WHY:  Only data the addon collects again is ever left out: the item scan rebuilds the item database, and each
--       character's logout scan saves the names again. Characters, history and recipes can't be rebuilt.
local function Fit(db)
	local n = CountValues(db, PACK_AT)
	if n < PACK_AT then return n, "plain" end
	-- WHAT: pcall: if packing fails, the steps below still make the file loadable.
	pcall(Pack, db.itemDB)
	n = CountValues(db, DROP_AT)
	if n < DROP_AT then return n, "packed" end
	local note = { at = time() }
	if db.itemDB then
		db.itemDB, note.items = nil, true
		n = CountValues(db, DROP_AT)
	end
	if n >= DROP_AT and (db.attThings or db.attPending) then
		db.attThings, db.attPending, note.names = nil, nil, true
		n = CountValues(db, DROP_AT)
	end
	-- WHAT: Still too big with only characters and history left. WHY: Those are never removed, so the player is warned.
	if n >= DROP_AT then note.full = true end
	db.saveNote = note
	return n, "trimmed"
end

-- WHAT: The logout parts that must be finished before the guard runs: "main" (GlobalAltHelper.lua's character save)
--       and "items" (ItemScan.lua's collected-state refresh).
-- WHY:  Both handle the same logout event in frames of their own, and the item refresh needs the plain items. Waiting
--       for both, in either order, doesn't depend on which frame the game calls first.
local waiting = { main = true, items = true }
function ns.SaveGuardDone(part)
	waiting[part] = nil
	if next(waiting) then return end
	local db = GlobalAltHelper
	if type(db) ~= "table" then return end
	local t0 = ns.Clock and ns.Clock() or 0
	local ok, n, how = pcall(Fit, db)
	db.perf = db.perf or {}
	-- WHAT: For /gah timings at the next login. WHY: The real cost on a full Retail database only shows in game.
	db.perf.guard = { ms = ns.Clock and (ns.Clock() - t0) or nil, values = ok and n or nil, how = ok and how or "failed" }
end

-- WHAT: Tells the player what the last logout left out, and why, once.
local function TellNote(db)
	local note = db.saveNote
	if type(note) ~= "table" then return end
	db.saveNote = nil
	local gone = {}
	if note.items then gone[#gone + 1] = "the item database (the Sets and Weapons pages and the hunting lists use it)" end
	if note.names then gone[#gone + 1] = "the names in the missing lists (each character saves its own again at its next logout)" end
	if #gone > 0 then
		ns.Print("Your saved data got too big for the game to load, so the last save left out " .. table.concat(gone, " and ") ..
			". Your characters and their history are safe.")
	end
	if note.full then
		ns.Print("Warning: your saved characters and history alone are now close to the most the game can load. Please " ..
			"back up GlobalAltHelper.lua (in WTF\\Account\\<account>\\SavedVariables) and report this to the addon's author.")
	end
end

local frame = CreateFrame("Frame")
frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_LOGIN")
frame:SetScript("OnEvent", function(_, event, arg1)
	if event == "ADDON_LOADED" and arg1 == ADDON_NAME then
		-- WHAT: Plain items back before anything uses them. pcall: a damaged database must not stop the addon loading.
		local db = GlobalAltHelper
		if type(db) == "table" and db.itemDB and db.itemDB.packed then
			local t0 = ns.Clock and ns.Clock() or 0
			pcall(Unpack, db.itemDB)
			if ns.perf and ns.Clock then ns.perf.unpackMs = ns.Clock() - t0 end
		end
	elseif event == "PLAYER_LOGIN" then
		-- WHAT: A few seconds in, after the login chat burst, so the message isn't scrolled away.
		C_Timer.After(6, function() if type(GlobalAltHelper) == "table" then TellNote(GlobalAltHelper) end end)
	end
end)

-- WHAT: The pieces the tests call directly.
ns._SaveGuard = { CountValues = CountValues, Pack = Pack, Unpack = Unpack, Fit = Fit, TellNote = TellNote,
	PACK_AT = PACK_AT, DROP_AT = DROP_AT }
