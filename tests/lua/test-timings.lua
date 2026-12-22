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
fire("PLAYER_LOGOUT")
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

print(string.format("%d passed, %d failed", passes, fails))
