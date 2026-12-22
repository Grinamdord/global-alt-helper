--[[
AltMap.lua — small dots on the world map where your other characters logged out.

WHAT: Remembers where each character is when it logs out (map + x/y), in db.altMap[characterKey]. The world map shows
      a small class-coloured dot for every other character on the map being viewed, or on a child of it (a zone's alts
      also show on its continent and the Azeroth map). Hovering a dot lists the alts there (several alts parked in
      one inn share a spot) with level and how long ago they logged out.
      A small "Alts" checkbox in the map's bottom-left corner turns the dots on and off (config.altMapPins); /gah map
      does the same.
WHY:  User request: "see on the map where your alts are located. Nothing huge or noticeable, but a nice togglable
      switch". Ignored characters (bank alts) are left off: they're hidden everywhere else too.
      Position: WoW gives no map position inside instances, so the last outdoor position this session is kept, and
      the dot's tooltip says which instance the alt logged out in. It is read at logout and also every 30 seconds
      during play, in case the logout reading comes back empty (as equipped gear and gold do).
]]

local _, ns = ...
-- WHAT: Marks this file as loaded. WHY: The "restart the game" check in GlobalAltHelper.lua (WhatsNew).
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["AltMap.lua"] = true

-- ---------------------------------------------------------------------------------------------
-- Recording where this character is
-- ---------------------------------------------------------------------------------------------

-- WHAT: The last good outdoor reading this session: { map, x, y }.
-- WHY:  The fallback for logging out inside an instance (no position there) or when logout reads nothing.
local lastOutdoor

-- WHAT: The player's position right now: map ID and x/y (0..1 across that map), or nil when the game gives none.
-- WHY:  C_Map.GetPlayerMapPosition returns nil inside instances; the x/y are both 0 on maps without coordinates.
local function ReadPosition()
	if not (C_Map and C_Map.GetBestMapForUnit and C_Map.GetPlayerMapPosition) then return nil end
	local map = C_Map.GetBestMapForUnit("player")
	if not map then return nil end
	local pos = C_Map.GetPlayerMapPosition(map, "player")
	if not pos then return nil end
	local x, y = pos.x, pos.y
	if pos.GetXY then x, y = pos:GetXY() end
	if not x or not y or (x == 0 and y == 0) then return nil end
	return { map = map, x = x, y = y }
end

-- WHAT: The instance name when inside a dungeon/raid/battleground, else nil.
local function InstanceName()
	if not (IsInInstance and IsInInstance()) then return nil end
	local name = GetInstanceInfo and GetInstanceInfo()
	return name ~= "" and name or nil
end

-- WHAT: Takes a reading during play; keeps it when it's an outdoor one.
local function Sample()
	local p = ReadPosition()
	if p and not InstanceName() then lastOutdoor = p end
end

-- WHAT: Saves this character's spot: the live reading when there is one, else the last outdoor one.
--       `inst` names the instance when logging out inside one.
local function SaveLocation()
	local db = ns.InitDB()
	db.altMap = db.altMap or {}
	local inst = InstanceName()
	local p = (not inst) and ReadPosition() or nil
	p = p or lastOutdoor
	if not p then return nil end
	local rec = { map = p.map, x = math.floor(p.x * 10000 + 0.5) / 10000, y = math.floor(p.y * 10000 + 0.5) / 10000,
		t = time(), inst = inst }
	db.altMap[ns.GetCharacterKey()] = rec
	return rec
end

-- ---------------------------------------------------------------------------------------------
-- Placing the dots
-- ---------------------------------------------------------------------------------------------

-- WHAT: True when `ancestor` is `map` itself or one of its parents (zone -> continent -> world...).
-- WHY:  A dot shows on its own map and every map that contains it, never on unrelated maps.
local function IsWithin(map, ancestor)
	local guard = 0
	while map and map ~= 0 and guard < 20 do
		if map == ancestor then return true end
		local info = C_Map.GetMapInfo(map)
		map = info and info.parentMapID
		guard = guard + 1
	end
	return false
end

-- WHAT: Where a saved spot falls on the map being viewed (x/y 0..1), or nil when that map doesn't contain it.
local function PositionOn(rec, viewMap)
	if not (rec and rec.map and rec.x and rec.y and viewMap) then return nil end
	if rec.map == viewMap then return rec.x, rec.y end
	if not (C_Map.GetMapRectOnMap and IsWithin(rec.map, viewMap)) then return nil end
	-- WHAT: The saved map's rectangle inside the viewed map, as fractions of it.
	local minX, maxX, minY, maxY = C_Map.GetMapRectOnMap(rec.map, viewMap)
	if not (minX and maxX and minY and maxY) or maxX <= minX or maxY <= minY then return nil end
	return minX + rec.x * (maxX - minX), minY + rec.y * (maxY - minY)
