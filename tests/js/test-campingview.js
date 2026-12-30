// WHAT: Tests for web/camping-view.js (the Camping page, issue #26): the player's steps through the page, on a stand-in
//       page and server. Usage: node tests/js/test-campingview.js
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { getElementById: () => null };
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
// WHAT: The server: `gate` holds a lookup back, as a slow Wowhead would.
let gate = null, asked = [], file = {}, down = false;
const NPCS = { 1119: { name: 'Hammerspine', info: 'Level 12 Humanoid (Rare)', zone: 1, floor: 0, coords: [[40, 50]] }, 61: { name: 'Thuros', info: 'Level 11 Humanoid (Rare)', zone: null } };
globalThis.fetch = async (url, o) => {
	if (url === '/api/camping') { if (o && o.method === 'PUT') file = JSON.parse(o.body); return { ok: true, status: 200, json: async () => file }; }
	asked.push(url);
	if (gate) await gate;
	return { ok: true, json: async () => Object.fromEntries(url.split('ids=')[1].split(',').map(i => [i, down ? null : NPCS[i] || null])) };
};
globalThis.AttHunting = require('../../web/hunting.js');
require('../../web/hunt-view.js');
const M = require('../../web/model.js'), V = require('../../web/camping-view.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = (name, value) => V.handleClick({ closest: q => (q === `[data-cp-${name}]` ? { dataset: { ['cp' + name[0].toUpperCase() + name.slice(1)]: value } } : null) });

const zones = { 1426: { name: 'Dun Morogh', level: 'zone', parentMapID: 1415, progress: 1, total: 2 }, 1429: { name: 'Elwynn Forest', level: 'zone', parentMapID: 1415, progress: 1, total: 2 } };
const char = (name, level, currentZone) => ({ name, level, class: 'Mage', classFile: 'MAGE', faction: 'Alliance', race: 'Human', currentZone, zones, global: { progress: 1, total: 2 }, stats: { zone: 'Somewhere' }, lastUpdated: 5 });
const hunt = (m, npc, rn) => [{ m, t: 'r', r: npc, rn }];
const base = {
	characters: { 'Ann-R': char('Ann', 13, 1429), 'Bob-R': char('<Bob>', 40, 1426), 'Ign-R': char('Hidden', 40, 1426) }, ignored: { 'Ign-R': true }, history: {},
	kills: { npc: { 1119: { k: 14, d: { 1: 2 } } } },
	itemDB: { items: { 1: { n: 'Old Helm', q: 2, e: 'HEAD', ap: 1, k: 2, rl: 7, hunt: hunt(1426, 1119, 'Hammerspine') }, 2: { n: 'Boots', q: 2, e: 'FEET', ap: 2, k: 0, hunt: hunt(1429, 61, 'Thuros') } } },
};
const page = (data = base) => V.html(M.buildModel(data, 'continent', 'name'));
const has = (h, ...parts) => parts.map(p => h.includes(p));

(async () => {
	await V.init(() => {}, true);
	let h = page();
	eq('nobody yet: hint; both characters offered, the ignored one not', has(h, 'No Camping characters yet', 'value="Ann-R"', 'value="Bob-R"', 'Hidden'), [true, true, true, false]);
	eq('names escaped', has(h, '<Bob>', '&lt;Bob&gt;'), [false, true]);
	eq('nothing looked up before a rare is on screen', asked, []);

	V.handleChange({ id: 'cp-add', value: 'Ann-R' });
	click('pick', 'Ann-R');
	h = page();
	eq('added, all rares opened: level, class, logout zone; picker open; no longer offered', has(h, 'Level 13 Mage · last logout: Elwynn Forest (Somewhere)', 'id="cp-find"', 'value="Ann-R"'), [true, true, false]);
	eq('both rares listed, the collected drop\'s too', has(h, '<b>Hammerspine</b>', '<b>Thuros</b>'), [true, true]);
	V.handleInput({ id: 'cp-find', value: 'dun mor' });
	h = page();
	eq('search survives a redraw', has(h, '<b>Hammerspine</b>', '<b>Thuros</b>', 'value="dun mor"'), [true, false, true]);

	// WHAT: The page while Wowhead is slow, then once it has answered.
	let open; gate = new Promise(r => { open = r; });
	click('look', 'n:hammerspine');
	h = page();
	eq('while looking up: says so, can already be assigned; warned about the unvisited zone', has(h, 'looking up the level…', 'Loading the map…', '>Assign anyway to Ann<', 'known to have visited Dun Morogh'), [true, true, true, true]);
	open(); gate = null;
	await wait(10);
	h = page();
	eq('level 12 for a level 13: warned before assigning, still allowed', has(h, 'Too high for level 13', '>Assign anyway to Ann<'), [true, true]);
	click('assign', 'n:hammerspine');
	h = page();
	eq('assigned: drops, map, /way, Copy, kills and drops', has(h, 'Old Helm', '/wmap/1.jpg', '/way 40 50 Hammerspine', 'data-hunt-copy', 'Killed 14×', 'dropped 2× in 14 kills (14%)', 'needs 7'), Array(7).fill(true));
	eq('warning stays; on the way; picker closed', has(h, 'Too high for level 13', '>on the way<', 'id="cp-find"'), [true, true, false]);
	await wait(5);
	eq('kept in the file', { chars: file.chars }, { chars: { 'Ann-R': { spot: { npc: 1119, name: 'Hammerspine', map: 1426 } } } });

	V.handleChange({ id: 'cp-add', value: 'Bob-R' });
	click('pick', 'Bob-R');
	click('look', 'n:hammerspine');
	eq('taken: warned', has(page(), 'Ann already camps this rare.', 'Assign anyway to &lt;Bob&gt;'), [true, true]);
	click('assign', 'n:hammerspine');
	h = page();
	eq('taken: assigned all the same, parked (logged out there)', has(h, '&lt;Bob&gt; already camps this rare.', '>parked<', '2 camping, 1 parked'), [true, true, true]);
	eq('one rare, asked for once', asked.length, 1);
	const forgotten = Object.assign({}, base, { characters: { 'Bob-R': base.characters['Bob-R'] } });
	eq('a forgotten character is gone and holds no spot', has(page(forgotten), 'Ann', 'already camp'), [false, false]);

	// WHAT: Folding (user request): a folded card is only the pair, its status and a mark for warnings.
	click('all', 'fold');
	h = page();
	eq('collapsed: character and rare on one line, warning on hover', has(h, '>Ann</span><span class="cp-dim">→</span><b>Hammerspine</b>', '>parked<', '>on the way<', 'already camps this rare.">⚠', 'Old Helm', 'last logout', 'data-cp-stop'), [true, true, true, true, false, false, false]);
	click('fold', 'Ann-R');
	h = page();
	eq('one unfolded, the other stays folded', [has(h, 'last logout: Elwynn', 'Old Helm'), h.split('cp-card folded').length - 1], [[true, true], 1]);
	click('pick', 'Bob-R'); click('fold', 'Bob-R');
	eq('folding a card closes its picker', has(page(), 'id="cp-find"'), [false]);
	click('all', 'unfold');
	eq('expand all: every card with its drops and map, no button for them', [...has(page(), 'cp-card folded', 'Drops and map', 'Hide drops'), page().split('Old Helm').length - 1], [false, false, false, 2]);

	await V.init(() => {}, true);
	eq('reload: still there', has(page(), '2 camping, 1 parked'), [true]);
	click('clear', 'Bob-R');
	eq('cleared: still camping, no spot', has(page(), 'No spot yet.', '2 camping, 0 parked', 'already camp'), [true, true, false]);
	click('stop', 'Ann-R');
	h = page();
	eq('stopped: offered again, spot freed', has(h, 'value="Ann-R"', '1 camping'), [true, true]);
	await wait(5);
	eq('file follows', { chars: file.chars }, { chars: { 'Bob-R': { spot: null } } });

	// --- Recommend (issue #27) ---
	// WHAT: Bob (level 40, logged out in Dun Morogh) can be sent there only; Ann is no longer camping.
	click('recommend', 'Bob-R');
	h = page();
	eq('recommended: level, zone, distance, one-click Assign; reason for a short list; other zones absent', has(h, 'level 12 · Dun Morogh · already in this zone', '>Assign</button>', 'Only Dun Morogh is known to be visited', '<b>Thuros</b>', 'id="cp-find"'), [true, true, true, false, false]);
	click('assign', 'n:hammerspine');
	h = page();
	eq('one click assigned it, without warnings', has(h, '>parked<', '⚠', 'data-cp-assign'), [true, false, false]);
	click('clear', 'Bob-R');
	// WHAT: The level limits on the page.
	V.handleChange({ id: 'cp-margin-normal', value: '30', dataset: { cpMargin: 'normal' } });
	click('recommend', 'Bob-R');
	h = page();
	eq('limit changed: kept in its box, too low now, with the level needed', has(h, 'data-cp-margin="normal" value="30"', 'Level 40 is too low for the rares there: the easiest needs level 42.', 'No rare to recommend right now'), [true, true, true]);
	V.handleChange({ id: 'cp-margin-normal', value: '', dataset: { cpMargin: 'normal' } });
	eq('an emptied box changes nothing', has(page(), 'data-cp-margin="normal" value="30"'), [true]);
	await wait(5);
	eq('limits kept in the file', file.margins, { normal: 30, elite: 4 });
	V.handleChange({ id: 'cp-margin-normal', value: '2', dataset: { cpMargin: 'normal' } });
	// WHAT: A rare whose level isn't known yet, with a slow Wowhead: asked for by Recommend, and the page says it's looking.
	NPCS[77] = { name: 'Newfound', info: 'Level 20 Beast (Rare)', zone: null };
	const more = Object.assign({}, base, { itemDB: { items: Object.assign({ 3: { n: 'Cap', q: 2, e: 'HEAD', ap: 3, k: 0, hunt: hunt(1426, 77, 'Newfound') } }, base.itemDB.items) } });
	asked = []; gate = new Promise(r => { open = r; });
	page(more);
	eq('not asked for before Recommend is pressed', asked.length, 0);
	click('recommend', 'Bob-R');
	h = page(more);
	eq('while looking up: says so, what is known is already there, no reasons yet', has(h, 'Looking up the levels', '<b>Hammerspine</b>', '<b>Newfound</b>', 'known to be visited'), [true, true, false, false]);
	open(); gate = null;
	await wait(10);
	h = page(more);
	eq('answered: added, highest level first; asked once', [h.indexOf('<b>Newfound</b>') < h.indexOf('<b>Hammerspine</b>') && h.includes('<b>Newfound</b>'), has(h, 'Looking up the levels', 'known to be visited'), asked.length], [true, [false, true], 1]);
	click('cancel');

	const noScan = page(Object.assign({}, base, { itemDB: undefined }));
	eq('no item scan: explained, nothing to pick', has(noScan, 'Rares appear here after an item scan', '/gah scanitems', 'Choose a rare', 'Recommend<'), [true, true, false, false]);

	// WHAT: Wowhead unreachable: said, assignable, and not asked again on every redraw.
	down = true; asked = [];
	const page5 = () => page(Object.assign({}, base, { itemDB: { items: { 5: { n: 'Hat', q: 2, e: 'HEAD', ap: 5, k: 0, hunt: hunt(1426, 88, 'Hidden One') } } } }));
	NPCS[88] = { name: 'Hidden One', info: 'Level 11 Beast (Rare)', zone: null };
	click('recommend', 'Bob-R');
	page5(); await wait(10); page5(); await wait(10);
	eq('unreachable: Recommend says the level is unknown', has(page5(), 'Try again', '1 rare there has no known level yet.', 'Looking up'), [true, true, false]);
	click('pick', 'Bob-R'); click('look', 'n:hidden one');
	h = page5();
	eq('unreachable: said once, level unknown, still assignable', [...has(h, 'Try again', 'level unknown', '>Assign to '), asked.length], [true, true, true, 1]);
	down = false;
	click('retry'); page5(); await wait(10);
	eq('try again: found', has(page5(), 'Try again', 'level 11'), [false, true]);
	console.log(`${pass} passed, ${fail} failed`);
	process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
