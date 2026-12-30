-- Tests for MissingList.lua's TypeCounts (PRD-003 issue #16): collected / total per kind of thing for every row, the
-- things outside every row and the overall, on ATT-like stub trees.
-- Usage: node tests/lua/run.js test-typecounts.lua addon/GlobalAltHelper/MissingList.lua
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local ns = {}
function CreateFrame() return { RegisterEvent = function() end, UnregisterEvent = function() end, SetScript = function() end } end
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)

-- WHAT: ATT's counting rule in small (src/DataHandling.lua UpdateGroup, 5.5.12): custom counts, +1 if collectible,
--       children added unless sourceIgnored / skipParentTotal, filtered groups (skip) left alone, and the two OnUpdate
--       cases that copy their numbers (a lazy copy from its source, a dynamic category from its window).
-- WHY:  The walk must agree with numbers made independently of it, by ATT's rule.
local function Update(group, parent)
	if group.skip then return end
	local from = group.__lazySource or (group.dynamicWindow and not group.g and group.dynamicWindow.data)
	if from then
		group.total, group.progress = from.total, from.progress
	else
		local total = group.customTotal or 0
		local progress = total > 0 and group.customProgress or 0
		if group.collectible then total = total + 1; if group.collected then progress = progress + 1 end end
		group.total, group.progress = total, progress
		for _, c in ipairs(group.g or {}) do Update(c, group) end
	end
	if parent and not group.sourceIgnored and not group.skipParentTotal then
		parent.total, parent.progress = parent.total + group.total, parent.progress + group.progress
	end
end
local function thing(key, id, collected, extra)
	local t = { key = key, [key] = id, collectible = true, collected = collected }
	for k, v in pairs(extra or {}) do t[k] = v end
	return t
end
local function header(g, extra) local t = { key = "headerID", headerID = 1, g = g } for k, v in pairs(extra or {}) do t[k] = v end return t end
local function row(key, id, g) return { key = key, [key] = id, g = g } end

-- WHAT: Reads the saved text back: counts -> { code = { p, t } }, and a section -> { [id] = counts text }.
local function decode(s)
	local out, p, t = {}, 0, 0
	for code, a, b in (s or ""):gmatch("([^=,]+)=(%-?%d+)/(%-?%d+)") do
		out[code] = { tonumber(a), tonumber(b) }; p, t = p + tonumber(a), t + tonumber(b)
	end
	return out, p, t
end
local function section(s) local out = {} for id, c in (s or ""):gmatch("([^:;]+):([^;]*)") do out[tonumber(id)] = c end return out end

local stale = thing("questID", 7, false, { skip = true, total = 5, progress = 1 })
local sub = row("mapID", 11, { thing("questID", 20, true), thing("sourceID", 21, false) })
local zone = row("mapID", 10, {
	header({ thing("questID", 1, true, { g = { thing("sourceID", 2, true) } }), thing("questID", 3, false), stale }),
	-- WHAT: A branch with everything collected. WHY: The missing-list walk skips those; this one must not.
	header({ thing("mountID", 4, true), thing("mountID", 5, true) }),
	header({ thing("achievementID", 30, false, { g = { thing("criteriaID", 31, true), thing("criteriaID", 32, false) } }) }),
	header({ thing("sourceID", 6, false) }, { sourceIgnored = true }),
	thing("brandNewID", 8, true),
	-- WHAT: Two faction quests on one mob, as ATT counts them in Account Mode.
	thing("npcID", 9, true, { customTotal = 1, customProgress = 0 }),
	sub,
})
local lazySource = header({ thing("toyID", 40, true), thing("toyID", 41, false) })
Update(lazySource)
local window = { data = { g = { header({ thing("recipeID", 50, true), thing("recipeID", 51, false), thing("recipeID", 52, false) }) } } }
Update(window.data)
local inst = row("instanceID", 60, { header({ thing("sourceID", 61, true) }) })
local prof = row("professionID", 171, { { key = "suffix", suffix = "Recipes: Alchemy", dynamicWindow = window } })
local ignoredRow = row("instanceID", 62, { thing("sourceID", 63, true) })
local root = { g = {
	header({ header({ zone, header({ thing("sourceID", 70, true), thing("sourceID", 71, false) }) }) }),
	header({ inst, ignoredRow }), header({ prof }),
	header({ thing("sourceID", 72, true) }),
	{ key = "headerID", headerID = 2, __lazySource = lazySource },
	header({ thing("questID", 73, false) }, { skipParentTotal = true }),
	header({ thing("questID", 74, false) }, { sourceIgnored = true }),
} }
ignoredRow.sourceIgnored = true
ns.MissingReset({ root })
Update(root)
local containers = { { kind = "z", id = 10, group = zone }, { kind = "z", id = 11, group = sub }, { kind = "i", id = 60, group = inst },
	{ kind = "i", id = 62, group = ignoredRow }, { kind = "p", id = 171, group = prof } }
