// Tests: the Account view (issue #19): the account's record as one column (model.js accountData), without what belongs
// to one character, with the Filter bar, the missing lists, deleted saves and History working on it as on a character;
// the solo model stays as it was. The merge of the saved files has its own test (test-merge.js).
// Usage: node tests/js/test-account.js
const M = require('../../web/model.js');
const F = require('../../web/filter.js');
const DS = require('../../web/deleted-saves.js');
const Miss = require('../../web/missing-view.js');
require('../../web/history.js');
const H = globalThis.AttHistory._t;
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};

// WHAT: Two characters and the account. Account overall 60 / 200: zones 1 (Classic) and 4 (Cataclysm), dungeon 50 and three
//       professions = 41 / 140; the other 19 / 60 are outside any row.
const zone = (name, exp, progress, total) => ({ name, level: 'zone', continentID: 9, expansionID: exp, expansion: exp === 1 ? 'Classic' : 'Cataclysm', progress, total });
const char = name => ({ name, class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance', lastUpdated: 1000, mode: 'Mage Unique Mode',
	filters: [1], stats: { gold: 5 }, accountWide: 3, global: { progress: 10, total: 100 }, zones: { 1: zone('Zone', 1, 10, 50) }, professions: { 197: { name: 'Tailoring', progress: 1, total: 5, rank: 7 } } });
const record = () => ({
	lastUpdated: 5000, mode: '|cff00CCFFAccount|r Unique Mode', attVersion: '5.5.9', global: { progress: 60, total: 200 },
	zones: { 1: zone('Zone', 1, 20, 60), 4: zone('Cata zone', 4, 5, 30) },
	instances: { 50: { name: 'Dungeon', type: 'dungeon', expansionID: 1, expansion: 'Classic', progress: 10, total: 20 } },
	professions: { 197: { name: 'Tailoring', progress: 1, total: 10 }, 171: { name: 'Alchemy', progress: 2, total: 10 }, 186: { name: 'Mining', progress: 3, total: 10 } },
	missing: { z: { 1: '1,q:77;0,v:8' }, i: {}, p: {} },
	types: { all: 'q=40/100,v=20/100', z: '1:q=15/30,v=5/30;4:q=5/30', i: '50:v=10/20', p: '197:q=1/10;171:q=2/10;186:q=3/10' },
});
const X = 'all', MODE = '|cff00CCFFAccount|r Unique Mode';
const saves = () => [
	{ ts: 4000, p: 50, t: 200, rows: { z: { 1: [10, 60], 4: [5, 30] }, i: { 50: [10, 20] }, p: { 197: [1, 10], 171: [2, 10], 186: [3, 10] } }, m: MODE, x: X,
		k: { all: 'q=30/100,v=20/100', z: '1:q=5/30,v=5/30;4:q=5/30', i: '50:v=10/20', p: '197:q=1/10;171:q=2/10;186:q=3/10' } },
	{ ts: 5000, p: 60, t: 200, rows: { z: { 1: [20, 60] } }, m: MODE, x: X, k: { all: 'q=40/100,v=20/100', z: '1:q=15/30,v=5/30' } },
];
const data = () => ({ characters: { 'A-R': char('A'), 'B-R': char('B') }, history: { 'A-R': [{ ts: 900, p: 9, t: 100, rows: {} }] }, ignored: { 'C-R': 'C' },
	awLog: { start: 1, entries: [{ ts: 2000, k: 'Transmog', id: 5 }] }, attHeads: ['Quests'], account: { record: record(), history: saves() } });
const account = (d, filter) => F.apply(M.buildModel(M.accountData(d || data()), 'expansion', 'name'), filter, 'retail');
const overall = m => [m.chars[0].global.progress, m.chars[0].global.total];

// --- Without an Account Mode logout ---
eq('no account: null', [M.accountData(null), M.accountData({}), M.accountData({ account: { history: [] } }), M.accountData({ account: { record: {} } })], [null, null, null, null]);

// --- The column ---
const m = account();
eq('one column named Account', m.chars.map(ch => ch.name), ['Account']);
eq('model says it is the account', [m.account, m.chars[0].account], [true, true]);
eq('overall is the record\'s', overall(m), [60, 200]);
eq('no estimate, no login mark', [m.chars[0].estimate, m.chars[0].stale, m.chars[0].global.est, m.olderAtt], [null, null, undefined, []]);
eq('every profession, one row each, by name, no level', m.sections[2].rows.map(r => [r.label, r.cells[0].progress, r.cells[0].total, r.cells[0].rank]), [['Alchemy', 2, 10, undefined], ['Mining', 3, 10, undefined], ['Tailoring', 1, 10, undefined]]);
eq('characters left in for the other pages', Object.keys(m.crafting.characters), ['A-R', 'B-R']);
eq('empty history table read as {}', (() => { const d = data(); d.account.history = {}; const a = account(d).chars[0]; return [a.history, a.trend]; })(), [[], null]);

// --- Solo is untouched by the account record ---
const without = data(); delete without.account;
eq('solo model identical with and without an account record', JSON.stringify(M.buildModel(data(), 'expansion', 'name')) === JSON.stringify(M.buildModel(without, 'expansion', 'name')), true);
eq('solo model is not the account', M.buildModel(data(), 'expansion', 'name').account, false);

// --- Filters ---
eq('expansion boxes from the account\'s rows', m.filter.expansions.map(e => e.name), ['Classic', 'Cataclysm']);
eq('Cataclysm only', overall(account(null, { offExp: ['1'], outside: false, prof: false })), [5, 30]);
eq('without professions', overall(account(null, { prof: false })), [54, 170]);
eq('quests only', overall(account(null, { offTypes: ['Appearances'] })), [40, 100]);
const both = account(null, { offExp: ['4'], outside: false, prof: false, offTypes: ['Quests'] });
eq('Classic appearances: overall and rows', [overall(both), both.sections.map(s => s.groups[0].rows.map(r => [r.label, r.cells[0].progress, r.cells[0].total]))], [[15, 50], [[['Zone', 5, 30]], [['Dungeon', 10, 20]]]]);
eq('professions under a type filter', account(null, { offTypes: ['Appearances'] }).sections[2].rows.map(r => r.cells[0].progress), [2, 3, 1]);

// --- History ---
const all = { range: 'all', measure: 'count', hidden: new Set() };
eq('one line', H.buildSeries(m, all).series.map(l => [l.name, l.points.length]), [['Account', 2]]);
eq('line follows the filter', both.chars[0].history.map(p => [p.progress, p.total]), [[15, 50], [15, 50]]);
eq('quests only: History', account(null, { offTypes: ['Appearances'] }).chars[0].history.map(p => p.progress), [30, 40]);
const mixed = data(); mixed.account.history.push({ ts: 6000, p: 4, t: 12, rows: {}, m: MODE, x: 'MID' });
eq('other expansion filters: a setting of its own, all expansions first', [H.settingsList(account(mixed)).map(s => s.label), H.buildSeries(account(mixed), all).series.map(l => l.points.length)], [['All expansions', 'Midnight only'], [2]]);
eq('a deleted save is skipped', account(null) && M.buildModel(DS.filter(M.accountData(data()), 'retail', { [m.chars[0].key]: { 4000: {} } }), 'expansion', 'name').chars[0].history.map(p => p.id), ['5000']);

// --- Missing lists ---
eq('missing list with its heading', Miss._t.listFor(m.chars[0].raw, 'z', '1', m.missing.heads, new Map()), [{ heading: 'Quests', k: 'q:77' }, { heading: '', k: 'v:8' }]);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
