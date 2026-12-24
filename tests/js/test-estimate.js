// Tests: estimating stale alts from the account-wide log (web/estimate.js) and the Table's use of it (web/model.js):
// matched / unmatched entries, sub-zone > zone > continent propagation, instance and profession rows, every
// not-estimable reason, ignored characters, a second WoW account's log, totals unchanged, history untouched, the
// "needs a login" list, the Older ATT flag and list (PRD-002). Plus a --real pass: no estimated row's progress exceeds
// its total, and no alt is stale only because of its ATT version.
// Usage: node tests/js/test-estimate.js (real-data pass: node tests/run-all.js --real)
const E = require('../../web/estimate.js');
const M = require('../../web/model.js');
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

// WHAT: A hand-built character saved at t=1000: continent 9 > zone 1 > sub-zone 2 > sub-sub-zone 3, a second zone 4, a
//       dungeon 50 and Tailoring 197, each with its own missing list (sub-zone things are on the sub-zone's list only).
// WHY:  Mirrors the real saved shape (MissingList.lua + zone rows with parentMapID / continentID).
function makeChar(over) {
	return Object.assign({
		name: 'Alt', class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance',
		lastUpdated: 1000, attVersion: '5.5.8', mode: 'Mage Unique Mode', filters: [1, 2, 3],
		global: { progress: 100, total: 1000 },
		zones: {
			9: { name: 'Continent', level: 'continent', continentID: 9, progress: 50, total: 500 },
			1: { name: 'Zone', level: 'zone', parentMapID: 9, continentID: 9, progress: 10, total: 100 },
			2: { name: 'Sub', level: 'subzone', parentMapID: 1, continentID: 9, progress: 5, total: 20 },
			3: { name: 'SubSub', level: 'subzone', parentMapID: 2, continentID: 9, progress: 1, total: 4 },
			4: { name: 'Other zone', level: 'zone', parentMapID: 9, continentID: 9, progress: 0, total: 10 },
		},
		instances: { 50: { name: 'Dungeon', progress: 2, total: 8 } },
		professions: { 197: { name: 'Tailoring', progress: 3, total: 30 } },
		missing: {
			z: { 9: '0,q:900', 1: '0,v:111;1,q:5', 2: '0,pet:7', 3: '0,v:333', 4: '0,f:44;0,flightpathID:45' },
			i: { 50: '0,v:111;0,m:600' },
			p: { 197: '0,r:3001' },
		},
	}, over || {});
}
// WHAT: A log entry for an account-wide collection at time ts.
const ent = (ts, k, id) => ({ ts, k, id });
const LOG = (entries, start) => ({ start: start == null ? 500 : start, entries });

// ------------------------------------------------------------------------------------------------
// Module: matching and propagation
// ------------------------------------------------------------------------------------------------

// WHAT: v:333 is on the sub-sub-zone 3 list: +1 to 3, 2, 1 and continent 9, and +1 overall.
let r = E.estimateCharacter(makeChar(), LOG([ent(2000, 'Transmog', 333)]), {});
eq('sub-sub-zone thing raises every ancestor', r.rows, { 'z:3': 1, 'z:2': 1, 'z:1': 1, 'z:9': 1 });
eq('overall +1', r.overall, 1);
eq('estimable', [r.estimable, r.reason], [true, null]);
eq('collected keys', r.collectedKeys, ['v:333']);
eq('breakdown by kind', r.breakdown, { Transmog: 1 });

// WHAT: v:111 is on zone 1's list and dungeon 50's list: counts once per list (zone chain + dungeon), overall +2.
r = E.estimateCharacter(makeChar(), LOG([ent(2000, 'Transmog', 111)]), {});
eq('thing on two lists counts once per list', r.rows, { 'z:1': 1, 'z:9': 1, 'i:50': 1 });
eq('overall counts both lists', r.overall, 2);