end

-- WHAT: "5m", "3h", "2d" since a timestamp.
local function Ago(t)
	local s = math.max(0, time() - (t or time()))
	if s < 3600 then return math.max(1, math.floor(s / 60)) .. "m" end
	if s < 86400 then return math.floor(s / 3600) .. "h" end
	return math.floor(s / 86400) .. "d"
end

-- WHAT: The dots for one map: { key, name, color, level, x, y, rec } for every other, non-ignored character whose
--       spot is on `viewMap`, sorted by name.
-- WHY:  Kept apart from the drawing so it can be tested without the game's map frames.
local function DotsFor(viewMap)
	local db = ns.InitDB()
	local me = ns.GetCharacterKey()
	local out = {}
	for key, rec in pairs(db.altMap or {}) do
		if key ~= me and not (db.ignored and db.ignored[key]) then
			local x, y = PositionOn(rec, viewMap)
			if x then
				local ch = db.characters and db.characters[key] or {}
				out[#out + 1] = { key = key, name = ch.name or key:match("^[^-]+") or key, color = ch.classColor or "9d9d9d",
					level = ch.level, x = x, y = y, rec = rec }
			end
		end
	end
	table.sort(out, function(a, b) return a.name < b.name end)
	return out
end

-- WHAT: True unless the user turned the dots off.
local function Enabled() return ns.InitDB().config.altMapPins ~= false end

-- ---------------------------------------------------------------------------------------------
-- World map
-- ---------------------------------------------------------------------------------------------

local CIRCLE = "Interface\\CHARACTERFRAME\\TempPortraitAlphaMask"
local DOT_SIZE = 11
local provider, toggle
local pins = {}

-- WHAT: Lists every dot within a few pixels of the hovered one in the tooltip.
-- WHY:  Alts parked in the same inn sit on top of each other; hovering one should name all of them.
local function ShowTooltip(pin)
	local canvas = pin:GetParent()
	local w, h = canvas:GetWidth(), canvas:GetHeight()
	local scale = provider:GetMap():GetCanvasScale() or 1
	-- WHAT: 8 screen pixels, converted to canvas units.
	local near = 8 / scale
	GameTooltip:SetOwner(pin, "ANCHOR_RIGHT")
	for _, other in ipairs(pins) do
		local d = other.dot
		if other:IsShown() and d and math.abs((d.x - pin.dot.x) * w) <= near and math.abs((d.y - pin.dot.y) * h) <= near then
			local left = "|cff" .. d.color .. d.name .. "|r" .. (d.level and ("  |cffaaaaaa" .. d.level .. "|r") or "")
			local right = (d.rec.inst and ("in " .. d.rec.inst .. ", ") or "") .. Ago(d.rec.t) .. " ago"
			GameTooltip:AddDoubleLine(left, right, 1, 1, 1, 0.7, 0.7, 0.7)
		end
	end
	GameTooltip:Show()
end

