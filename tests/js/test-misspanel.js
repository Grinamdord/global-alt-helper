// Tests: the missing-things panel stays on the character it was opened for (web/missing-view.js) when the Table's
// columns change under it, and closes when that character is no longer shown. A small stand-in page is enough: the
// panel only fills a few elements.
// Usage: node tests/js/test-misspanel.js
let pass = 0, fail = 0;
// WHAT: Records one check. WHY: Same pass/fail line format as the other test files, which run-all.js counts.
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// WHAT: The panel's element: its parts are made on first use and forgotten when the panel is emptied.
const parts = {};
const el = { style: {}, hidden: true, querySelector: s => (parts[s] = parts[s] || { innerHTML: '', textContent: '', value: '' }), getBoundingClientRect: () => ({ bottom: 0 }) };
globalThis.document = { getElementById: () => el, body: { classList: { add() {}, remove() {} } } };
const M = require('../../web/model.js');
const V = require('../../web/missing-view.js');

// WHAT: A character missing one quest in zone 1. WHY: The quest number shows whose list the panel holds.
const char = (name, quest) => ({ name, class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance', lastUpdated: 1000, global: { progress: 1, total: 9 },
	zones: { 1: { name: 'Zone', level: 'zone', continentID: 9, progress: 1, total: 2 } }, missing: { z: { 1: '0,q:' + quest }, i: {}, p: {} } });
const all = { 'Anna-R': char('Anna', 11), 'Bert-R': char('Bert', 22), 'Cara-R': char('Cara', 33) };
const model = (...names) => M.buildModel({ characters: Object.fromEntries(names.map(n => [n + '-R', all[n + '-R']])) }, 'continent', 'name');
const title = () => (parts['.v3-title'].innerHTML.match(/Anna|Bert|Cara|Account/) || [])[0];
const openFor = (m, name) => V.open(m.chars.findIndex(c => c.name === name), 'z', '1', 'Zone', m);

let m = model('Anna', 'Bert', 'Cara');
openFor(m, 'Bert');
check('opens for the clicked character', title() === 'Bert', title());
V.sync(model('Bert', 'Cara'), true);
check('a character before it goes: same character', V.isOpen() && title() === 'Bert', title());
V.sync(model('Anna', 'Bert', 'Cara'), true);
check('a character before it appears: same character', V.isOpen() && title() === 'Bert', title());
V.sync(model('Anna', 'Cara'), true);
check('its own character goes: closed', !V.isOpen());

// WHAT: Straight to closed after opening, with no redraw in between. WHY: The first sync has nothing to compare with.
m = model('Anna', 'Bert');
openFor(m, 'Bert');
V.sync(model('Anna'), true);
check('closed on the first refresh too', !V.isOpen());

// WHAT: The Account view replaces every column.
openFor(m, 'Anna');
V.sync(M.buildModel(M.accountData({ characters: all, account: { record: Object.assign(char('x', 44), { name: undefined }), history: [] } }), 'continent', 'name'), true);
check('switching to Account: closed', !V.isOpen());

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