// WHAT: Pet on sub-zone 2, mount in the dungeon, recipe in Tailoring, an unlisted appearance, and an entry from before
//       the save. Only the first three count.
r = E.estimateCharacter(makeChar(), LOG([
	ent(2000, 'BattlePets', 7), ent(2000, 'Mounts', 600), ent(2100, 'Recipes', 3001), ent(2100, 'Transmog', 99999), ent(900, 'Transmog', 333),
]), {});
eq('pet / mount / recipe rows', r.rows, { 'z:2': 1, 'z:1': 1, 'z:9': 1, 'i:50': 1, 'p:197': 1 });
eq('unlisted entry adds nothing; older entry ignored', [r.overall, r.matched, r.unmatched], [3, 3, 1]);
eq('breakdown words', E.describeBreakdown(r.breakdown), '1 pet, 1 mount, 1 recipe');
eq('row kinds for the hover text', r.rowKinds['z:1'], { BattlePets: 1 });

// WHAT: Flight paths match the new short key "f:" and the old long key "flightpathID:" (issue #1).
r = E.estimateCharacter(makeChar(), LOG([ent(2000, 'FlightPaths', 44), ent(2000, 'FlightPaths', 45)]), {});
eq('flight paths under both keys', [r.rows['z:4'], r.overall], [2, 2]);
// WHAT: Heirlooms can't be matched reliably (log = itemID, ATT key = heirloomUnlockID): never a gain.
r = E.estimateCharacter(makeChar({ missing: { z: { 1: '0,i:77' } } }), LOG([ent(2000, 'Heirlooms', 77)]), {});
eq('heirloom not matched', [r.overall, r.unmatched], [0, 1]);
// WHAT: The same thing logged twice (two sessions) counts once.
r = E.estimateCharacter(makeChar(), LOG([ent(2000, 'Transmog', 333), ent(3000, 'Transmog', 333)]), {});
eq('duplicate log entry counts once', r.overall, 1);
// WHAT: The character's own collections share its save time and never count against it.
r = E.estimateCharacter(makeChar(), LOG([ent(1000, 'Transmog', 333)]), {});
eq('own collections (ts = save) ignored', r.overall, 0);
// WHAT: Count mode is read from the saved mode text.
eq('count mode unique', E.estimateCharacter(makeChar(), LOG([]), {}).countMode, 'unique');
eq('count mode completionist', E.estimateCharacter(makeChar({ mode: 'Completionist Mode' }), LOG([]), {}).countMode, 'completionist');
// WHAT: Issue #3: the outside-any-row list (missing.o). A Zephrali hood on it raises the overall number only; a look on
//       both zone 1's list and the outside list counts once per list (zone chain + overall twice); a save without
//       the list (made before issue #3) behaves as before.
const withOutside = makeChar();
withOutside.missing = Object.assign({}, withOutside.missing, { o: '3,v:311014;0,pet:2000;7,v:111' });
r = E.estimateCharacter(withOutside, LOG([ent(2000, 'Transmog', 311014), ent(2000, 'BattlePets', 2000)]), {});
eq('outside list: overall only, no rows', [r.overall, r.rows, r.breakdown], [2, {}, { Transmog: 1, BattlePets: 1 }]);
eq('outside list: keys counted as collected', r.collectedKeys.sort(), ['pet:2000', 'v:311014']);
r = E.estimateCharacter(withOutside, LOG([ent(2000, 'Transmog', 111)]), {});
eq('outside + row lists: once per list', [r.rows, r.overall], [{ 'z:1': 1, 'z:9': 1, 'i:50': 1 }, 3]);
r = E.estimateCharacter(makeChar(), LOG([ent(2000, 'Transmog', 311014)]), {});
eq('no outside list saved: unmatched as before', [r.overall, r.unmatched], [0, 1]);

