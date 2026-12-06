-- Tests for MailTasks.lua's buy lines: parsed, per-character totals, old plans without them, a buy-only plan.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local stub = setmetatable({}, { __index = function(t) return function() return t end end })
function CreateFrame() return stub end
local ns = {}
assert(loadfile(ADDON_FILE))("GlobalAltHelper", ns)

local plan = assert(ns.MailPlanParse("GAH-MAIL|1|100\nrole|Alliance|general|Bank-R\nbuy|Hunter-R|2320|1\nbuy|Hunter-R|2320|2\nbuy|Smith-R|2880|3\nbuy|Bad|x|1"))
check("buy lines parsed (bad one skipped)", #plan.buys == 3, #plan.buys)
local b = ns.MailBuysFor(plan, "Hunter-R")
check("per character, summed", b[2320] == 3 and b[2880] == nil, b[2320])
check("other character", ns.MailBuysFor(plan, "Smith-R")[2880] == 3)
check("nobody else", next(ns.MailBuysFor(plan, "Alt-R")) == nil)
check("old plan without buys", next(ns.MailBuysFor({ crafts = {} }, "Hunter-R")) == nil)
local only = ns.MailPlanParse("GAH-MAIL|1|100\nbuy|Hunter-R|2320|1")
check("a plan with only buy lines imports", only ~= nil and #only.buys == 1)
print(string.format("%d passed, %d failed", passes, fails))
