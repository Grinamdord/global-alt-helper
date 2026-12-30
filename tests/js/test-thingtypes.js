// Tests: ATT's Thing type of a missing-list key (web/thing-types.js, PRD-003 issue #15): the mapping, the types present
// in a tab's lists, and a --real pass (every key code on the player's lists has a type).
// Usage: node tests/js/test-thingtypes.js (real-data pass: node tests/run-all.js --real)
const T = require('../../web/thing-types.js');
const realSaved = require('./real-data.js');
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};

eq('plain ones', ['q:1', 'a:1', 'v:1', 'm:1', 'pet:1', 'toy:1', 't:1', 'rep:1', 'r:1', 'f:1', 'decorID:1'].map(T.typeOf),
	['Quests', 'Achievements', 'Appearances', 'Mounts', 'Battle Pets', 'Toys', 'Titles', 'Reputations', 'Recipes', 'Flight Paths', 'Decor']);
eq('criteria count as Achievements', T.typeOf('c:117287'), 'Achievements');
eq('counted where ATT counts them', ['i:94227', 's:2458', 'garrisonbuildingID:10', 'artifactID:27', 'pvprankID:1', 'heirloomLevelID:1', 'firstcraftID:1'].map(T.typeOf),
	['Reputations', 'Character Unlocks', 'Recipes', 'Appearances', 'Titles', 'Heirlooms', 'Recipes']);
eq('old flight path spelling', T.typeOf('flightpathID:80'), 'Flight Paths');
eq('unknown -> Other', ['professionID:633', 'n:5', 'brandNewID:1', 'constructor:1', ''].map(T.typeOf), ['Other', 'Other', 'Other', 'Other', 'Other']);
eq('every mapped type has a place in the order', Object.values(T._t.TYPE_OF).filter(t => !T.ORDER.includes(t)), []);

const codes = s => { const c = new Set(); T._t.addCodes(s, c); return [...c]; };
eq('codes of a list', codes('1,q:2;0,i:2054;3,q:9'), ['q', 'i']);
eq('broken entries are skipped', codes('bad;1,x;:5;2,toy:7'), ['toy']);
eq('empty list', codes(undefined), []);

const recs = [{ missing: { z: { 1: '0,c:1;0,q:2' }, p: { 171: '0,r:3' }, o: '0,azeriteessenceID:4' } }, { missing: { i: { 5: '0,m:6' } } }, {}, null];
eq('types present, in ATT\'s order, outside list included (issue #17)', T.typesIn(recs), ['Mounts', 'Achievements', 'Quests', 'Recipes', 'Azerite Essences']);
eq('a completed type, only in the counts, is offered too', T.typesIn([{ missing: { z: { 1: '0,q:2' } }, types: { all: 'q=1/2,toy=3/3' } }]), ['Toys', 'Quests']);
// WHAT: Saved counts (MissingList.lua EncodeCounts' format) read back; no counts is null, not zeros.
{
	const types = { all: 'q=5/12,v=3/80,c=1/2', z: '1:q=5/10;2:v=1/4,?=0/1', i: '50:v=2/70' };
	const c = T.countsOf(types);
	eq('counts: overall and rows', [c.all, c.z.get('1'), c.z.get('2'), c.i.get('50'), c.p.size], [{ q: [5, 12], v: [3, 80], c: [1, 2] }, { q: [5, 10] }, { v: [1, 4], '?': [0, 1] }, { v: [2, 70] }, 0]);
	eq('counts: remembered per table', T.countsOf(types) === c, true);
	eq('counts: none saved', [T.countsOf(undefined), T.countsOf({})], [null, null]);
	eq('ticked sum: criteria go with Achievements, ? is Other', [T.sumTicked(c.all, ['Achievements']), T.sumTicked(c.z.get('2'), ['Other'])], [{ progress: 8, total: 92 }, { progress: 1, total: 4 }]);
}
eq('no lists', T.typesIn([{}]), []);
eq('remembered per table', T._t.codesOf(recs[0].missing) === T._t.codesOf(recs[0].missing), true);

// WHAT: Every key code on the real lists (outside list included) has a type of its own, except the ones known as Other.
// WHY:  The acceptance criterion: a new ATT kind shows up here by name instead of silently landing in "Other".
const real = realSaved();
if (real) {
	const all = new Set();
	for (const ch of Object.values(real.characters || {})) {
		const m = ch.missing || {};
		for (const list of [m.o, ...['z', 'i', 'p'].flatMap(k => Object.values(m[k] || {}))]) T._t.addCodes(list, all);
	}
	eq('real: every code has a type', [...all].filter(c => T.typeOf(c) === T.OTHER && c !== 'professionID'), []);
	// WHAT: Issue #16: the saved counts per kind ("q=5/12,v=3/80") of every record that has them: each row and the overall
	//       add up to ATT's own numbers, and every kind has a type.
	// WHY:  The counts are made in game, which the Lua tests only imitate; this checks a real logout.
	const off = [], untyped = new Set();
	let withTypes = 0;
	const sumOf = text => String(text || '').split(',').filter(Boolean).reduce((a, part) => {
		const m = part.match(/^(.+)=(-?\d+)\/(-?\d+)$/);
		if (!m) { off.push('unreadable: ' + part); return a; }
		if (T.typeOf(m[1]) === T.OTHER && m[1] !== 'professionID') untyped.add(m[1]);
		return [a[0] + Number(m[2]), a[1] + Number(m[3])];
	}, [0, 0]);
	for (const [key, ch] of Object.entries(real.characters || {})) {
		if (!ch.types) continue;
		withTypes++;
		const same = (label, text, rec) => {
			const [p, t] = sumOf(text);
			if (p !== rec.progress || t !== rec.total) off.push(`${key} ${label}: ${p}/${t}, ATT ${rec.progress}/${rec.total}`);
		};
		same('overall', ch.types.all, ch.global);
		for (const [kind, recs] of [['z', ch.zones], ['i', ch.instances], ['p', ch.professions]]) {
			const byId = new Map(String(ch.types[kind] || '').split(';').filter(Boolean).map(r => [r.slice(0, r.indexOf(':')), r.slice(r.indexOf(':') + 1)]));
			for (const [id, rec] of Object.entries(recs || {})) same(kind + id + ' ' + rec.name, byId.get(String(id)), rec);
		}
	}
	eq(`real: counts per kind add up to ATT's numbers (${withTypes} characters)`, off.slice(0, 10), []);
	eq('real: every counted kind has a type', [...untyped], []);
	console.log(`real: ${withTypes} characters with counts per kind`);
	const t0 = Date.now();
	const types = T.typesIn(Object.values(real.characters || {}));
	console.log(`real: ${all.size} codes, ${types.length} types on the lists (${Date.now() - t0} ms): ${types.join(', ')}`);
} else {
	console.log('(real-data pass skipped: no saved file)');
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
