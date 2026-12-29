// Tests: the Filter bar's logic (web/filter.js, PRD-003 issue #14): no filter leaves the model untouched, one
// expansion, Outside any expansion and Professions on and off, sub-zones not counted twice (and following their zone),
// continent headers, estimated characters, History's rebuilt rows and trend, the bar's filter changes, and a --real
// pass on the player's saved file (every expansion alone adds up to the overall; everything ticked = ATT's number).
// Usage: node tests/js/test-filter.js (real-data pass: node tests/run-all.js --real)
const F = require('../../web/filter.js');
const M = require('../../web/model.js');
const realSaved = require('./real-data.js');
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};

// ------------------------------------------------------------------------------------------------
// Fixtures
// ------------------------------------------------------------------------------------------------

// WHAT: A character: continent 9 (Classic) holds zone 1 (Classic, with sub-zone 2 of Cataclysm and its sub-zone 3)
//       and zone 4 (Cataclysm); dungeon 50 (Classic), raid 60 (Cataclysm), dungeon 70 (no expansion saved); Tailoring.
//       Overall 400 / 2000: units = zones 1 + 4 (60 / 300), instances (35 / 250), profession (3 / 30) -> Outside any
//       expansion = 302 / 1420 (continent-wide things and world drops).
// WHY:  Mirrors the real saved shape (zone rows with level / parentMapID / expansionID; History rows z / i / p).
function makeChar(over) {
	return Object.assign({
		name: 'Alt', class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance',
		lastUpdated: 1000, mode: 'Mage Unique Mode', filters: [1],
		global: { progress: 400, total: 2000 },
		zones: {
			9: { name: 'Continent', level: 'continent', continentID: 9, expansionID: 1, expansion: 'Classic', progress: 100, total: 500 },
			1: { name: 'Zone', level: 'zone', parentMapID: 9, continentID: 9, expansionID: 1, expansion: 'Classic', progress: 50, total: 200 },
			2: { name: 'Sub', level: 'subzone', parentMapID: 1, continentID: 9, expansionID: 4, expansion: 'Cataclysm', progress: 5, total: 20 },
			3: { name: 'SubSub', level: 'subzone', parentMapID: 2, continentID: 9, expansionID: 4, expansion: 'Cataclysm', progress: 1, total: 4 },
			4: { name: 'Cata zone', level: 'zone', parentMapID: 9, continentID: 9, expansionID: 4, expansion: 'Cataclysm', progress: 10, total: 100 },
		},
		instances: {
			50: { name: 'Dungeon', type: 'dungeon', expansionID: 1, expansion: 'Classic', progress: 20, total: 100 },
			60: { name: 'Raid', type: 'raid', expansionID: 4, expansion: 'Cataclysm', progress: 10, total: 100 },
			70: { name: 'Odd dungeon', type: 'dungeon', progress: 5, total: 50 },
		},
		professions: { 197: { name: 'Tailoring', progress: 3, total: 30 } },
	}, over || {});
}
const data = over => ({ characters: { 'Alt-Realm': makeChar(over) } });
// WHAT: A fresh model for the fixture (buildModel copies nothing, so each test builds its own).
const model = (over, grouping) => M.buildModel(data(over), grouping || 'continent', 'name');
const overall = m => { const g = m.chars[0].global; return g ? [g.progress, g.total] : null; };

// ------------------------------------------------------------------------------------------------
// Filters and expansions
// ------------------------------------------------------------------------------------------------

eq('normalize: empty = everything ticked', F.normalize(null), { offExp: [], outside: true, prof: true, offTypes: [] });
eq('normalize: keeps unticked, as strings, once', F.normalize({ offExp: [4, '4', '1'], outside: false }), { offExp: ['4', '1'], outside: false, prof: true, offTypes: [] });
const idx = F.rowIndex([{ raw: makeChar() }]);
eq('expansions: zones and instances, unknown last; continent not a source', F.expansionsOf(idx),
	[{ key: '1', name: 'Classic' }, { key: '4', name: 'Cataclysm' }, { key: '?', name: 'Unknown expansion' }]);
