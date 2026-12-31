// Tests: joining the saved files of several WoW accounts (web/merge.js). A section or field left out of the merge never
// reaches the served dashboard (incident-011, incident-026), so every section the addon saves must be merged or be on
// the list of ones the dashboard doesn't use; the --real pass checks that on the player's own file.
// Usage: node tests/js/test-merge.js (real-data pass: node tests/run-all.js --real)
const { mergeFiles } = require('../../web/merge.js');
const realSaved = require('./real-data.js');
const fs = require('fs');
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
// WHAT: A JS value as Lua text. WHY: The merge reads files, so the test goes through the real parser too.
const lua = v => typeof v === 'object' ? '{' + (Array.isArray(v) ? v.map(lua) : Object.entries(v).map(([k, x]) => `[${/^\d+$/.test(k) ? k : JSON.stringify(k)}]=${lua(x)}`)).join(',') + '}' : JSON.stringify(v);
const file = (path, sv, att) => ({ path, text: 'GlobalAltHelper = ' + lua(sv), attText: att && 'ATTCharacterData = ' + lua(att) });

// WHAT: Two accounts sharing the character S (newer in the second file).
const one = file('acc1', {
	meta: { game: 1 }, config: { lastVersion: '0.5.9', newestSeen: '0.5.10' }, ignored: { 'I-R': 'I' }, awLog: { start: 1 }, attHeads: ['Quests'],
	characters: { 'A-R': { name: 'A', lastUpdated: 10 }, 'S-R': { name: 'S', lastUpdated: 5, visited: [1411] } },
	history: { 'A-R': [{ ts: 1, p: 1 }], 'S-R': [{ ts: 2, p: 2 }, { ts: 3, p: 3 }] },
	account: { record: { lastUpdated: 50, global: { progress: 1, total: 2 } }, history: [{ ts: 50, p: 1 }] },
	crafters: { 'S-R': { name: 'S', professions: { 197: { scanned: 9, n: 'new' }, 171: { scanned: 1 } } } },
	inventory: { 'S-R': { name: 'S', faction: 'Horde', bagsAt: 9, bags: { 1: 5 }, money: 700, bankAt: 1, bank: { 2: 1 }, mailAt: 1, mail: { 3: 1 }, incoming: [{ from: 'X', at: 1 }, { from: 'X', at: 1 }] } },
	itemNames: { 1: 'one' }, attThings: { 'q:1': 'Quest one' }, itemInfo: { 1: { c: 7 } }, itemDB: { scannedAt: 100, items: { 1: { n: 'old db' } } },
	kills: { npc: { 1: { k: 5 }, 2: { k: 2 } } }, upgrades: { 'S-R': { scanned: 1, n: 'old' } },
}, { guid: { name: 'Anna', ProfessionRanks: { 197: 75 } } });
const two = file('acc2', {
	meta: { game: 2 }, config: { lastVersion: '0.5.10', newestSeen: '0.5.2' }, ignored: { 'J-R': 'J' }, awLog: { start: 2 }, attHeads: ['Rares'],
	characters: { 'S-R': { name: 'S', lastUpdated: 20, visited: [1429, 1426] } },
	history: { 'S-R': [{ ts: 3, p: 3 }, { ts: 4, p: 4 }] },
	account: { record: { lastUpdated: 60, global: { progress: 3, total: 4 } }, history: [{ ts: 60, p: 3 }] },
	crafters: { 'S-R': { name: 'S', professions: { 197: { scanned: 2, n: 'old' }, 186: { scanned: 1 } } } },
	inventory: { 'S-R': { name: 'S', bagsAt: 2, bags: { 1: 1 }, money: 1, bankAt: 8, bank: { 2: 9 }, mailAt: 8, mail: { 3: 9 }, incoming: [{ from: 'X', at: 1 }, { from: 'Y', at: 2 }] } },
	itemNames: { 2: 'two' }, attThings: { 'q:2': 'Quest two' }, itemInfo: { 2: { c: 4 } }, itemDB: { scannedAt: 1, collectedAt: 200, items: { 1: { n: 'new db' } } },
	kills: { npc: { 1: { k: 1 } } }, upgrades: { 'S-R': { scanned: 3, n: 'new' } },
});
const m = mergeFiles([one, two]);
eq('newest copy of a character, with its file and headings', [Object.keys(m.characters), m.characters['S-R'].lastUpdated, m.characters['S-R']._src, m.characters['S-R']._heads, m.characters['A-R']._heads], [['A-R', 'S-R'], 20, 'acc2', ['Rares'], ['Quests']]);
eq('visited zones reach the page as a list, from the newest copy (issue #31)', m.characters['S-R'].visited, [1429, 1426]);
eq('History joined, each save once', [Object.keys(m.history['S-R']), Object.keys(m.history['A-R'])], [['2', '3', '4'], ['1']]);
eq('account record: the newest, with its own History only', [m.account.record.lastUpdated, m.account.record._src, m.account.record._heads, m.account.history.map(s => s.ts)], [60, 'acc2', ['Rares'], [60]]);
eq('either file order gives the same account record', mergeFiles([two, one]).account.record.lastUpdated, 60);
eq('versions: newest by number, not by text', [m.addonVersion, m.newestSeen], ['0.5.10', '0.5.10']);
eq('ignore lists and logs', [m.ignored, Object.keys(m.awLogs)], [{ 'I-R': 'I', 'J-R': 'J' }, ['acc1', 'acc2']]);
eq('professions: the newest scan of each', Object.fromEntries(Object.entries(m.crafters['S-R'].professions).map(([k, p]) => [k, p.n || p.scanned])), { 171: 1, 186: 1, 197: 'new' });
eq('inventory: bags with gold and faction, bank and mail each from the newest', (i => [i.bags[1], i.money, i.faction, i.bank[2], i.mail[3]])(m.inventory['S-R']), [5, 700, 'Horde', 9, 9]);
eq('sent mail: two alike in one file are both real, one in both files is not', m.inventory['S-R'].incoming.map(x => x.from), ['X', 'X', 'Y']);
eq('names and types pooled', [m.itemNames, m.attThings, Object.keys(m.itemInfo)], [{ 1: 'one', 2: 'two' }, { 'q:1': 'Quest one', 'q:2': 'Quest two' }, ['1', '2']]);
eq('item database last refreshed, most kills, newest upgrades', [m.itemDB.items[1].n, m.kills.npc[1].k, m.upgrades['S-R'].n], ['new db', 5, 'new']);
eq('ATT\'s skill levels by lower-case name', m.attRanks, { anna: { 197: 75 } });
eq('ATT\'s file broken: only the levels are lost', (x => [x.attRanks, Object.keys(x.characters).length])(mergeFiles([{ ...one, attText: '{{{' }])), [{}, 2]);
eq('a file without this addon\'s data is skipped', Object.keys(mergeFiles([{ path: 'x', text: 'Other = {}' }, two]).characters), ['S-R']);

// WHAT: Every section and every character field of the real file reaches the merged data, except the ones only the addon uses.
// WHY:  A new section shows up here by name instead of silently missing from the dashboard.
const ADDON_ONLY = {
	config: 'its two version fields are read', awLog: 'kept per file as awLogs', attHeads: 'kept with each character as _heads',
	attPending: 'names still to ask the game for', altMap: 'the in-game map\'s dots', mailPlan: 'the plan pasted into the game', schemaVersion: 'the addon\'s own',
	perf: 'timings for /gah timings', heirlooms: 'the logout scan\'s memory (ADR-006)', saveNote: 'told in game at the next login',
};
if (realSaved()) {
	const real = realSaved();
	const got = mergeFiles([{ path: 'real', text: fs.readFileSync(process.env.GAH_SAVED, 'utf8') }]);
	const left = Object.keys(real).filter(k => !(k in ADDON_ONLY) && JSON.stringify(got[k] === undefined ? null : got[k]) === 'null');
	eq('real: every saved section is merged', left, []);
	eq('real: every character, every field', Object.entries(real.characters).filter(([k, ch]) => Object.keys(ch).some(f => !(f in got.characters[k]))).map(([k]) => k), []);
} else {
	console.log('(real-data pass skipped: no saved file)');
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
