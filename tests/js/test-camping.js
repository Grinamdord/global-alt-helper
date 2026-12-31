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
eq('flag; the old data is untouched; flagging again keeps the spot', [{ chars: d.chars }, { chars: empty.chars }, C.flag(C.assign(d, 'A', ham), 'A').chars.A.spot.name], [{ chars: { A: { spot: null } } }, { chars: {} }, 'Hammerspine']);
d = C.assign(C.assign(d, 'A', ham), 'A', thuros);
eq('a second spot replaces the first', d.chars.A, { spot: { npc: 61, name: 'Thuros Lightfingers', map: 1429 } });
eq('clear keeps the flag; unflag frees the spot', [C.clearSpot(d, 'A').chars, C.unflag(d, 'A').chars], [{ A: { spot: null } }, {}]);
eq('saved by name only, by number only, gone from the database', [{ name: 'hammerspine' }, { npc: 1119 }, { npc: 3, name: 'Gone' }].map(s => (C.findRare(rares, s) || {}).key), ['n:hammerspine', 'n:hammerspine', undefined]);
eq('a damaged file is made safe', C.clean({ chars: { A: 5, B: { spot: 'x' }, C: { spot: { npc: '61', name: 7 } }, D: null } }).chars, { B: { spot: null }, C: { spot: { npc: 61, name: null, map: null } } });

// --- Levels and warnings ---
eq('level lines', ['Level 11 - 12 Beast (Rare)', 'Level 50 Humanoid (Rare Elite)', 'Level 6 Beast (Elite)', 'The Great Mother', '', undefined].map(C.levelOf),
	[{ level: 12, elite: false }, { level: 50, elite: true }, { level: 6, elite: true }, null, null, null]);
const ch = (key, level, currentZone, stats) => ({ key, name: key, level, currentZone, stats: stats || {} });
const spot = s => C.assign(empty, 'x', s).chars.x.spot;
const ctx = (data, chars) => ({ data, chars, rares, zones });
const warn = (level, info, data) => C.warnings(ctx(data || empty, []), ch('A', level, 1426), spot(ham), info).length;
eq('normal rare: fine at 2 below, warned at 1 below; a range counts as its highest level', [warn(14, 'Level 12 Beast (Rare)'), warn(13, 'Level 12 Beast (Rare)'), warn(13, 'Level 11 - 12 Beast (Rare)')], [0, 1, 1]);
eq('elite: fine at 4 below, warned at 3 below', [warn(16, 'Level 12 Beast (Rare Elite)'), warn(15, 'Level 12 Beast (Rare Elite)')], [0, 1]);
eq('unknown level: no warning', [warn(1, ''), warn(1, 'The Great Mother')], [0, 0]);
const A = ch('A', 60, 1426), B = ch('B', 60, 1426);
const both = C.assign(C.assign(empty, 'B', ham), 'A', ham);
eq('taken: names who has it', C.warnings(ctx(both, [A, B]), A, spot(ham), ''), ['B already camps this rare.']);
eq('taken is still allowed: both keep it', [both.chars.A.spot.name, both.chars.B.spot.name], ['Hammerspine', 'Hammerspine']);
eq('own spot is not "taken"', C.warnings(ctx(C.assign(empty, 'A', ham), [A, B]), A, spot(ham), ''), []);
eq('a hidden (ignored or forgotten) character does not hold a spot', C.warnings(ctx(both, [A]), A, spot(ham), ''), []);
eq('taken across a name-only and a number-only record', C.warnings(ctx(C.clean({ chars: { B: { spot: { name: 'Hammerspine' } } } }), [A, B]), A, { npc: 1119, name: null }, '').length, 1);

