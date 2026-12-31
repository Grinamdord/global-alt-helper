// WHAT: Tests for the History legend's Group by switch (web/history.js): rows per race, faction or class.
// WHY:  Regrouping must move every character to the right row, keep the lines as they are, and survive a reload.
const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
require('../../web/history.js');
const H = globalThis.AttHistory;
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
// WHAT: Four characters in the table's order (faction, then race). WHY: The two Mages are not next to each other.
const ch = (name, faction, race, cls) => ({ key: name, name, faction, race, raceName: race, classFile: cls.toUpperCase(), className: cls, color: '#123456',
	history: [1, 2].map(n => ({ t: n * 86400000, progress: n * 10, total: 100, percent: n * 10 })) });
const model = { chars: [ch('Ann', 'Alliance', 'Human', 'Warrior'), ch('Bea', 'Alliance', 'Gnome', 'Mage'), ch('Cid', 'Horde', 'Orc', 'Warrior'), ch('Dot', 'Horde', 'Troll', 'Mage')] };
const page = () => H.html(model, 't', 900);
// WHAT: Legend rows as "group: characters", read from the generated HTML.
const rows = html => html.split('<div class="hist-race">').slice(1).map(r =>
	r.match(/title="(?:Show|Hide) every ([^"]+)"/)[1] + ': ' + [...r.matchAll(/data-hist-toggle="([^"]+)"/g)].map(m => m[1]).join(','));
const lines = html => html.match(/<polyline[^>]*>/g);
// WHAT: A stand-in for a clicked link carrying the given data attributes.
const click = dataset => H.handleClick({ closest: () => ({ dataset }) }, 't');

const before = page();
eq('default: by race', rows(before), ['Human: Ann', 'Gnome: Bea', 'Orc: Cid', 'Troll: Dot']);
eq('group click handled', click({ histGroup: 'faction' }), true);
eq('by faction', rows(page()), ['Alliance: Ann,Bea', 'Horde: Cid,Dot']);
click({ histGroup: 'class' });
eq('by class, alphabetical', rows(page()), ['Mage: Bea,Dot', 'Warrior: Ann,Cid']);
eq('lines unchanged by grouping', lines(page()), lines(before));
click({ histHide: '["Bea","Dot"]' });
eq('hiding a group keeps the grouping', [rows(page()).length, lines(page()).length], [2, 2]);
store['attsum.hist.t'] = '{"group":"bogus"}';
eq('unknown saved grouping: race', rows(page()).length, 4);
// WHAT: The chart's title says when the Filter bar (filter.js model.filter) filters its lines. WHY: PRD-003 story 12.
const title = () => page().match(/<h2 class="hist-title">([^<]*)</)[1];
store['attsum.hist.t'] = '{"measure":"pct"}';
eq('title: ATT overall without a filter', title(), 'Overall completion (ATT %)');
model.filter = { active: true, byRows: true };
eq('title: filtered', title(), 'Total of shown rows (%)');
store['attsum.hist.t'] = '{"measure":"count"}';
eq('title: filtered count', title(), 'Items collected (total of shown rows)');
model.filter = { active: true, byRows: false, byTypes: true };
eq('title: only types unticked', title(), 'Items collected (total of ticked types)');
delete model.filter;

// ------------------------------------------------------------------------------------------------
// One ATT setting at a time (issue #18; the picker and matching old saves by their total: user, 2026-12-31)
// ------------------------------------------------------------------------------------------------
const M = require('../../web/model.js');
const DAY = 86400;
// WHAT: Saved history entries as the addon writes them: day n, p of t, mode, expansions.
const save = (n, p, t, m, x) => Object.assign({ ts: n * DAY, p, t }, m === undefined ? {} : { m, x });
// WHAT: A model of several characters: { name: [class, saves] }.
const modelOfAll = all => M.buildModel({
	characters: Object.fromEntries(Object.entries(all).map(([name, [cls]]) => [name + '-R', { name, class: cls, classFile: cls.toUpperCase(), race: 'Human', faction: 'Alliance', global: { progress: 1, total: 2 } }])),
	history: Object.fromEntries(Object.entries(all).map(([name, [, list]]) => [name + '-R', list])) });
const modelOf = list => modelOfAll({ Grin: ['Mage', list] });
const labels = m => H._t.settingsList(m).map(s => s.label);
// WHAT: The lines drawn on the n-th setting of the picker: "name: collected,...".
const shownOn = (m, n) => H._t.buildSeries(m, { range: 'all', measure: 'count', hidden: new Set(), setting: H._t.settingsList(m)[n].id }).series
	.map(s => s.name + ': ' + s.points.map(p => p.progress).join(','));
// WHAT: ATT's own labels: a Solo mode is written as the class. WHY: Read from ATT's GetModeString and the real saves.
const MAGE = '|cff3fc7ebMage|r Unique Mode', PRIEST = '|cffffffffPriest|r Unique Mode', ACC = '|cff00CCFFAccount|r Unique Mode';
const hasPicker = m => H.html(m, 't', 900).includes('data-hist-setting');

