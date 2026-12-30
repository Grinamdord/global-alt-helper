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
eq('title: only types unticked = still ATT overall (issue #18)', title(), 'Items collected (ATT overall)');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
