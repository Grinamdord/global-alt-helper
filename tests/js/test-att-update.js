// Tests: the newest ATT update's size (web/att-update.js, PRD-002 issue #13) and the model's use of it (web/model.js
// model.attUpdate): the qualifying history pair, no size without version-tagged points or without both versions, only
// the newest version across several updates, the first qualifying character, an unknown version before the newest,
// the note sentence (signed count and percent), and that the model gives a sentence only when a size is known.
// Plus a --real pass that reports the size on the player's own file.
// Usage: node tests/js/test-att-update.js (real-data pass: node tests/run-all.js --real)
const U = require('../../web/att-update.js');
const M = require('../../web/model.js');
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};

// WHAT: A history point at time t with total `total`, on version v when given (the addon records v only on a change).
const pt = (t, total, v) => Object.assign({ t, progress: 100, total, percent: 0 }, v ? { attVersion: v } : {});
// WHAT: A character as the module sees it: display name and history.
const ch = (name, history) => ({ name, history });
// WHAT: Rounds the percent for comparison. WHY: Exact floating-point output isn't what the player sees.
const round = s => s && Object.assign({}, s, { percent: s.percent == null ? null : Math.round(s.percent * 1000) / 1000 });

// ------------------------------------------------------------------------------------------------
// Module
// ------------------------------------------------------------------------------------------------

// WHAT: +27 on 11,807 -> 11,834 gives +0.2%. The point between them inherits 5.5.8 and is the "last before".
let s = U.updateSize([ch('Humaan-Paladin', [pt(1, 11800, '5.5.8'), pt(2, 11807), pt(3, 11834, '5.5.9'), pt(4, 11840)])], '5.5.9');
eq('qualifying pair', round(s), { from: '5.5.8', to: '5.5.9', character: 'Humaan-Paladin', delta: 27, percent: 0.229 });
eq('note sentence', U.noteText(s), `ATT 5.5.9 changed Humaan-Paladin's total by +27 (+0.2%)`);

// WHAT: Thousands separators on the count, as toLocaleString gives them elsewhere on the dashboard.
s = U.updateSize([ch('Big', [pt(1, 10000, '5.5.8'), pt(2, 11500, '5.5.9')])], '5.5.9');
eq('thousands separators', U.noteText(s), `ATT 5.5.9 changed Big's total by +${(1500).toLocaleString()} (+15.0%)`);

// WHAT: Issue #18: only saves with the same ATT settings are compared; a save with other settings in between is skipped.
const st = (key, p) => Object.assign(p, { settings: { key } });
eq('other settings: no size', U.updateSize([ch('A', [st('all', pt(1, 80000, '5.5.8')), st('MID', pt(2, 14700, '5.5.9'))])], '5.5.9'), null);
eq('older save without settings: no size', U.updateSize([ch('A', [pt(1, 80000, '5.5.8'), st('all', pt(2, 80010, '5.5.9'))])], '5.5.9'), null);
eq('same settings across another save', U.updateSize([ch('A', [st('all', pt(1, 80000, '5.5.8')), st('MID', pt(2, 14700, '5.5.9')), st('all', pt(3, 80010)), st('all', pt(4, 80500))])], '5.5.9').delta, 10);

// WHAT: Negative and zero deltas read sensibly.
s = U.updateSize([ch('Neg', [pt(1, 5000, '5.5.8'), pt(2, 4995, '5.5.9')])], '5.5.9');
eq('negative delta', U.noteText(s), `ATT 5.5.9 changed Neg's total by -5 (-0.1%)`);
s = U.updateSize([ch('Zero', [pt(1, 5000, '5.5.8'), pt(2, 5000, '5.5.9')])], '5.5.9');
eq('zero delta', U.noteText(s), `ATT 5.5.9 changed Zero's total by 0 (0.0%)`);
s = U.updateSize([ch('Tiny', [pt(1, 11807, '5.5.8'), pt(2, 11806, '5.5.9')])], '5.5.9');
eq('tiny negative keeps its sign', U.noteText(s), `ATT 5.5.9 changed Tiny's total by -1 (-0.0%)`);
s = U.updateSize([ch('Empty', [pt(1, 0, '5.5.8'), pt(2, 10, '5.5.9')])], '5.5.9');
eq('old total 0: no percent', [s.percent, U.noteText(s)], [null, `ATT 5.5.9 changed Empty's total by +10`]);

