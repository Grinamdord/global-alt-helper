-- Tests for MailTasks.lua's pure parts. Run via run.js with ADDON_FILE = MailTasks.lua.
local fails, passes = 0, 0
local function check(name, cond, detail)
	if cond then passes = passes + 1 else fails = fails + 1; print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
GlobalAltHelper = {}
local ns = { InitDB = function() return GlobalAltHelper end, Print = function() end, GetCharacterKey = function() return "Smith" end }
function CreateFrame() return { RegisterEvent = function() end, SetScript = function() end } end
local chunk = assert(loadfile(ADDON_FILE))
chunk("GlobalAltHelper", ns)
local Parse, TasksFor, BankNote, Choose = ns.MailPlanParse, ns.MailTasksFor, ns.MailBankNote, ns.MailChooseStacks

-- WHAT: A plan as the dashboard exports it (with a stray line before the header, and Windows line ends).
local text = table.concat({
	"junk pasted along",
	"GAH-MAIL|1|1000",
	"name|A-Mining|Bank Ore", "name|A-Bank|Bank General", "name|Smith|Smith", "name|Alt|Alt One",
	"role|Alliance|mining|A-Mining", "role|Alliance|general|A-Bank",
	"rule|7|7|mining", "rule|7|9|herbalism", "rule|7|*|general",
	"item|2589|keep",
	"keep|Smith|2840|10",
	"craft|Smith|Alt|5001|1|3", "craft|Hunter|Smith|2318|4|2", "craft|Smith|Other|2840|5|2",
}, "\r\n")
local plan, err = Parse(text)
check("parses", plan ~= nil, err)
check("header", plan.version == 1 and plan.at == 1000)
check("names", plan.names["A-Mining"] == "Bank Ore")
check("roles", plan.roles.Alliance.mining == "A-Mining" and plan.roles.Alliance.general == "A-Bank")
check("rules", plan.rules["7/7"] == "mining" and plan.rules["7/*"] == "general")
check("item exception", plan.items[2589] == "keep")
check("keep", plan.keep.Smith[2840] == 10)
check("crafts", #plan.crafts == 3 and plan.crafts[1].step == 3)
check("not a plan", Parse("hello") == nil)
check("newer version refused", Parse("GAH-MAIL|2|5") == nil)
check("empty refused", Parse("") == nil)
-- WHAT: Text as a WoW edit box returns it after a paste: every "|" doubled (incident-019).
local escaped = text:gsub("|", "||")
local pe, perr = Parse(escaped)
check("escaped paste parses like the original", pe ~= nil and pe.roles.Alliance and pe.roles.Alliance.mining == "A-Mining"
	and pe.rules["7/7"] == "mining" and pe.names["A-Mining"] == "Bank Ore" and #pe.crafts == 3, perr)
check("escaped paste: version read", pe and pe.version == 1 and pe.at == 1000)
-- WHAT: A plan with nothing usable (no roles, no crafting) fails loudly instead of importing empty.
local pn, nerr = Parse("GAH-MAIL|1|5\nrule|7|7|mining")
check("plan without roles or crafts refused", pn == nil and nerr ~= nil and nerr:find("storage characters") ~= nil, nerr)
check("damaged header (no version) refused", Parse("GAH-MAIL||x\nrole|Alliance|general|A") == nil)

-- WHAT: Smith's bags: bars (some needed for crafting), herbs (no herbalism holder: General), cloth (kept by exception),
--       a soulbound ore, a weapon (class 2: no rule), and the finished item for Alt.
local classes = { [2840] = { 7, 7 }, [2770] = { 7, 7 }, [2447] = { 7, 9 }, [2589] = { 7, 5 }, [25] = { 2, 7 }, [5001] = { 4, 1 } }
local classOf = function(id) local c = classes[id]; if c then return c[1], c[2] end end
local slots = {
	{ bag = 0, slot = 1, id = 2840, count = 20 }, { bag = 0, slot = 2, id = 2840, count = 20 },
	{ bag = 0, slot = 3, id = 2447, count = 7 }, { bag = 0, slot = 4, id = 2589, count = 20 },
	{ bag = 0, slot = 5, id = 2770, count = 3, bound = true }, { bag = 0, slot = 6, id = 25, count = 1 },
	{ bag = 1, slot = 1, id = 5001, count = 1 },
}
local crafting, organize = TasksFor(plan, "Smith", "Alliance", slots, classOf)
check("crafting tasks from me, by step", #crafting == 2 and crafting[1].step == 2 and crafting[1].to == "Other" and crafting[2].step == 3, #crafting)
check("crafting items", crafting[1].items[2840] == 5 and crafting[2].items[5001] == 1)
local byTo = {}
for _, t in ipairs(organize) do byTo[t.to] = t end
check("bars: 40 - 10 kept - 5 sent for crafting = 25 to mining", byTo["A-Mining"] and byTo["A-Mining"].items[2840] == 25, byTo["A-Mining"] and byTo["A-Mining"].items[2840])
check("soulbound ore not moved", not (byTo["A-Mining"] and byTo["A-Mining"].items[2770]))
check("herbs: empty role falls back to General", byTo["A-Bank"] and byTo["A-Bank"].items[2447] == 7)
check("kept by exception: cloth stays", not (byTo["A-Bank"] and byTo["A-Bank"].items[2589]))
check("weapon: no rule", not (byTo["A-Bank"] and byTo["A-Bank"].items[25]))
check("no task to myself, other faction ignored", #organize == 2, #organize)
local c2, o2 = TasksFor(plan, "Smith", "Horde", slots, classOf)
check("faction without roles: nothing to organize", #o2 == 0)
local _, oMining = TasksFor(plan, "A-Mining", "Alliance", { { bag = 0, slot = 1, id = 2840, count = 50 } }, classOf)
check("the mining alt keeps its bars", #oMining == 0)

-- WHAT: Bank note: bank items a rule sends elsewhere.
local note = BankNote(plan, "Smith", "Alliance", { [2770] = 40, [2589] = 5, [25] = 1 }, classOf)
check("bank note", #note == 1 and note[1].id == 2770 and note[1].to == "A-Mining" and note[1].n == 40, #note)

-- WHAT: Stack choice: largest stacks that fit; crafting may overshoot with the smallest covering stack; organizing not.
local s3 = { { bag = 0, slot = 1, id = 1, count = 20 }, { bag = 0, slot = 2, id = 1, count = 15 }, { bag = 0, slot = 3, id = 1, count = 4 },
	{ bag = 0, slot = 4, id = 1, count = 20, locked = true } }
local p = Choose({ kind = "craft", items = { [1] = 22 } }, s3, 12)
check("craft: 20 then the 4 (smallest covering the last 2)", #p == 2 and p[1].count == 20 and p[2].count == 4, #p)
local p2 = Choose({ kind = "org", items = { [1] = 22 } }, s3, 12)
check("org: 20, no overshoot", #p2 == 1 and p2[1].count == 20, #p2)
local p3 = Choose({ kind = "org", items = { [1] = 39 } }, s3, 12)
check("org: 20 + 15 + 4", #p3 == 3, #p3)
check("max attachments respected", #Choose({ kind = "org", items = { [1] = 39 } }, s3, 2) == 2)
check("locked stack skipped", not (function() for _, x in ipairs(Choose({ kind = "org", items = { [1] = 59 } }, s3, 12)) do if x.locked then return true end end end)())

print(string.format("%d passed, %d failed", passes, fails))