// WHAT: Issue #4: shared looks in Unique mode. Appearance 65038 is shared by a 2H axe the log collects (source 160475,
//       Worn Battleaxe), another 2H axe (158251, Brave's Axe), a 1H axe (158300, different subclass and slot), a
//       cosmetic 2H axe (158400) and a robe/chest pair on appearance 70 (sources 700 robe, 701 chest). Item 9 has no
//       source ID yet (saved before issue #4).
const ITEMS = {
	12282: { ap: 65038, src: 160475, c: 2, sc: 1, e: '2HWEAPON' },
	5777: { ap: 65038, src: 158251, c: 2, sc: 1, e: '2HWEAPON' },
	1001: { ap: 65038, src: 158300, c: 2, sc: 0, e: 'WEAPON' },
	1002: { ap: 65038, src: 158400, c: 4, sc: 5, e: '2HWEAPON' },
	1003: { ap: 70, src: 700, c: 4, sc: 1, e: 'ROBE' },
	1004: { ap: 70, src: 701, c: 4, sc: 1, e: 'CHEST' },
	9: { ap: 65038, c: 2, sc: 1, e: '2HWEAPON' },
};
const SHARED = E.sharedLooks(ITEMS);
const looksChar = mode => makeChar({ mode, missing: {
	z: { 1: '0,v:158251;0,v:158300;0,v:701', 4: '0,v:158400' },
	i: { 50: '0,v:158251' },
} });
r = E.estimateCharacter(looksChar('Warrior Unique Mode'), LOG([ent(2000, 'Transmog', 160475)]), { shared: SHARED });
eq('unique: same look, type and slot credited; cosmetic too; 1H axe not', r.collectedKeys.sort(), ['v:158251', 'v:158400']);
// WHAT: Rows compared with sorted keys (the order they're added in doesn't matter).
const sortedRows = rows => Object.fromEntries(Object.entries(rows).sort());
eq('unique: shared look counts once per list', [sortedRows(r.rows), r.overall], [{ 'i:50': 1, 'z:1': 1, 'z:4': 1, 'z:9': 2 }, 3]);
eq('unique: one log entry, matched once', [r.matched, r.unmatched, r.breakdown], [1, 0, { Transmog: 3 }]);
r = E.estimateCharacter(looksChar('Warrior Completionist Mode'), LOG([ent(2000, 'Transmog', 160475)]), { shared: SHARED });
eq('completionist: only the exact item counts', [r.overall, r.unmatched], [0, 1]);
r = E.estimateCharacter(looksChar('Priest Unique Mode'), LOG([ent(2000, 'Transmog', 700)]), { shared: SHARED });
eq('unique: robe and chest are one slot', r.collectedKeys, ['v:701']);
r = E.estimateCharacter(looksChar('Warrior Unique Mode'), LOG([ent(2000, 'Transmog', 160475), ent(2100, 'Transmog', 158251)]), { shared: SHARED });
eq('unique: thing credited by a shared look and logged itself counts once', r.overall, 3);
eq('items without a source ID share nothing', E._t.sameLookSources(SHARED, 99999), []);
eq('no shared index: exact matching as before', E.estimateCharacter(looksChar('Warrior Unique Mode'), LOG([ent(2000, 'Transmog', 160475)]), {}).overall, 0);
eq('slots: one-hand = main hand', E._t.slotOf('WEAPON'), E._t.slotOf('WEAPONMAINHAND'));

// WHAT: A parent loop in the saved zones doesn't hang the ancestor walk.
eq('zone loop stops', E._t.withAncestors('z:1', { 1: { parentMapID: 2 }, 2: { parentMapID: 1 } }), ['z:1', 'z:2']);

// ------------------------------------------------------------------------------------------------
// Module: not estimable
// ------------------------------------------------------------------------------------------------