// --- Parked ---
const st = (zoneNow, s, stats) => C.status(ctx(empty, []), ch('A', 10, zoneNow, stats), s);
eq('parked: in the zone, in its sub-zone, in its city', [1426, 427, 1455].map(z => st(z, spot(ham))), ['parked', 'parked', 'parked']);
eq('on the way: elsewhere, or logout zone unknown', [st(1429, spot(ham)), st(null, spot(ham))], ['on the way', 'on the way']);
eq('no spot: no status', st(1426, null), null);
eq('older save without a map number: by zone name', st(undefined, spot(ham), { zone: 'Dun Morogh' }), 'parked');
eq('a rare gone from the database: the saved zone still counts', st(1455, { npc: 9, name: 'Gone', map: 1426 }), 'parked');
const inn = ch('A', 13, 1429, { zone: "Lion's Pride Inn", subzone: '' });
eq('an inn the game calls a zone: the map number decides', [C.logoutText(inn, zones), C.status(ctx(empty, []), inn, spot(thuros))], ["Elwynn Forest (Lion's Pride Inn)", 'parked']);
eq('logout text: with a sub-zone, same name twice, nothing saved', [
	C.logoutText(ch('A', 1, 1455, { zone: 'Ironforge', subzone: 'The Great Forge' }), zones), C.logoutText(ch('A', 1, 1455, { zone: 'Ironforge', subzone: 'Ironforge' }), zones), C.logoutText(ch('A', 1, null), zones)],
	['Ironforge (The Great Forge)', 'Ironforge', 'unknown']);

// --- Suggestions (issue #27) ---
// WHAT: A small world: two home zones per faction side, a shared one, and characters with flight path lists.
const w = C.zoneIndex([{ zones: Object.fromEntries([[1429, 'Elwynn Forest', 1415], [1426, 'Dun Morogh', 1415], [1455, 'Ironforge', 1415], [1437, 'Wetlands', 1415], [1440, 'Ashenvale', 1414], [1413, 'The Barrens', 1414], [1450, 'Moonglade', 1414], [2521, 'Zephras Isle', 2521]]
	.map(([id, name, continentID]) => [id, { name, level: 'zone', parentMapID: continentID, continentID }])) }]);
const lv = {}, wItems = {};
const rare = (npc, name, m, info) => { lv[npc] = info; wItems[npc] = { n: 'Drop ' + npc, k: 2, hunt: [r(m, npc, name)] }; };
rare(1, 'Ten', 1429, 'Level 10 Beast (Rare)'); rare(2, 'Eleven', 1429, 'Level 10 - 11 Beast (Rare)'); rare(3, 'Elite Eight', 1426, 'Level 8 Beast (Rare Elite)');
rare(4, 'Elite Nine', 1426, 'Level 9 Beast (Rare Elite)'); rare(5, 'Mystery', 1429, ''); rare(6, 'Far', 1440, 'Level 5 Beast (Rare)'); rare(7, 'Horde Side', 1413, 'Level 5 Beast (Rare)');
rare(8, 'Isle', 2521, 'Level 6 Beast (Rare)');
const wRares = C.rareList(wItems, w);
// WHAT: paths = { zone: [path numbers] } still missing. Stored as the addon does: "heading,key;heading,key".
const who = (key, level, zoneNow, paths, more) => Object.assign({ key, name: key, level, faction: 'Alliance', currentZone: zoneNow, stats: {},
	raw: { attVersion: '5.5.12', missing: paths && { z: Object.fromEntries(Object.entries(paths).map(([z2, l]) => [z2, l.map(p => `3,f:${p};1,q:99`).join(';')])) } } }, more);
