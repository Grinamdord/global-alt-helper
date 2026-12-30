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
// Issue #18: one line per ATT setting
// ------------------------------------------------------------------------------------------------
const M = require('../../web/model.js');
const DAY = 86400;
// WHAT: Saved history entries as the addon writes them: day n, p of t, mode, expansions.
const save = (n, p, t, m, x) => Object.assign({ ts: n * DAY, p, t }, m === undefined ? {} : { m, x });
const modelOf = (list, extra) => M.buildModel({ characters: { 'Grin-R': Object.assign({ name: 'Grin', class: 'Mage', classFile: 'MAGE', race: 'Human', faction: 'Alliance', global: { progress: 1, total: 2 } }, extra) }, history: { 'Grin-R': list } });
const names = m => H._t.linesOf(m.chars[0]).map(l => l.name + ': ' + l.points.map(p => p.progress).join(','));
const SOLO = 'Solo |cff3fc7ebMage|r Unique Mode', ACC = '|cff00CCFFAccount|r Unique Mode';
eq('lines: no settings recorded = one plain line', names(modelOf([save(1, 1, 9), save(2, 2, 9)])), ['Grin: 1,2']);
eq('lines: one setting = one plain line', names(modelOf([save(1, 1, 9, SOLO, 'all'), save(2, 2, 9, SOLO, 'all')])), ['Grin: 1,2']);
const mixed = modelOf([save(1, 10, 900), save(2, 20, 900, SOLO, 'all'), save(3, 5, 90, SOLO, 'MID'), save(4, 30, 900, SOLO, 'all'), save(5, 6, 90, SOLO, 'MID,TLT')]);
eq('lines: split by expansions, older saves apart, newest first', names(mixed), ['Grin · Midnight only: 5,6', 'Grin · all expansions: 20,30', 'Grin · older saves: 10']);
eq('lines: same expansions, named by mode', names(modelOf([save(1, 1, 9, SOLO, 'all'), save(2, 2, 9, ACC, 'all'), save(3, 3, 9, ACC, 'MID'), save(4, 4, 9, SOLO, 'MID')])),
	['Grin · Solo Mage Unique Mode, Midnight only: 4', 'Grin · Account Unique Mode, Midnight only: 3', 'Grin · Account Unique Mode: 2', 'Grin · Solo Mage Unique Mode: 1']);
eq('lines: a level-up starts no new line', names(modelOf([save(1, 1, 9, 'Level 9 ' + SOLO, 'all'), save(2, 2, 9, 'Level 10 ' + SOLO, 'all')])), ['Grin: 1,2']);
const expOf = x => modelOf([save(1, 1, 9, SOLO, x)]).chars[0].history[0].settings.exp;
eq('expansion names', ['all', '', 'Classic,MID', 'Classic,TBC,Wrath,Cata,MoP,WoD,BfA,SL,DF,TWW,MID', 'Classic,TBC,Wrath,Cata'].map(expOf),
	['all expansions', 'no expansions', 'Classic, Midnight only', 'all but Legion', 'Classic, TBC, Wrath, Cata']);
// WHAT: The hover card's progress: older saves count, saves with a known other setting don't (user, 2026-12-29).
eq('trend across the break', [modelOf([save(1, 10, 900), save(2, 20, 900, SOLO, 'all')]).chars[0].trend.all.gain, mixed.chars[0].trend.hist.map(p => p.progress)], [10, [10, 5, 6]]);

store['attsum.hist.t'] = '{"measure":"count"}';
const drawn = () => (H.html(mixed, 't', 900).match(/<circle class="end"/g) || []).length;
eq('chart: three lines, two of them drawn with a line', [drawn(), H.html(mixed, 't', 900).match(/<polyline/g).length], [3, 2]);
// WHAT: A click on the n-th legend entry, with the attributes the page gave it.
const chipClick = n => {
	const tag = [...H.html(mixed, 't', 900).matchAll(/<a class="chip[^>]*>/g)][n][0].replace(/&quot;/g, '"');
	const at = (name, end) => (tag.match(new RegExp(`data-hist-${name}="(.*?)"${end}`)) || [])[1];
	click({ histToggle: at('toggle', ' data-'), histChar: at('char', ' data-'), histLines: at('lines', ' title') });
};
chipClick(0);
eq('legend: one line hidden', drawn(), 2);
click({ histHide: '["Grin-R"]' });
eq('legend: hiding the character hides every line', drawn(), 0);
chipClick(1);
eq('legend: one line shown alone', drawn(), 1);
store['attsum.hist.t'] = '{"measure":"count","hidden":["Grin-R"]}';
eq('legend: a character hidden before stays hidden with new lines', drawn(), 0);

// WHAT: The tooltip lists only the line in use at that moment; so does the range's left edge.
const lines3 = H._t.buildSeries(mixed, { range: 'all', measure: 'count', hidden: new Set() }).series;
const shown = n => lines3.map(s => H._t.valueAt(s, n * DAY * 1000)).filter(Boolean).map(p => p.v);
eq('tooltip: the line in use', [1, 2, 3, 4, 5].map(shown), [[10], [20], [5], [30], [6]]);
const ranged = H._t.buildSeries(mixed, { range: '1', measure: 'count', hidden: new Set() }).series;
eq('range: only the line in use before it is carried in', ranged.map(s => s.pts.map(p => p.v)), [[5, 6], [30], []]);
const typed = modelOf([save(1, 1, 9)]);
typed.filter = { byTypes: true };
typed.chars[0].history = [];
eq('type filter without counts: says why', /no save has counts per type yet/.test(H.html(typed, 't', 900)), true);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
