// WHAT: Tests for web/weapons.js (fixtures) plus a real-data pass. Usage: node tests/js/test-weapons.js (real-data pass: tests/run-all.js --real)
const Wp = require('../../web/weapons.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const items = {
	10: { n: 'Rusty Blade', q: 1, e: 'WEAPON', c: 2, sc: 7, il: 5, rl: 1, ap: 500, k: 0 },
	11: { n: 'Shiny Blade', q: 3, e: 'WEAPON', c: 2, sc: 7, il: 30, rl: 25, ap: 500, k: 2 },     // same look as 10
	12: { n: 'Big Axe', q: 2, e: '2HWEAPON', c: 2, sc: 1, il: 20, rl: 15, ap: 501, k: 0 },
	13: { n: 'Old Buckler', q: 1, e: 'SHIELD', c: 4, sc: 6, il: 8, rl: 3, ap: 502, k: 1 },
	14: { n: 'Lamp', q: 2, e: 'HOLDABLE', c: 4, sc: 0, il: 12, rl: 0, ap: 503, k: 0 },
	15: { n: 'Hat', q: 2, e: 'HEAD', c: 4, sc: 1, il: 12, rl: 7, ap: 504, k: 0 },               // not a weapon
	16: { n: 'Ring', q: 2, e: 'WEAPON', c: 2, sc: 15, il: 12, rl: 7, ap: null, k: 0 },          // no look
	17: { n: 'Long Bow', q: 2, e: 'RANGED', c: 2, sc: 2, il: 22, rl: 17, ap: 505, k: 0 },
};
const looks = Wp.buildLooks(items);
eq('one card per look', looks.length, 5);
const blade = looks.find(l => l.ap === 500);
eq('items sharing a look grouped', blade.items.map(i => i.id), [11, 10]);  // best quality first
eq('look named after best item', blade.name, 'Shiny Blade');
eq('collected when any item has it', blade.collected, true);
eq('level range', [blade.minLevel, blade.maxLevel], [1, 25]);
eq('no armour, no lookless items', looks.some(l => l.ap === 504 || l.items.some(i => i.id === 16)), false);
eq('type ids', looks.map(l => l.type).sort(), ['axe2', 'bow', 'offhand', 'shield', 'sword1']);
const lamp = looks.find(l => l.ap === 503);
eq('no required level -> guessed from item level', [lamp.minLevel, lamp.levelGuessed], [7, true]);
eq('mage: sword yes', Wp.forClass(blade, 'MAGE'), true);
eq('mage: shield no', Wp.forClass(looks.find(l => l.ap === 502), 'MAGE'), false);
eq('mage: held off-hand yes', Wp.forClass(lamp, 'MAGE'), true);
eq('priest: two-hand axe no', Wp.forClass(looks.find(l => l.ap === 501), 'PRIEST'), false);
eq('unknown class: everything', Wp.forClass(looks.find(l => l.ap === 501), 'MONK'), true);
eq('two-handed: axe', Wp.isTwoHanded(items[12]), true);
eq('two-handed: bow', Wp.isTwoHanded(items[17]), true);
eq('two-handed: sword', Wp.isTwoHanded(items[10]), false);

// WHAT: Real data, when given (GAH_SAVED, see real-data.js): looks exist, never more looks than items, every look typed.
// WHY:  Fixed totals went stale as the database and collection grew; these hold whatever the numbers are.
const saved = require('./real-data.js')();
if (saved && saved.itemDB && saved.itemDB.items) {
	const rl = Wp.buildLooks(saved.itemDB.items);
	const nItems = rl.reduce((n, l) => n + l.items.length, 0);
	eq('real: some looks', rl.length > 0, true);
	eq('real: looks <= items', rl.length <= nItems, true);
	eq('real: every look typed', rl.every(l => Wp.TYPE_LABEL[l.type]), true);
	console.log('real: looks', rl.length, '| items', nItems, '| collected', rl.filter(l => l.collected).length);
	console.log('real: looks shared by several items:', rl.filter(l => l.items.length > 1).length);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
