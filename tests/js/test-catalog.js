// Tests for tools/build-catalog.js: the catalog it writes from an item database holds exactly the static fields, and
// the Lua it writes loads and reads back the same values. Run: node tests/js/test-catalog.js (or tests/run-all.js).
'use strict';
const path = require('path');
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari');
const { buildCatalogLua, FIELDS } = require(path.join(__dirname, '..', '..', 'tools', 'build-catalog.js'));

let passes = 0, fails = 0;
// WHAT: Records one check. WHY: Same pass/fail line format as the other test files, which run-all.js counts.
function check(name, cond, detail) {
	if (cond) passes++; else { fails++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + detail : '')); }
}

// WHAT: An item database as lua-parse.js returns it (string keys): per-account and ATT fields that must be dropped,
//       a name with quotes and a backslash, an unnamed (never fetched) item, and a set item.
const itemDB = {
	attVersion: '5.5.8', gameVersion: '1.60.1', scannedAt: 1797729817, total: 4, missing: 1, dead: { 999: true },
	items: {
		'25': { n: 'Worn Shortsword', q: 1, e: 'WEAPONMAINHAND', c: 2, sc: 7, il: 2, rl: 1, ic: 135274, ap: 63223, src: 156039,
			k: 2, from: ['Character > Hunter > Starter Gear'], hunt: [{ m: 1, t: 'z' }] },
		'5000': { n: 'BKP 2700 "Enforcer" \\ x', q: 2, e: 'RANGED', c: 2, sc: 3, il: 30, rl: 25, ic: 1, ap: 5, src: 6, k: 0 },
		'6000': { n: 'Plain Ring', q: 1, e: 'FINGER', c: 4, sc: 0, il: 10, rl: 5, ic: 2 },
		'7000': { n: 'Valor Boots', q: 3, e: 'FEET', c: 4, sc: 4, il: 40, rl: 35, set: 187, ic: 3, ap: 7, src: 8, k: 1 },
		'8000': { q: 2 },
	},
};
const text = buildCatalogLua(itemDB, { addonVersion: '0.4.1', locale: 'enUS' });

// WHAT: Text-level checks: nothing per-account or ATT-derived is in the file, and unnamed items are left out.
check('no collected state', !/\bk\s*=/.test(text) && !text.includes('Starter Gear'), 'k/from leaked');
check('no dead list or scan metadata', !text.includes('999') && !text.includes('1797729817'));
check('unnamed item left out', !text.includes('[8000]'));
check('entries in item-number order', text.indexOf('[25]=') < text.indexOf('[5000]=') && text.indexOf('[6000]=') < text.indexOf('[7000]='));

// WHAT: Loads the generated file in Lua the way the addon does (`local _, ns = ...`) and returns ns.ItemCatalog
//       flattened to JSON-friendly values: meta fields, `fields`, and load()'s entries.
function loadInLua(src) {
	const L = lauxlib.luaL_newstate();
	lualib.luaL_openlibs(L);
	// WHAT: A Lua helper that runs the catalog chunk with a fresh ns and serializes the result to a string we can parse.
	// WHY:  Reading Lua tables from JavaScript one field at a time through the C-style API would be long and fragile.
	const harness = `
		local chunk = assert(load(...))
		local ns = {}
		chunk("GlobalAltHelper", ns)
		local c = ns.ItemCatalog
		local function enc(v)
			if type(v) == "string" then return string.format("%q", v):gsub("\\\\\\n", "\\\\n") end
			if v == nil then return "null" end
			return tostring(v)
		end
		local out = { "{" }
		out[#out + 1] = '"meta":[' .. table.concat({ enc(c.addonVersion), enc(c.locale), enc(c.attVersion), enc(c.gameVersion), enc(c.count) }, ",") .. "],"
		local f = {}; for i, v in ipairs(c.fields) do f[i] = enc(v) end
		out[#out + 1] = '"fields":[' .. table.concat(f, ",") .. "],"
		local ids = {}; for id in pairs(c.load()) do ids[#ids + 1] = id end; table.sort(ids)
		local data = c.load()
		local rows = {}
		for _, id in ipairs(ids) do
			local e, vals = data[id], {}
			for i = 1, #c.fields do vals[i] = enc(e[i]) end
			rows[#rows + 1] = '"' .. id .. '":[' .. table.concat(vals, ",") .. "]"
		end
		out[#out + 1] = '"items":{' .. table.concat(rows, ",") .. "}}"
		return table.concat(out)`;
	if (lauxlib.luaL_loadstring(L, to_luastring(harness)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
	lua.lua_pushstring(L, to_luastring(src));
	if (lua.lua_pcall(L, 1, 1, 0) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
	return JSON.parse(to_jsstring(lua.lua_tostring(L, -1)));
}

let cat;
try { cat = loadInLua(text); } catch (e) { check('generated Lua loads', false, e.message); }
if (cat) {
	check('generated Lua loads', true);
	check('meta', JSON.stringify(cat.meta) === JSON.stringify(['0.4.1', 'enUS', '5.5.8', '1.60.1', 4]), JSON.stringify(cat.meta));
	check('fields in the shared order', JSON.stringify(cat.fields) === JSON.stringify(FIELDS), JSON.stringify(cat.fields));
	check('four named items', Object.keys(cat.items).length === 4, Object.keys(cat.items).join(','));
	// WHAT: Every static field reads back exactly, by position; absent ones (no look, no set) read back as nil.
	for (const id of ['25', '5000', '6000', '7000']) {
		const want = FIELDS.map(f => (itemDB.items[id][f] === undefined ? null : itemDB.items[id][f]));
		check('round trip ' + id, JSON.stringify(cat.items[id]) === JSON.stringify(want), JSON.stringify(cat.items[id]));
	}
}

console.log(passes + ' passed, ' + fails + ' failed');
if (fails) process.exitCode = 1;
