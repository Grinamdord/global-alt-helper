// Tests: vendor materials are bought by the crafter, never mailed (crafting-view.js plan + craftMailLines), the
// storage rule leaves them where they are, and the export carries buy lines.
// Usage: node tests/js/test-vendor.js
const path = require('path');
const web = path.join(__dirname, '..', '..', 'web');
globalThis.AttStorage = require(path.join(web, 'storage.js'));
const V = require(path.join(web, 'crafting-view.js'));
const S = globalThis.AttStorage;
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// WHAT: Hunter makes gloves: 6 Light Leather (2318) + 2 Coarse Thread (2320, a vendor material). Hunter holds 2 leather
//       and 1 thread; Bank holds leather and plenty of thread.
const gloves = { item: 4239, qty: 1, name: 'Embossed Leather Gloves', mats: [[2318, 6], [2320, 2]] };
const base = () => ({
	characters: { 'Hunter-R': { name: 'Hunter' } },
	ignored: { 'Bank-R': 'Bank' },
	crafters: { 'Hunter-R': { name: 'Hunter', professions: { Leatherworking: { skill: 60, max: 75, recipes: { '10': gloves } } } } },
	inventory: {
		'Hunter-R': { name: 'Hunter', bags: { '2318': 2, '2320': 1 }, bagsAt: 1 },
		'Bank-R': { name: 'Bank', bags: { '2318': 10, '2320': 20 }, bagsAt: 1 },
	},
	itemNames: { '2318': 'Light Leather', '2320': 'Coarse Thread' },
});
const ids = list => list.map(s => Number(s.id)).sort();

for (const mode of ['fewest', 'gather']) {
	const p = V.plan(base(), { 'Hunter-R|10': 1 }, 'Bank-R', { mode });
	const h = p.crafters.find(x => x.key === 'Hunter-R');
	check(mode + ': thread never mailed', !ids(h.send).includes(2320), h.send);
	check(mode + ': leather still mailed', ids(h.send).includes(2318), h.send);
	check(mode + ': buys only what it lacks (1 thread)', JSON.stringify(p.buy) === JSON.stringify([{ key: 'Hunter-R', items: [{ id: '2320', n: 1 }] }]), p.buy);
	check(mode + ': not ready while something must be bought', h.ready === false);
	check(mode + ': needs still include thread (storage keeps it)', h.needs['2320'] === 2, h.needs);
	check(mode + ': thread not missing', !p.missing.some(m => Number(m.id) === 2320), p.missing);
}

// WHAT: A crafter holding enough thread buys nothing.
const rich = base(); rich.inventory['Hunter-R'].bags['2320'] = 5;
check('enough on the crafter: nothing to buy', V.plan(rich, { 'Hunter-R|10': 1 }, 'Bank-R', { mode: 'fewest' }).buy.length === 0);

// WHAT: Storage: vendor rule defaults to keep, so the bank's thread isn't organized; leather still is (no role here
//       means it isn't moved either, so only the role lookup is checked).
const s = S.normalise({});
check('vendor rule defaults to keep', s.rules.vendor === 'keep');
check('thread: keep', S.roleFor(s, 2320, { c: 7, sc: 5 }) === 'keep');
check('Weak Flux: keep', S.roleFor(s, 2880, { c: 7, sc: 11 }) === 'keep');
check('copper bar unaffected', S.roleFor(s, 2840, { c: 7, sc: 7 }) === 'mining');
const own = S.normalise({ rules: Object.assign({}, S.DEFAULT_RULES, { vendor: 'general' }) });
check('user can send vendor materials to General', S.roleFor(own, 2320, { c: 7, sc: 5 }) === 'general');
const old = S.normalise({ rules: { '7/*': 'general' } });
check('settings saved before the rule get it', old.rules.vendor === 'keep');

// WHAT: Export: item|2320|keep and a buy line; organize() leaves the bank's thread alone.
const craft = { lines: [], needs: {}, buys: [{ key: 'Hunter-R', id: 2320, n: 1 }] };
const text = S.exportText(base(), { roles: { Alliance: { general: 'Bank-R' } } }, craft, k => k, 1);
check('export: vendor items kept', text.includes('\nitem|2320|keep') && text.includes('\nitem|2880|keep'));
check('export: buy line', text.includes('\nbuy|Hunter-R|2320|1'));
check('export: no vendor rule line', !/\nrule\|vendor/.test(text));

console.log(`${pass} passed, ${fail} failed`);