const reasonOf = (raw, log, opts) => { const x = E.estimateCharacter(raw, log, opts); return [x.estimable, x.reason, x.overall]; };
eq('bulk entry since the save', reasonOf(makeChar(), LOG([ent(2000, 'Transmog', 333), { ts: 2000, bulk: 400 }]), {}), [false, 'bulk', 0]);
eq('bulk entry before the save is fine', reasonOf(makeChar(), LOG([{ ts: 900, bulk: 400 }]), {})[0], true);
// WHAT: An older ATT never blocks (PRD-002): same gains as on the newest version, plus the Older ATT flag.
const OLD_OPTS = { newestAttVersion: '5.5.8' };
const olderLog = () => LOG([ent(2000, 'Transmog', 333)]);
r = E.estimateCharacter(makeChar({ attVersion: '5.5.7' }), olderLog(), OLD_OPTS);
const rNewest = E.estimateCharacter(makeChar(), olderLog(), OLD_OPTS);
eq('older ATT is estimated', [r.estimable, r.reason, r.overall], [true, null, 1]);
eq('older ATT: same gains as on the newest version', [r.rows, r.breakdown, r.collectedKeys], [rNewest.rows, rNewest.breakdown, rNewest.collectedKeys]);
eq('older ATT flag carries scanned and newest version', r.olderAtt, { scanned: '5.5.7', newest: '5.5.8' });
eq('newest version: no flag', rNewest.olderAtt, null);
eq('newer than the given newest: no flag', E.estimateCharacter(makeChar({ attVersion: '5.5.10' }), olderLog(), OLD_OPTS).olderAtt, null);
eq('no version recorded: no flag, still estimated', (x => [x.estimable, x.olderAtt])(E.estimateCharacter(makeChar({ attVersion: undefined }), olderLog(), OLD_OPTS)), [true, null]);
eq('no newest version known: no flag', E.estimateCharacter(makeChar({ attVersion: '5.5.7' }), olderLog(), {}).olderAtt, null);
eq('older ATT with a non-numeric part (5.5.0a < 5.5.9)', E.estimateCharacter(makeChar({ attVersion: '5.5.0a' }), olderLog(), { newestAttVersion: '5.5.9' }).olderAtt, { scanned: '5.5.0a', newest: '5.5.9' });
eq('no version reason is left', Object.keys(E.REASONS).includes('version'), false);
// WHAT: Every other block reason still blocks an older-ATT alt, and the flag is still set on the blocked result.
// WHY:  Issue #10: an alt both on an older ATT and unestimable for another reason stays in the "need a login" chip.
const oldChar = over => makeChar(Object.assign({ attVersion: '5.5.7' }, over));
const blockedOld = (raw, log) => { const x = E.estimateCharacter(raw, log, OLD_OPTS); return [x.estimable, x.reason, x.overall, !!x.olderAtt]; };
eq('older ATT + no log', blockedOld(oldChar(), null), [false, 'no-log', 0, true]);
eq('older ATT + saved before the log', blockedOld(oldChar({ lastUpdated: 400 }), olderLog()), [false, 'before-log', 0, true]);
eq('older ATT + no lists', blockedOld(oldChar({ missing: undefined }), olderLog()), [false, 'no-lists', 0, true]);
eq('older ATT + no filters', blockedOld(oldChar({ filters: undefined }), olderLog()), [false, 'no-filters', 0, true]);
eq('older ATT + bulk entry', blockedOld(oldChar(), LOG([ent(2000, 'Transmog', 333), { ts: 2000, bulk: 400 }])), [false, 'bulk', 0, true]);
eq('same ATT version is fine', reasonOf(makeChar(), LOG([]), { newestAttVersion: '5.5.8' })[0], true);
eq('save older than the log start', reasonOf(makeChar({ lastUpdated: 400 }), LOG([ent(2000, 'Transmog', 333)]), {}), [false, 'before-log', 0]);
eq('no missing lists', reasonOf(makeChar({ missing: undefined }), LOG([]), {}), [false, 'no-lists', 0]);
eq('no filters', reasonOf(makeChar({ filters: undefined }), LOG([]), {}), [false, 'no-filters', 0]);
eq('no log at all', reasonOf(makeChar(), null, {}), [false, 'no-log', 0]);
eq('reason text present', typeof E.estimateCharacter(makeChar(), null, {}).reasonText, 'string');

