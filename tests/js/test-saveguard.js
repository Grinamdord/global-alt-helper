// Tests for the addon's SaveGuard.lua and the dashboard's item-pack.js (issue #22), in a real Lua 5.1: a saved file above
// Lua's limit of 262,144 different values must come out loadable, with every character, history entry and item intact.
// Run: node tests/js/test-saveguard.js   (or tests/run-all.js)
// GAH_BIG_SAVED=<file> runs only the pass over that real saved file, e.g. a Retail one with a full item scan.
// WHY only: it takes a while, so it can run beside the fixture tests instead of after them.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { newLua, loadError } = require('../lua51.js');
const { parseSavedVariables } = require('../../web/lua-parse.js');
const { unpackItemDB } = require('../../web/item-pack.js');

const GUARD = fs.readFileSync(path.join(__dirname, '..', '..', 'addon', 'GlobalAltHelper', 'SaveGuard.lua'), 'utf8');

let passes = 0, fails = 0;
// WHAT: Records one check. WHY: Same pass/fail line format as the other test files, which run-all.js counts.
function check(name, cond, detail) {
	if (cond) passes++; else { fails++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + detail : '')); }
}
// WHAT: Deep equality as true/false. WHY: The tables are far too big to print when they differ.
function same(a, b) { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } }

// WHAT: Game stand-ins, the addon file, and helpers: Session() starts a new login on the current GlobalAltHelper, Logout()
//       fires the guard, Write() returns the table as the game writes it to disk (lists positional, the rest keyed).
const HARNESS = `
	printed = {}
	function time() return 5000 end
	C_Timer = { After = function(_, fn) fn() end }
	local handler
	function CreateFrame() return { RegisterEvent = function() end, SetScript = function(_, _, fn) handler = fn end } end
	function Session()
		ns = { Print = function(m) printed[#printed + 1] = m end, Clock = function() return 0 end, perf = {} }
		assert(loadstring(GUARD, "=SaveGuard.lua"))("GlobalAltHelper", ns)
		handler(nil, "ADDON_LOADED", "GlobalAltHelper")
		handler(nil, "PLAYER_LOGIN")
	end
	function Logout() ns.SaveGuardDone("items"); ns.SaveGuardDone("main") end
	local function quote(s) return '"' .. s:gsub('[\\\\"]', '\\\\%0'):gsub("\\n", "\\\\n") .. '"' end
	local function put(out, v)
		local t = type(v)
		if t == "table" then
			out[#out + 1] = "{\\n"
			local n = #v
			for i = 1, n do put(out, v[i]); out[#out + 1] = ",\\n" end
			for k, x in pairs(v) do
				if not (type(k) == "number" and k >= 1 and k <= n and k % 1 == 0) then
					out[#out + 1] = "["; put(out, k); out[#out + 1] = "] = "; put(out, x); out[#out + 1] = ",\\n"
				end
			end
			out[#out + 1] = "}"
		elseif t == "string" then out[#out + 1] = quote(v)
		elseif t == "number" then out[#out + 1] = string.format("%.17g", v)
		else out[#out + 1] = tostring(v) end
	end
	function Write() local out = { "GlobalAltHelper = " }; put(out, GlobalAltHelper); out[#out + 1] = "\\n"; return table.concat(out) end
	-- WHAT: Deep comparison inside Lua. WHY: The round trip must be exact for the addon itself, types included.
	function Same(a, b)
		if type(a) ~= type(b) then return false end
		if type(a) ~= "table" then return a == b end
		for k, v in pairs(a) do if not Same(v, b[k]) then return false end end
		for k in pairs(b) do if a[k] == nil then return false end end
		return true
	end
`;

// WHAT: A Lua 5.1 state with the harness, after running `setup` (Lua code that fills GlobalAltHelper).
async function lab(setup) {
	const L = await newLua();
	L.ctx.GUARD = GUARD;
	await L.doString(HARNESS);
	await L.doString(setup);
	return L;
}

// WHAT: A save like the player's: 26 characters with history, plus an item database of ITEMS items (6 different values each) whose names, icons and
//       sources all differ. Includes awkward items: separators, quotes and % in names, an empty name, no name, hunts
//       with and without a mob.
const BIG = `
	ITEMS = ITEMS or 35000
	GlobalAltHelper = { characters = {}, history = {}, attThings = {}, itemDB = { items = {}, scannedAt = 1, total = ITEMS } }
	local db = GlobalAltHelper
	for c = 1, 26 do
		db.characters["Char" .. c] = { name = "Char" .. c, level = c, missing = { z = { [c] = "1,q:" .. c .. ";0,i:5" } } }
		db.history["Char" .. c] = { { ts = 1000 + c, p = c / 7 }, { ts = 2000 + c, p = c / 3 } }
	end
	for i = 1, 60000 do db.attThings["q:" .. i] = "Quest name " .. i end
	for i = 1, ITEMS do
		db.itemDB.items[i * 2] = { n = "Item " .. i, q = i % 6, e = "HAND", c = 4, sc = 1, il = i % 600, rl = i % 80, ic = 1000000 + i,
			ap = 2000000 + i, src = 3000000 + i, k = i % 3, from = { "Zone " .. i .. " > Vendors", "World Drops" } }
	end
	local it = db.itemDB.items
	it[2].n = 'A^b;c~d,e%f%41 "quoted" \\\\ back'
	it[4].n, it[4].from = "", { "", "x~y", "50% > a;b" }
	it[6].n, it[6].set = nil, 187
	it[8].hunt = { { m = 27, t = "z" }, { m = 28, t = "r", r = 1234, rn = "Big, Bad; Mob" } }
	it[10].n = "\\195\\137p\\195\\169e"
`;