// WHAT: The Forever tab: ATT marks only the new zones, as "Classic"; the bar must say Classic = old rows, Forever = new.
// WHY:  User report 2026-12-29 (incident 037): "Classic" showed only the new zones. Same shape as the real save: a new
//       top-level zone (2521), a new zone (2482) with a low-numbered sub-zone, old rows and all dungeons without one.
const foreverChar = makeChar({
	global: { progress: 100, total: 1000 },
	zones: {
		1414: { name: 'Kalimdor', level: 'continent', continentID: 1414, progress: 50, total: 500 },
		1411: { name: 'Durotar', level: 'zone', parentMapID: 1414, continentID: 1414, progress: 10, total: 100 },
		461: { name: 'Valley of Trials', level: 'subzone', parentMapID: 1411, continentID: 1414, progress: 1, total: 10 },
		2482: { name: 'Mount Hyjal', level: 'zone', parentMapID: 1414, continentID: 1414, expansionID: 1, expansion: 'Classic', progress: 7, total: 70 },
		470: { name: 'New sub-zone', level: 'subzone', parentMapID: 2482, continentID: 1414, progress: 1, total: 7 },
		2521: { name: 'Zephras Isle', level: 'continent', continentID: 2521, expansionID: 1, expansion: 'Classic', progress: 3, total: 30 },
	},
	instances: {
		226: { name: 'Ragefire Chasm', type: 'dungeon', progress: 4, total: 40 },
		2981: { name: 'Hyjal Summit', type: 'raid', progress: 2, total: 20 },
	},
});
const foreverData = { characters: { 'Alt-Realm': foreverChar } };
const foreverModel = f => F.apply(M.buildModel(foreverData, 'continent', 'name'), Object.assign({ outside: false, prof: false }, f), 'forever');
// WHAT: Labels of every row shown, plus group headers that are zones themselves (Zephras Isle).
const shownRows = m => m.sections.flatMap(s => (s.groups || []).flatMap(g => (g.rows.length ? g.rows : [g.header]).map(r => r.label))).sort();
const fIdx = F.rowIndex([foreverChar], 'forever');
eq('Forever: two boxes, Classic first', F.expansionsOf(fIdx), [{ key: 'classic', name: 'Classic' }, { key: 'forever', name: 'Forever' }]);
eq('Forever: a sub-zone follows its zone, not its own number', [fIdx.zones.get('461').exp, fIdx.zones.get('470').exp], ['classic', 'forever']);
eq('Forever: only Classic = all but the new rows', shownRows(foreverModel({ offExp: ['forever'] })), ['Durotar', 'Ragefire Chasm', 'Valley of Trials']);
eq('Forever: only Forever = only the new rows', shownRows(foreverModel({ offExp: ['classic'] })), ['Hyjal Summit', 'Mount Hyjal', 'New sub-zone', 'Zephras Isle']);
eq('Forever: totals follow', [overall(foreverModel({ offExp: ['forever'] })), overall(foreverModel({ offExp: ['classic'] }))], [[14, 140], [12, 120]]);
eq('Forever: a filter saved under the old boxes is dropped', F.isActive({ offExp: ['1', '?'] }, F.expansionsOf(fIdx)), false);
eq('sub-zone follows its zone (even two levels down)', [idx.zones.get('2').exp, idx.zones.get('3').exp], ['1', '1']);
eq('rowIndex accepts plain saved records too', F.expansionsOf(F.rowIndex([makeChar()])).length, 3);
const exps = F.expansionsOf(idx);
eq('not active when everything is ticked', F.isActive({}, exps), false);
eq('not active for an unticked expansion the tab lacks', F.isActive({ offExp: ['12'] }, exps), false);
eq('active: an expansion unticked', F.isActive({ offExp: ['4'] }, exps), true);
eq('active: Outside unticked', F.isActive({ outside: false }, exps), true);
eq('active: Professions unticked', F.isActive({ prof: false }, exps), true);

// ------------------------------------------------------------------------------------------------
// No filter: the model is untouched
// ------------------------------------------------------------------------------------------------

{
	const before = JSON.stringify(model());
	const m = F.apply(model(), {});
	eq('no filter: inactive', m.filter.active, false);
	delete m.filter;
	eq('no filter: every number unchanged', JSON.stringify(m), before);
	eq('no filter: overall = ATT number', overall(F.apply(model(), { offExp: ['12'] })), [400, 2000]);
}

// ------------------------------------------------------------------------------------------------
// Overall under a filter
// ------------------------------------------------------------------------------------------------