// ------------------------------------------------------------------------------------------------
// Model: the Table uses estimates
// ------------------------------------------------------------------------------------------------

// WHAT: Account A (file a): an estimable stale alt, an older-ATT one (still estimable, PRD-002), one on an older ATT
//       that can't be estimated for another reason (no missing lists), and an ignored bank alt, also on an older ATT,
//       whose own collection (logged at 2000) raises the others. Account B (file b) logs v:111 for its own characters
//       only.
const data = {
	ignored: { 'Bank-Realm': true },
	characters: {
		'Alt-Realm': Object.assign(makeChar({ name: 'Alt' }), { _src: 'a' }),
		'Old-Realm': Object.assign(makeChar({ name: 'Old', attVersion: '5.5.7', lastUpdated: 1500 }), { _src: 'a' }),
		'Both-Realm': Object.assign(makeChar({ name: 'Both', attVersion: '5.5.7', lastUpdated: 1500, missing: undefined }), { _src: 'a' }),
		'Bank-Realm': Object.assign(makeChar({ name: 'Bank', attVersion: '5.5.6', lastUpdated: 2000 }), { _src: 'a' }),
		'Fresh-Realm': Object.assign(makeChar({ name: 'Fresh', lastUpdated: 2000 }), { _src: 'a' }),
		'Other-Realm': Object.assign(makeChar({ name: 'Other', lastUpdated: 1200 }), { _src: 'b' }),
	},
	// WHAT: Old's history records the ATT version only where it changed (5.5.6, then 5.5.7), out of order on purpose.
	history: {
		'Alt-Realm': [{ ts: 1000, p: 100, t: 1000 }],
		'Old-Realm': [{ ts: 1500, p: 100, t: 1010, v: '5.5.7' }, { ts: 900, p: 90, t: 1000, v: '5.5.6' }, { ts: 950, p: 95, t: 1000 }],
	},
	awLogs: {
		a: LOG([ent(2000, 'Transmog', 333), ent(2000, 'BattlePets', 7)]),
		b: LOG([ent(1300, 'Transmog', 111)]),
	},
};
const model = M.buildModel(data, 'continent', 'name');
const byName = n => model.chars.findIndex(ch => ch.name === n);
const zoneRow = id => {
	for (const g of model.sections[0].groups) {
		if (g.header.id === 'zone:' + id) return g.header;
		const row = g.rows.find(x => x.id === 'zone:' + id);
		if (row) return row;
	}
	return null;
};
const alt = byName('Alt'), old = byName('Old'), both = byName('Both'), other = byName('Other'), fresh = byName('Fresh');
eq('ignored character is not a column', byName('Bank'), -1);
// WHAT: Alt gains v:333 (sub-sub-zone 3) and pet 7 (sub-zone 2): zone 3 +1, zone 2 +2, zone 1 +2, continent +2.
// WHAT: The Table shows one sub-zone level under each zone, so sub-sub-zone 3's gain is checked on the estimate itself.
eq('sub-sub-zone gain in the estimate', model.chars[alt].estimate.rows['z:3'], 1);
eq('estimated zone cells', [2, 1, 9].map(id => zoneRow(id).cells[alt].progress), [7, 12, 52]);
eq('estimated cell keeps saved + gain', zoneRow(1).cells[alt].est.saved + '+' + zoneRow(1).cells[alt].est.gain, '10+2');
eq('totals unchanged', [2, 1, 9].map(id => zoneRow(id).cells[alt].total), [20, 100, 500]);
// WHAT: Issue #11: the snapshot's ATT version (`v`) comes through as attVersion, sorted by time, absent where unrecorded.
// WHY:  The ATT-update size (#13) compares snapshots on either side of a version change.
eq('history keeps the recorded ATT version', model.chars[old].history.map(s => [s.total, s.attVersion || null]),
	[[1000, '5.5.6'], [1000, null], [1010, '5.5.7']]);
