// Tests: the missing-things panel's data side (web/missing-view.js): decoding the addon's lists, a zone with its
// sub-zones, names and colours, both flight path key spellings, grouping by heading, "no list yet", and leaving out
// what an estimate (web/estimate.js) counts as collected since the save (issue #5).
// Usage: node tests/js/test-missing.js
const V = require('../../web/missing-view.js')._t;
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

check('decode', JSON.stringify(V.decode('1,q:2;0,i:2054;bad')) === JSON.stringify([{ h: 1, k: 'q:2' }, { h: 0, k: 'i:2054' }]), V.decode('1,q:2;0,i:2054;bad'));
check('decode empty', V.decode(undefined).length === 0 && V.decode('').length === 0);

// WHAT: Zone 1 (Dun Morogh-like) with sub-zone 2, which has its own sub-zone 3; a continent 9 above them.
const heads = ['Quests', 'Zone Drop', 'Rare > Hammerspine'];
const raw = {
	zones: {
		9: { name: 'Continent', level: 'continent' },
		1: { name: 'Zone', level: 'zone', parentMapID: 9, progress: 1, total: 6 },
		2: { name: 'Sub', level: 'subzone', parentMapID: 1 },
		3: { name: 'SubSub', level: 'subzone', parentMapID: 2 },
	},
	instances: { 50: { name: 'Dungeon', progress: 0, total: 1 } },
	missing: { z: { 1: '1,q:2;2,i:2054', 2: '3,i:500', 3: '0,i:7' }, i: { 50: '0,i:600' }, p: { 171: '0,r:2329' } },
};
const kids = V.zoneChildren([{ raw }]);
check('zone children', [...kids.get('1')].join() === '2' && [...kids.get('2')].join() === '3', [...kids.entries()].map(([k, v]) => [k, [...v]]));
const z = V.listFor(raw, 'z', 1, heads, kids);
check('zone: own list, then sub-zones under their names', JSON.stringify(z) === JSON.stringify([
	{ heading: 'Quests', k: 'q:2' }, { heading: 'Zone Drop', k: 'i:2054' },
	{ heading: 'Sub › Rare > Hammerspine', k: 'i:500' }, { heading: 'Sub › SubSub', k: 'i:7' },
]), z);
check('sub-zone alone', JSON.stringify(V.listFor(raw, 'z', 2, heads, kids).map(x => x.heading)) === JSON.stringify(['Rare > Hammerspine', 'SubSub']));
check('instance', V.listFor(raw, 'i', 50, heads, kids).length === 1);
check('profession', V.listFor(raw, 'p', 171, heads, kids)[0].k === 'r:2329');
check('nothing missing = empty list', V.listFor(raw, 'i', 51, heads, kids).length === 0);
check('no lists saved yet = null', V.listFor({ zones: {} }, 'z', 1, heads, kids) === null);
check('a sub-zone loop does not hang', V.listFor({ zones: { 1: { name: 'A' } }, missing: { z: { 1: '0,i:1' } } }, 'z', 1, [], new Map([['1', new Set(['1'])]])).length === 1);

// WHAT: Names: shared list first, then item database, then material names, else "Type id"; colour from quality.
const names = { 'q:2': 'Open Quest' };
const items = { 2054: { n: 'Trogg Hand Axe', q: 1 }, 500: { n: 'Rare Drop', q: 3 } };
const t1 = V.thingInfo('q:2', names, items, {});
check('quest name and type', t1.name === 'Open Quest' && t1.type === 'Quest' && t1.badge === 'Q' && t1.color === null, t1);
const t2 = V.thingInfo('i:500', names, items, {});
check('item from the item database, blue', t2.name === 'Rare Drop' && t2.color === '#4a9eff', t2);
check('material name', V.thingInfo('i:2589', names, items, { 2589: 'Linen Cloth' }).name === 'Linen Cloth');
check('unknown name', V.thingInfo('a:55', {}, {}, {}).name === 'Achievement 55');
check('unknown type keeps its code', V.thingInfo('weird:3', {}, {}, {}).type === 'weird');

// WHAT: Flight paths: old saves spell the key "flightpathID:<id>", new ones "f:<id>"; both are the same thing.
// WHY:  Issue #1: saved files keep the old spelling until each character's next logout scan.
check('canonical key: old flight path spelling', V.canonicalKey('flightpathID:123') === 'f:123');
check('canonical key: other keys unchanged', V.canonicalKey('f:123') === 'f:123' && V.canonicalKey('q:2') === 'q:2' && V.canonicalKey('weird:3') === 'weird:3' && V.canonicalKey('nocolon') === 'nocolon');
check('key spellings', JSON.stringify(V.keySpellings('flightpathID:123')) === JSON.stringify(['f:123', 'flightpathID:123']) && JSON.stringify(V.keySpellings('q:2')) === JSON.stringify(['q:2']), V.keySpellings('f:123'));
const fOld = V.thingInfo('flightpathID:123', { 'flightpathID:123': 'Ironforge' }, {}, {});
check('old flight path key: label, badge and name', fOld.type === 'Flight path' && fOld.badge === 'F' && fOld.code === 'f' && fOld.id === '123' && fOld.name === 'Ironforge', fOld);
const fNew = V.thingInfo('f:123', { 'f:123': 'Ironforge' }, {}, {});
check('new flight path key: label and name', fNew.type === 'Flight path' && fNew.name === 'Ironforge', fNew);
check('new key finds a name saved under the old spelling', V.thingInfo('f:123', { 'flightpathID:123': 'Ironforge' }, {}, {}).name === 'Ironforge');
check('old key finds a name saved under the new spelling', V.thingInfo('flightpathID:123', { 'f:123': 'Ironforge' }, {}, {}).name === 'Ironforge');
check('unnamed flight path', V.thingInfo('flightpathID:9', {}, {}, {}).name === 'Flight path 9');

