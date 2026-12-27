// WHAT: Tests for web/storage.js. Usage: node tests/js/test-storage.js (real-data pass: tests/run-all.js --real)
const S = require('../../web/storage.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const ORE = 2770, BAR = 2840, HERB = 2447, LEATHER = 2318, CLOTH = 2589, DUST = 10940, SWORD = 25, BOUND = 99;
const itemInfo = { [ORE]: { c: 7, sc: 7 }, [BAR]: { c: 7, sc: 7 }, [HERB]: { c: 7, sc: 9 }, [LEATHER]: { c: 7, sc: 6 },
	[CLOTH]: { c: 7, sc: 5 }, [DUST]: { c: 7, sc: 12 }, [SWORD]: { c: 2, sc: 7 }, [BOUND]: { c: 7, sc: 7 } };
const s = { roles: { Alliance: { mining: 'A-Mining', herbalism: 'A-Herb', skinning: 'A-Skin', general: 'A-Bank' }, Horde: { general: 'H-Bank' } } };
const c = {
	itemInfo,
	characters: { Smith: { faction: 'Alliance' }, Hunter: { faction: 'Alliance' }, Orc: { faction: 'Horde' } },
	inventory: {
		Smith: { bags: { [BAR]: 30, [HERB]: 5, [SWORD]: 1 } },
		Hunter: { bags: { [LEATHER]: 12, [CLOTH]: 40, [BOUND]: 3 }, bagsBound: { [BOUND]: true }, bank: { [ORE]: 20 } },
		'A-Mining': { bags: { [ORE]: 100, [HERB]: 2 } },
		Orc: { bags: { [ORE]: 7 } },
		Nobody: { bags: { [ORE]: 1 } },   // no faction known: left alone
	},
};
const craft = { needs: { Smith: { [BAR]: 10 } }, lines: [{ from: 'Hunter', to: 'Smith', id: LEATHER, n: 2, step: 2 }] };
const flat = S.organize(c, s, craft).map(m => m.from + '>' + m.to + ':' + m.items.map(i => i.id + 'x' + i.n + (i.bank ? 'B' : '')).join(','));
eq('organize', flat.sort(), [
	'A-Mining>A-Herb:2447x2',
	'Hunter>A-Bank:2589x40',          // no cloth alt yet: General
	'Hunter>A-Mining:2770x20B',       // from the bank, marked
	'Hunter>A-Skin:2318x10',          // 12 - 2 being sent for crafting
	'Orc>H-Bank:2770x7',              // Horde: own roles, General fallback
	'Smith>A-Herb:2447x5',
	'Smith>A-Mining:2840x20',         // 30 - 10 the smith's crafts use
].sort());
eq('weapons and soulbound never move', flat.some(x => /x\d/.test(x) && (x.includes(SWORD + 'x') || x.includes(BOUND + 'x'))), false);

// WHAT: Exceptions: keep an item, or send one item elsewhere.
const s2 = Object.assign({}, s, { items: { [CLOTH]: 'keep', [HERB]: 'general' } });
const flat2 = S.organize(c, s2, null).map(m => m.from + '>' + m.to + ':' + m.items.map(i => i.id + 'x' + i.n).join(','));
eq('keep exception', flat2.some(x => x.includes(CLOTH + 'x')), false);
eq('item sent to another role', flat2.includes('Smith>A-Bank:2447x5'), true);
eq('rule lookup: exact type, then class catch-all', [S.roleFor(S.normalise({}), DUST, itemInfo[DUST]), S.roleFor(S.normalise({}), ORE, itemInfo[ORE])], ['general', 'mining']);
eq('no type known: no rule', S.roleFor(S.normalise({}), 5, undefined), null);
// WHAT: "Leave where it is" on a type must win over the catch-all, not fall through to General.
eq('keep rule beats catch-all', S.roleFor(S.normalise({ rules: { '7/9': 'keep', '7/*': 'general' } }), HERB, itemInfo[HERB]), 'keep');
eq('no own rule: catch-all', S.roleFor(S.normalise({ rules: { '7/*': 'general' } }), DUST, itemInfo[DUST]), 'general');
eq('untyped count', S.untyped({ inventory: { a: { bags: { 1: 1, 2: 1 } } }, itemInfo: { 1: {} } }), 1);

// WHAT: Export text: header, names, roles, rules, crafting lines; "|" in a name can't break the format.
const txt = S.exportText(c, s, craft, k => (k === 'A-Mining' ? 'Alliance | Mining' : k), 1000);
const lines = txt.split('\n');
eq('export header', lines[0], 'GAH-MAIL|1|1000');
eq('export: name sanitised', lines.includes('name|A-Mining|Alliance   Mining'), true);
eq('export: role', lines.includes('role|Alliance|mining|A-Mining'), true);
eq('export: rule', lines.includes('rule|7|7|mining') && lines.includes('rule|7|*|general'), true);
eq('export: keep + craft', lines.includes('keep|Smith|2840|10') && lines.includes('craft|Hunter|Smith|2318|2|2'), true);
eq('every line has the expected field count', lines.every(l => {
	const n = l.split('|').length;
	return ({ 'GAH-MAIL': 3, name: 3, role: 4, rule: 4, item: 3, keep: 4, craft: 6 })[l.split('|')[0]] === n;
}), true);

// WHAT: Gems: mined gems go to the gems rule (Mining by default) though their type is 7/11 "other trade goods".
const MALACHITE = 774, OTHER = 4359;
const gi = { [MALACHITE]: { c: 7, sc: 11 }, [OTHER]: { c: 7, sc: 11 } };
eq('malachite -> mining by default', S.roleFor(S.normalise({}), MALACHITE, gi[MALACHITE]), 'mining');
eq('other 7/11 item still general', S.roleFor(S.normalise({}), OTHER, gi[OTHER]), 'general');
eq('old settings get the gems rule', S.normalise({ rules: { '7/*': 'general' } }).rules.gems, 'mining');
eq('gems rule switched off: follows the catch-all', S.roleFor(S.normalise({ rules: { gems: '', '7/*': 'general' } }), MALACHITE, gi[MALACHITE]), 'general');
eq('exception beats gems rule', S.roleFor(S.normalise({ items: { [MALACHITE]: 'keep' } }), MALACHITE, gi[MALACHITE]), 'keep');
const gt = S.exportText({}, s, null, k => k, 1).split('\n');
eq('export: gems as item lines, no gems rule line', gt.includes('item|774|mining') && !gt.some(l => l.startsWith('rule|gems')), true);

// WHAT: Two factions: each side's leather goes to its own storage alt; a hidden alt's faction comes from its bag record.
const tf = { characters: {}, itemInfo: { 2318: { c: 7, sc: 6 } }, inventory: {
	A1: { faction: 'Alliance', bags: { 2318: 3 } }, H1: { faction: 'Horde', bags: { 2318: 5 } } } };
const ts = { roles: { Alliance: { general: 'ABank' }, Horde: { general: 'HBank' } } };
eq('each faction organizes to its own bank', S.organize(tf, ts).map(m => [m.from, m.to, m.items[0].n]), [['A1', 'ABank', 3], ['H1', 'HBank', 5]]);
eq('no Horde bank: Horde stock stays put', S.organize(tf, { roles: { Alliance: ts.roles.Alliance } }).map(m => m.from), ['A1']);

// WHAT: Real data, when given (GAH_SAVED, see real-data.js): how many items still lack a type.
const d = require('./real-data.js')();
if (d) {
	const real = { inventory: d.inventory || {}, itemInfo: d.itemInfo || {}, characters: d.characters || {} };
	console.log('real: itemInfo entries:', Object.keys(real.itemInfo).length, '| items without a type yet:', S.untyped(real));
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
