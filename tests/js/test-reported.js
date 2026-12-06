// WHAT: Tests for web/reported.js's pure parts.
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const R = require('../../web/reported.js');
let pass = 0, fail = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); ok ? pass++ : fail++; if (!ok) console.log('FAIL', n, JSON.stringify(g), 'want', JSON.stringify(w)); };
const items = {
	10: { n: 'Signet B', q: 3 }, 11: { n: 'Signet A', q: 4, from: [] }, 12: { n: 'Sourced', from: ['World Drop'] },
	13: { n: 'Goggles', q: 0, from: 'X > Y' }, 14: { q: 1 },
};
eq('unsourced: no/empty from, named only', R.unsourced(items, {}).map(x => x.id), [11, 10]);
eq('count all', R.notReported(items), 2);
R._set({ 10: 1 });
eq('one marked: 1 not reported', R.notReported(items), 1);
eq('reported listed last', R.unsourced(items).map(x => x.id + (x.reported ? '*' : '')), ['11', '10*']);
eq('summary line', R.summaryHtml(items).replace(/<[^>]+>/g, '').trim(), "2 items not in ATT's sources, 1 not reported Review…");
eq('copy text: not reported only', R.reportText(items), 'Signet A (item 11) https://www.wowhead.com/forever/item=11');
R._set({ 10: 1, 11: 1 });
eq('all reported', R.summaryHtml(items).includes('all reported'), true);
eq('none unsourced: no line', R.summaryHtml({ 1: { n: 'x', from: ['a'] } }), '');
// WHAT: A new unsourced item later: "1 not reported".
items[15] = { n: 'New Ring', q: 2 };
eq('new item appears as 1 not reported', R.notReported(items), 1);
console.log(`${pass} passed, ${fail} failed`);
