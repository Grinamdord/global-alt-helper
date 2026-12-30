// Tests: deleting History saves on the dashboard (web/deleted-saves.js, PRD-003 issue #20): the pure filter (only the
// deleted saves of that tab leave `history`; the Table's `characters` and other tabs are untouched), the History chart's
// series and scale, the hover card's trend line input (ch.history / ch.trend), the ATT update size (model.attUpdate,
// including a deleted save that carried the version change), the line under the chart, Undo, and the list surviving a
// reload through browser storage. Plus a --real pass on the player's own file.
// Usage: node tests/js/test-deleted-saves.js (real-data pass: node tests/run-all.js --real)

// WHAT: A working browser-storage stand-in. WHY: The module keeps its list there when the helper isn't running.
const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
const D = require('../../web/deleted-saves.js');
const M = require('../../web/model.js');
const U = require('../../web/att-update.js');
require('../../web/history.js');
const H = globalThis.AttHistory;
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};

// WHAT: A minimal saved character on ATT version v. WHY: Enough for buildModel (same shape as test-att-update.js).
const saved = (name, v, p, t) => ({ name, class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance', lastUpdated: 4000, attVersion: v, global: { progress: p, total: t } });
// WHAT: Grin has one save the player doesn't want on the chart (ts 2000: 14,370 / 14,699, the real Retail test case's numbers), and it
//       is the save where ATT's version changed to 5.5.9. Pal's history is an object keyed by ts, as the served merge
//       (merge.js) gives it, and out of order. Saved `characters` numbers are what the Table shows.
const data = {
	characters: { 'Grin-Realm': saved('Grin', '5.5.9', 5960, 6000), 'Pal-Realm': saved('Pal', '5.5.9', 100, 1000) },
	history: {
		'Grin-Realm': [
			{ ts: 1000, p: 5886, t: 5954, v: '5.5.8' }, { ts: 2000, p: 14370, t: 14699, v: '5.5.9' },
			{ ts: 3000, p: 5950, t: 5990 }, { ts: 4000, p: 5960, t: 6000 },
		],
		'Pal-Realm': { 3000: { ts: 3000, p: 100, t: 1000 }, 1000: { ts: 1000, p: 90, t: 1000 } },
	},
};
const snapshot = JSON.stringify(data);
const GRIN_SAVE = { key: 'Grin-Realm', id: '2000', name: 'Grin', p: 14370, total: 14699, t: 2000000 };

// ------------------------------------------------------------------------------------------------
// Pure filter
// ------------------------------------------------------------------------------------------------

D._set({});
eq('nothing deleted: same object', D.filter(data, 'retail') === data, true);
const list = { 'Grin-Realm': { 2000: { name: 'Grin' } } };
let f = D.filter(data, 'retail', list);
eq('deleted save removed from history', f.history['Grin-Realm'].map(s => s.ts), [1000, 3000, 4000]);
eq('its recorded ATT version moves to the next kept save', f.history['Grin-Realm'].map(s => s.v || null), ['5.5.8', '5.5.9', null]);
eq('other characters untouched', f.history['Pal-Realm'] === data.history['Pal-Realm'], true);
eq('Table records (characters) are the same object', f.characters === data.characters, true);
eq('original data not changed', JSON.stringify(data), snapshot);
// WHAT: A kept save with its own version keeps it. WHY: Only an untagged save inherits a deleted save's version.
f = D.filter({ history: { A: [{ ts: 1, p: 1, t: 9, v: 'a' }, { ts: 2, p: 2, t: 9, v: 'b' }, { ts: 3, p: 3, t: 9, v: 'c' }] } }, 'x', { A: { 2: {} } });
eq('own version wins over a carried one', f.history.A.map(s => s.v), ['a', 'c']);
// WHAT: Very early saves have only a date `d`; their id is that date (the merge's key too).
f = D.filter({ history: { A: [{ d: '2026-11-01', p: 1, t: 9 }, { d: '2026-11-02', p: 2, t: 9 }] } }, 'x', { A: { '2026-11-01': {} } });
eq('date-only save deleted by its date', f.history.A.map(s => s.d), ['2026-11-02']);
eq('model point id = the save key', M.buildModel(data, 'continent', 'name').chars.find(c => c.name === 'Grin').history.map(p => p.id), ['1000', '2000', '3000', '4000']);

// ------------------------------------------------------------------------------------------------
// Delete through the card's button: per tab, saved to browser storage, everything History-based skips it
// ------------------------------------------------------------------------------------------------

// WHAT: A stand-in for a clicked element carrying the given data attributes.
const click = (attr, dataset) => D.handleClick({ closest: sel => sel === `[${attr}]` ? { dataset } : null }, 'retail');
(async () => {
	await D.init(null, false);
	const before = M.buildModel(D.filter(data, 'retail'), 'continent', 'name');
	eq('delete click handled', click('data-ds-del', { dsDel: JSON.stringify(GRIN_SAVE) }), true);
	eq('listed for its tab', D.list('retail').map(e => [e.key, e.id, e.p, e.total]), [['Grin-Realm', '2000', 14370, 14699]]);
	eq('other tab unaffected', [D.list('forever').length, D.filter(data, 'forever') === data], [0, true]);
	eq('kept in browser storage', Object.keys(JSON.parse(store['attsum.deletedSaves']).tabs.retail['Grin-Realm']), ['2000']);

	const after = M.buildModel(D.filter(data, 'retail'), 'continent', 'name');
	const grin = m => m.chars.find(c => c.name === 'Grin');
	// WHAT: The hover card's trend line draws ch.history (app.js sparkline) and its gains come from ch.trend.
	eq('trend line skips it', grin(after).history.map(p => p.progress), [5886, 5950, 5960]);
	eq('trend gains skip it', grin(after).trend.session.from.progress, 5950);
	eq('trend line had it before', grin(before).history.length, 4);
	// WHAT: Update size. Before: 5,954 -> 14,699 (the deleted save). After: 5,954 -> 5,990, the next kept save.
	eq('update size before', [before.attUpdate.character, before.attUpdate.delta], ['Grin', 8745]);
	eq('update size skips it', [after.attUpdate.character, after.attUpdate.delta], ['Grin', 36]);
	eq('update note', U.noteText(after.attUpdate).startsWith(`ATT 5.5.9 changed Grin's total by +36`), true);
	// WHAT: The Table's numbers come from characters, untouched.
	eq('Table unchanged', [grin(after).global, after.totalRow.cells.map(c => c && c.progress)], [grin(before).global, before.totalRow.cells.map(c => c && c.progress)]);

	// WHAT: Chart: Grin's line has 3 points, and the y scale no longer reaches 14,370.
	const store0 = { ...store };
	store['attsum.hist.retail'] = JSON.stringify({ measure: 'count' });
	const chart = m => H.html(m, 'retail', 900);
	const polyPoints = html => (html.match(/<polyline[^>]*points="([^"]+)"/g) || []).map(p => p.match(/points="([^"]+)"/)[1].split(' ').length);
	const yLabels = html => [...html.matchAll(/<text class="axis" x="\d+" y="[\d.]+" text-anchor="end">([^<]+)</g)].map(m => Number(m[1].replace(/\D/g, '')));
	eq('chart series before: 4 + 2 points', polyPoints(chart(before)), [4, 2]);
	eq('chart series skip it: 3 + 2 points', polyPoints(chart(after)), [3, 2]);
	eq('chart scale before reaches the deleted save', Math.max(...yLabels(chart(before))) >= 14370, true);
	eq('chart rescales without it', [yLabels(chart(after)).length > 2, Math.max(...yLabels(chart(after))) < 14370], [true, true]);
	// WHAT: The line under the chart, collapsed, then shown with Undo.
	eq('line under the chart', /1 save deleted · <a data-ds-show>Show<\/a>/.test(chart(after)), true);
	eq('show click handled', click('data-ds-show', {}), true);
	eq('shown list has Undo', /data-ds-undo="Grin-Realm" data-ds-id="2000">Undo</.test(chart(after)), true);
	// WHAT: The list's numbers: percent cut (not rounded) to two decimals, as on the chart, and the save's date and time.
	const when = new Date(GRIN_SAVE.t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
	eq('shown list: numbers and time', [chart(after).includes(`${(14370).toLocaleString()} / ${(14699).toLocaleString()} 97.76%<`), chart(after).includes(`<span class="d">${when}</span>`)], [true, true]);
	eq('card hint in the controls', /click a dot to see or delete that save/.test(chart(after)), true);

	// WHAT: Reload: a fresh init reads the list back from browser storage.
	D._set({});
	await D.init(null, false);
	eq('survives a reload', D.list('retail').map(e => e.id), ['2000']);

	// WHAT: Undo brings the save back everywhere.
	eq('undo click handled', click('data-ds-undo', { dsUndo: 'Grin-Realm', dsId: '2000' }), true);
	eq('list empty after undo', [D.list('retail').length, JSON.parse(store['attsum.deletedSaves']).tabs], [0, {}]);
	eq('filter is a no-op again', D.filter(data, 'retail') === data, true);
	const undone = M.buildModel(D.filter(data, 'retail'), 'continent', 'name');
	eq('undo: trend line back', grin(undone).history.length, 4);
	eq('undo: update size back', undone.attUpdate.delta, 8745);
	eq('undo: chart series back', polyPoints(chart(undone)), [4, 2]);
	eq('undo: no line under the chart', /saves? deleted/.test(chart(undone)), false);
	eq('bad delete payload ignored', click('data-ds-del', { dsDel: '{"key":1}' }), false);
	Object.keys(store).forEach(k => delete store[k]); Object.assign(store, store0);

	// --------------------------------------------------------------------------------------------
	// Real data (GAH_SAVED, see real-data.js): delete a middle save of the character with the most saves.
	// --------------------------------------------------------------------------------------------
	const real = require('./real-data.js')();
	if (real && real.characters && real.history) {
		const rm = M.buildModel(real, 'continent', 'name');
		const ch = rm.chars.filter(c => c.history.length >= 3).sort((a, b) => b.history.length - a.history.length)[0];
		if (ch) {
			const mid = ch.history[Math.floor(ch.history.length / 2)];
			const fm = M.buildModel(D.filter(real, 'forever', { [ch.key]: { [mid.id]: {} } }), 'continent', 'name');
			const fch = fm.chars.find(c => c.key === ch.key);
			eq('real: one save fewer for that character', fch.history.length, ch.history.length - 1);
			eq('real: that save is gone', fch.history.some(p => p.id === mid.id), false);
			eq('real: other characters keep their history', fm.chars.filter(c => c.key !== ch.key).map(c => c.history.length),
				rm.chars.filter(c => c.key !== ch.key).map(c => c.history.length));
			eq('real: Table total unchanged', fm.totalRow.cells.map(c => c && c.progress), rm.totalRow.cells.map(c => c && c.progress));
			console.log(`real: deleted 1 of ${ch.history.length} saves of one character; chart and trend follow, Table unchanged`);
		}
	}

	console.log(`${pass} passed, ${fail} failed`);
	process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
