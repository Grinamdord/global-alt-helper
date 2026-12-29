-- Tests for ItemScan.lua against stand-in game/ATT APIs. Run via run.js with ADDON_FILE = ItemScan.lua.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- ---- WoW stand-ins ----
GlobalAltHelper = {}
local printed = {}
local ns = {
	InitDB = function() return GlobalAltHelper end,
	Print = function(m) printed[#printed + 1] = m end,
}
local now = 100
function GetTime() return now end
function time() return 5000 end
function date() return "2026-12-01 10:00" end
function GetBuildInfo() return "1.60.1" end
C_AddOns = { GetAddOnMetadata = function() return "5.4.19" end }
local ticker
C_Timer = { NewTicker = function(_, fn) ticker = { fn = fn, Cancel = function(self) self.cancelled = true end }; return ticker end }
local handler
function CreateFrame() return { RegisterEvent = function() end, SetScript = function(_, _, fn) handler = fn end } end
local function fire(event, ...) handler(nil, event, ...) end
local function tick(n) for _ = 1, (n or 1) do if ticker and not ticker.cancelled then ticker.fn() end end end

-- WHAT: Item data. instant = {equipLoc, icon, classID, subClassID}; full = cached GetItemInfo data (nil = uncached).
local instant, full, requested = {}, {}, {}
local function item(id, equipLoc, classID, name, opts)
	opts = opts or {}
	instant[id] = { equipLoc, 1000 + id, classID, opts.sc or 1 }
	if name then
		full[id] = { name, "link", opts.q or 2, opts.il or 10, opts.rl or 5, "Armor", "Cloth", 1, equipLoc, 1000 + id, 1, classID, opts.sc or 1, 2, 0, opts.set or 0 }
	end
end
C_Item = {
	GetItemInfoInstant = function(id) local i = instant[id]; if i then return id, "t", "s", i[1], i[2], i[3], i[4] end end,
	GetItemInfo = function(id) local f = full[id]; if f then return (table.unpack or unpack)(f) end end,
	RequestLoadItemDataByID = function(id) requested[#requested + 1] = id end,
}
-- WHAT: Transmog: item -> appearance/source; owned sources.
local looks, owned, shared = {}, {}, {}
C_TransmogCollection = {
	GetItemInfo = function(id) local l = looks[id]; if l then return l[1], l[2] end end,
	PlayerHasTransmogItemModifiedAppearance = function(s) return owned[s] == true end,
	GetAllAppearanceSources = function(ap) return shared[ap] or {} end,
}

-- ---- Stand-in ATT: root > category > zone > header > npc > item ----
local root = { name = "ROOT" }
local cat = { name = "Zones", parent = root }
local zone = { text = "|cffffd200Elwynn Forest|r", parent = cat }
local vendors = { name = "Vendors", parent = zone }
local npc = { name = "Some Vendor", parent = vendors }
local container = {}
local function att(id) container[id] = { { itemID = id, parent = npc } } end
AllTheThings = { SearchForFieldContainer = function(field) return field == "itemID" and container or nil end }

-- Items:
item(101, "INVTYPE_HAND", 4, "Disciple's Gloves", { q = 1, set = 0 });       att(101); looks[101] = { 11, 201 }; owned[201] = true
item(102, "INVTYPE_CHEST", 4, "Disciple's Vest", { q = 2 });                att(102); looks[102] = { 12, 202 }; shared[12] = { 202, 299 }; owned[299] = true
item(103, "INVTYPE_FEET", 4, "Valor Boots", { q = 3, set = 187 });          att(103); looks[103] = { 13, 203 }
item(104, "INVTYPE_FINGER", 4, "Plain Ring", {});                            att(104)   -- no look
item(105, "INVTYPE_BAG", 1, "Linen Bag", {});                                att(105)   -- bag: skipped
item(106, "", 15, "Junk", {});                                               att(106)   -- not equippable: skipped
item(107, "INVTYPE_WEAPON", 2, nil, {});                                     att(107); looks[107] = { 17, 207 }  -- uncached
container[101.01] = container[101]                                                      -- same item, modded ID
item(108, "INVTYPE_WAIST", 4, "Zone Belt", {}); container[108] = { { itemID = 108, parent = vendors } }  -- shallow path
item(109, "INVTYPE_SHOULDER", 4, "Zone Pads", {}); container[109] = { { itemID = 109, parent = zone } }  -- under a zone: top category kept, root dropped

local chunk = assert(loadfile(ADDON_FILE))
chunk("GlobalAltHelper", ns)

-- 1. ATT not ready: clear message, no scan.
local realATT = AllTheThings; AllTheThings = nil
ns.ScanItemsCommand("")
check("no ATT: message", printed[#printed]:find("isn't available") ~= nil, printed[#printed])
check("no ATT: no ticker", ticker == nil)
AllTheThings = realATT

-- 2. Start: wearable items queued; cached ones saved on the first tick, uncached one requested.
ns.ScanItemsCommand("")
check("started", printed[#printed]:find("7 wearable items to fetch") ~= nil, printed[#printed])
tick()
local items = GlobalAltHelper.itemDB.items
check("gloves saved", items[101] and items[101].n == "Disciple's Gloves" and items[101].q == 1 and items[101].e == "HAND", items[101] and items[101].e)
check("no set 0", items[101].set == nil)
check("set ID kept", items[103] and items[103].set == 187)
check("bag skipped", items[105] == nil)
check("non-gear skipped", items[106] == nil)
check("ring kept, no look", items[104] and items[104].ap == nil and items[104].k == nil)
check("own look collected = 2", items[101].k == 2 and items[101].ap == 11)
check("shared look collected = 1", items[102].k == 1)
check("not collected = 0", items[103].k == 0)
-- WHAT: The source ID is saved next to the appearance ID (PRD-001 issue #4); a ring without a look has neither.
check("source ID saved", items[101].src == 201, items[101].src)
check("no look, no source ID", items[104].src == nil)
check("source path, no root/category, no colours", items[101].from and items[101].from[1] == "Elwynn Forest > Vendors > Some Vendor", items[101].from and items[101].from[1])
check("top category kept", items[108] and items[108].from and items[108].from[1] == "Zones > Elwynn Forest > Vendors", items[108] and items[108].from and items[108].from[1])
check("root dropped", items[109] and items[109].from and items[109].from[1] == "Zones > Elwynn Forest", items[109] and items[109].from and items[109].from[1])
check("uncached requested once", #requested == 1 and requested[1] == 107, #requested)
check("modded ID merged", (function() local n = 0; for _ in pairs(items) do n = n + 1 end; return n == 6 end)())

-- 3. The server answers: saved, scan finishes.
full[107] = { "Rusty Sword", "link", 0, 3, 1, "Weapon", "Swords", 1, "INVTYPE_WEAPON", 1107, 1, 2, 7, 1, 0, 0 }
fire("GET_ITEM_INFO_RECEIVED", 107, true)
check("answer saved", items[107] and items[107].n == "Rusty Sword" and items[107].sc == 7)
tick()
check("finished", printed[#printed]:find("finished: 7 items saved") ~= nil, printed[#printed])
check("ticker stopped", ticker.cancelled == true)
check("meta saved", GlobalAltHelper.itemDB.scannedAt == 5000 and GlobalAltHelper.itemDB.total == 7 and GlobalAltHelper.itemDB.gameVersion == "1.60.1")

-- 4. Re-run: everything saved, nothing fetched; collected state refreshed.
owned[203] = true
requested = {}
ns.ScanItemsCommand("")
check("resume: nothing to fetch", printed[#printed]:find("already saved") ~= nil, printed[#printed])
check("resume: refreshed collected", items[103].k == 2)
check("resume: no requests", #requested == 0)

-- 5. Request window: 30 uncached items -> 20 requests at once. A timed-out item isn't waited for again: the main pass
--    finishes and the background retry asks for the unanswered ones, 5 at a time, for 3 rounds.
-- WHY: User report (2026-12-23): a friend's scan sat at 99% for so long they killed it.
local function deadCount() local n = 0; for _ in pairs(GlobalAltHelper.itemDB.dead or {}) do n = n + 1 end; return n end
for id = 300, 329 do item(id, "INVTYPE_HEAD", 4, nil, {}); att(id) end
ns.ScanItemsCommand("")
tick()
check("window of 20", #requested == 20, #requested)
tick()
check("still 20 while waiting", #requested == 20, #requested)
now = now + 7; tick()                      -- the 20 time out once: handed on, not re-requested; the last 10 requested
check("no main-pass retry; rest requested", #requested == 30, #requested)
check("still running while the last 10 wait", ns.ItemScanProgress().running == true)
now = now + 7; tick()                      -- the 10 time out: main pass finished; background asks for the first 5
check("finished without waiting", printed[#printed]:find("finished: 7 items saved, 30 the server hasn't answered yet") ~= nil, printed[#printed])
check("background asks 5 at once", #requested == 35 and requested[31] == 300 and requested[35] == 304, #requested)
local p5 = ns.ItemScanProgress()
check("progress: idle, retrying 30", p5.running == false and p5.retrying == 30, tostring(p5.running) .. " " .. tostring(p5.retrying))
check("unanswered marked dead", deadCount() == 30, deadCount())
check("missing count saved", GlobalAltHelper.itemDB.missing == 30)
check("ticker keeps going for the background", ticker.cancelled ~= true)
-- WHAT: One answer arrives in the background: saved with its ATT source path, no longer dead.
full[300] = { "Late Helm", "link", 2, 10, 5, "Armor", "Cloth", 1, "INVTYPE_HEAD", 1300, 1, 4, 1, 2, 0, 0 }
fire("GET_ITEM_INFO_RECEIVED", 300, true)
check("background answer saved", items[300] and items[300].n == "Late Helm" and items[300].from ~= nil)
check("background answer not dead", GlobalAltHelper.itemDB.dead[300] == nil and GlobalAltHelper.itemDB.missing == 29)
-- WHAT: The rest never answer: 3 rounds (30 + 29 + 29 requests), then one line and the ticker stops.
for _ = 1, 60 do now = now + 16; tick() end
check("background: 3 rounds of requests", #requested == 30 + 30 + 29 + 29, #requested)
check("background done message", printed[#printed]:find("background retry done: 1 more item saved, 29 the server never answered") ~= nil, printed[#printed])
check("background: ticker stopped", ticker.cancelled == true)
check("still-dead remembered", deadCount() == 29 and GlobalAltHelper.itemDB.missing == 29, deadCount())
-- WHAT: The next Update skips the main pass for dead items and retries them in the background straight away.
requested = {}
ns.ScanItemsCommand("")
check("update: dead go to the background", printed[#printed]:find("29 the server didn't answer last time") ~= nil, printed[#printed])
tick()
check("update: only background requests", #requested == 5 and requested[1] == 301, #requested)
ns.ScanItemsCommand("stop")
check("stop the background retry", printed[#printed]:find("background retry stopped") ~= nil and ticker.cancelled == true, printed[#printed])

-- 6. Server says an item doesn't exist: dropped straight away.
container = {}; for k in pairs(container) do container[k] = nil end
AllTheThings.SearchForFieldContainer = function() return container end
item(400, "INVTYPE_LEGS", 4, nil, {}); att(400)
requested = {}
ns.ScanItemsCommand("")
tick()
fire("GET_ITEM_INFO_RECEIVED", 400, false)
tick()
check("non-existent item finishes the scan", printed[#printed]:find("finished") ~= nil and printed[#printed]:find("1 the server") ~= nil, printed[#printed])
check("old dead items ATT no longer lists are forgotten", deadCount() == 1 and GlobalAltHelper.itemDB.dead[400], deadCount())

-- 7. Stop mid-scan, then full rescan clears.
item(401, "INVTYPE_LEGS", 4, nil, {}); att(401)
ns.ScanItemsCommand("")
ns.ScanItemsCommand("stop")
check("stopped", printed[#printed]:find("stopped") ~= nil and printed[#printed]:find("hasn't answered") == nil, printed[#printed])
ns.ScanItemsCommand("stop")
check("stop when idle", printed[#printed]:find("No item scan") ~= nil)
GlobalAltHelper.itemDB.items[999] = { n = "Old" }
ns.ScanItemsCommand("full")
check("full clears", GlobalAltHelper.itemDB.items[999] == nil)
ns.ScanItemsCommand("")
check("already running", printed[#printed]:find("already running") ~= nil, printed[#printed])
ns.ScanItemsCommand("stop")

-- 8. Logout refreshes collected state; errors there are swallowed.
container = {}; att(102); AllTheThings.SearchForFieldContainer = function() return container end
GlobalAltHelper.itemDB.items[102] = { n = "Disciple's Vest", ap = 12, k = 0 }
-- WHAT: The size check (SaveGuard.lua, issue #22) is told once the refresh is done, never before.
local guardPart, kAtGuard
ns.SaveGuardDone = function(part) guardPart = part; kAtGuard = GlobalAltHelper.itemDB.items[102].k end
fire("PLAYER_LOGOUT")
check("logout refresh", GlobalAltHelper.itemDB.items[102].k == 1)
check("size check told after the refresh", guardPart == "items" and kAtGuard == 1, tostring(guardPart) .. "/" .. tostring(kAtGuard))
local realT = C_TransmogCollection.GetItemInfo
C_TransmogCollection.GetItemInfo = function() error("boom") end
guardPart = nil
local ok = pcall(fire, "PLAYER_LOGOUT")
check("logout never errors", ok)
check("size check told even when the refresh fails", guardPart == "items")
ns.SaveGuardDone = nil
C_TransmogCollection.GetItemInfo = realT

-- 9. Status.
ns.ScanItemsCommand("status")
check("status", printed[#printed]:find("Item database: %d+ items saved") ~= nil, printed[#printed])

-- 10. Progress for the options window: live while running (saved before + this run), totals when idle; the window
--     is told on start, every step and at the end.
local notified = 0
ns.OnItemScanProgress = function() notified = notified + 1 end
container = {}; att(102); item(500, "INVTYPE_CHEST", 4, nil, {}); att(500)
AllTheThings.SearchForFieldContainer = function() return container end
ns.ScanItemsCommand("")
local p = ns.ItemScanProgress()
check("progress running", p.running == true and p.done == 1 and p.total == 2, p.done .. "/" .. tostring(p.total))
check("notified on start", notified == 1, notified)
tick()
check("notified on step", notified == 2, notified)
full[500] = { "New Chest", "link", 2, 10, 5, "Armor", "Cloth", 1, "INVTYPE_CHEST", 1500, 1, 4, 1, 2, 0, 0 }
fire("GET_ITEM_INFO_RECEIVED", 500, true)
tick()
p = ns.ItemScanProgress()
check("progress idle", p.running == false and p.done >= 2 and p.looks >= 1 and p.scannedAt == 5000, p.done)
check("notified on finish", notified == 3, notified)
ns.OnItemScanProgress = function() error("ui broke") end
local ok2 = pcall(ns.ScanItemsCommand, "")
check("UI error never breaks the scan", ok2)

-- WHAT: Looks collected under Forever's own source numbers, which only ATT knows (the 2026-12-06 Thuggish Shield and
--       Frostmane Scepter case): the game's item-number answer says "not collected", ATT's sources say collected.
local db = GlobalAltHelper.itemDB
db.items[601] = { n = "Thuggish Shield", ap = 61, k = 0 }      -- ATT source in ATT's saved collection
db.items[602] = { n = "Frostmane Scepter", ap = 62, k = 0 }    -- ATT source the game says is collected
db.items[603] = { n = "Fingerless Gloves", ap = 63, k = 0 }    -- ATT source not collected
db.items[604] = { n = "Stored Zero", ap = 64, k = 0 }          -- ATT stores 0: must not count (0 is true in Lua)
db.items[605] = { n = "No ATT Entry", ap = 65, k = 0 }         -- ATT doesn't list it
looks[601] = { 61, 2296 }; looks[602] = { 62, 3001 }; looks[603] = { 63, 2295 }; looks[604] = { 64, 3002 }
container[601] = { { itemID = 601, sourceID = 158365 } }
container[602] = { { itemID = 602, key = "itemID" }, { itemID = 602, sourceID = 157185 } }  -- second listing has it
container[603] = { { itemID = 603, sourceID = 158364 } }
container[604] = { { itemID = 604, sourceID = 158399 } }
ATTAccountWideData = { Sources = { [158365] = 1, [158399] = 0 } }
owned[157185] = true
ns.RefreshItemCollected()
check("ATT source in ATT's collection: collected", db.items[601].k == 2, db.items[601].k)
check("ATT source the game has: collected", db.items[602].k == 2, db.items[602].k)
check("ATT source not collected: still missing", db.items[603].k == 0, db.items[603].k)
check("ATT's stored 0 doesn't count", db.items[604].k == 0, db.items[604].k)
check("item ATT doesn't list: unchanged", db.items[605].k == 0, db.items[605].k)
-- WHAT: ATT not loaded (or its saved data missing): the game's own answer still works, nothing errors.
db.items[603].k = 0; ATTAccountWideData = nil
local realFind = AllTheThings.SearchForFieldContainer; AllTheThings.SearchForFieldContainer = function() error("not ready") end
check("refresh survives ATT not ready", pcall(ns.RefreshItemCollected))
AllTheThings.SearchForFieldContainer = realFind

-- WHAT: Items saved before the source ID was recorded get it at the next refresh, collected ones too; their other
--       fields stay as they were. An item the game has no look for keeps no source ID.
-- WHY:  PRD-001 issue #4: the estimate needs every look's source ID, without waiting for a full item scan.
db.items[701] = { n = "Old Collected", ap = 71, k = 2, il = 20 }
db.items[702] = { n = "Old Missing", ap = 72, k = 0 }
db.items[703] = { n = "No Look Now", ap = 73, k = 0 }
looks[701] = { 71, 7001 }; looks[702] = { 72, 7002 }
ns.RefreshItemCollected()
check("refresh fills source ID: collected item", db.items[701].src == 7001 and db.items[701].k == 2 and db.items[701].il == 20, db.items[701].src)
check("refresh fills source ID: missing item", db.items[702].src == 7002 and db.items[702].k == 0, db.items[702].src)
check("refresh: no look, no source ID", db.items[703].src == nil)

-- WHAT: Issue #8: Brave's Axe shares look 65038 with the collected Worn Battleaxe, but the game's shared-look list
--       comes back empty, so the game alone never gives k = 1. The logout refresh marks it from the item database.
db.items[801] = { n = "Worn Battleaxe", ap = 81, k = 2 }
db.items[802] = { n = "Brave's Axe", ap = 81, k = 0 }
db.items[803] = { n = "Lonely Axe", ap = 83, k = 0 }          -- nobody has this look
db.items[804] = { n = "Kept Look", ap = 84, k = 1 }           -- already known through another item
looks[801] = { 81, 8102 }; looks[802] = { 81, 8101 }; looks[803] = { 83, 8301 }; looks[804] = { 84, 8401 }
owned[8102] = true                                            -- shared[81] stays unset: the game's list is empty
GlobalAltHelper.perf = nil
fire("PLAYER_LOGOUT")
check("look collected only through another item: k = 1", db.items[802].k == 1, db.items[802].k)
check("own look collected stays 2", db.items[801].k == 2, db.items[801].k)
check("no collected look stays 0", db.items[803].k == 0, db.items[803].k)
check("k = 1 never drops back to 0", db.items[804].k == 1, db.items[804].k)
local sl = GlobalAltHelper.perf and GlobalAltHelper.perf.sharedLooks
check("logout saves the shared-look counts", sl and sl.asked >= 1 and sl.empty >= 1 and sl.shared >= 1, sl and (sl.asked .. "/" .. sl.empty .. "/" .. sl.shared))
-- WHAT: Exactly one hit: the Disciple's Vest (shared[12] lists a collected source); Brave's Axe's empty list isn't one.
check("only a full list with a collected source counts as a hit", sl and sl.hits == 1, sl and sl.hits)
-- WHAT: An item with a look but no k yet still gets its first answer (only-raise must not skip nil).
db.items[805] = { n = "Late Answer", ap = 85 }; looks[805] = { 85, 8501 }
ns.RefreshItemCollected()
check("look without k gets its first answer", db.items[805].k == 0, db.items[805].k)
-- WHAT: A second refresh changes nothing for these items (no flip-flopping at each logout).
db.items[802].k = 1
local _, again = ns.RefreshItemCollected()
check("second refresh: k = 1 kept, nothing re-marked", db.items[802].k == 1 and again.shared == 0, again and again.shared)

-- WHAT: /gah lookcheck: usage on a bad id, then the game's answers and the saved look-mates for Brave's Axe.
printed = {}
ns.LookCheck("axe")
check("lookcheck: usage on a bad id", printed[1] and printed[1]:find("Usage") ~= nil, printed[1])
printed = {}
ns.LookCheck("802")
local out = table.concat(printed, "\n")
check("lookcheck: look, source and saved k", out:find("Item 802 Brave's Axe: look 81, source 8101 %(game no, ATT no%)%. Saved k = 1") ~= nil, out)
check("lookcheck: empty game list reported", out:find("shared%-look list: 0 sources") ~= nil, out)
-- WHAT: Source 8102 was filled in by the logout refresh (issue #4's source ID fill-in).
check("lookcheck: saved look-mate listed", out:find("Saved item 801 Worn Battleaxe: source 8102, k = 2") ~= nil, out)
shared[81] = { 8101, 8102 }
printed = {}
ns.LookCheck("802")
out = table.concat(printed, "\n")
check("lookcheck: each listed source with its state", out:find("source 8102: game yes") ~= nil and out:find("source 8101 %(this item%): game no") ~= nil, out)
printed = {}
ns.LookCheck("104")
check("lookcheck: item without a look", printed[1] and printed[1]:find("no look") ~= nil, printed[1])

-- 11. Built-in item catalog (issue #9): Update and logout fill the database from ItemCatalog.lua instead of the server.
-- WHAT: A fresh account. 901 = in the catalog and in ATT (uncached: only the catalog can supply it); 902 = in ATT, not
--       in the catalog (must still be fetched); 903 = in the catalog, not in ATT (skipped); 101 = already saved with
--       its own name and k = 2 (must not be overwritten).
ns.OnItemScanProgress = nil
GlobalAltHelper.itemDB = { items = { [101] = { n = "Disciple's Gloves", ap = 11, k = 2 } } }
container = {}
att(101)
item(901, "INVTYPE_HEAD", 4, nil, {}); att(901); looks[901] = { 91, 9101 }; owned[9101] = true
item(902, "INVTYPE_CHEST", 4, nil, {}); att(902)
item(903, "INVTYPE_LEGS", 4, nil, {})
AllTheThings.SearchForFieldContainer = function() return container end
local catalogLoads = 0
local function catalog(locale)
	return { addonVersion = "9.9", locale = locale, count = 3, attVersion = "5.5.8", gameVersion = "1.60.1",
		fields = { "n", "q", "e", "c", "sc", "il", "rl", "set", "ic", "ap", "src" },
		load = function()
			catalogLoads = catalogLoads + 1
			return {
				[901] = { "Cat Helm", 2, "HEAD", 4, 1, 20, 15, nil, 1901, 91, 9101 },
				[903] = { "Cat Legs", 2, "LEGS", 4, 1, 20, 15 },
				[101] = { "Catalog Gloves", 1, "HAND", 4, 1, 5, 1, nil, 1101, 11, 201 },
			}
		end }
end
ns.ItemCatalog = catalog("enUS")

-- WHAT: Another client language: no catalog, the normal scan asks the server for 901 too.
function GetLocale() return "deDE" end
check("catalog: other language not offered", ns.ItemCatalogPending() == nil)
requested = {}
ns.ScanItemsCommand("")
tick()
check("catalog: other language scans normally", #requested == 2 and catalogLoads == 0, #requested)
check("catalog: other language not seeded", GlobalAltHelper.itemDB.items[901] == nil)
ns.ScanItemsCommand("stop")

-- WHAT: An English Retail client (game version 12.x) with a catalog built on Forever (1.60.1): no catalog.
-- WHY:  Item levels and required levels differ between the games; Forever's data must never fill a Retail database
--       (found before the 0.5.2 release: the only guard was the language).
function GetLocale() return "enUS" end
function GetBuildInfo() return "12.0.7" end
check("catalog: other game not offered", ns.ItemCatalogPending() == nil)
requested = {}
ns.ScanItemsCommand("")
tick()
check("catalog: other game scans normally", #requested == 2 and catalogLoads == 0, #requested)
check("catalog: other game not seeded", GlobalAltHelper.itemDB.items[901] == nil)
ns.ScanItemsCommand("stop")
function GetBuildInfo() return "1.60.1" end

-- WHAT: enGB uses the enUS catalog: 901 saved from it with ATT's path, 902 fetched, 903 and 101 left alone.
function GetLocale() return "enGB" end
check("catalog: offered before loading", ns.ItemCatalogPending() == 3, ns.ItemCatalogPending())
requested = {}
printed = {}
ns.ScanItemsCommand("")
local seededLine = table.concat(printed, "\n")
check("catalog: Update says it loaded", seededLine:find("1 items loaded from the built%-in catalog") ~= nil, seededLine)
check("catalog: only the rest is fetched", seededLine:find("1 wearable items to fetch") ~= nil, seededLine)
tick()
local ci = GlobalAltHelper.itemDB.items
check("catalog: only non-catalog item requested", #requested == 1 and requested[1] == 902, #requested)
check("catalog: static fields saved", ci[901] and ci[901].n == "Cat Helm" and ci[901].e == "HEAD" and ci[901].il == 20 and ci[901].ic == 1901 and ci[901].src == 9101 and ci[901].set == nil)
check("catalog: source path from this player's ATT", ci[901].from and ci[901].from[1] == "Elwynn Forest > Vendors > Some Vendor", ci[901].from and ci[901].from[1])
check("catalog: collected state from the game", ci[901].k == 2, ci[901].k)
check("catalog: item ATT doesn't list skipped", ci[903] == nil)
check("catalog: saved item not overwritten", ci[101].n == "Disciple's Gloves" and ci[101].k == 2, ci[101].n)
local stamp = GlobalAltHelper.itemDB.catalog
check("catalog: stamped once loaded", stamp and stamp.version == "9.9" and stamp.added == 1, stamp and stamp.added)
check("catalog: not offered again", ns.ItemCatalogPending() == nil)
ns.ScanItemsCommand("stop")
check("catalog: window says where items came from", ns.ItemScanProgress().fromCatalog == true)

-- WHAT: The same catalog version isn't loaded again (Update or logout), even if an item went missing since.
ci[901] = nil
catalogLoads = 0
fire("PLAYER_LOGOUT")
check("catalog: once per version", ci[901] == nil and catalogLoads == 0, catalogLoads)

-- WHAT: A rebuilt catalog with the same addon version but a different item count counts as new.
ns.ItemCatalog.count = 4
catalogLoads = 0
fire("PLAYER_LOGOUT")
check("catalog: rebuilt catalog loads again", ci[901] and ci[901].n == "Cat Helm" and catalogLoads == 1, catalogLoads)
ns.ItemCatalog.count = 3

-- WHAT: ATT not ready at logout (empty item list): nothing seeded, and the catalog isn't marked loaded.
GlobalAltHelper.itemDB = nil
local realContainer = container
AllTheThings.SearchForFieldContainer = function() return {} end
fire("PLAYER_LOGOUT")
check("catalog: ATT not ready doesn't stamp", GlobalAltHelper.itemDB.catalog == nil and ns.ItemCatalogPending() == 3)
AllTheThings.SearchForFieldContainer = function() return realContainer end

-- WHAT: A player who never presses Update gets the database at their first logout, collected state included.
GlobalAltHelper.itemDB = nil
fire("PLAYER_LOGOUT")
local li = GlobalAltHelper.itemDB and GlobalAltHelper.itemDB.items or {}
check("catalog: logout seeds a fresh account", li[901] and li[901].n == "Cat Helm" and li[901].k == 2, li[901] and li[901].k)

-- WHAT: A full scan ignores the catalog: everything comes from the server again.
requested = {}
ns.ScanItemsCommand("full")
tick()
-- WHAT: 901 (catalog item) is requested from the server; 101 is cached in the game so it needs no request.
local asked = {}; for _, id in ipairs(requested) do asked[id] = true end
check("catalog: full scan skips it", #requested == 2 and asked[901] and asked[902] and GlobalAltHelper.itemDB.catalog == nil, #requested)
ns.ScanItemsCommand("stop")

-- WHAT: A broken catalog never breaks Update or logout; the scan just runs without it.
ns.ItemCatalog = catalog("enUS"); ns.ItemCatalog.load = function() error("bad catalog") end
GlobalAltHelper.itemDB = nil
check("catalog: broken one doesn't break logout", pcall(fire, "PLAYER_LOGOUT"))
requested = {}
check("catalog: broken one doesn't break Update", pcall(ns.ScanItemsCommand, ""))
tick()
check("catalog: broken one falls back to the server", #requested == 2, #requested)
ns.ScanItemsCommand("stop")
ns.ItemCatalog = nil
print(passes .. " passed, " .. fails .. " failed")