// WHAT: No size without version-tagged points.
eq('no version-tagged points', U.updateSize([ch('A', [pt(1, 100), pt(2, 110)])], '5.5.9'), null);
eq('no newest version', U.updateSize([ch('A', [pt(1, 100, '5.5.8'), pt(2, 110, '5.5.9')])], null), null);
eq('no characters / no history', [U.updateSize([], '5.5.9'), U.updateSize([ch('A', undefined)], '5.5.9')], [null, null]);
eq('null size: empty sentence', U.noteText(null), '');

// WHAT: No size when no character has points on two recorded versions.
eq('only on the older version', U.updateSize([ch('A', [pt(1, 100, '5.5.8'), pt(2, 110)])], '5.5.9'), null);
eq('only on the newest version', U.updateSize([ch('A', [pt(1, 100, '5.5.9'), pt(2, 110)])], '5.5.9'), null);

// WHAT: The history before the newest version has no recorded version: doesn't qualify (it may have been on 5.5.9).
eq('unrecorded before the newest version', U.updateSize([ch('A', [pt(1, 100), pt(2, 101), pt(3, 110, '5.5.9')])], '5.5.9'), null);

// WHAT: History across 5.5.8 -> 5.5.9 -> 5.5.10: only the newest update (5.5.9 -> 5.5.10) is reported.
s = U.updateSize([ch('A', [pt(1, 100, '5.5.8'), pt(2, 120, '5.5.9'), pt(3, 125), pt(4, 150, '5.5.10'), pt(5, 151)])], '5.5.10');
eq('only the newest update', [s.from, s.to, s.delta], ['5.5.9', '5.5.10', 25]);

// WHAT: Several qualify: the first in the given (model) order; one that doesn't qualify before it is skipped.
s = U.updateSize([
	ch('NoPair', [pt(1, 100, '5.5.9')]),
	ch('First', [pt(1, 200, '5.5.8'), pt(2, 210, '5.5.9')]),
	ch('Second', [pt(1, 300, '5.5.8'), pt(2, 330, '5.5.9')]),
], '5.5.9');
eq('first qualifying character', [s.character, s.delta], ['First', 10]);

// ------------------------------------------------------------------------------------------------
// Model: model.attUpdate and the note sentence
// ------------------------------------------------------------------------------------------------