{
	const all = F.normalize({});
	const r = F._t.charOverall({ raw: makeChar() }, idx, all);
	eq('everything ticked adds back up to ATT overall', [r.cell.progress, r.cell.total], [400, 2000]);
}
// WHAT: Classic only, Outside and Professions on: zone 1 (incl. sub-zones) + dungeon 50 + Tailoring + Outside.
eq('Classic + Outside + Professions', overall(F.apply(model(), { offExp: ['4', '?'] })), [50 + 20 + 3 + 302, 200 + 100 + 30 + 1420]);
eq('Classic, Outside off', overall(F.apply(model(), { offExp: ['4', '?'], outside: false })), [50 + 20 + 3, 200 + 100 + 30]);
eq('Classic, Outside and Professions off', overall(F.apply(model(), { offExp: ['4', '?'], outside: false, prof: false })), [70, 300]);
eq('Cataclysm only: sub-zones of a Classic zone are not counted', overall(F.apply(model(), { offExp: ['1', '?'], outside: false, prof: false })), [20, 200]);
eq('Unknown expansion only', overall(F.apply(model(), { offExp: ['1', '4'], outside: false, prof: false })), [5, 50]);
eq('Professions only', overall(F.apply(model(), { offExp: ['1', '4', '?'], outside: false })), [3, 30]);
eq('Outside only', overall(F.apply(model(), { offExp: ['1', '4', '?'], prof: false })), [302, 1420]);
eq('nothing counted: no number', overall(F.apply(model(), { offExp: ['1', '4', '?'], prof: false, outside: false })), null);
eq('Professions off alone: overall minus the profession', overall(F.apply(model(), { prof: false })), [397, 1970]);
{
	// WHAT: The three expansions alone (Outside and Professions off) plus the two extras alone add up to the overall.
	const part = f => overall(F.apply(model(), f));
	const parts = [part({ offExp: ['4', '?'], outside: false, prof: false }), part({ offExp: ['1', '?'], outside: false, prof: false }),
		part({ offExp: ['1', '4'], outside: false, prof: false }), part({ offExp: ['1', '4', '?'], prof: false, outside: true }), part({ offExp: ['1', '4', '?'], outside: false })];
	eq('parts add up to the overall', parts.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]), [400, 2000]);
}

// ------------------------------------------------------------------------------------------------
// Table rows and headers
// ------------------------------------------------------------------------------------------------

{
	const m = F.apply(model(), { offExp: ['4'], outside: false, prof: false });
	const zones = m.sections.find(s => s.id === 'zones');
	eq('continent grouping: Cata zone hidden, sub-zones stay with their Classic zone', zones.groups[0].rows.map(r => r.label), ['Zone', 'Sub']);
	const h = zones.groups[0].header.cells[0];
	eq('continent header = its shown zone rows (not sub-zones, not continent-wide things)', [h.progress, h.total], [50, 200]);
	eq('professions section dropped when unticked', m.sections.map(s => s.id), ['zones', 'instances']);
	const inst = m.sections.find(s => s.id === 'instances');
	eq('instance rows of unticked expansions hidden, empty groups dropped', inst.groups.map(g => g.rows.map(r => r.label)), [['Dungeon'], ['Odd dungeon']]);
	eq('Total row = filtered overall', [m.totalRow.cells[0].progress, m.totalRow.total.progress], [75, 75]);
	// WHAT: The overall equals the sum of the shown group headers (Outside and Professions off).
	const headers = m.sections.flatMap(s => s.groups.map(g => g.header.cells[0]));
	eq('overall = sum of shown rows', headers.reduce((s, c) => [s[0] + c.progress, s[1] + c.total], [0, 0]), overall(m));
	eq('ATT overall kept for the hover card', [m.chars[0].attGlobal.progress, m.chars[0].filtered], [400, true]);
	eq('unfiltered sections kept (hunting lists)', m.allSections.length, 3);
	eq('rowShown for the missing panel', [m.rowShown('z', 4), m.rowShown('z', 2), m.rowShown('i', 70), m.rowShown('p', 197)], [false, true, true, false]);
	const e = F.apply(model(null, 'expansion'), { offExp: ['1'] });
	eq('expansion grouping: Classic group gone', e.sections[0].groups.map(g => g.header.label), ['Cataclysm']);
}

// ------------------------------------------------------------------------------------------------
// Estimated characters
// ------------------------------------------------------------------------------------------------

