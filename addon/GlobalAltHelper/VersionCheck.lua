--[[
VersionCheck.lua — tells you when a newer Global Alt Helper exists, from other players' copies of the addon.

WHAT: Sends this copy's version as a tiny addon message: to the guild at login, to the party/raid on joining a group.
      When a message carries a NEWER version, prints one chat line and remembers it (config.newestSeen), so every login
      reminds you until you update; the dashboard shows it too. When it carries an OLDER version, whispers this version
      back once, so that player hears about the update as well.
      Messages: "H:<version>" (hello, broadcast) and "R:<version>" (reply, never answered, so no ping-pong).
WHY:  User request: a notice when the addon is out of date. WoW gives addons no internet access, so the in-game side
      can only learn from other players' copies; the dashboard checks the latest release online (serve.py).
      Rules kept for Forever / the 12.x client: guild/party/raid/whisper only (Forever rejects addon messages on custom
      channels), very few sends (Forever answers fast senders with "You're doing that too fast"), nothing sent in
      combat, inside instances, or while the client locks addon messages; incoming text that is a secret value is ignored.
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: The "restart the game" check in GlobalAltHelper.lua (WhatsNew).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["VersionCheck.lua"] = true

local PREFIX = "GAH"
-- WHAT: Seconds between two sends on the same channel, the most replies per session, and the login delay.
-- WHY:  Forever throttles fast senders; one hello per channel every 5 minutes at most is far below any limit.
local SEND_GAP, MAX_REPLIES, LOGIN_DELAY = 300, 10, 15

local W = ns._WhatsNew
local VERSION = W and W.VERSION or "0"
local Compare = W and W.CompareVersions or function() return 0 end

local lastSent, replied, replies, toldThisSession = {}, {}, 0, false
local wasInGroup = false

-- WHAT: True when sending is allowed right now (not in combat, not in an instance, client not locking addon messages).
-- WHY:  12.x restricts addon messages in instanced content and combat; skipping is simpler and safer than failing.
local function CanSend()
	if not (C_ChatInfo and C_ChatInfo.SendAddonMessage) then return false end
	if InCombatLockdown and InCombatLockdown() then return false end
	if IsInInstance then
		local inside = IsInInstance()
		if inside then return false end
	end
	if C_ChatInfo.InChatMessagingLockdown then
		local ok, locked = pcall(C_ChatInfo.InChatMessagingLockdown)
		if ok and locked then return false end
	end
	return true
end

-- WHAT: Sends one message on a channel, at most once per SEND_GAP for broadcasts. pcall: never break the caller.
local function Send(text, channel, target)
	if not CanSend() then return false end
	local now = GetTime and GetTime() or 0
	if not target then
		if lastSent[channel] and now - lastSent[channel] < SEND_GAP then return false end
		lastSent[channel] = now
	end
	local ok = pcall(C_ChatInfo.SendAddonMessage, PREFIX, text, channel, target)
	return ok
end

-- WHAT: Hello to the guild (if in one).
local function HelloGuild()
	if IsInGuild and IsInGuild() then Send("H:" .. VERSION, "GUILD") end
end

-- WHAT: Hello to the current group: the instance group, raid or party.
local function HelloGroup()
	if not (IsInGroup and IsInGroup()) then return end
	local channel = (LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE)) and "INSTANCE_CHAT"
		or (IsInRaid and IsInRaid()) and "RAID" or "PARTY"
	Send("H:" .. VERSION, channel)
end

-- WHAT: The chat line about a newer version. WHY: Plain words and where to update (the addon ships on CurseForge).
local function Tell(newer)
	if ns.Print then
		ns.Print("|cff33ff99Global Alt Helper " .. newer .. " is available|r (you have " .. VERSION
			.. "). Update it in the CurseForge app, then restart the game.")
	end
end

-- WHAT: Handles one received message. Returns what it did (for tests): "told", "replied" or nil.
local function OnMessage(prefix, text, channel, sender)
	if prefix ~= PREFIX then return nil end
	-- WHAT: Ignore secret values (12.x can hide chat contents in restricted content) and anything not a string.
	if issecretvalue and (issecretvalue(text) or issecretvalue(sender)) then return nil end
	if type(text) ~= "string" or #text > 24 then return nil end
	local kind, v = text:match("^([HR]):(%d+%.%d+%.%d+)$")
	if not kind then return nil end
	local cmp = Compare(v, VERSION)
	if cmp > 0 then
		-- WHAT: Remember the newest version seen. WHY: Reminder at each login until updated; the dashboard reads it.
		local db = ns.InitDB and ns.InitDB()
		if db and db.config and Compare(v, db.config.newestSeen or "0") > 0 then db.config.newestSeen = v end
		if not toldThisSession then toldThisSession = true; Tell(v); return "told" end
	elseif cmp < 0 and kind == "H" and type(sender) == "string" and not replied[sender] and replies < MAX_REPLIES then
		-- WHAT: Tell an older copy about this version, once per player per session.
		replied[sender] = true
		replies = replies + 1
		if Send("R:" .. VERSION, "WHISPER", sender) then return "replied" end
	end
	return nil
end

-- WHAT: At login: forget a remembered version this copy already has; otherwise remind about it.
local function LoginReminder()
	local db = ns.InitDB and ns.InitDB()
	if not (db and db.config) then return end
	local seen = db.config.newestSeen
	if seen and Compare(seen, VERSION) > 0 then
		toldThisSession = true
		Tell(seen)
	elseif seen then
		db.config.newestSeen = nil
	end
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_ENTERING_WORLD")
f:RegisterEvent("GROUP_ROSTER_UPDATE")
f:RegisterEvent("CHAT_MSG_ADDON")
f:SetScript("OnEvent", function(_, event, a1, a2, a3, a4)
	if event == "CHAT_MSG_ADDON" then
		pcall(OnMessage, a1, a2, a3, a4)
	elseif event == "PLAYER_ENTERING_WORLD" then
		-- WHAT: Once per login or /reload (not on every loading screen): register, remind, then say hello.
		if a1 or a2 then
			if C_ChatInfo and C_ChatInfo.RegisterAddonMessagePrefix then pcall(C_ChatInfo.RegisterAddonMessagePrefix, PREFIX) end
			pcall(LoginReminder)
			wasInGroup = IsInGroup and IsInGroup() or false
			C_Timer.After(LOGIN_DELAY, function() pcall(HelloGuild); pcall(HelloGroup) end)
		end
	elseif event == "GROUP_ROSTER_UPDATE" then
		-- WHAT: Hello only when this character joins a group, not on every roster change.
		local now = IsInGroup and IsInGroup() or false
		if now and not wasInGroup then C_Timer.After(3, function() pcall(HelloGroup) end) end
		wasInGroup = now
	end
end)

-- WHAT: For tests.
ns._VersionCheck = { OnMessage = OnMessage, LoginReminder = LoginReminder, CanSend = CanSend, Send = Send }
