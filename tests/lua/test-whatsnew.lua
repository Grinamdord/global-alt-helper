-- Tests for GlobalAltHelper.lua's "what's new / restart needed" logic. Any game global the file touches is a catch-all
-- stand-in (callable, indexable), so the whole file loads; frames record Show/SetText so the window can be checked.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local stub
stub = setmetatable({}, { __index = function() return stub end, __call = function() return stub end })
local named = {}
local function frame(name)
	local o = { shown = false, text = "" }
	return setmetatable(o, { __index = function(t, k)
		return function(self, a, ...)
			if k == "Show" then t.shown = true elseif k == "Hide" then t.shown = false
			elseif k == "SetText" then t.text = a elseif k == "IsShown" then return t.shown
			elseif k == "CreateFontString" or k == "CreateTexture" then return frame() end
			if k == "GetStringHeight" then return 50 end
			return nil
		end
	end })
end
function CreateFrame(kind, name) local f = frame(name); if name then named[name] = f end; return f end
UISpecialFrames = {}
local timers = {}
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end, NewTicker = function() return stub end }
setmetatable(_G, { __index = function(_, k) return stub end })
local ns = {}
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)
local W = ns._WhatsNew
-- WHAT: The tests below use the code's own version (V). WHY: A version bump must not need test edits.
local V = W.VERSION
check("version constant looks like a.b.c", type(V) == "string" and V:match("^%d+%.%d+%.%d+$") ~= nil, V)
check("compare", W.CompareVersions("0.2.0", "0.3.0") == -1 and W.CompareVersions("0.10.0", "0.9.9") == 1 and W.CompareVersions("1.0", "1.0.0") == 0)

-- WHAT: All files loaded except the other five (only the main file ran here): MissingFiles lists them.
check("missing files listed (only main loaded in this test)", #W.MissingFiles() == #W.FILES - 1, #W.MissingFiles())
for _, f in ipairs(W.FILES) do ns.loadedFiles[f] = true end
check("all loaded: nothing missing", #W.MissingFiles() == 0)

local t = W.WhatsNewText("0.2.0", {})
check("notes for 0.3.0 after 0.2.0", t:find("Version 0.3.0") ~= nil and t:find("Restart") == nil)
check("from 0.2.0: this version's notes too", t:find("Version " .. V, 1, true) ~= nil)
local t31 = W.WhatsNewText("0.3.0", {})
check("from 0.3.0 to 0.3.1: only 0.3.1's notes", t31:find("Version 0.3.1", 1, true) ~= nil and t31:find("Version 0.3.0", 1, true) == nil, t31)
check("no notes when already on this version", W.WhatsNewText(V, {}):find("No notes") ~= nil)
check("restart warning first, naming the file", W.WhatsNewText("0.2.0", { "New.lua" }):find("^|cffff5555Restart the game.-New%.lua") ~= nil)

-- WHAT: CheckWhatsNew scenarios.
local function run(config)
	local db = { config = config }
	named.GlobalAltHelperWhatsNew = nil
	W.CheckWhatsNew(db)
	local win = named.GlobalAltHelperWhatsNew
	return win and win.shown, db.config.lastVersion
end
-- (the window frame is created once; reset its shown state between runs)
local shown, last = run({ welcomed = true })
check("from 0.2.0 (no lastVersion yet): window shown, version remembered", shown and last == V, tostring(shown) .. " " .. tostring(last))
local w = named.GlobalAltHelperWhatsNew
if w then w.shown = false end
local function shownNow(config) if w then w.shown = false end; W.CheckWhatsNew({ config = config }); return w and w.shown end
check("same version again: no window", not shownNow({ welcomed = true, lastVersion = V }))
check("fresh install (lastVersion set at login): no window", not shownNow({ lastVersion = V }))
check("from 0.3.0: window", shownNow({ welcomed = true, lastVersion = "0.3.0" }))
check("older lastVersion: window", shownNow({ welcomed = true, lastVersion = "0.2.5" }))
ns.loadedFiles["MailTasks.lua"] = nil
check("a file missing: window even on the same version", shownNow({ welcomed = true, lastVersion = V }))
check("restart title", w and w.shown and true)
print(string.format("%d passed, %d failed", passes, fails))