// WHAT: History saved before the addon recorded versions loads exactly as before, with no attVersion.
eq('history without versions is unchanged', model.chars[alt].history.map(s => [s.t, s.progress, s.total, 'attVersion' in s]),
	[[1000000, 100, 1000, false]]);
eq('overall estimated (Total row)', [model.totalRow.cells[alt].progress, model.totalRow.cells[alt].total, !!model.totalRow.cells[alt].est], [102, 1000, true]);
eq('saved overall kept', model.chars[alt].savedGlobal.progress, 100);
eq('All characters column sums estimated cells and is marked', [zoneRow(1).total.progress, !!zoneRow(1).total.est], [12 + 12 + 10 + 10 + 11, true]); // Alt, Old (older ATT, estimated), Both, Fresh, Other
eq('estimable stale alt no longer needs a login', model.chars[alt].stale, null);
eq('history untouched', model.chars[alt].history.map(s => s.progress), [100]);
// WHAT: Old (older ATT, saved at 1500) is estimated like Alt (v:333 + pet 7 logged at 2000), no longer stale, flagged.
eq('older-ATT alt is estimated', [[2, 1, 9].map(id => zoneRow(id).cells[old].progress), !!zoneRow(1).cells[old].est], [[7, 12, 52], true]);
eq('older-ATT alt no longer needs a login', model.chars[old].stale, null);
eq('older-ATT alt is flagged', model.chars[old].olderAtt, { scanned: '5.5.7', newest: '5.5.8' });
eq('newest-ATT alt is not flagged', [model.chars[alt].olderAtt, model.chars[fresh].olderAtt], [null, null]);
// WHAT: Both (older ATT + no missing lists) is not estimated and keeps its "needs a login" flag with the other reason.
eq('non-estimable alt keeps saved numbers', [zoneRow(1).cells[both].progress, !!zoneRow(1).cells[both].est], [10, false]);
eq('non-estimable alt is stale with its reason', model.chars[both].stale && model.chars[both].stale.blocked.reason, 'no-lists');
eq('no staleness reason for the ATT version', model.chars.flatMap(ch => ch.stale ? ch.stale.reasons.map(x => x.kind) : []).includes('version'), false);
// WHAT: The older-ATT list = shown characters on an older ATT, estimable or not; the ignored Bank (5.5.6) is left out.
eq('older-ATT list', model.olderAtt.map(ch => ch.name).sort(), ['Both', 'Old']);
// WHAT: Fresh saved after the log entries: nothing to add, not stale, not marked.
eq('up-to-date alt unchanged', [zoneRow(1).cells[fresh].progress, !!zoneRow(1).cells[fresh].est, model.chars[fresh].stale], [10, false, null]);
// WHAT: Other (account b) gains only from b's log (v:111 on zone 1 and dungeon 50), never from a's v:333 / pet 7.
eq('second account: own log only', [zoneRow(2).cells[other].progress, zoneRow(1).cells[other].progress, model.totalRow.cells[other].progress], [5, 11, 102]);
const dungeon = model.sections[1].groups[0].rows.find(x => x.instanceID === 50);
eq('instance cell estimated', [dungeon.cells[other].progress, dungeon.cells[alt].progress], [3, 2]);
// WHAT: Profession cell estimated from a recipe logged for account a.
const dataProf = JSON.parse(JSON.stringify(data));
dataProf.awLogs.a.entries.push(ent(2100, 'Recipes', 3001));
const mProf = M.buildModel(dataProf, 'continent', 'name');
const prim = mProf.sections[2].rows[0];
eq('profession cell estimated', [prim.cells[mProf.chars.findIndex(c => c.name === 'Alt')].progress, prim.cells[mProf.chars.findIndex(c => c.name === 'Alt')].skillID], [4, 197]);
// WHAT: The "needs a login" list = characters still stale = only the non-estimable ones.
eq('needs-a-login list', model.chars.filter(ch => ch.stale).map(ch => ch.name), ['Both']);
// WHAT: The chip's wording for what other characters collected ("1 appearance, 1 pet"), plus a bulk entry's part.
// WHY:  Pins the words before model.js's staleness text and estimate.js's breakdown share one word list.
eq('staleness reason words', model.chars[both].stale.reasons[0].text, 'New on other characters since its last save, usable by this one: 1 appearance, 1 pet');
const dataBulk = JSON.parse(JSON.stringify(data));
dataBulk.awLogs.a.entries.push(ent(2100, 'Heirlooms', 5), ent(2100, 'Heirlooms', 6), { ts: 2200, bulk: 40 });
eq('staleness reason words with heirlooms and a bulk entry', M.buildModel(dataBulk, 'continent', 'name').chars.find(c => c.name === 'Both').stale.reasons[0].text,
	'New on other characters since its last save, usable by this one: 2 heirlooms, 1 appearance, 1 pet, 40 items from an ATT refresh');

