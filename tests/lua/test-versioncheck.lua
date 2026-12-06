-- Tests for VersionCheck.lua: version messages between copies of the addon.
-- Usage: node tests/lua/run.js test-versioncheck.lua addon/GlobalAltHelper/VersionCheck.lua
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end

-- WHAT: Stand-ins for the game: a frame, the timer, chat sending (recorded), group and instance state.
function CreateFrame() return { RegisterEvent = function() end, SetScript = function() end } end
C_Timer = { After = function() end }
local sent, now, combat, inside = {}, 1000, false, false
C_ChatInfo = { SendAddonMessage = function(p, t, ch, to) sent[#sent + 1] = { p = p, t = t, ch = ch, to = to } end,
	RegisterAddonMessagePrefix = function() end }
function GetTime() return now end
function InCombatLockdown() return combat end
function IsInInstance() return inside end
function IsInGuild() return true end
local db = { config = {} }
local printed = {}
-- WHAT: The shared helpers GlobalAltHelper.lua gives the file (version 0.3.0 and its version compare).
local ns = { InitDB = function() return db end, Print = function(s) printed[#printed + 1] = s end,
	_WhatsNew = { VERSION = "0.3.0", CompareVersions = function(a, b)
		local pa, pb = {}, {}
		for n in tostring(a):gmatch("%d+") do pa[#pa + 1] = tonumber(n) end
		for n in tostring(b):gmatch("%d+") do pb[#pb + 1] = tonumber(n) end
		for i = 1, math.max(#pa, #pb) do local x, y = pa[i] or 0, pb[i] or 0; if x ~= y then return x < y and -1 or 1 end end
		return 0
	end } }
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)
local V = ns._VersionCheck
check("file marks itself loaded", ns.loadedFiles["VersionCheck.lua"] == true)

-- WHAT: Receiving versions.
check("other prefixes ignored", V.OnMessage("DBM", "H:9.9.9", "GUILD", "Alt One") == nil and #printed == 0)
check("same version: nothing", V.OnMessage("GAH", "H:0.3.0", "GUILD", "Alt One") == nil and #printed == 0)
check("garbage ignored", V.OnMessage("GAH", "H:0.4", "GUILD", "Alt One") == nil and V.OnMessage("GAH", "hello", "GUILD", "Alt One") == nil)
check("newer version: told once", V.OnMessage("GAH", "H:0.4.0", "GUILD", "Alt One") == "told" and #printed == 1, printed[1])
check("the line names both versions", printed[1] and printed[1]:find("0.4.0", 1, true) and printed[1]:find("0.3.0", 1, true))
check("newest seen saved", db.config.newestSeen == "0.4.0")
check("told only once per session", V.OnMessage("GAH", "R:0.5.0", "WHISPER", "Alt Two") == nil and #printed == 1)
check("a newer one still saved", db.config.newestSeen == "0.5.0")
check("an older one doesn't lower it", (V.OnMessage("GAH", "R:0.4.1", "WHISPER", "Alt Two") or true) and db.config.newestSeen == "0.5.0")

-- WHAT: Replying to older copies.
check("older hello: whisper reply", V.OnMessage("GAH", "H:0.2.0", "GUILD", "Old One") == "replied"
	and sent[#sent].t == "R:0.3.0" and sent[#sent].ch == "WHISPER" and sent[#sent].to == "Old One")
local n = #sent
check("one reply per player", V.OnMessage("GAH", "H:0.2.0", "GUILD", "Old One") == nil and #sent == n)
check("older reply never answered", V.OnMessage("GAH", "R:0.2.0", "WHISPER", "Older Two") == nil and #sent == n)
combat = true
check("nothing sent in combat", V.OnMessage("GAH", "H:0.2.0", "GUILD", "Old Three") == nil and #sent == n)
combat, inside = false, true
check("nothing sent inside instances", V.Send("H:0.3.0", "GUILD") == false and #sent == n)
inside = false

-- WHAT: Broadcast throttle: one hello per channel per 5 minutes.
check("first hello sent", V.Send("H:0.3.0", "GUILD") == true and #sent == n + 1)
check("second hello within 5 minutes skipped", V.Send("H:0.3.0", "GUILD") == false and #sent == n + 1)
now = now + 301
check("hello again after 5 minutes", V.Send("H:0.3.0", "GUILD") == true)

-- WHAT: Secret values (12.x) are ignored.
issecretvalue = function(v) return v == "H:9.0.0" end
check("secret text ignored", V.OnMessage("GAH", "H:9.0.0", "GUILD", "Alt One") == nil and db.config.newestSeen == "0.5.0")
issecretvalue = nil

-- WHAT: Login reminder: repeats while out of date, clears after updating.
printed = {}
V.LoginReminder()
check("login reminder while out of date", #printed == 1 and printed[1]:find("0.5.0", 1, true), printed[1])
db.config.newestSeen = "0.3.0"
printed = {}
V.LoginReminder()
check("reminder cleared once updated", #printed == 0 and db.config.newestSeen == nil)

print(string.format("%d passed, %d failed", passes, fails))
