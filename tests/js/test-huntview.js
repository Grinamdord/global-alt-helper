// WHAT: Tests for web/hunt-view.js: the hunting panel's map, /way line and Copy button, and its lookups, on a stand-in
//       page and server. Usage: node tests/js/test-huntview.js
// WHY:  The Camping page (issue #26) shares these parts, so what the hunting panel shows is pinned down here.
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
// WHAT: A stand-in page: just the panel element, its body and the toolbar.
const body = { innerHTML: '' };
const panel = { hidden: true, innerHTML: '', style: {}, querySelector: () => body };
globalThis.document = {
	getElementById: id => (id === 'huntpanel' ? panel : null),
	body: { classList: { add() {}, remove() {} } },
};
globalThis.localStorage = { getItem: () => null, setItem() {} };
// WHAT: A stand-in server: one rare with a map, one the site has no map for.
const asked = [];
let down = false;
const NPCS = {
	1119: { name: 'Hammerspine', info: 'Level 12 Humanoid (Rare)', zone: 1, floor: 0, coords: [[40, 50], [42, 52], [60, 60]] },
	500: { name: 'No Map', info: 'Level 9 Beast (Rare)', zone: null },
};
globalThis.fetch = async url => {
	asked.push(url);
	if (down) return { ok: false, status: 502 };
	const ids = url.split('ids=')[1].split(',');
	return { ok: true, json: async () => Object.fromEntries(ids.map(i => [i, url.startsWith('/api/npc-map') ? NPCS[i] || null : { npc: null }])) };
};
globalThis.AttHunting = require('../../web/hunting.js');
require('../../web/hunt-view.js');
const V = globalThis.AttHuntView;
const model = {
	sections: [{ rows: [{ mapID: 27, label: 'Dun Morogh' }] }],
	kills: { npc: { 1119: { k: 4, d: { 1: 1 } } } },
	itemDB: { items: {
		1: { n: 'Spine <Hammer>', q: 3, e: 'HEAD', ap: 1, k: 0, hunt: [{ m: 27, t: 'r', r: 1119, rn: 'Hammerspine' }] },
		2: { n: 'Hidden Helm', q: 2, e: 'HEAD', ap: 2, k: 0, hunt: [{ m: 27, t: 'r', r: 500, rn: 'No Map' }] },
	} },
};
const settle = () => new Promise(r => setTimeout(r, 20));

(async () => {
	V.open(27, 'Dun Morogh', model);
	eq('while looking up: says so', body.innerHTML.includes('Loading the map…'), true);
	await settle();
	const map = body.innerHTML.slice(body.innerHTML.indexOf('<p class="hp-info">'), body.innerHTML.indexOf('</div></div></div>') + 12);
	eq('level, /way line at the middle spawn, Copy, zoomed map with a dot per spawn', map,
		'<p class="hp-info">Level 12 Humanoid (Rare)</p>' +
		'<div class="hp-way"><code>/way 42 52 Hammerspine</code><button data-hunt-copy="/way 42 52 Hammerspine" title="Copy, then paste it into WoW chat (needs TomTom; works while you\'re in the zone)">Copy</button></div>' +
		'<div class="hp-mapbox" data-hunt-zoom title="Click to show the whole zone / zoom back in">' +
		'<div class="hp-mapin" style="width:312.5%;height:312.5%;left:-106.25%;top:-121.875%" data-zoom-style="width:312.5%;height:312.5%;left:-106.25%;top:-121.875%">' +
		'<img src="/wmap/1.jpg" alt="Spawn map" loading="lazy" onerror="if(!this.dataset.f){this.dataset.f=1;this.src=\'/wmap/1.jpg\'}">' +
		'<span class="hp-dot" style="left:40%;top:50%" title="40, 50"></span><span class="hp-dot" style="left:42%;top:52%" title="42, 52"></span>' +
		'<span class="hp-dot" style="left:60%;top:60%" title="60, 60"></span></div></div>');
	eq('a rare without a map says so', body.innerHTML.includes('Wowhead has no spawn map for this mob.'), true);
	eq('kills and drop rate shown', [body.innerHTML.includes('>4 kills<'), body.innerHTML.includes('dropped 1× in 4 kills (25%)')], [true, true]);
	eq('names escaped', body.innerHTML.includes('Spine &lt;Hammer&gt;'), true);
	const n = asked.length;
	V.open(27, 'Dun Morogh', model);
	await settle();
	eq('opened again: nothing asked twice', asked.length, n);
	V.close();
	eq('closed: panel empty', [panel.hidden, panel.innerHTML], [true, '']);
	// WHAT: A failed lookup. WHY: The lists must still show, with the reason.
	down = true;
	model.itemDB.items = { 3: { n: 'Other', q: 2, e: 'HEAD', ap: 3, k: 0, hunt: [{ m: 27, t: 'r', r: 7, rn: 'Seven' }] } };
	V.open(27, 'Dun Morogh', model);
	await settle();
	eq('lookup failed: reason and list shown', [body.innerHTML.includes('lookup failed (502)'), body.innerHTML.includes('Other')], [true, true]);
	console.log(`${pass} passed, ${fail} failed`);
	process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