const infoOf = npc => lv[npc] || '';
const w2 = (chars, data) => ({ data: data || empty, chars, rares: wRares, zones: w });
const visited = (c, chars) => [...C.visitedZones(c, chars, w)].sort();
const everyPath = { 1437: [7], 1440: [28], 1455: [6], 1450: [63] };
const newbie = who('New', 1, 2521, everyPath);
const me = who('Me', 12, 1429, { 1437: [7], 1440: [28] });
eq('visited: logout zone, and a known path (Ironforge counts as Dun Morogh); Nighthaven is for druids only', visited(me, [me, newbie]), [1426, 1429]);
eq('visited: a path missing for both is not known', visited(newbie, [me, newbie]), [2521]);
eq('visited: no lists at all, or no path on them, says nothing', [visited(who('Old', 1, 1429), [newbie]), visited(who('Filtered', 12, 1429, { 1437: [] }), [newbie])], [[1429], [1429]]);
eq('visited: another faction\'s list does not count', visited(me, [me, who('H', 1, 1413, everyPath, { faction: 'Horde' })]), [1429]);
const oldAtt = who('Me', 12, 1429, { 1437: [7] }); oldAtt.raw.attVersion = '5.5.9';
eq('visited: a list from a newer ATT does not count, one from an older ATT does', [visited(oldAtt, [newbie]), visited(me, [Object.assign({}, newbie, { raw: Object.assign({}, newbie.raw, { attVersion: '5.5.9' }) })])], [[1429], [1426, 1429]]);
// WHAT: The addon's saved list (issue #31): used instead of the guess, with the logout zone added; starting valleys and
//       cities count as their whole zone. An empty list is no list.
const saw = (list, now) => who('Me', 12, now || 1429, { 1437: [7], 1440: [28] }, { raw: Object.assign({}, me.raw, { visited: list }) });
eq('saved list: replaces the flight-path guess, logout zone included', visited(saw([1437, 1440]), [newbie]), [1429, 1437, 1440]);
eq('saved list: a city counts as its whole zone', visited(saw([1455]), [newbie]), [1426, 1429]);
eq('saved list: an empty one falls back to the guess', visited(saw([]), [newbie]), [1426, 1429]);
eq('saved list: unlocks its zones by hand too', [me, saw([1440])].map(c => C.warnings(w2([c, newbie]), c, { npc: 6 }, '').length), [1, 0]);
const sug = (c, chars, data) => C.suggest(w2(chars || [c, newbie], data), c, infoOf);
const line = s => s.picks.map(p => `${p.rare.name} ${p.level}${p.elite ? 'E' : ''} ${p.distance}`);
eq('level 12: 2 below for rares (range: highest level), 4 for elites; only visited zones; unknown level left out', line(sug(me)), ['Ten 10 already in this zone', 'Elite Eight 8E same continent']);
eq('saved list: more suggestions, and no longer called a guess', [sug(saw([1426, 1440])).picks.map(p => p.rare.name), sug(saw([1440])).guessed, sug(me).guessed, sug(saw([])).guessed], [['Ten', 'Elite Eight', 'Far'], false, true, true]);
eq('saved list: enemy home stays out', sug(saw([1413])).picks.map(p => p.rare.name), ['Ten']);
const at = l => sug(Object.assign({}, me, { level: l })).picks.map(p => p.rare.name);
eq('one level more adds exactly the next ones, highest first', at(13), ['Eleven', 'Ten', 'Elite Nine', 'Elite Eight']);
eq('one level less', at(11), []);
eq('few: says why', sug(me).reasons, ['Only Dun Morogh and Elwynn Forest are known to be visited; other zones aren\'t suggested.', '2 more rares there are too high; the next one needs level 13.', '1 rare there has no known level yet.']);
eq('too low: says the level needed', sug(Object.assign({}, me, { level: 1 })).reasons[1], 'Level 1 is too low for the rares there: the easiest needs level 12.');
const other = who('Other', 60, 1429, everyPath);
const takenBy = key => C.assign(empty, key, wRares.find(x => x.name === 'Ten'));
eq('taken: not suggested to another, and counted', [at(12), sug(me, [me, newbie, other], takenBy('Other')).picks.map(p => p.rare.name), sug(me, [me, newbie, other], takenBy('Other')).reasons.pop()], [['Ten', 'Elite Eight'], ['Elite Eight'], '1 rare there is already camped.']);
eq('its own spot is not suggested again, nor called taken', [sug(me, [me, newbie], takenBy('Me')).picks.map(p => p.rare.name), sug(me, [me, newbie], takenBy('Me')).reasons.some(x => /camped/.test(x))], [['Elite Eight'], false]);
const lost = who('Lost', 60, 1413, everyPath);
eq('enemy home zone: never, even when logged out there', [line(sug(lost)), sug(lost).reasons], [[], ['No other visited zone is known, so there is nowhere to suggest.', 'The Barrens is left out: Horde territory.']]);
eq('the same zone is fine for the Horde', line(sug(who('H', 60, 1413, everyPath, { faction: 'Horde' }))), ['Horde Side 5 already in this zone']);
eq('Zephras Isle is open to both factions', ['Alliance', 'Horde'].map(f => line(sug(who('S', 60, 2521, everyPath, { faction: f })))), [['Isle 6 already in this zone'], ['Isle 6 already in this zone']]);
const far = who('Far', 60, 2521, { 1437: [7] });
eq('distance is only a label: highest level first all the same', line(sug(far)),
	['Elite Nine 9E other continent', 'Elite Eight 8E other continent', 'Isle 6 already in this zone', 'Far 5 other continent']);