{
	// WHAT: A stand-in estimate: +2 on sub-zone 2 (so zone 1 and continent 9 too), +1 on raid 60, +3 outside any row.
	const estimate = {
		estimable: true, overall: 6, breakdown: { Transmog: 4, Mounts: 2 },
		rows: { 'z:2': 2, 'z:1': 2, 'z:9': 2, 'i:60': 1 },
		rowKinds: { 'z:2': { Transmog: 2 }, 'z:1': { Transmog: 2 }, 'z:9': { Transmog: 2 }, 'i:60': { Mounts: 1 } },
	};
	const ch = { raw: makeChar(), estimate };
	const all = F._t.charOverall(ch, idx, F.normalize({}));
	eq('estimate, everything ticked: saved + whole gain', [all.cell.progress, all.cell.est.gain, all.saved.progress], [406, 6, 400]);
	const classic = F._t.charOverall(ch, idx, F.normalize({ offExp: ['4', '?'], outside: false, prof: false }));
	eq('estimate, Classic only: the zone gain only', [classic.cell.progress, classic.cell.est, classic.saved.progress],
		[72, { saved: 70, gain: 2, kinds: { Transmog: 2 } }, 70]);
	const outside = F._t.charOverall(ch, idx, F.normalize({ offExp: ['1', '4', '?'], prof: false }));
	eq('estimate, Outside only: the gain on no unit row', [outside.cell.progress, outside.cell.est], [305, { saved: 302, gain: 3, kinds: { Transmog: 2, Mounts: 1 } }]);
	const none = F._t.charOverall(ch, idx, F.normalize({ offExp: ['1'], outside: false, prof: false }));
	eq('estimate, Cataclysm + unknown: raid gain', [none.cell.progress, none.cell.est.gain], [26, 1]);
}

// ------------------------------------------------------------------------------------------------
// History
// ------------------------------------------------------------------------------------------------

{
	// WHAT: First save holds every row; the second only the changed ones (zone 4 and the raid); the third none.
	const first = { ts: 100, p: 380, t: 2000, rows: {
		z: { 9: [90, 500], 1: [45, 200], 2: [5, 20], 3: [1, 4], 4: [8, 100] }, i: { 50: [20, 100], 60: [8, 100], 70: [5, 50] }, p: { 197: [3, 30] } } };
	const second = { ts: 200, p: 400, t: 2000, rows: { z: { 4: [10, 100], 9: [100, 500], 1: [50, 200] }, i: { 60: [10, 100] } } };
	const third = { ts: 300, p: 400, t: 2010 };
	const d = data();
	d.history = { 'Alt-Realm': [first, second, third] };
	const m = F.apply(M.buildModel(d, 'continent', 'name'), { offExp: ['1', '?'], outside: false, prof: false });
	eq('History: Cataclysm only per save', m.chars[0].history.map(p => [p.progress, p.total]), [[16, 200], [20, 200], [20, 200]]);
	eq('History: percent recomputed', m.chars[0].history[0].percent, 8);
	eq('trend from filtered points', [m.chars[0].trend.all.gain, m.chars[0].trend.last.progress], [4, 20]);
	const o = F.apply(M.buildModel(d, 'continent', 'name'), { offExp: ['1', '4', '?'], prof: false });
	// WHAT: Outside per save = that save's overall minus its rows (380-45-8-33-3, 400-50-10-35-3, total grows by 10).
	eq('History: Outside from each save', o.chars[0].history.map(p => [p.progress, p.total]), [[291, 1420], [302, 1420], [302, 1430]]);
	const n = F.apply(M.buildModel(d, 'continent', 'name'), { offExp: ['1', '4', '?'], prof: false, outside: false });
	eq('History: nothing counted reads 0 %', n.chars[0].history.map(p => p.percent), [0, 0, 0]);
	const off = M.buildModel(d, 'continent', 'name');
	eq('History unfiltered without a filter', F.apply(off, {}).chars[0].history.map(p => p.progress), [380, 400, 400]);
	// WHAT: The raid on the first save that the record has since lost (the addon never saves a removal); a second
	//       character still has it, so it stays a counted row. The newest save is the record's (same overall), so it
	//       uses the record's rows; the older one keeps what it saved.
	const rec = makeChar({ global: { progress: 400, total: 2010 } });
	delete rec.instances[60];
	const lost = { characters: { 'Alt-Realm': rec, 'Two-Realm': makeChar({ name: 'Two' }) }, history: { 'Alt-Realm': [first, third] } };
	const l = F.apply(M.buildModel(lost, 'continent', 'name'), { offExp: ['1', '?'], outside: false, prof: false });
	const alt = l.chars.find(c => c.key === 'Alt-Realm');
	eq('History: a row the record lost is dropped at the record\'s save', alt.history.map(p => p.progress), [16, 10]);
	eq('History: newest point = Table number', alt.history[1].progress, alt.global.progress);
}

// ------------------------------------------------------------------------------------------------
// Top-level zones with no zones under them (model.js 5669a9a) and deleted History saves (issue #20)
// ------------------------------------------------------------------------------------------------

