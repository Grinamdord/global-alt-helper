-- Tests for GlobalAltHelper.lua's load timings (ns.perf, db.perf) and `/gah timings`. Game globals are catch-all
-- stand-ins; the frames record their OnEvent scripts so events can be fired through the real handler.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local stub
stub = setmetatable({}, { __index = function() return stub end, __call = function() return stub end })
local handlers = {}
local function frame()
	local o = {}
	return setmetatable(o, { __index = function(t, k)
		return function(self, a, b)
			if k == "SetScript" and a == "OnEvent" then handlers[#handlers + 1] = { f = self, fn = b } end
			if k == "CreateFontString" or k == "CreateTexture" then return frame() end
			return nil
		end
	end })
end
function CreateFrame() return frame() end
UISpecialFrames, SlashCmdList, StaticPopupDialogs = {}, {}, {}
date, time = os.date, os.time
C_Timer = { After = function() end, NewTicker = function() return stub end }
-- WHAT: A clock that moves 5 ms per reading, so every measured span is positive.
local now = 1000
function debugprofilestop() now = now + 5; return now end
GlobalAltHelper = nil
local printed = {}
DEFAULT_CHAT_FRAME = { AddMessage = function(_, msg) printed[#printed + 1] = msg end }
setmetatable(_G, { __index = function(_, k) if k == "GlobalAltHelper" then return nil end return stub end })
local ns = {}
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)
-- WHAT: The last file's end marker (AltMap.lua sets it in the game).
ns.perf.filesDone = ns.Clock()

local function fire(event, arg1)
	for _, h in ipairs(handlers) do pcall(h.fn, h.f, event, arg1) end
end
check("file start noted", type(ns.perf.fileStart) == "number")
fire("ADDON_LOADED", "GlobalAltHelper")
check("saved-file read measurable", ns.perf.loadedAt and ns.perf.loadedAt > ns.perf.filesDone)
check("ADDON_LOADED timed", (ns.perf.addonLoadedMs or 0) > 0, ns.perf.addonLoadedMs)
fire("ADDON_LOADED", "SomeOtherAddon")
fire("PLAYER_LOGIN")
check("login timed", (ns.perf.loginMs or 0) > 0)
fire("PLAYER_ENTERING_WORLD")
local first = ns.perf.worldMs
check("entering the world timed", (first or 0) > 0)
fire("PLAYER_ENTERING_WORLD")
check("only the first entering the world is kept", ns.perf.worldMs == first)
-- WHAT: The size check (SaveGuard.lua, issue #22) is told once the character save and its timings are done.
local guardPart, logoutMsAtGuard
ns.SaveGuardDone = function(part) guardPart = part; logoutMsAtGuard = GlobalAltHelper.perf.logoutMs end
fire("PLAYER_LOGOUT")
check("size check told after the save", guardPart == "main" and (logoutMsAtGuard or 0) > 0, guardPart)
check("logout timed and saved", GlobalAltHelper and GlobalAltHelper.perf and (GlobalAltHelper.perf.logoutMs or 0) > 0 and GlobalAltHelper.perf.at ~= nil)

printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
local all = table.concat(printed, "\n")
check("timings printed", all:find("Load timings") ~= nil and all:find("Reading its saved file: %d+ ms") ~= nil and all:find("Last logout save") ~= nil, all)
check("no shared-look line before ItemScan saved one", all:find("Shared%-look lists") == nil, all)

-- WHAT: Issue #8: the item refresh's shared-look counts (saved by ItemScan.lua at logout) show in /gah timings.
GlobalAltHelper.perf.sharedLooks = { asked = 40, empty = 40, hits = 0, shared = 167 }
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("shared-look counts printed", all:find("Shared%-look lists at that logout: 40 of 40 empty, 0 with another collected source; 167 items marked") ~= nil, all)

-- WHAT: The logout breakdown (2026-12-24): ATT's update pass and the outside-any-row walk show on their own.
-- WHY:  A Retail logout took 3.7 s and only 1.9 s of it was accounted for; these say where the rest goes.
GlobalAltHelper.perf.missing = { resetMs = 226, collectMs = 1670, outsideMs = 900, updateMs = 1500, outsideCount = 15314, outsideChars = 231383 }
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("ATT update pass printed", all:find("ATT's update pass: 1%.5 s") ~= nil, all)
check("outside walk printed", all:find("1%.7 s collecting %(900 ms of it for the outside list%)") ~= nil, all)
-- WHAT: An older save without the new fields still prints the old line, without the new parts.
GlobalAltHelper.perf.missing = { resetMs = 27, collectMs = 288, outsideCount = 2094, outsideChars = 28824 }
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("older save: no update-pass line", all:find("ATT's update pass") == nil and all:find("288 ms collecting%.") ~= nil, all)

check("no size-check line before SaveGuard saved one", all:find("size check") == nil, all)
-- WHAT: Issue #22: how full the saved file is, and that the item database was packed.
GlobalAltHelper.perf.guard = { ms = 1200, values = 154284, how = "packed" }
ns.perf.unpackMs = 800
printed = {}
SlashCmdList.GLOBALALTHELPER("timings")
all = table.concat(printed, "\n")
check("size check printed", all:find("Saved file size check: 1.2 s, about 154284 of 262144 values, item database packed. Unpacking at login: 800 ms.", 1, true) ~= nil, all)

print(string.format("%d passed, %d failed", passes, fails))
