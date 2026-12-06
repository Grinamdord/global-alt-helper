// Tests: hidden characters' gold in the dashboard's gold total (model.js hiddenGold via buildModel).
// Usage: node tests/js/test-hiddengold.js
const M = require('../../web/model.js');
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// WHAT: Four hidden alts:
//   Old  - saved before hiding (gold 100 at t=10), inventory gold 500 read later (t=20): the newer 500 wins
//   Stale- saved at t=30 with 300, inventory gold 200 read earlier (t=5): the newer 300 wins
//   New  - hidden before any save, inventory gold 700 only
//   None - hidden, inventory without gold (addon not updated yet): listed with null
const data = {
	characters: {
		'Old-R': { name: 'Old', lastUpdated: 10, stats: { gold: 100 } },
		'Stale-R': { name: 'Stale', lastUpdated: 30, stats: { gold: 300 } },
	},
	ignored: { 'Old-R': 'Old', 'Stale-R': 'Stale', 'New-R': 'New', 'None-R': 'None' },
	inventory: {
		'Old-R': { name: 'Old', money: 500, bagsAt: 20 },
		'Stale-R': { name: 'Stale', money: 200, bagsAt: 5 },
		'New-R': { name: 'New', money: 700, bagsAt: 40 },
		'None-R': { name: 'None', bags: {}, bagsAt: 40 },
	},
};
const hg = M.buildModel(data, 'continent', 'name').hiddenGold;
const by = Object.fromEntries(hg.map(h => [h.name, h.gold]));
check('all four hidden alts listed', hg.length === 4, hg);
check('newer inventory gold beats an old save', by.Old === 500, by);
check('newer save beats older inventory gold', by.Stale === 300, by);
check('hidden before any save: inventory gold', by.New === 700, by);
check('no gold anywhere: null, still listed', by.None === null, by);

// WHAT: Older data files without an inventory section still work (old behaviour).
const old = M.buildModel({ characters: data.characters, ignored: { 'Old-R': 'Old' } }, 'continent', 'name').hiddenGold;
check('no inventory: saved gold used', old.length === 1 && old[0].gold === 100, old);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