// WHAT: A minimal saved character on ATT version v, saved at `at`.
const saved = (name, v, at) => ({ name, class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance', lastUpdated: at, attVersion: v, global: { progress: 100, total: 1000 } });
// WHAT: Old is on 5.5.8 (so the older-ATT note shows); Hid (ignored) and Pal both have a 5.5.8 -> 5.5.9 pair; Hid's
//       would come first if ignored characters counted. History points are out of order on purpose (model sorts them).
const data = {
	ignored: { 'Hid-Realm': true },
	characters: {
		'Old-Realm': saved('Old', '5.5.8', 1000),
		'Pal-Realm': saved('Pal', '5.5.9', 2000),
		'Hid-Realm': saved('Hid', '5.5.9', 2000),
	},
	history: {
		'Pal-Realm': [{ ts: 2000, p: 100, t: 11834, v: '5.5.9' }, { ts: 1000, p: 90, t: 11800, v: '5.5.8' }, { ts: 1500, p: 95, t: 11807 }],
		'Hid-Realm': [{ ts: 1000, p: 90, t: 500, v: '5.5.8' }, { ts: 2000, p: 100, t: 600, v: '5.5.9' }],
	},
};
let model = M.buildModel(data, 'continent', 'name');
eq('model: size from a shown character only', round(model.attUpdate), { from: '5.5.8', to: '5.5.9', character: 'Pal', delta: 27, percent: 0.229 });
eq('model: note sentence when a size is known', U.noteText(model.attUpdate), `ATT 5.5.9 changed Pal's total by +27 (+0.2%)`);
eq('model: the older-ATT note shows', model.olderAtt.map(c => c.name), ['Old']);

// WHAT: Same file without Pal's recorded versions: no size, so no sentence.
const noVersions = JSON.parse(JSON.stringify(data));
noVersions.history['Pal-Realm'].forEach(p => { delete p.v; });
model = M.buildModel(noVersions, 'continent', 'name');
eq('model: no size without a qualifying shown character', [model.attUpdate, U.noteText(model.attUpdate)], [null, '']);

// ------------------------------------------------------------------------------------------------
// Real data (GAH_SAVED, see real-data.js): report the size the dashboard would show.
// ------------------------------------------------------------------------------------------------
// ---- Item scan behind ATT (todo: "items newer than the last item scan aren't on the hunting lists") ----
// WHAT: An item database scanned on an older ATT than the newest installed one gets a hint; same or newer gets none.
eq('scan on older ATT', U.itemScanBehind({ items: {}, attVersion: '5.5.9' }, '5.5.10'), { scanned: '5.5.9', newest: '5.5.10' });
eq('scan on the newest ATT', U.itemScanBehind({ items: {}, attVersion: '5.5.10' }, '5.5.10'), null);
eq('scan on a newer ATT than any character', U.itemScanBehind({ items: {}, attVersion: '5.5.11' }, '5.5.10'), null);
// WHAT: A database filled from the built-in catalog without a scan uses the catalog's ATT version.
eq('catalog-only database', U.itemScanBehind({ items: {}, catalog: { attVersion: '5.5.8', added: 3 } }, '5.5.10'), { scanned: '5.5.8', newest: '5.5.10' });
// WHAT: Unknown versions or no database: no hint (never a guess).
eq('no recorded version', U.itemScanBehind({ items: {} }, '5.5.10'), null);
eq('no newest version', U.itemScanBehind({ items: {}, attVersion: '5.5.9' }, null), null);
eq('no database', U.itemScanBehind(null, '5.5.10'), null);
eq('hint text', U.itemScanHintText({ scanned: '5.5.9', newest: '5.5.10' }),
	"ATT 5.5.10 is newer than your last item scan (5.5.9): items it added aren't on the 🎯 lists or the Sets page until you press Update in the addon's window (or type /gah scanitems).");
eq('no hint text', U.itemScanHintText(null), '');

const real = require('./real-data.js')();
if (real && real.characters) {
	const rm = M.buildModel(real, 'continent', 'name');
	// WHAT: Every recorded version per shown character, for the log line. WHY: Shows why a size is or isn't known.
	const recorded = rm.chars.map(c => [c.name, c.history.filter(p => p.attVersion).map(p => p.attVersion)]).filter(([, v]) => v.length);
	eq('real: size is null or well formed', rm.attUpdate === null || (typeof rm.attUpdate.delta === 'number' && !!rm.attUpdate.from), true);
	// WHAT: The model's own newest ATT version among the shown characters (model.newestAttVersion).
	// WHY:  Reads the value the update size was measured against, instead of recomputing it here.
	const newest = rm.newestAttVersion;
	eq('real: model exposes the newest ATT version', newest === null || typeof newest === 'string', true);
	console.log(`real: newest ATT ${newest}; recorded versions: ` +
		(recorded.map(([n, v]) => `${n} ${v.join(' > ')}`).join(', ') || 'none') +
		`; update size: ${rm.attUpdate ? U.noteText(rm.attUpdate) : 'none'}`);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