// WHAT: The checks on made-up saves.
async function fixtures() {
	// ---- A save above the limit (AC 1, 2, 5) ----
	let L = await lab(BIG);
	const before = await L.doString('return Write()');
	check('fixture: the unguarded save is refused', /constant table overflow/.test(await loadError(before)), await loadError(before));
	await L.doString('Session() Logout()');
	const after = await L.doString('return Write()');
	check('guarded save loads in Lua 5.1', (await loadError(after)) === null, await loadError(after));
	check('packed, nothing left out', await L.doString('return GlobalAltHelper.saveNote == nil and GlobalAltHelper.perf.guard.how == "packed"'));
	check('clearly under the limit', (await L.doString('return GlobalAltHelper.perf.guard.values')) < 180000);
	// WHAT: The next login reads that file back; everything must be equal to a fresh copy of the original.
	L.ctx.SAVED = after;
	L.ctx.BIG = BIG;
	check('login gives back every item, character and history entry', await L.doString(`
		assert(loadstring(SAVED))() Session()
		local got = GlobalAltHelper
		got.perf = nil
		assert(loadstring(BIG))()
		return Same(got, GlobalAltHelper) and #printed == 0`));
	// WHAT: The dashboard reads the packed file and the plain one the same.
	const plain = parseSavedVariables(before).GlobalAltHelper, packed = parseSavedVariables(after).GlobalAltHelper;
	delete packed.perf;
	check('fixture: the file really is packed', !!packed.itemDB.packed);
	unpackItemDB(packed.itemDB);
	check('dashboard reads the packed save the same', same(packed, plain));
	check('dashboard leaves a plain database alone', unpackItemDB(plain.itemDB) === plain.itemDB && unpackItemDB(undefined) === undefined);
	L.global.close();

	// ---- A small save stays as it was (Forever, older dashboards) ----
	L = await lab('ITEMS = 5000 ' + BIG + ' Session() Logout()');
	check('small save stays plain', await L.doString('return GlobalAltHelper.itemDB.packed == nil and GlobalAltHelper.perf.guard.how == "plain"'));
	L.global.close();

	// ---- A save that loads but is near the limit is brought down (AC 4) ----
	L = await lab('ITEMS = 18000 ' + BIG);
	const near = await L.doString('return Write()');
	check('fixture: near the limit but loadable', (await loadError(near)) === null);
	const nearCount = await L.doString('Session() local n = ns._SaveGuard.CountValues(GlobalAltHelper, 1e9) Logout() return n');
	check('fixture: over the packing point', nearCount > 180000 && nearCount < 262144, nearCount);
	check('near save packed', await L.doString('return GlobalAltHelper.perf.guard.how == "packed" and GlobalAltHelper.perf.guard.values < 180000'));
	L.global.close();

	// ---- Items with a field this version doesn't know stay plain, and come back ----
	L = await lab(BIG + ' GlobalAltHelper.itemDB.items[12].new = "x" GlobalAltHelper.itemDB.items[14].il = 1.5 Session() Logout()');
	check('unknown data kept plain', await L.doString(`local d = GlobalAltHelper.itemDB
		return d.items[12].new == "x" and d.items[14].il == 1.5 and d.packed ~= nil`));
	check('and merged back', await L.doString(`Session() local d = GlobalAltHelper.itemDB
		return d.packed == nil and d.items[12].new == "x" and d.items[14].il == 1.5 and d.items[16].n == "Item 8"`));
	// ---- A damaged packed database is kept, never overwritten ----
	check('damaged database kept', await L.doString(`Logout() local d = GlobalAltHelper.itemDB
		d.packed[1] = "broken" local chunks = d.packed
		Session() Logout()
		return d.packed == chunks`));
	L.global.close();

	// ---- Too big even when packed: item database first, then names; characters and history stay (AC 2, 3) ----
	const HUGE = BIG + ' for i = 1, 62000 do GlobalAltHelper.attHeads = GlobalAltHelper.attHeads or {} GlobalAltHelper.attHeads[i] = "Head " .. i end ';
	L = await lab(HUGE + ' KEEP = { GlobalAltHelper.characters, GlobalAltHelper.history } Session() Logout()');
	check('too big: item database and names left out', await L.doString(`local d = GlobalAltHelper
		return d.itemDB == nil and d.attThings == nil and d.saveNote.items and d.saveNote.names or false`));
	check('too big: characters and history untouched', await L.doString(`local d = GlobalAltHelper
		return d.characters == KEEP[1] and d.history == KEEP[2] and d.characters.Char26.level == 26 and #d.history.Char26 == 2`));
	const huge = await L.doString('return Write()');
	check('too big: the result loads', (await loadError(huge)) === null);
	check('player told once, with the reason', await L.doString(`Session() Session()
		return #printed == 1 and printed[1]:find("too big for the game to load", 1, true) ~= nil
			and printed[1]:find("item database", 1, true) ~= nil and GlobalAltHelper.saveNote == nil`));
	L.global.close();

	// WHAT: Fewer names: leaving out the item database alone is enough, so the names stay.
	L = await lab(BIG + ` GlobalAltHelper.itemDB.dead = {}
		for i = 1, 130000 do GlobalAltHelper.itemDB.dead[5000000 + i] = true end Session() Logout()`);
	check('item database goes first, names stay', await L.doString(`local d = GlobalAltHelper
		return d.itemDB == nil and d.attThings ~= nil and d.saveNote.names == nil`));
	L.global.close();

	// ---- The two logout parts in either order, and not before both are done ----
	L = await lab(BIG + ' Session() ns.SaveGuardDone("main")');
	check('waits for the item refresh', await L.doString('return GlobalAltHelper.itemDB.packed == nil'));
	check('runs once both are done', await L.doString('ns.SaveGuardDone("items") return GlobalAltHelper.itemDB.packed ~= nil'));
	L.global.close();
}