{
	// WHAT: Map 5 is saved as a continent (Battle for Azeroth) with no zone under it, like Nazjatar or Zephras Isle.
	const lone = { 5: { name: 'Lone', level: 'continent', continentID: 5, expansionID: 8, expansion: 'Battle for Azeroth', progress: 3, total: 30 } };
	const withLone = () => makeChar({ zones: Object.assign({}, makeChar().zones, lone) });
	const li = F.rowIndex([withLone()]);
	eq('lone top-level zone: a counted zone row with its own expansion', [li.zones.get('5').level, li.zones.get('5').exp, li.zones.get('9').level], ['zone', '8', 'continent']);
	eq('lone zone offers its expansion', F.expansionsOf(li).map(e => e.key), ['1', '4', '8', '?']);
	const only8 = { offExp: ['1', '4', '?'], outside: false, prof: false };
	for (const grouping of ['continent', 'expansion']) {
		const m = F.apply(M.buildModel({ characters: { 'Alt-Realm': withLone() } }, grouping, 'name'), only8);
		const z = m.sections.find(s => s.id === 'zones');
		eq(`lone zone shown alone (${grouping})`, [overall(m), z.groups.length, z.groups[0].header.label === 'Lone' || z.groups[0].rows.map(r => r.label).join()], [[3, 30], 1, grouping === 'continent' ? true : 'Lone']);
		const hid = F.apply(M.buildModel({ characters: { 'Alt-Realm': withLone() } }, grouping, 'name'), { offExp: ['8'], outside: false, prof: false });
		eq(`lone zone hidden with its expansion (${grouping})`, hid.sections.find(s => s.id === 'zones').groups.some(g => g.header.label === 'Lone' || g.rows.some(r => r.label === 'Lone')), false);
	}
	// WHAT: Everything ticked except Professions: the lone zone is a row, not Outside, and the parts still add up.
	const r = F._t.charOverall({ raw: withLone() }, li, F.normalize({}));
	eq('lone zone: everything ticked = ATT overall', [r.cell.progress, r.cell.total], [400, 2000]);
}
{
	// WHAT: Deleting the first save (the only one holding every row) keeps its rows for the next kept save.
	const D = require('../../web/deleted-saves.js');
	const first = { ts: 100, p: 380, t: 2000, rows: { z: { 1: [45, 200], 4: [8, 100] }, i: { 50: [20, 100], 60: [8, 100], 70: [5, 50] }, p: { 197: [3, 30] } } };
	// WHAT: 399, not the record's 400, so the point is rebuilt from the saves rather than read from the record.
	const second = { ts: 200, p: 399, t: 2000, rows: { z: { 4: [10, 100], 1: [50, 200] }, i: { 60: [10, 100] } } };
	const d = D.filter(Object.assign(data(), { history: { 'Alt-Realm': [first, second] } }), 't', { 'Alt-Realm': { 100: { name: 'Alt' } } });
	eq('deleted first save: one save left', d.history['Alt-Realm'].length, 1);
	const m = F.apply(M.buildModel(d, 'continent', 'name'), { offExp: ['1', '4'], outside: false, prof: false });
	eq('deleted first save: unchanged rows still known (dungeon 70)', m.chars[0].history.map(p => p.progress), [5]);
	eq('deleted save: the saved data itself untouched', [first.rows.z[1], second.rows.i[50]], [[45, 200], undefined]);
	eq('filtered point keeps the save id and ATT numbers', [m.chars[0].history[0].id, m.chars[0].history[0].att], ['200', { progress: 399, total: 2000 }]);
}

// ------------------------------------------------------------------------------------------------
// Changing a filter
// ------------------------------------------------------------------------------------------------