const many = {}; for (let i = 1; i <= 7; i++) many[i] = { hunt: [r(1429, i, 'R' + i)] };
const full = C.suggest({ data: empty, chars: [me], rares: C.rareList(many, w), zones: w }, me, n => `Level ${n} Beast (Rare)`);
eq('five at most, then no reasons', [full.picks.map(p => p.level), full.reasons], [[7, 6, 5, 4, 3], []]);
eq('level not saved: nothing suggested, said', [sug(who('N', undefined, 1429, everyPath)).picks, sug(who('N', undefined, 1429, everyPath)).reasons[1]], [[], 'N\'s level isn\'t saved yet; log in once.']);
// WHAT: The level limits as settings.
let loose = C.setMargin(C.setMargin(empty, 'normal', 1), 'elite', 0);
eq('limits are settings, also for the warning', [sug(me, null, loose).picks.map(p => p.rare.name), C.warnings(w2([me, newbie], loose), me, { npc: 2 }, lv[2]), C.warnings(w2([me, newbie]), me, { npc: 2 }, lv[2]).length], [['Eleven', 'Ten', 'Elite Nine', 'Elite Eight'], [], 1]);
eq('limits survive choices and a reload; nonsense is refused', [C.clean(JSON.parse(JSON.stringify(C.unflag(C.flag(loose, 'A'), 'A')))).margins, C.setMargin(empty, 'normal', NaN).margins, C.setMargin(empty, 'normal', -1).margins, C.clean({ margins: { normal: 'x', elite: 99 } }).margins],
	[{ normal: 1, elite: 0 }, { normal: 2, elite: 4 }, { normal: 2, elite: 4 }, { normal: 2, elite: 4 }]);
// WHAT: Warnings on a rare picked by hand.
const byHand = (c, npc) => C.warnings(w2([c, newbie]), c, { npc }, '');
eq('by hand: enemy home zone, unvisited zone, visited zone', [byHand(me, 7), byHand(me, 6), byHand(me, 3)], [['The Barrens is Horde territory.'], ['Me isn\'t known to have visited Ashenvale.'], []]);

// --- Drop chances and the background lookup (issue #28) ---
const chance = (source, stats) => C.dropChance({ npc: 61 }, 7, source, stats);
eq('Wowhead\'s chance only when the rare is the item\'s main mob', [chance({ npc: 61, chance: 4.5 }), chance({ npc: 62, chance: 4.5 }), chance({ npc: null, chance: 4.5 }), chance(null)], [{ pct: 4.5, own: false }, null, null, null]);
eq('otherwise the own rate, from exactly 20 kills on; none dropped is 0', [19, 20].map(k => chance({ npc: 62, chance: 9 }, { k, d: { 7: 1 } })).concat(chance(null, { k: 40, d: {} })), [null, { pct: 5, own: true }, { pct: 0, own: true }]);
eq('main mob but Wowhead has no chance yet: own rate', chance({ npc: 61, chance: null }, { k: 20, d: { 7: 2 } }), { pct: 10, own: true });
eq('Wowhead\'s chance goes before own kills', chance({ npc: 61, chance: 4.5 }, { k: 50, d: { 7: 9 } }), { pct: 4.5, own: false });

