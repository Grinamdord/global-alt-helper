// WHAT: Tests for web/forget.js's pure parts and the export's forget lines.
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const F = require('../../web/forget.js');
const S = require('../../web/storage.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const data = {
	characters: { A: { name: 'Ann', level: 10, class: 'Mage' }, Bank: { name: 'Banky', level: 1 } },
	history: { A: [1], Bank: [2] }, inventory: { Bank: { name: 'Banky', bags: { 1: 5 } }, Store: { name: 'Store' } },
	crafters: { A: {} }, upgrades: { Bank: {} }, ignored: { Bank: 'Banky', Store: 'Store' }, meta: { x: 1 }, itemDB: { items: {} },
};
const f = F.filter(data, { Bank: { name: 'Banky' } });
eq('forgotten removed from every keyed section', ['characters', 'history', 'inventory', 'upgrades', 'ignored'].map(s => 'Bank' in f[s]), [false, false, false, false, false]);
eq('others kept', [!!f.characters.A, !!f.inventory.Store, !!f.crafters.A], [true, true, true]);
eq('unkeyed sections untouched', f.meta === data.meta && f.itemDB === data.itemDB, true);
eq('original data not changed', 'Bank' in data.characters && 'Bank' in data.ignored, true);
eq('nothing forgotten: same object', F.filter(data, {}) === data, true);
F._set({ Gone: { name: 'Old Alt' } });
const k = F.known(data);
eq('known: every character incl. ignored-only and forgotten-only', k.map(c => c.key + (c.forgotten ? '*' : '')).sort(), ['A', 'Bank', 'Gone*', 'Store'].sort());
eq('known: forgotten listed last', k[k.length - 1].key, 'Gone');
eq('known: ignored flag', k.find(c => c.key === 'Store').ignored, true);
eq('known: forgotten keeps its name', k.find(c => c.key === 'Gone').name, 'Old Alt');
const t = S.exportText({}, { roles: { Alliance: { general: 'G' } } }, null, x => x, 1, ['Bank', 'Old|Alt']).split('\n');
eq('export: forget lines (sanitised)', t.filter(l => l.startsWith('forget|')), ['forget|Bank', 'forget|Old Alt']);
// WHAT: A character played after its Forget click is a new one under the old name: it stays (MailTasks.lua does the same).
const back = { characters: { Bank: { name: 'Banky', lastUpdated: 900 } }, inventory: { Old: { bagsAt: 100 } } };
const both = { Bank: { at: 200 }, Old: { at: 200 } };
eq('played after Forget: shown again; the other one hidden', [!!F.filter(back, both).characters.Bank, !!F.filter(back, both).inventory.Old], [true, false]);
F._set(both, 'off');
eq('plan carries the forgotten ones when the game cannot get the list', F.keys(back), ['Old']);
F._set(both, 'ok');
eq('plan carries none when the list reaches the game', F.keys(back), []);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