local perf = {}
local r = ns.TypeCounts(containers, root, perf)
local z, i, p = section(r.z), section(r.i), section(r.p)

check("zone: every kind, complete branches and its sub-zone included", z[10] == "a=0/1,brandNewID=1/1,c=1/2,m=2/2,n=1/2,q=2/3,v=1/2", z[10])
check("sub-zone has its own counts", z[11] == "q=1/1,v=0/1", z[11])
check("instance, all collected", i[60] == "v=1/1", i[60])
check("row ATT keeps out of its parent still has counts", i[62] == "v=1/1", i[62])
check("profession through a dynamic category's window", p[171] == "r=1/3", p[171])
check("outside every row, lazy copy included", r.o == "toy=1/2,v=2/3", r.o)
for name, pair in pairs({ zone = { z[10], zone }, sub = { z[11], sub }, inst = { i[60], inst }, prof = { p[171], prof }, overall = { r.all, root } }) do
	local _, a, b = decode(pair[1])
	check(name .. ": kinds add up to ATT's numbers", a == pair[2].progress and b == pair[2].total, a .. "/" .. b .. " vs " .. pair[2].progress .. "/" .. pair[2].total)
end
-- WHAT: Per kind: the rows inside no other row, plus the outside counts, give the overall.
local sum = {}
for _, s in ipairs({ z[10], i[60], p[171], r.o }) do
	for code, v in pairs((decode(s))) do local x = sum[code] or { 0, 0 }; sum[code] = { x[1] + v[1], x[2] + v[2] } end
end
local same = true
for code, v in pairs((decode(r.all))) do if not sum[code] or sum[code][1] ~= v[1] or sum[code][2] ~= v[2] then same = false end sum[code] = nil end
check("rows + outside = overall, per kind", same and next(sum) == nil, r.all)
check("nothing without a kind", perf.typesOdd == 0, perf.typesOdd)
check("same input, same text", ns.TypeCounts(containers, root).all == r.all)

-- WHAT: The collected state of things is never asked. WHY: On Retail that is ATT's slow part; the numbers are enough.
do
	local asked = false
	local leaf = setmetatable({ key = "questID", questID = 1, total = 1, progress = 1 }, { __index = function(_, k) if k == "collected" then asked = true end end })
	check("numbers only", ns.TypeCounts({}, { total = 1, progress = 1, g = { leaf } }).all == "q=1/1" and not asked)
end

-- WHAT: A map listed twice: the first is the row, the second counts where it sits, so the sums still hold.
do
	local one, two = row("mapID", 5, { thing("questID", 1, true) }), row("mapID", 5, { thing("mountID", 2, false) })
	local top = { g = { one, two } }
	Update(top)
	local d = ns.TypeCounts({ { kind = "z", id = 5, group = one }, { kind = "z", id = 5, group = two } }, top)
	check("map listed twice", d.z == "5:q=1/1" and d.o == "m=0/1" and d.all == "m=0/1,q=1/1", d.all)
end

-- WHAT: Numbers that don't match the children, and a group without a key: kept, under "?", and noted.
do
	local pf = {}
	local top = { total = 5, progress = 1, g = { { key = "headerID", headerID = 1, total = 4, progress = 1, g = { { key = "questID", questID = 1, total = 1, progress = 1 } } },
		{ total = 1, progress = 0 } } }
	local d = ns.TypeCounts({}, top, pf)
	check("leftovers go under ?", d.all == "?=0/4,q=1/1", d.all)
	check("leftovers are noted", pf.typesOdd == 4, pf.typesOdd)
end
check("nothing to collect: no text", ns.TypeCounts({}, { g = {} }).all == nil)

print(string.format("%d passed, %d failed", passes, fails))