// WHAT: Rares by what their drops need (rl), in a visited zone (1429) or not (1440), and enemy ground (1413).
const queue = {};
const q = (npc, name, m, rl) => { queue[npc] = { rl, hunt: [r(m, npc, name)] }; };
q(1, 'High', 1429, 50); q(2, 'Near', 1429, 9); q(3, 'Low', 1429, 2); q(4, 'Elsewhere', 1440, 9); q(5, 'Enemy', 1413, 9); q(6, 'Spot', 1440, 40); q(7, 'Borderline', 1429, 10);
const order = (data, info, chars) => C.lookupOrder({ data, chars: chars || [me], rares: C.rareList(queue, w), zones: w }, info || (() => '')).map(x => x.name);
const camp = C.flag(empty, 'Me');
eq('order: reachable ones before the same level elsewhere or on enemy ground', [order(camp).slice(0, 3).sort(), order(camp).slice(3, 5).sort(), order(camp).slice(5)], [['Borderline', 'Low', 'Near'], ['Elsewhere', 'Enemy'], ['Spot', 'High']]);
eq('order: nearest to the character\'s level first', order(camp).slice(0, 3), ['Near', 'Borderline', 'Low']);
eq('order: a camped rare first', order(C.assign(empty, 'Me', { npc: 6, name: 'Spot', maps: [1440] }))[0], 'Spot');
eq('order: a known level replaces the guess: now after the easy ones', order(camp, n => (n === 7 ? 'Level 30 Beast (Rare)' : '')).indexOf('Borderline'), 4);
eq('order: every rare is in it, also for a character without a level', order(camp, null, [who('Me', undefined, 1429)]).length, 7);

