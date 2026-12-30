// WHAT: Tests for web/camping.js (the Camping page's logic, issue #26) on small made-up data, plus a pass over the
//       player's own save. Usage: node tests/js/test-camping.js (real-data pass: tests/run-all.js --real)
const C = require('../../web/camping.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const zone = (name, parentMapID, level) => ({ name, parentMapID, level: level || 'zone' });
const zones = C.zoneIndex([
	{ zones: { 1426: zone('Dun Morogh', 1415), 1455: zone('Ironforge', 1415), 427: zone('Coldridge Valley', 1426, 'subzone') } },
	{ zones: { 1429: zone('Elwynn Forest', 1415), 1440: zone('Ashenvale', 1414), 1: zone('Loop A', 2, 'subzone'), 2: zone('Loop B', 1, 'subzone') } },
]);

// --- Zones ---
eq('whole zone: city, sub-zone, zone, unknown, none', [1455, 427, 1426, 999, null].map(m => C.wholeZone(m, zones)), [1426, 1426, 1426, 999, null]);
eq('a parent loop ends', typeof C.wholeZone(1, zones), 'number');

// --- Rares ---
const r = (m, npc, rn) => ({ m, t: 'r', r: npc, rn });
const items = {
	1: { n: 'Text Only', q: 2, e: 'HEAD', ap: 1, k: 0, from: ['Dun Morogh > Rare > Hammerspine'] },
	2: { n: 'Numbered, collected', q: 2, e: 'FEET', ap: 2, k: 2, hunt: [r(427, 1119, 'Hammerspine')] },
	3: { n: 'Ring without a look', q: 2, e: 'FINGER', k: 0, hunt: [r(1426, 1119, 'Hammerspine'), { m: 1426, t: 'z' }] },
	4: { n: 'Number only', q: 2, e: 'HAND', ap: 4, k: 0, hunt: [r(1440, 12037, undefined)] },
	5: { n: 'Zone drop', q: 2, e: 'HAND', ap: 5, k: 0, hunt: [{ m: 1440, t: 'z' }] },
	6: { n: 'Dungeon rare', q: 2, e: 'HAND', ap: 6, k: 0, from: ['The Deadmines > Rare > Miner Johnson'] },
	7: { n: 'Helm', q: 3, e: 'HEAD', ap: 7, k: 2, hunt: [r(1429, 61, 'Thuros Lightfingers')] },
};
const rares = C.rareList(items, zones);
eq('one entry per rare; collected and look-less drops included; dungeon rares and zone drops left out',
	rares.map(x => [C.rareName(x), x.npc, x.maps, x.drops.map(d => d.id)]),
	[['Hammerspine', 1119, [1426], [1, 2, 3]], ['Thuros Lightfingers', 61, [1429], [7]], ['Unnamed rare (NPC 12037)', 12037, [1440], [4]]]);
eq('a name found later joins a number-only rare with the same rare known by name',
	C.rareList({ 4: items[4], 8: { n: 'X', from: ['Ashenvale > Rare > Ursol\'lok'] } }, zones, { 12037: 'Ursol\'lok' }).map(x => [x.name, x.npc, x.drops.length]), [['Ursol\'lok', 12037, 2]]);
eq('number-only first, numbered and named later: still one', C.rareList({ 1: { hunt: [r(1440, 5)] }, 2: { hunt: [r(1440, 5, 'Five')] } }, zones).map(x => [x.name, x.drops.length]), [['Five', 2]]);
eq('no item scan: no rares', [C.rareList(undefined, zones), C.rareList({}, zones)], [[], []]);
const names = q => C.search(rares, q, zones).map(C.rareName);
eq('search by name, by zone, several words, nothing typed, no match', [names('hammer'), names('ELWYNN'), names('thuros elwynn'), names(' ').length, names('zzz')],
	[['Hammerspine'], ['Thuros Lightfingers'], ['Thuros Lightfingers'], 3, []]);

// --- Flags and spots ---
const [ham, thuros] = rares;
const empty = C.clean(null);
let d = C.flag(empty, 'A');
eq('flag; the old data is untouched; flagging again keeps the spot', [d, empty, C.flag(C.assign(d, 'A', ham), 'A').chars.A.spot.name], [{ chars: { A: { spot: null } } }, { chars: {} }, 'Hammerspine']);
d = C.assign(C.assign(d, 'A', ham), 'A', thuros);
eq('a second spot replaces the first', d.chars.A, { spot: { npc: 61, name: 'Thuros Lightfingers', map: 1429 } });
eq('clear keeps the flag; unflag frees the spot', [C.clearSpot(d, 'A'), C.unflag(d, 'A')], [{ chars: { A: { spot: null } } }, { chars: {} }]);
eq('saved by name only, by number only, gone from the database', [{ name: 'hammerspine' }, { npc: 1119 }, { npc: 3, name: 'Gone' }].map(s => (C.findRare(rares, s) || {}).key), ['n:hammerspine', 'n:hammerspine', undefined]);
eq('a damaged file is made safe', C.clean({ chars: { A: 5, B: { spot: 'x' }, C: { spot: { npc: '61', name: 7 } }, D: null } }), { chars: { B: { spot: null }, C: { spot: { npc: 61, name: null, map: null } } } });

// --- Levels and warnings ---
eq('level lines', ['Level 11 - 12 Beast (Rare)', 'Level 50 Humanoid (Rare Elite)', 'Level 6 Beast (Elite)', 'The Great Mother', '', undefined].map(C.levelOf),
	[{ level: 12, elite: false }, { level: 50, elite: true }, { level: 6, elite: true }, null, null, null]);
const ch = (key, level, currentZone, stats) => ({ key, name: key, level, currentZone, stats: stats || {} });
const spot = s => C.assign(empty, 'x', s).chars.x.spot;
const warn = (level, info, data, chars) => C.warnings(data || empty, chars || [], ch('A', level), spot(ham), rares, info).length;
eq('normal rare: fine at 2 below, warned at 1 below; a range counts as its highest level', [warn(14, 'Level 12 Beast (Rare)'), warn(13, 'Level 12 Beast (Rare)'), warn(13, 'Level 11 - 12 Beast (Rare)')], [0, 1, 1]);
eq('elite: fine at 4 below, warned at 3 below', [warn(16, 'Level 12 Beast (Rare Elite)'), warn(15, 'Level 12 Beast (Rare Elite)')], [0, 1]);
eq('unknown level: no warning', [warn(1, ''), warn(1, 'The Great Mother')], [0, 0]);
const A = ch('A', 60), B = ch('B', 60);
const both = C.assign(C.assign(empty, 'B', ham), 'A', ham);
eq('taken: names who has it', C.warnings(both, [A, B], A, spot(ham), rares, ''), ['B already camps this rare.']);
eq('taken is still allowed: both keep it', [both.chars.A.spot.name, both.chars.B.spot.name], ['Hammerspine', 'Hammerspine']);
eq('own spot is not "taken"', C.warnings(C.assign(empty, 'A', ham), [A, B], A, spot(ham), rares, ''), []);
eq('a hidden (ignored or forgotten) character does not hold a spot', C.warnings(both, [A], A, spot(ham), rares, ''), []);
eq('taken across a name-only and a number-only record', C.warnings({ chars: { B: { spot: { npc: null, name: 'Hammerspine' } } } }, [A, B], A, { npc: 1119, name: null }, rares, '').length, 1);

// --- Parked ---
const st = (zoneNow, s, stats) => C.status(ch('A', 10, zoneNow, stats), s, rares, zones);
eq('parked: in the zone, in its sub-zone, in its city', [1426, 427, 1455].map(z => st(z, spot(ham))), ['parked', 'parked', 'parked']);
eq('on the way: elsewhere, or logout zone unknown', [st(1429, spot(ham)), st(null, spot(ham))], ['on the way', 'on the way']);
eq('no spot: no status', st(1426, null), null);
eq('older save without a map number: by zone name', st(undefined, spot(ham), { zone: 'Dun Morogh' }), 'parked');
eq('a rare gone from the database: the saved zone still counts', st(1455, { npc: 9, name: 'Gone', map: 1426 }), 'parked');
const inn = ch('A', 13, 1429, { zone: "Lion's Pride Inn", subzone: '' });
eq('an inn the game calls a zone: the map number decides', [C.logoutText(inn, zones), C.status(inn, spot(thuros), rares, zones)], ["Elwynn Forest (Lion's Pride Inn)", 'parked']);
eq('logout text: with a sub-zone, same name twice, nothing saved', [
	C.logoutText(ch('A', 1, 1455, { zone: 'Ironforge', subzone: 'The Great Forge' }), zones), C.logoutText(ch('A', 1, 1455, { zone: 'Ironforge', subzone: 'Ironforge' }), zones), C.logoutText(ch('A', 1, null), zones)],
	['Ironforge (The Great Forge)', 'Ironforge', 'unknown']);

// WHAT: Real data, when given (GAH_SAVED, see real-data.js): counted a second way, straight from the item database.
const real = require('./real-data.js')();
if (real && real.itemDB && real.itemDB.items) {
	const all = Object.values(real.characters || {}), z = C.zoneIndex(all), list = C.rareList(real.itemDB.items, z);
	const numbers = new Set(), drops = new Set();
	for (const [id, it] of Object.entries(real.itemDB.items)) for (const h of Array.isArray(it.hunt) ? it.hunt : []) if (h.t === 'r' && h.r) { numbers.add(h.r); drops.add(h.r + ':' + id); }
	eq('real: every numbered rare listed once', [...numbers].every(n => list.filter(x => x.npc === n).length === 1), true);
	eq('real: every drop of a numbered rare is there', list.filter(x => x.npc).reduce((n, x) => n + x.drops.length, 0) >= drops.size, true);
	eq('real: no name twice', new Set(list.map(x => x.key)).size, list.length);
	eq('real: every rare has a named zone', list.filter(x => x.maps.some(m => !z.byId[m])).length, 0);
	const unknown = all.filter(c => !z.byId[C.wholeZone(c.currentZone, z)]);
	// WHAT: Only printed. WHY: A character logged out inside a dungeon is on no zone's map, which is fine.
	if (unknown.length) console.log('real: logout zone not matched:', unknown.map(c => c.stats && c.stats.zone).join(', '));
	console.log(`real: ${list.length} rares, ${list.reduce((n, x) => n + x.drops.length, 0)} drops`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
