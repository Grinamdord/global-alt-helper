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
// WHAT: The background lookup's route: what the page sent, and the helper's next answer.
const sent = [];
// WHAT: The price route (issue #29): what the page asked for, and the helper's next answer.
const bought = [];
let guesses = 0, shop = null, noGuess = false;
let helper = () => ({ ok: true, status: 200, json: async () => ({ at: 1, npcs: {}, items: {}, left: 0, retry: 0 }) });
globalThis.fetch = async (url, o) => {
	if (url === '/api/camping') { if (o && o.method === 'PUT') file = JSON.parse(o.body); return { ok: true, status: 200, json: async () => file }; }
	if (url === '/api/market-guess') { guesses++; if (noGuess) return { ok: false, status: 404 }; return { ok: true, status: 200, json: async () => ({ region: 'us', type: null }) }; }
	if (url === '/api/auction-prices') { bought.push(JSON.parse(o.body)); return shop(); }
	if (url === '/api/rare-lookup') { sent.push(JSON.parse(o.body)); return helper(); }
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
	eq('a rare looked at is explained: what it is, how to get prices, the steps from Assign on; names escaped', has(page(), '<b>Hammerspine</b> is a rare enemy in Dun Morogh', 'press <b>Load prices</b>', 'Press <b>Assign</b> to give &lt;Bob&gt;', 'near one of the dots', 'Log out there.', '<Bob>'), [true, true, true, true, true, false]);
	eq('the drop is named in the summary, before prices are known', [...has(page(), 'Old Helm</b>: its vendor price isn\'t looked up yet</li>', 'The auction house may pay more', 'On average')], [true, true, false]);
	eq('taken: warned', has(page(), 'Ann already camps this rare.', 'Assign anyway to &lt;Bob&gt;'), [true, true]);
	click('assign', 'n:hammerspine');
	h = page();
	eq('taken: assigned all the same, parked (logged out there)', has(h, '&lt;Bob&gt; already camps this rare.', '>parked<', '2 camping, 1 parked'), [true, true, true]);
	eq('parked: no travel or Assign steps for him; the one on the way still has them', [has(h, '&lt;Bob&gt; is parked in the zone. What to do now', 'If &lt;Bob&gt; isn\'t near the dots', 'Take &lt;Bob&gt; to', 'Take Ann to Dun Morogh', 'Press <b>Assign</b>'), h.split('is a rare enemy in').length - 1], [[true, true, false, true, false], 2]);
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
	eq('expand all: every card with its drops and map, no button for them', [...has(page(), 'cp-card folded', 'Drops and map', 'Hide drops'), page().split('Old Helm</span>').length - 1], [false, false, false, 2]);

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

	// --- Background lookup (issue #28) ---
	// WHAT: Two rares, one with two drops; Bob (40, Dun Morogh) camps. The page element for the progress line is a stand-in.
	const world = Object.assign({}, base, { kills: { npc: { 201: { k: 25, d: { 12: 1 } } } }, itemDB: { items: {
		11: { n: 'Cape', q: 2, e: 'CLOAK', ap: 11, k: 0, rl: 30, hunt: hunt(1426, 201, 'Snowpaw') }, 12: { n: 'Belt', q: 2, e: 'WAIST', ap: 12, k: 0, rl: 30, hunt: hunt(1426, 201, 'Snowpaw') },
		13: { n: 'Ring', q: 2, e: 'FINGER', k: 0, rl: 5, hunt: hunt(1429, 202, 'Oldtusk') }, 14: { n: 'Hood', q: 2, e: 'HEAD', ap: 14, k: 0, rl: 30, hunt: hunt(1426, 201, 'Snowpaw') } } } });
	const m2 = M.buildModel(world, 'continent', 'name');
	const answer = a => { helper = () => ({ ok: true, status: 200, json: async () => Object.assign({ npcs: {}, items: {}, left: 1, retry: 0 }, a) }); };
	const line = { textContent: '' };
	let redraws = 0;
	await V.init(() => { redraws++; V.html(m2); V.afterRender(); }, true);
	click('cancel');
	const draw = () => { const t = V.html(m2); V.afterRender(); return t; };
	eq('progress: no count before the helper\'s first answer', has(draw(), 'Checking which rares', 'Still looking up'), [true, false]);
	globalThis.document.getElementById = id => (id === 'cp-progress' ? line : null);
	answer({ at: 100, npcs: { 202: { name: 'Oldtusk', info: 'Level 7 Beast (Rare)', zone: null } }, items: { 13: { npc: 202, mob: 'Oldtusk', chance: 5, vendor: 90 } } });
	redraws = 0;
	await V.fetchDetails(m2, true);
	eq('sent: the character\'s own zone first, each rare followed by its drops; everything since the start', sent.pop(), { order: ['n201', 'i11', 'i12', 'i14', 'n202', 'i13'], since: 0 });
	eq('a rare that isn\'t on screen: only the count changes', [redraws, line.textContent.includes('Still looking up 1 of 2 rares')], [0, true]);
	V.handleChange({ id: 'cp-add', value: 'Ann-R' }); click('pick', 'Bob-R'); click('look', 'n:snowpaw');
	eq('chances: unknown before the lookup, own rate from 20 kills', has(draw(), 'chance from your own kills: 4%', 'Wowhead: 1 in'), [true, false]);
	await wait(10); draw();
	// WHAT: 11 = this rare's; 12 = another mob's (own kills count); 14 = a mob that isn't known.
	answer({ at: 200, npcs: { 201: { name: 'Snowpaw', info: 'Level 33 Beast (Rare)', zone: null } }, items: { 11: { npc: 201, mob: 'Snowpaw', chance: 10, vendor: 500 }, 12: { npc: 999, mob: 'Other', chance: 50, vendor: null }, 14: { npc: null, mob: null, chance: null, vendor: 250 } } });
	redraws = 0;
	await V.fetchDetails(m2, true);
	eq('asks only for what is new since the last answer', sent.pop().since, 100);
	h = draw();
	eq('a rare on screen: redrawn by itself, with level and chances', [redraws, ...has(h, 'level 33', 'Wowhead: 1 in 10 kills (10%)', '1 in 2 kills', 'chance from your own kills: 4%', 'chance from your own kills: 0%')], [1, true, true, false, true, true]);
	eq('all known: no progress line', has(h, 'id="cp-progress"></p>', 'looking up'), [true, false]);
	redraws = 0;
	await V.fetchDetails(m2, true);
	eq('nothing new: no redraw', redraws, 0);

	// WHAT: A new scan adds a rare whose details the helper saved long ago: asked for everything once, then only news again.
	const grown = M.buildModel(Object.assign({}, world, { itemDB: { items: Object.assign({}, world.itemDB.items, { 15: { n: 'Late', q: 2, e: 'HEAD', ap: 15, k: 0, rl: 9, hunt: hunt(1426, 203, 'Latecomer') } }) } }), 'continent', 'name');
	sent.length = 0;
	await V.fetchDetails(grown, true); await V.fetchDetails(grown, true); await V.fetchDetails(m2, true);
	eq('a longer list: everything saved is asked for once', sent.map(s => s.since), [0, 200, 200]);
	redraws = 0;

	// WHAT: Typing a level limit while news arrives: the redraw waits, and comes with the next call.
	globalThis.document.activeElement = { id: 'cp-margin-normal', dataset: { cpMargin: 'normal' } };
	answer({ at: 300, npcs: { 201: { name: 'Snowpaw', info: 'Level 34 Beast (Rare)', zone: null } } });
	await V.fetchDetails(m2, true);
	const typing = redraws;
	globalThis.document.activeElement = null;
	answer({ at: 400 });
	await V.fetchDetails(m2, true);
	eq('no redraw while typing a limit; made up for afterwards', [typing, redraws], [0, 1]);

	// --- Gold per kill (issue #29) ---
	const house = (items, more) => Object.assign({ day: '2026-12-30', asOf: '2026-12-30T21:16:11Z', items, error: null }, more);
	const online = (price, sales, more) => Object.assign({ price, sales, from: 'average', day: '2026-12-30' }, more);
	const sell = a => { shop = () => ({ ok: true, status: 200, json: async () => a }); };
	click('cancel');
	noGuess = true;
	await V.fetchPrices(m2, true);
	eq('no suggestion from an older helper', has(draw(), 'Suggested from your game files'), [false]);
	noGuess = false; guesses = 0;
	await V.fetchPrices(m2, true); await V.fetchPrices(m2, true);
	h = draw();
	eq('before the player confirms: asked the game files once, suggested, nothing downloaded', [guesses, bought.length, ...has(h, '<option value="us" selected>', 'Suggested from your game files', 'data-cp-market', 'Counts at', 'per kill<', 'AzerothAuctions</a>')], [1, 0, true, true, true, false, false, false]);
	click('market');
	eq('half a choice is not enough', has(draw(), 'data-cp-market'), [true]);
	V.handleChange({ id: 'cp-type', value: 'normal' });
	eq('choosing alone doesn\'t confirm', has(draw(), 'data-cp-market', '<option value="normal" selected>'), [true, true]);
	click('market');
	eq('confirmed: loading', has(draw(), 'data-cp-market', 'Loading prices'), [false, true]);
	await wait(5);
	eq('kept in the file', [file.market, file.limits], [{ region: 'us', type: 'normal' }, { sales: 3, gold: 1 }]);
	// WHAT: 11 sells at 20g, 12 is listed but hardly sells, 14 isn't listed.
	sell({ alliance: house({ 11: online(200000, 5.7), 12: online(30000, 0.5) }) });
	redraws = 0;
	await V.fetchPrices(m2, true);
	eq('asked: every drop, the factions that camp, the house; no character', bought.pop(), { region: 'us', type: 'normal', factions: ['alliance'], items: [13, 11, 12, 14] });
	click('pick', 'Bob-R'); click('look', 'n:snowpaw');
	h = draw();
	eq('each drop: price, sales, source; below the limits; not listed', [redraws, ...has(h, 'Auction house: 20g, 5.7 sold a day (7-day average, AzerothAuctions)', 'Counts at 0 (no vendor price known): listed at 3g, 0.5 sold a day, below your limits', 'Not on the auction house: vendor price 2s 50c (Wowhead)')], [1, true, true, true]);
	eq('what to sell, where and for how much, dearest first; what to expect on average', [...has(h, ': sell it on the auction house for about <b class="cp-gold">20g</b>', ': no vendor price is known; on the auction house it is listed at 3g, with about 0.5 sold a day',
		': sell it to a vendor for <b class="cp-gold">2s 50c</b>; no auction house price is known', 'On average, expect <b class="cp-gold">2g per kill</b>.', 'may pay more'), h.indexOf('for about') < h.indexOf('sell it to a vendor')], [true, true, true, true, false, true]);
	// WHAT: 10% x 20g + own kills 4% x 0 + own kills 0% x 2s 50c.
	eq('the average, the credit, the date, asking prices', has(h, 'Average: 2g per kill', 'href="https://azerothauctions.com"', 'Asking prices of ' + new Date('2026-12-30T21:16:11Z').toLocaleDateString(), 'auction house\'s cut'), [true, true, true, true]);
	// WHAT: Issue #30's other sources: the median, a price from an earlier day, and the player's own scan of 4 days ago.
	const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
	const usual = shop, again = async a => { sell({ alliance: a }); V.handleChange({ id: 'cp-region', value: 'eu' }); await V.fetchPrices(m2, true); };
	await again(house({ 11: online(200000, 5.7, { from: 'median', day: ago(0) }), 12: online(30000, 0.5, { day: ago(1) }), 14: { price: 50000, sales: null, from: 'scan', day: ago(4) } }, { day: ago(0) }));
	eq('the source is named, with its age', has(draw(), '20g, 5.7 sold a day (14-day median, AzerothAuctions)', 'below your limits (7-day average, AzerothAuctions, last listed yesterday)',
		'Counts at vendor price 2s 50c (Wowhead): listed at 5g, sales unknown, so not counted (your Auctionator scan, 4 days ago)'), [true, true, true]);
	V.handleChange({ id: 'cp-limit-sales', value: '0', dataset: { cpLimit: 'sales' } });
	eq('sales limit 0: the scan counts', has(draw(), 'Auction house: 5g, sales unknown (your Auctionator scan, 4 days ago)'), [true]);
	V.handleChange({ id: 'cp-limit-sales', value: '3', dataset: { cpLimit: 'sales' } });
	shop = usual; V.handleChange({ id: 'cp-region', value: 'us' }); await V.fetchPrices(m2, true); bought.length = 0;
	click('assign', 'n:snowpaw');
	click('all', 'fold');
	eq('on a folded card too', has(draw(), 'Snowpaw</b><span class="cp-gold">2g per kill</span>'), [true]);
	await V.fetchPrices(m2, true);
	eq('nothing changed: not asked again', bought.length, 0);
	V.handleChange({ id: 'cp-limit-gold', value: '25', dataset: { cpLimit: 'gold' } });
	eq('a higher limit: counted at the vendor price', [...has(draw(), '50c per kill', 'data-cp-limit="gold" value="25"')], [true, true]);
	V.handleChange({ id: 'cp-limit-gold', value: '', dataset: { cpLimit: 'gold' } });
	V.handleChange({ id: 'cp-limit-gold', value: '0.5', dataset: { cpLimit: 'gold' } });
	eq('emptied: ignored; half a gold works', has(draw(), 'data-cp-limit="gold" value="0.5"', '2g per kill'), [true, true]);

	// WHAT: Another auction house chosen while the old one's prices are still coming, then the first one again.
	const late = async (then, more) => {
		let open; const held = new Promise(r => { open = r; }), slow = shop;
		shop = async () => { await held; return slow(); };
		const answered = V.fetchPrices(m2, true);
		V.handleChange({ id: 'cp-region', value: then });
		shop = more; open(); await answered;
	};
	V.handleChange({ id: 'cp-region', value: 'eu' }); bought.length = 0;
	await late('kr', () => ({ ok: true, status: 200, json: async () => ({ alliance: house({}) }) }));
	eq('late prices of the old house are dropped; the new one is asked at once', [bought.map(b => b.region), ...has(draw(), '2g per kill', 'Loading prices')], [['eu', 'kr'], false, false]);
	V.handleChange({ id: 'cp-region', value: 'us' }); V.handleChange({ id: 'cp-region', value: 'kr' });
	sell({ alliance: house({ 11: online(200000, 5.7) }) }); bought.length = 0;
	await V.fetchPrices(m2, true);
	eq('back to the house asked last: asked again, not stuck on "Loading"', [bought.length, ...has(draw(), '2g per kill', 'Loading prices')], [1, true, false]);
	V.handleChange({ id: 'cp-region', value: 'us' });
	shop = () => ({ ok: false, status: 404 });
	await V.fetchPrices(m2, true);
	sell({ alliance: house({ 11: online(200000, 5.7) }) });
	await V.fetchPrices(m2, true);
	eq('helper restarted after an error: the next call gets the prices', has(draw(), '2g per kill', 'server is older'), [true, false]);

	// WHAT: The site down with older prices, then with none, then the helper failing.
	V.handleChange({ id: 'cp-region', value: 'eu' });
	eq('another region: the old prices are gone at once', has(draw(), 'Loading prices', 'per kill'), [true, false]);
	sell({ alliance: house({ 11: online(200000, 5.7) }, { error: 'the site can\'t be reached' }) });
	await V.fetchPrices(m2, true);
	eq('failed download: said, last good prices stay in use', has(draw(), 'Couldn&#39;t update', 'Couldn\'t update the prices (Alliance: the site can&#39;t be reached). The ones of', '2g per kill'), [false, true, true]);
	V.handleChange({ id: 'cp-region', value: 'us' });
	sell({ alliance: { day: null, asOf: null, items: {}, error: 'the site answered 404' } });
	await V.fetchPrices(m2, true);
	eq('nothing saved either: ordered by level, no made-up value', has(draw(), 'Spots are ordered by level until it works', 'per kill', 'Loading prices'), [true, false, false]);
	V.handleChange({ id: 'cp-type', value: 'pvp' });
	shop = () => ({ ok: false, status: 404 });
	await V.fetchPrices(m2, true);
	eq('older helper: told', has(draw(), 'server is older than this page'), [true]);
	click('clear', 'Bob-R');

	// WHAT: Paused, an older helper, a stopped one, another page open, and nobody camping.
	const lacking = M.buildModel(Object.assign({}, world, { itemDB: { items: { 21: { n: 'New', q: 2, e: 'HEAD', ap: 21, k: 0, rl: 9, hunt: hunt(1426, 301, 'Unseen') } } } }), 'continent', 'name');
	answer({ at: 500, retry: 900 });
	await V.fetchDetails(lacking, true);
	eq('paused: said, with a time', /Wowhead isn't answering, so looking up 1 of 1 rares is paused until about \d/.test(V.html(lacking)), true);
	eq('paused: no "Try again" beside it; it comes back while the rare is still unknown, and goes once it is found', [
		has(V.html(lacking), 'Try again'), (down = true, click('retry'), click('pick', 'Bob-R'), click('look', 'n:unseen'), V.html(lacking), await wait(10), answer({ at: 510 }), await V.fetchDetails(lacking, true), has(V.html(lacking), 'Try again')),
		(down = false, answer({ at: 520, npcs: { 301: { name: 'Unseen', info: 'Level 12 Beast (Rare)', zone: null } } }), await V.fetchDetails(lacking, true), has(V.html(lacking), 'Try again'))], [[false], [true], [false]]);
	eq('few kills, nothing known: chance unknown', (click('pick', 'Bob-R'), click('look', 'n:unseen'), has(V.html(lacking), 'chance unknown')), [true]);
	helper = () => ({ ok: false, status: 404 });
	await V.fetchDetails(lacking, true);
	eq('older helper: told to restart it', has(V.html(lacking), 'older than this page'), [true]);
	helper = () => { throw new Error('stopped'); };
	await V.fetchDetails(lacking, true);
	answer({ at: 600 });
	redraws = 0; sent.length = 0;
	await V.fetchDetails(lacking, false);
	eq('after a stopped helper it carries on; on another page nothing is redrawn', [sent.length, redraws], [1, 0]);
	// WHAT: A slow answer: the next call must not send a second request beside it.
	let slow; sent.length = 0;
	helper = async () => { await new Promise(r => { slow = r; }); return { ok: false, status: 500 }; };
	const first = V.fetchDetails(lacking, false); V.fetchDetails(lacking, false);
	eq('one request at a time', sent.length, 1);
	slow(); await first;
	click('stop', 'Ann-R'); click('stop', 'Bob-R'); sent.length = 0;
	await V.fetchDetails(lacking, false);
	eq('nobody camping: nothing asked, nothing said', [sent.length, has(V.html(lacking), 'id="cp-progress"></p>')], [0, [true]]);
	await V.init(() => {}, false);
	V.handleChange({ id: 'cp-add', value: 'Ann-R' });
	await V.fetchDetails(lacking, false);
	eq('opened without the helper: nothing asked, nothing said', [sent.length, has(V.html(lacking), 'id="cp-progress"></p>')], [0, [true]]);
	console.log(`${pass} passed, ${fail} failed`);
	process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