// WHAT: Grouping keeps ATT's order (first seen) and puts heading-less things under "General".
const g = V.groupByHeading([{ heading: 'B', k: 1 }, { heading: '', k: 2 }, { heading: 'B', k: 3 }, { heading: 'A', k: 4 }]);
check('grouped in first-seen order', g.map(x => x.heading + x.things.length).join() === 'B2,General1,A1', g);

// ------------------------------------------------------------------------------------------------
// Hiding things collected since the save (issue #5, PRD-001 story 9)
// ------------------------------------------------------------------------------------------------

// WHAT: A list with an appearance, an old-spelling flight path and a quest; an estimate that collected the first two.
const lst = [{ heading: 'A', k: 'v:1' }, { heading: 'A', k: 'flightpathID:9' }, { heading: 'B', k: 'q:3' }];
const estOk = { estimable: true, collectedKeys: ['v:1', 'f:9'], rows: { 'z:1': 2 } };
const hid = V.hideCollected(lst, estOk);
check('hide: collected keys left out, both flight path spellings match', JSON.stringify(hid) === JSON.stringify({ list: [{ heading: 'B', k: 'q:3' }], hidden: 2 }), hid);
check('hide: no estimate = unchanged', V.hideCollected(lst, undefined).list === lst && V.hideCollected(lst, undefined).hidden === 0);
check('hide: not estimable = unchanged', V.hideCollected(lst, { estimable: false, collectedKeys: ['v:1'] }).hidden === 0);
check('hide: nothing collected = unchanged', V.hideCollected(lst, { estimable: true, collectedKeys: [] }).list === lst);
check('hide: no lists saved stays null', V.hideCollected(null, estOk).list === null);
check('row gain', V.rowGain(estOk, 'z', '1') === 2 && V.rowGain(estOk, 'i', '1') === 0 && V.rowGain({ estimable: false, rows: { 'z:1': 2 } }, 'z', 1) === 0 && V.rowGain(null, 'z', 1) === 0);

// WHAT: End to end with estimate.js: zone 1 (saved 10 / 15) whose own list plus its sub-zones' lists hold exactly its
//       5 missing things; two of them (one on the zone's list, one on the sub-sub-zone's) were collected after the save.
// WHY:  Acceptance: for an estimated row the panel's item count equals total minus estimated progress.
const E = require('../../web/estimate.js');
const alt = {
	lastUpdated: 1000, filters: [1], attVersion: '5.5.8',
	zones: {
		9: { name: 'Continent', level: 'continent', progress: 50, total: 500 },
		1: { name: 'Zone', level: 'zone', parentMapID: 9, progress: 10, total: 15 },
		2: { name: 'Sub', level: 'subzone', parentMapID: 1, progress: 0, total: 3 },
		3: { name: 'SubSub', level: 'subzone', parentMapID: 2, progress: 0, total: 1 },
	},
	missing: { z: { 1: '0,v:11;1,q:5', 2: '0,pet:7;0,f:44', 3: '0,v:33' } },
};
const est = E.estimateCharacter(alt, { start: 500, entries: [{ ts: 2000, k: 'Transmog', id: 11 }, { ts: 2000, k: 'Transmog', id: 33 }, { ts: 2000, k: 'Mounts', id: 1 }] }, {});
const altKids = V.zoneChildren([{ raw: alt }]);
const zoneShown = V.hideCollected(V.listFor(alt, 'z', 1, [], altKids), est);
const zoneEstProgress = alt.zones[1].progress + V.rowGain(est, 'z', 1);
check('e2e: zone list = total - estimated progress', zoneShown.list.length === alt.zones[1].total - zoneEstProgress && zoneShown.hidden === 2,
	{ shown: zoneShown.list.map(x => x.k), hidden: zoneShown.hidden, estProgress: zoneEstProgress });
const subShown = V.hideCollected(V.listFor(alt, 'z', 2, [], altKids), est);
check('e2e: sub-zone list = total - estimated progress', subShown.list.length === alt.zones[2].total - (alt.zones[2].progress + V.rowGain(est, 'z', 2)) && subShown.hidden === 1,
	{ shown: subShown.list.map(x => x.k), hidden: subShown.hidden });
// WHAT: The same character saved after the collections (a fresh alt): nothing is hidden.
const fresh = Object.assign({}, alt, { lastUpdated: 3000 });
const freshEst = E.estimateCharacter(fresh, { start: 500, entries: [{ ts: 2000, k: 'Transmog', id: 11 }] }, {});
check('e2e: fresh alt keeps its full list', V.hideCollected(V.listFor(fresh, 'z', 1, [], altKids), freshEst).hidden === 0 && V.rowGain(freshEst, 'z', 1) === 0);

// WHAT: The Filter bar's Thing types on the panel (issue #15): criteria go with Achievements, the heading counts follow.
const typed = [{ heading: 'A', k: 'a:1' }, { heading: 'A', k: 'c:2' }, { heading: 'A', k: 'q:3' }, { heading: 'B', k: 'c:4' }, { heading: '', k: 'flightpathID:5' }];
const noAch = V.hideTypes(typed, ['Achievements']);
check('types: unticking Achievements hides criteria too', noAch.map(x => x.k).join() === 'q:3,flightpathID:5', noAch);
check('types: heading counts follow, emptied headings go', JSON.stringify(V.groupByHeading(noAch).map(g => [g.heading, g.things.length])) === '[["A",1],["General",1]]');
check('types: old flight path spelling', V.hideTypes(typed, ['Flight Paths']).length === 4);
check('types: none unticked / no list = unchanged', V.hideTypes(typed, []) === typed && V.hideTypes(null, ['Quests']) === null);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