eq('toggle off then on', F.toggleExp(F.toggleExp({}, 4), '4').offExp, []);
eq('None then one expansion back', F.toggleExp(F.setAllExp({}, ['1', '4', '?'], false), '4').offExp, ['1', '?']);
eq('All', F.setAllExp({ offExp: ['1', '4'], outside: false }, ['1', '4'], true), { offExp: [], outside: false, prof: true, offTypes: [] });
eq('Outside / Professions switches', [F.toggleExtra({}, 'outside').outside, F.toggleExtra({}, 'prof').prof, F.toggleExtra({}, 'x')], [false, false, F.normalize({})]);
eq('Clear', F.cleared(), F.normalize({}));
// WHAT: Thing types (issue #15): kept beside the expansions, never making the numbers' filter active.
eq('type off then on', [F.toggleType({}, 'Quests').offTypes, F.toggleType(F.toggleType({}, 'Quests'), 'Quests').offTypes], [['Quests'], []]);
eq('types: None then one back', F.toggleType(F.setAllTypes({}, ['Quests', 'Toys'], false), 'Toys').offTypes, ['Quests']);
eq('types: All keeps the expansions', F.setAllTypes({ offExp: ['1'], offTypes: ['Quests'] }, ['Quests'], true), F.normalize({ offExp: ['1'] }));
eq('types: an expansion click keeps the types', F.toggleExp({ offTypes: ['Quests'] }, '1'), F.normalize({ offExp: ['1'], offTypes: ['Quests'] }));
eq('typesActive: only for types the tab has', [F.typesActive({ offTypes: ['Decor'] }, ['Quests']), F.typesActive({ offTypes: ['Quests'] }, ['Quests'])], [false, true]);
eq('a type filter is no number filter', F.isActive({ offTypes: ['Quests'] }, [{ key: '1' }]), false);

// ------------------------------------------------------------------------------------------------
// Real data (node tests/run-all.js --real)
// ------------------------------------------------------------------------------------------------

const real = realSaved();
if (real) {
	const base = M.buildModel(real, 'continent', 'name');
	const keys = F.expansionsOf(F.rowIndex(base.chars, 'forever')).map(e => e.key);
	const only = (k, extra) => F.apply(M.buildModel(real, 'continent', 'name'), Object.assign({ offExp: keys.filter(x => x !== k), outside: false, prof: false }, extra || {}), 'forever');
	// WHAT: The real save (--real reads the Forever one) splits exactly where ATT's stamps do: every zone with a saved
	//       expansion is Forever, every zone without is Classic; both boxes have zones and dungeons / raids.
	const realIdx = F.rowIndex(base.chars, 'forever'), wrong = [];
	for (const ch of base.chars) for (const [id, z] of Object.entries(ch.raw.zones || {})) {
		if ((z.level === 'zone' || (realIdx.zones.get(id) || {}).topLevel) && realIdx.zones.get(id).exp !== (z.expansionID != null ? 'forever' : 'classic')) wrong.push(z.name);
	}
	eq('real: Classic / Forever split matches ATT\'s stamps', [...new Set(wrong)], []);
	eq('real: both boxes have dungeons / raids', [...new Set([...realIdx.instances.values()].map(r => r.exp))].sort(), ['classic', 'forever']);
	// WHAT: Each expansion alone, plus Outside alone and Professions alone, adds up to each character's overall.
	const sums = base.chars.map(() => [0, 0]);
	const parts = keys.map(k => only(k)).concat([only(null, { outside: true }), only(null, { prof: true })]);
	for (const m of parts) m.chars.forEach((ch, i) => { if (ch.global) { sums[i][0] += ch.global.progress; sums[i][1] += ch.global.total; } });
	eq('real: parts add up to every overall', sums, base.chars.map(ch => ch.global ? [ch.global.progress, ch.global.total] : [0, 0]));
	// WHAT: The shown headers (and professions) of a one-expansion view add up to its overall, for every character.
	const m = only(keys[0], { prof: true });
	const bad = m.chars.filter((ch, i) => {
		let p = 0;
		for (const s of m.sections) for (const r of (s.groups ? s.groups.map(g => g.header) : s.rows)) p += r.cells[i] ? r.cells[i].progress : 0;
		return (ch.global ? ch.global.progress : 0) !== p;
	}).map(ch => ch.name);
	eq('real: overall = sum of shown rows', bad, []);
	// WHAT: History's newest filtered point = the Table's filtered number (saved, no estimate), for every character
	//       whose last save is its record (same overall), including those whose record has lost rows since.
	// WHY:  Story 4: switching between the Table and History never changes a number.
	const last = ch => ch.history[ch.history.length - 1];
	const hist = m.chars.filter(ch => {
		const b = base.chars.find(c => c.key === ch.key);
		return ch.history.length && ch.raw.global && last(b).progress === ch.raw.global.progress && last(b).total === ch.raw.global.total;
	});
	const off = hist.filter(ch => last(ch).progress !== (ch.savedGlobal ? ch.savedGlobal.progress : 0)).map(ch => ch.name);
	eq('real: History ends on the record\'s filtered number', off, []);
	console.log(`real: ${keys.length} expansions, ${hist.length} histories checked`);
} else {
	console.log('(real-data pass skipped: no saved file)');
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
