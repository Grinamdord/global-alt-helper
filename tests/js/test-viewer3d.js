// WHAT: Unit tests for viewer3d.js's pure helpers. Usage: node test-viewer3d.js
const V = require('../../web/viewer3d.js')._t;
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const coll = p => p.k === 1 || p.k === 2;

// genderOf / bodyOf / bodyChar
eq('male', V.genderOf(2), 0);
eq('female', V.genderOf(3), 1);
eq('unknown sex -> male', V.genderOf(undefined), 0);
const chars = [{ key: 'a', raw: {} }, { key: 'b', raw: { raceID: 3, sex: 3 } }, { key: 'c', raw: { raceID: 5, sex: 2 } }];
eq('picked char', V.bodyChar(chars, 'c').key, 'c');
eq('all chars -> first with a race', V.bodyChar(chars, '').key, 'b');
eq('unknown key -> first with a race', V.bodyChar(chars, 'zz').key, 'b');
eq('no chars', V.bodyChar([], ''), null);
eq('body from char', V.bodyOf(chars[1], null), { race: 3, gender: 1, known: true });
eq('body override wins', V.bodyOf(chars[1], { race: 2, gender: 0 }), { race: 2, gender: 0, known: true });
eq('body unknown -> human male', V.bodyOf(chars[0], null), { race: 1, gender: 0, known: false });
eq('non-classic race -> human', V.bodyOf({ raw: { raceID: 10, sex: 2 } }, null).race, 1);

// Skyborne (95 Alliance / 96 Horde) -> one picker entry, Blood Elf body
eq('skyborne alliance', V.bodyOf({ raw: { raceID: 95, sex: 3 } }, null).race, 95);
eq('skyborne horde -> same entry', V.bodyOf({ raw: { raceID: 96, sex: 2 } }, null).race, 95);
eq('skyborne female body', V.modelId(95, 1), 219);
eq('skyborne male body', V.modelId(95, 0), 218);
eq('human male model', V.modelId(1, 0), 1);
eq('troll female model', V.modelId(8, 1), 16);

// addSkyborneHelm: Wowhead lists no Skyborne helm models, so the Blood Elf (10) ones stand in
const helm = (...ms) => ({ ModelFiles: { 16456: ms.map(([Race, Gender, FileDataId]) => ({ FileDataId, Gender, Class: 0, Race, ExtraData: -1 })) } });
const helmRaces = m => m.ModelFiles[16456].map(x => [x.Race, x.Gender, x.FileDataId]);
eq('helm: blood elf models stand in for skyborne', helmRaces(V.addSkyborneHelm(helm([10, 1, 138419], [10, 0, 138420], [1, 0, 138429]))),
	[[10, 1, 138419], [10, 0, 138420], [1, 0, 138429], [95, 1, 138419], [95, 0, 138420]]);
eq('helm: own skyborne model kept', helmRaces(V.addSkyborneHelm(helm([10, 0, 5], [95, 0, 7]))), [[10, 0, 5], [95, 0, 7]]);
eq('helm: no blood elf model -> unchanged', helmRaces(V.addSkyborneHelm(helm([1, 0, 5]))), [[1, 0, 5]]);
eq('helm: no model files', V.addSkyborneHelm({ ModelFiles: null }), { ModelFiles: null });

// wornAt: positional list (index 0 = slot 1) or keyed table
eq('worn array', V.wornAt([null, null, null, 2576, 6786], 5), 6786);
eq('worn array empty slot', V.wornAt([null, null, null, 2576], 1), null);
eq('worn keyed', V.wornAt({ 16: 1158 }, 16), 1158);
eq('worn none', V.wornAt(null, 1), null);

// viewerSlot
eq('robe keeps 20', V.viewerSlot('chest', 20), 20);
eq('main hand -> 21', V.viewerSlot('main', 17), 21);
eq('off hand -> 22', V.viewerSlot('off', 23), 22);

// setParts / compose
const set = { pieces: [
	{ id: 1, e: 'CHEST', n: 'Vest', ap: 10, k: 0 },
	{ id: 2, e: 'ROBE', n: 'Robe', ap: 11, k: 2 },
	{ id: 3, e: 'HAND', n: 'Gloves', ap: 12, k: 0 },
	{ id: 4, e: 'FINGER', n: 'Ring', ap: null, k: 0 },
	{ id: 5, e: 'HOLDABLE', n: 'Stein', ap: 13, k: 0 },
] };
eq('parts: chest+robe share a part, ring dropped', Object.keys(V.setParts(set)), ['chest', 'hands', 'off']);
eq('default choice prefers collected', V.defaultChoice(V.setParts(set).chest, coll), 2);
const worn = [100, null, 300, null, 500, 600, null, null, null, 1000, null, null, null, null, 1500, 1600, 1700, 1800];
const withGear = V.compose(set, {}, worn, true, coll);
const byPart = Object.fromEntries(withGear.map(d => [d.part, d.id + ':' + d.from]));
eq('gear fills other parts, set overrides', byPart, { head: '100:gear', shoulder: '300:gear', chest: '2:set', waist: '600:gear',
	hands: '3:set', back: '1500:gear', main: '1600:gear', off: '5:set' });