const plain = modelOf([save(1, 1, 9), save(2, 2, 9)]);
eq('no settings recorded: one line, no picker', [labels(plain), shownOn(plain, 0), hasPicker(plain)], [['Unknown'], ['Grin: 1,2'], false]);
const joined = modelOf([save(1, 1, 900), save(2, 2, 960), save(3, 3, 1040), save(4, 4, 1040, MAGE, 'all')]);
eq('old saves join by total, step by step past 10%', [labels(joined), shownOn(joined, 0), hasPicker(joined)], [['All expansions'], ['Grin: 1,2,3,4'], false]);
eq('a joined save is marked as a guess, a recorded one is not', joined.chars[0].history.map(p => !!p.settings.guessed), [true, true, true, false]);
const two = modelOfAll({ Grin: ['Mage', [save(1, 1, 900, MAGE, 'all')]], Pia: ['Priest', [save(1, 2, 800, PRIEST, 'all')]] });
eq('two classes share one Solo setting', [labels(two), shownOn(two, 0)], [['All expansions'], ['Grin: 1', 'Pia: 2']]);

const mixed = modelOf([save(1, 10, 900), save(2, 20, 900, MAGE, 'all'), save(3, 5, 90, MAGE, 'MID'), save(4, 30, 900, MAGE, 'all'), save(5, 4, 300), save(6, 6, 90, MAGE, 'MID,TLT')]);
eq('picker: all expansions first, unknown last', labels(mixed), ['All expansions', 'Midnight only', 'Unknown']);
eq('each setting shows its own saves under the plain name', [0, 1, 2].map(n => shownOn(mixed, n)), [['Grin: 10,20,30'], ['Grin: 5,6'], ['Grin: 4']]);
eq('same expansions: named by mode', labels(modelOf([save(1, 1, 9, MAGE, 'all'), save(2, 2, 99, ACC, 'all')])), ['Account Unique Mode, all expansions', 'Solo Unique Mode, all expansions']);
// WHAT: A save matching none of its own character's settings takes another character's. WHY: Three Retail characters' odd
//       saves have the total of the one save that did record its filter.
const other = modelOfAll({ Grin: ['Mage', [save(1, 1, 90, MAGE, 'Wrath'), save(2, 2, 900, MAGE, 'all')]], Pia: ['Priest', [save(1, 3, 91), save(2, 4, 905, PRIEST, 'all')]] });
eq('matched with another character', [labels(other), shownOn(other, 0), shownOn(other, 1)], [['All expansions', 'Wrath of the Lich King only'], ['Grin: 2', 'Pia: 4'], ['Grin: 1', 'Pia: 3']]);
const most = modelOfAll({ Grin: ['Mage', [save(9, 1, 90, MAGE, 'MID')]], Pia: ['Priest', [save(1, 3, 900, PRIEST, 'all')]], Quin: ['Priest', [save(1, 3, 900, PRIEST, 'all')]] });
eq('default: what most characters have, not the newest', [labels(most), shownOn(most, 0)], [['All expansions', 'Midnight only'], ['Pia: 3', 'Quin: 3']]);
eq('a level-up is no new setting', labels(modelOf([save(1, 1, 9, 'Level 9 ' + MAGE, 'all'), save(2, 2, 9, 'Level 10 ' + MAGE, 'all')])), ['All expansions']);
const expOf = x => modelOf([save(1, 1, 9, MAGE, x)]).chars[0].history[0].settings.exp;
eq('expansion names', ['all', '', 'Classic,MID', 'Classic,TBC,Wrath,Cata,MoP,WoD,BfA,SL,DF,TWW,MID', 'Classic,TBC,Wrath,Cata'].map(expOf),
	['all expansions', 'no expansions', 'Classic, Midnight only', 'all but Legion', 'Classic, TBC, Wrath, Cata']);
// WHAT: The hover card's progress counts matching old saves (user, 2026-12-29) and nothing counted another way.
eq('hover card progress', [joined.chars[0].trend.all.gain, mixed.chars[0].trend.hist.map(p => p.progress)], [3, [5, 6]]);

store['attsum.hist.t'] = '{"measure":"count"}';
const chart = () => H.html(mixed, 't', 900);
const drawn = () => (chart().match(/<circle class="end"/g) || []).length;
eq('one line per character', [drawn(), chart().match(/<polyline/g).length, hasPicker(mixed)], [1, 1, true]);
const picked = () => chart().match(/data-hist-setting="[^"]*" class="on"[^>]*>([^<]*)</)[1];
const before2 = picked();
eq('picking a setting is handled', click({ histSetting: H._t.settingsList(mixed)[1].id }), true);
eq('the pick is shown and survives other clicks', [before2, picked(), (click({ histRange: '30' }), picked())], ['All expansions', 'Midnight only', 'Midnight only']);
store['attsum.hist.t'] = '{"measure":"count","setting":"gone"}';
eq('a pick no save has any more: the default', picked(), 'All expansions');
click({ histToggle: 'Grin-R' });
eq('hidden on one setting is hidden on all', [drawn(), (click({ histSetting: 'unknown' }), drawn())], [0, 0]);
store['attsum.hist.t'] = '{"measure":"count"}';

const opts = (range, n) => ({ range, measure: 'count', hidden: new Set(), setting: H._t.settingsList(mixed)[n].id });
const line = H._t.buildSeries(mixed, opts('all', 0)).series[0];
eq('tooltip: the newest value by then', [0, 1, 2, 3, 4, 5].map(n => { const p = H._t.valueAt(line, n * DAY * 1000); return p && p.v; }), [null, 10, 20, 20, 30, 30]);
eq('range: ends at the setting\'s own last save, value before it carried in', H._t.buildSeries(mixed, opts('1', 0)).series[0].pts.map(p => [p.v, !!p.carried]), [[20, true], [30, false]]);
const typed = modelOf([save(1, 1, 9)]);
typed.filter = { byTypes: true };
typed.chars[0].history = [];
eq('type filter without counts: says why', /no save has counts per type yet/.test(H.html(typed, 't', 900)), true);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