// --- Value (issue #29) ---
// WHAT: One rare with four drops: sells well, exactly at both limits, just under one, unknown chance.
const vRare = { npc: 61, name: 'Thuros', maps: [1429], drops: [1, 2, 3, 4].map(id => ({ id })) };
const vSource = { 1: { npc: 61, chance: 10, vendor: 100 }, 2: { npc: 61, chance: 50, vendor: 200 }, 3: { npc: 61, chance: 20, vendor: 300 }, 4: { npc: 9, chance: 90, vendor: 400 } };
// WHAT: A price as serve.py answers it.
const online = (price, sales) => ({ price, sales, from: 'average', day: '2026-12-30' });
const rowsA = { 1: online(200000, 5), 2: online(10000, 3), 3: online(500000, 2.99), 4: online(900000, 50) };
const shops = { Alliance: { day: '2026-12-30', items: rowsA }, Horde: { day: '2026-12-30', items: { 1: online(9999, 50) } } };
const vCtx = (data, prices) => ({ data: data || empty, prices: prices === undefined ? shops : prices, kills: null });
const worth = (c, data, prices, sources) => C.spotValue(vCtx(data, prices), c, vRare, id => (sources || vSource)[id] || null);
const ally = { faction: 'Alliance' }, orc = { faction: 'Horde' };
const got = worth(ally);
// WHAT: 10% x 20g + 50% x 1g + 20% x 3s (vendor) = 20000 + 5000 + 60.
eq('sum of chance x value; exactly at a limit passes, just under counts at vendor; unknown chance left out', [got.copper, got.unknown, got.drops.map(x => x.value.from), got.drops.map(x => x.share)], [25060, 1, ['auction', 'auction', 'vendor', 'auction'], [20000, 5000, 60, null]]);
eq('a drop under the limits still shows its price and sales', got.drops[2].value, { copper: 300, from: 'vendor', listed: online(500000, 2.99) });
// WHAT: 10% x 1s (99s 99c misses 1g) + 50% x 2s + 20% x 3s.
eq('Horde characters use Horde prices', worth(orc).copper, 10 + 100 + 60);
eq('limits are settings', [worth(ally, C.setLimit(empty, 'sales', 2)).copper, worth(ally, C.setLimit(empty, 'gold', 2)).copper, worth(orc, C.setLimit(empty, 'gold', 0.5)).drops[0].value.from], [125000, 20160, 'auction']);
eq('no vendor price known counts as 0', [worth(orc, null, { Horde: { day: 'x', items: {} } }, { 1: { npc: 61, chance: 10, vendor: null }, 2: { npc: 61, chance: 10 } }).copper], [0]);
eq('no chance known at all: no value', [worth(ally, null, shops, {}).copper, worth(ally, null, shops, {}).unknown], [null, 4]);
eq('own kills from 20 on', C.spotValue(Object.assign(vCtx(), { kills: { npc: { 61: { k: 20, d: { 4: 1 } } } } }), ally, vRare, id => vSource[id]).copper, 25060 + 0.05 * 900000);
// WHAT: Item 2 has a chance saved before vendor prices were read. WHY: "Not asked yet" must not look like "worth nothing".
eq('a vendor price not looked up yet is reported', (v => [v.copper, v.pending, v.drops[0].value.pending, v.drops[1].value.pending])(worth(orc, null, { Horde: { day: 'x', items: {} } }, { 1: { npc: 61, chance: 10, vendor: null }, 2: { npc: 61, chance: 10 } })), [0, 1, undefined, true]);
// WHAT: An Auctionator price (issue #30): shown, but without a sales figure it only counts when no sales are asked for.
const scan = { Alliance: { day: 'x', items: { 1: { price: 200000, sales: null, from: 'scan', day: '2026-12-26' } } } };
eq('a scan price is there but doesn\'t pass the sales limit', (v => [v.copper, v.from, v.listed.from])(worth(ally, null, scan).drops[0].value), [100, 'vendor', 'scan']);
eq('no sales limit: it counts, if the gold limit allows', [worth(ally, C.setLimit(empty, 'sales', 0), scan), worth(ally, C.setLimit(C.setLimit(empty, 'sales', 0), 'gold', 21), scan)].map(v => v.drops[0].value.from), ['auction', 'vendor']);
eq('no sales figure: not at auction price', worth(ally, null, { Alliance: { day: 'x', items: { 1: online(200000, null) } } }).drops[0].value.from, 'vendor');
eq('prices for a character: its faction only, and only once a day is saved', [[ally, shops], [ally, { Horde: shops.Horde }], [ally, null], [{ faction: 'Neutral' }, shops], [ally, { Alliance: { day: null, items: {} } }]].map(([c, p]) => C.hasPrices(vCtx(null, p), c)), [true, false, false, false, false]);
eq('money', [0, 7, 4321, 9999.6, 10000, 184321, 109029, 1234567, 100, 0.4].map(C.moneyText), ['0c', '7c', '43s 21c', '1g', '1g', '18g 43s', '10g 90s', '123g 46s', '1s', '0c']);
// WHAT: Suggestions ordered by value, in the small world of issue #27: Elite Eight sells best, Ten's chance is unknown.
const wSource = { 1: null, 2: { npc: 2, chance: 10, vendor: 50 }, 3: { npc: 3, chance: 10, vendor: 1 }, 4: { npc: 4, chance: 10, vendor: 50 } };
const priced = p => C.suggest(Object.assign(w2([Object.assign({}, me, { level: 13 }), newbie]), { prices: p }), Object.assign({}, me, { level: 13 }), infoOf, id => wSource[id]).picks.map(x => [x.rare.name, x.value && x.value.copper]);
eq('most gold first; equal values by level; unknown value last', priced({ Alliance: { day: 'x', items: { 3: online(100000, 9) } } }), [['Elite Eight', 10000], ['Eleven', 5], ['Elite Nine', 5], ['Ten', null]]);
eq('no prices for the faction: by level as before', priced({ Horde: shops.Horde }), [['Eleven', null], ['Ten', null], ['Elite Nine', null], ['Elite Eight', null]]);
eq('settings survive a reload; nonsense is refused', [C.clean(JSON.parse(JSON.stringify(C.setMarket(C.setLimit(empty, 'gold', 0.5), 'eu', 'rp')))), C.clean({ market: { region: 'xx', type: 'rp' }, limits: { sales: -1, gold: 'a' } }), C.setMarket(empty, 'constructor', 'rp').market, C.setLimit(empty, 'sales', NaN).limits].map(x => (x && x.margins ? [x.market, x.limits] : x)),
	[[{ region: 'eu', type: 'rp' }, { sales: 3, gold: 0.5 }], [null, { sales: 3, gold: 1 }], null, { sales: 3, gold: 1 }]);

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