eq('ranged (slot 18) never drawn', withGear.some(d => d.id === 1800), false);
eq('set only', V.compose(set, {}, worn, false, coll).map(d => d.id), [2, 3, 5]);
eq('choice honoured', V.compose(set, { chest: 1 }, null, false, coll).map(d => d.id), [1, 3, 5]);
eq('stale choice ignored', V.compose(set, { chest: 999 }, null, false, coll).map(d => d.id), [2, 3, 5]);
const twoH = { pieces: [{ id: 7, e: '2HWEAPON', n: 'Staff', ap: 1, k: 0 }] };
eq('set two-hander clears worn off hand', V.compose(twoH, {}, worn, true, coll).some(d => d.part === 'off'), false);

// hidden parts (hide helm / hide cloak) apply to set pieces and worn gear alike
const capeSet = { pieces: [{ id: 8, e: 'HEAD', n: 'Hat', ap: 2, k: 0 }, { id: 9, e: 'CLOAK', n: 'Cape', ap: 3, k: 0 }, { id: 10, e: 'LEGS', n: 'Pants', ap: 4, k: 0 }] };
eq('hide helm + cloak (set)', V.compose(capeSet, {}, null, false, coll, { head: true, back: true }).map(d => d.id), [10]);
eq('hide cloak only (worn)', V.compose(capeSet, {}, worn, true, coll, { back: true }).some(d => d.part === 'back'), false);
eq('hide off = shown', V.compose(capeSet, {}, null, false, coll, { head: false, back: false }).length, 3);

// try-on and two-hander priority (try > set > worn)
const db = { 50: { e: '2HWEAPON', c: 2, sc: 8, n: 'Greatsword' }, 51: { e: 'SHIELD', c: 4, sc: 6, n: 'Shield' }, 52: { e: 'RANGED', c: 2, sc: 2, n: 'Bow' },
	53: { e: 'WEAPON', c: 2, sc: 7, n: 'Sword' } };
const info = id => db[id] ? Object.assign({ id }, db[id]) : null;
const plain = { pieces: [{ id: 10, e: 'LEGS', n: 'Pants', ap: 4, k: 0 }] };
const parts = drawn => Object.fromEntries(drawn.map(d => [d.part, d.id + ':' + d.from]));
eq('try-on beats worn', parts(V.compose(plain, {}, worn, true, coll, {}, { main: 53 }, info)).main, '53:try');
eq('try-on 2H clears worn off hand', parts(V.compose(plain, {}, worn, true, coll, {}, { main: 50 }, info)).off, undefined);
eq('try-on shield beats worn... kept', parts(V.compose(plain, {}, worn, true, coll, {}, { off: 51 }, info)).off, '51:try');
const setStaff = { pieces: [{ id: 7, e: '2HWEAPON', n: 'Staff', ap: 1, k: 0 }] };
eq('try-on shield beats set 2H (main dropped)', parts(V.compose(setStaff, {}, null, false, coll, {}, { off: 51 }, info)), { off: '51:try' });
// WHAT: Both tried on (equal rank): the main hand stays. The panel's pick handler removes the clashing one first, so
//       this tie only happens if both were set directly.
eq('2H + off both tried on: main kept', parts(V.compose(plain, {}, null, false, coll, {}, { main: 52, off: 51 }, info)), { legs: '10:set', main: '52:try' });
eq('ranged set piece drawn in main hand', V.setParts({ pieces: [{ id: 52, e: 'RANGED', n: 'Bow', ap: 9, k: 0 }] }).main.length, 1);

// viewerItems
const r = V.viewerItems([{ part: 'chest', id: 2, from: 'set' }, { part: 'off', id: 5, from: 'set' }, { part: 'waist', id: 600, from: 'gear' }],
	{ 2: { display: 8857, slot: 20 }, 5: { display: 18495, slot: 23 }, 600: { display: null, slot: null } });
eq('viewer items', r.items, [[20, 8857], [22, 18495]]);
eq('missing', r.missing.map(d => d.id), [600]);
eq('never looked up = missing', V.viewerItems([{ part: 'head', id: 9, from: 'set' }], {}).missing.length, 1);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