// WHAT: The checks on a real saved file: refused before, loads after, and nothing in it changed.
async function realFile(real) {
	const text = fs.readFileSync(real, 'utf8');
	console.log('real save: unguarded:', (await loadError(text)) || 'loads');
	// WHAT: The file in pieces Lua can load: the item database is handed over through JSON-free Lua chunks of its own.
	// WHY:  The whole file can't be loaded (that is the bug), so the test rebuilds the same data in memory.
	const db = parseSavedVariables(text).GlobalAltHelper;
	const lit = v => v === null ? 'nil' : typeof v === 'object' ? '{' + (Array.isArray(v) ? v.map(lit).join(',')
		: Object.entries(v).map(([k, x]) => '[' + (/^-?\d+$/.test(k) ? k : JSON.stringify(k)) + ']=' + lit(x)).join(',')) + '}'
		: typeof v === 'string' ? '"' + v.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n') + '"' : String(v);
	const L = await lab('GlobalAltHelper = {}');
	for (const [k, v] of Object.entries(db)) {
		if (k !== 'itemDB') { await L.doString(`GlobalAltHelper[${lit(k)}] = ${lit(v)}`); continue; }
		await L.doString('GlobalAltHelper.itemDB = ' + lit({ ...v, items: {} }));
		const ids = Object.keys(v.items);
		for (let i = 0; i < ids.length; i += 10000) {
			await L.doString('local t = GlobalAltHelper.itemDB.items ' + ids.slice(i, i + 10000).map(id => `t[${id}]=${lit(v.items[id])}`).join(' '));
		}
	}
	await L.doString('Session()');
	const t0 = Date.now();
	await L.doString('Logout()');
	const ms = Date.now() - t0;
	const out = await L.doString('return Write()');
	const g = await L.doString('return GlobalAltHelper.perf.guard.how .. " " .. GlobalAltHelper.perf.guard.values');
	console.log(`real save: ${g} values, ${(text.length / 1e6).toFixed(1)} -> ${(out.length / 1e6).toFixed(1)} MB, guard ${ms} ms here`);
	check('real save loads after the guard', (await loadError(out)) === null, await loadError(out));
	const t1 = Date.now();
	await L.doString('Session()');
	console.log(`real save: unpack ${Date.now() - t1} ms here`);
	const back = parseSavedVariables(out).GlobalAltHelper;
	unpackItemDB(back.itemDB);
	check('real save: items identical', same(back.itemDB, db.itemDB) && Object.keys(back.itemDB.items).length === Object.keys(db.itemDB.items).length);
	check('real save: characters and history identical', same(back.characters, db.characters) && same(back.history, db.history));
	check('real save: every other section identical', Object.keys(db).every(k => k === 'perf' || same(back[k], db[k])));
	console.log('real save:', Object.keys(back.characters).length, 'characters,', Object.keys(back.itemDB.items).length, 'items');
	L.global.close();
}

(async () => {
	const real = process.env.GAH_BIG_SAVED;
	await (real ? realFile(real) : fixtures());
	console.log(`${passes} passed, ${fails} failed`);
	process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e); process.exit(1); });