-- WHAT: One dot: a dark ring with a class-coloured centre, on the map's canvas.
local function NewPin(canvas)
	local pin = CreateFrame("Frame", nil, canvas)
	pin:SetSize(DOT_SIZE, DOT_SIZE)
	local ring = pin:CreateTexture(nil, "ARTWORK")
	ring:SetAllPoints()
	ring:SetTexture(CIRCLE)
	ring:SetVertexColor(0, 0, 0, 0.85)
	pin.fill = pin:CreateTexture(nil, "OVERLAY")
	pin.fill:SetPoint("CENTER")
	pin.fill:SetSize(DOT_SIZE - 3, DOT_SIZE - 3)
	pin.fill:SetTexture(CIRCLE)
	pin:EnableMouse(true)
	pin:SetScript("OnEnter", ShowTooltip)
	pin:SetScript("OnLeave", function() GameTooltip:Hide() end)
	pins[#pins + 1] = pin
	return pin
end

-- WHAT: Keeps a dot the same size on screen at every zoom, and puts it at its spot.
-- WHY:  The canvas itself is scaled when zooming; a child frame's SetPoint offsets are in its own (scaled) units,
--       so they're divided by the dot's scale (the same thing Blizzard's map pins do).
local function PlacePin(pin)
	local map = provider:GetMap()
	local canvas = map:GetCanvas()
	local s = 1 / (map:GetCanvasScale() or 1)
	pin:SetScale(s)
	pin:ClearAllPoints()
	pin:SetPoint("CENTER", canvas, "TOPLEFT", canvas:GetWidth() * pin.dot.x / s, -canvas:GetHeight() * pin.dot.y / s)
end

-- WHAT: Builds the map provider: Blizzard's map frame calls it when the map opens, changes or zooms.
-- WHY:  A data provider is the supported way to put things on the world map and is told about every map change.
local function MakeProvider()
	local p = CreateFromMixins(MapCanvasDataProviderMixin)
	function p:RemoveAllData()
		for _, pin in ipairs(pins) do pin:Hide() end
	end
	function p:RefreshAllData()
		self:RemoveAllData()
		if toggle then toggle:SetChecked(Enabled()) end
		if not Enabled() then return end
		local map = self:GetMap()
		local dots = DotsFor(map:GetMapID())
		local canvas = map:GetCanvas()
		-- WHAT: Above the map's own pins (group members, quests), below its dialogs.
		local level = canvas:GetFrameLevel() + 2000
		for i, dot in ipairs(dots) do
			local pin = pins[i] or NewPin(canvas)
			pin.dot = dot
			pin.fill:SetVertexColor(tonumber(dot.color:sub(1, 2), 16) / 255, tonumber(dot.color:sub(3, 4), 16) / 255,
				tonumber(dot.color:sub(5, 6), 16) / 255)
			pin:SetFrameLevel(level)
			PlacePin(pin)
			pin:Show()
		end
	end
	function p:OnCanvasScaleChanged()
		for _, pin in ipairs(pins) do if pin:IsShown() then PlacePin(pin) end end
	end
	return p
end

-- WHAT: Turns the dots on or off, saves the choice, and redraws an open map.
local function SetEnabled(on)
	ns.InitDB().config.altMapPins = on and true or false
	if provider and provider:GetMap() then provider:RefreshAllData() end
end

-- WHAT: The small "Alts" checkbox in the map's bottom-left corner.
local function MakeToggle(map)
	local parent = map.ScrollContainer or map
	local cb = CreateFrame("CheckButton", nil, parent, "UICheckButtonTemplate")
	cb:SetSize(22, 22)
	cb:SetPoint("BOTTOMLEFT", parent, "BOTTOMLEFT", 4, 4)
	cb:SetFrameLevel(parent:GetFrameLevel() + 2100)
	local label = cb:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
	label:SetPoint("LEFT", cb, "RIGHT", 0, 1)
	label:SetText("Alts")
	cb:SetChecked(Enabled())
	cb:SetScript("OnClick", function(self) SetEnabled(self:GetChecked()) end)
	cb:SetScript("OnEnter", function(self)
		GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
		GameTooltip:AddLine("Global Alt Helper")
		GameTooltip:AddLine("Show where your other characters logged out.", 1, 1, 1, true)
		GameTooltip:Show()
	end)
	cb:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return cb
end

-- WHAT: Adds the provider and checkbox to the world map, once.
-- WHY:  Skipped quietly on a client without the map-canvas system, so nothing else in the addon is affected.
local function Attach()
	if provider or not (WorldMapFrame and WorldMapFrame.AddDataProvider and MapCanvasDataProviderMixin and CreateFromMixins) then return end
	provider = MakeProvider()
	WorldMapFrame:AddDataProvider(provider)
	toggle = MakeToggle(WorldMapFrame)
end

-- WHAT: /gah map: flip the setting and say which way it went.
function ns.ToggleAltMap()
	SetEnabled(not Enabled())
	ns.Print("Alts on the world map: " .. (Enabled() and "on" or "off") .. ".")
end

ns._AltMap = { DotsFor = DotsFor, PositionOn = PositionOn, SaveLocation = SaveLocation, Sample = Sample, Ago = Ago }

-- ---------------------------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------------------------

local frame = CreateFrame("Frame")
frame:RegisterEvent("PLAYER_LOGIN")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("ZONE_CHANGED_NEW_AREA")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:RegisterEvent("ADDON_LOADED")
frame:SetScript("OnEvent", function(_, event, arg1)
	if event == "PLAYER_LOGIN" then
		pcall(Attach)
		-- WHAT: A reading every 30 seconds. WHY: A recent outdoor spot is on hand whatever happens at logout.
		if C_Timer and C_Timer.NewTicker then C_Timer.NewTicker(30, function() pcall(Sample) end) end
	elseif event == "ADDON_LOADED" and arg1 == "Blizzard_WorldMap" then
		-- WHAT: Clients that load the world map later than login.
		pcall(Attach)
	elseif event == "PLAYER_ENTERING_WORLD" or event == "ZONE_CHANGED_NEW_AREA" then
		if C_Timer then C_Timer.After(3, function() pcall(Sample) end) end
	elseif event == "PLAYER_LOGOUT" then
		pcall(SaveLocation)
	end
end)

-- WHAT: The time the addon's last file finished running (this file is last in the .toc; keep this at its very end).
-- WHY:  `/gah timings`: the gap from here to ADDON_LOADED is the game reading the saved file (GlobalAltHelper.lua).
if ns.perf and ns.Clock then ns.perf.filesDone = ns.Clock() end
