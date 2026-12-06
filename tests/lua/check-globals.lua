-- WHAT: Loads one addon file with every WoW API stubbed by a do-anything object and reports every global it writes.
-- WHY:  "Blocked from an action" errors usually come from taint, and the common cause is an accidental global.
local stub
local function newStub()
	return setmetatable({}, {
		__index = function() return stub end,
		-- WHAT: Calling the stand-in returns the stand-in. WHY: CreateFrame() must give something to call methods on,
		--       or the file stops at its first frame and nothing after it is checked (it used to return nil).
		__call = function() return stub end,
		__concat = function() return "" end,
	})
end
stub = newStub()
local real = {}
for k, v in pairs(_G) do real[k] = v end
local writes = {}
local allowed = { GlobalAltHelper = true, SLASH_GLOBALALTHELPER1 = true, SLASH_GLOBALALTHELPER2 = true }
setmetatable(_G, {
	__index = function(_, k) return stub end,
	__newindex = function(t, k, v)
		if not allowed[k] and not real[k] then writes[#writes + 1] = tostring(k) end
		rawset(t, k, v)
	end,
})
local chunk = assert(loadfile(ADDON_FILE))
local ns = setmetatable({}, { __index = function() return nil end })
local ok, err = pcall(chunk, "GlobalAltHelper", ns)
print("load: " .. (ok and "ok" or tostring(err)))
print("globals written: " .. (#writes > 0 and table.concat(writes, ", ") or "none"))
