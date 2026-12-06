// WHAT: Tests the per-item / per-look counting (sets.js mode) on a small case, and on the real item database when
//       given. Usage: node tests/js/test-countmode.js (real-data pass: tests/run-all.js --real)
globalThis.localStorage = { _v: {}, getItem(k) { return this._v[k] || null; }, setItem(k, v) { this._v[k] = v; } };
const S = require('../../web/sets.js');
const H = require('../../web/hunting.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
// WHAT: Two items share look 9 (one learned, k=2); a third item has its own unlearned look.
const items = {
	1: { n: 'Guard Leggings', c: 4, sc: 3, e: 'LEGS', ap: 9, k: 2, il: 10 },
	2: { n: 'Test Leggings', c: 4, sc: 3, e: 'LEGS', ap: 9, k: 0, il: 10, hunt: [{ m: 5, t: 'z' }] },
	3: { n: 'Test Boots', c: 4, sc: 3, e: 'FEET', ap: 8, k: 0, il: 10, hunt: [{ m: 5, t: 'z' }] },
	4: { n: 'Test Gloves', c: 4, sc: 3, e: 'HAND', ap: 7, k: 2, il: 10 },
};
eq('attMode unknown', S.attMode({}), null);
eq('attMode completionist', S.attMode({ attCompletionist: true }), 'items');
eq('default choice follows ATT', S.useMode({ attCompletionist: true }), 'items');
const set = S.buildSets(items).find(s => s.name === 'Test');
eq('per item: Test set 1 of 3', [set.collected, set.total], [1, 3]);
const leg = set.pieces.find(p => p.id === 2);
eq('per item: leggings look-only, via named', [S.isCollected(leg), S.lookOnly(leg), leg.via], [false, true, 'Guard Leggings']);
const h = H.buildHunts(items, []).get(5);
eq('per item: hunting keeps leggings, marked known', h.map(x => [x.id, x.known]), [[2, true], [3, false]]);
eq('per item: hunt count', H.lookCount(h), 2);
S.setChoice('looks');
eq('choice overrides ATT', S.useMode({ attCompletionist: true }), 'looks');
const set2 = S.buildSets(items).find(s => s.name === 'Test');
eq('per look: Test set 2 of 3', [set2.collected, set2.total], [2, 3]);
const h2 = H.buildHunts(items, []).get(5);
eq('per look: hunting drops known look', h2.map(x => x.id), [3]);
eq('unknown ATT mode = per look', (S.setChoice('att'), S.useMode({})), 'looks');

// WHAT: Real data, when given (GAH_SAVED, see real-data.js): per look never counts fewer collected than per item.
// WHY:  Per look also counts a piece whose look came from another item; the totals themselves change as you play.
const real = require('./real-data.js')();
if (real && real.itemDB && real.itemDB.items) {
	const collected = m => { S.setMode(m); return S.buildSets(real.itemDB.items).reduce((n, s) => n + s.collected, 0); };
	const perItem = collected('items'), perLook = collected('looks');
	eq('real: per look >= per item collected', perLook >= perItem, true);
	console.log('real: collected pieces per item', perItem, '| per look', perLook);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