// ------------------------------------------------------------------------------------------------
// Real data (GAH_SAVED, see real-data.js): no estimated row exceeds its total.
// ------------------------------------------------------------------------------------------------

const real = require('./real-data.js')();
if (real && real.characters) {
	// WHAT: One file = one account; its log sits at the top level (no _src), like a file picked in the browser.
	const rm = M.buildModel(real, 'continent', 'name');
	const over = [];
	let cellsChecked = 0;
	const allRows = [];
	for (const s of rm.sections) {
		for (const g of s.groups || []) allRows.push(g.header, ...g.rows);
		for (const row of s.rows || []) allRows.push(row);
	}
	allRows.push(rm.totalRow);
	for (const row of allRows) {
		row.cells.forEach((c, i) => {
			if (!c || !c.est) return;
			cellsChecked++;
			if (c.progress > c.total) over.push(`${rm.chars[i].name} ${row.label} ${c.progress}/${c.total}`);
		});
	}
	eq('real: no estimated row exceeds its total', over, []);
	const est = rm.chars.filter(ch => ch.estimate && ch.estimate.estimable && ch.estimate.overall > 0);
	// WHAT: No alt is stale only because of its ATT version: no 'version' staleness reason, and every older-ATT alt that
	//       still needs a login has another block reason (PRD-002 / issue #10).
	// WHY:  The real file has characters on several ATT versions (5.5.9, 5.5.8, 5.5.0a when this was written).
	const staleByVersion = rm.chars.filter(ch => ch.stale && (ch.stale.reasons.some(x => x.kind === 'version') || (ch.olderAtt && !ch.stale.blocked)))
		.map(ch => ch.name);
	eq('real: no alt is stale only because of its ATT version', staleByVersion, []);
	eq('real: older-ATT list matches the flags', rm.olderAtt.length, rm.chars.filter(ch => ch.olderAtt).length);
	// WHAT: The older-ATT count per scanned version, for the log line below.
	const byVersion = {};
	for (const ch of rm.olderAtt) byVersion[ch.olderAtt.scanned] = (byVersion[ch.olderAtt.scanned] || 0) + 1;
	console.log(`real: ${rm.chars.length} shown characters, ${est.length} estimated with gains, ${cellsChecked} estimated cells checked; ` +
		`needs a login: ${rm.chars.filter(ch => ch.stale).length}; on older ATT: ${rm.olderAtt.length}` +
		(rm.olderAtt.length ? ` (newest ${rm.olderAtt[0].olderAtt.newest}; ${Object.entries(byVersion).map(([v, n]) => `${n} on ${v}`).join(', ')})` : ''));
	for (const ch of est) console.log(`real:   ${ch.name}: +${ch.estimate.overall} overall (${E.describeBreakdown(ch.estimate.breakdown)}), ${ch.estimate.unmatched} log entries on no list`);
	for (const ch of rm.chars.filter(c => c.stale)) console.log(`real:   needs a login: ${ch.name} (${ch.stale.blocked ? ch.stale.blocked.short : 'no block reason'})`);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
