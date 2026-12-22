// Tests: the estimates' accuracy record (web/accuracy.js, PRD-001 issue #6): storing one pending check per character
// per save, detecting the next real save, judging each predicted thing per list and overall, the "played" flag, old
// flight path spellings, a new save without lists, the 10-check cap, the hover card summary, and the whole path from
// estimate.js to a check.
// Usage: node tests/js/test-accuracy.js
const A = require('../../web/accuracy.js');
const E = require('../../web/estimate.js');
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const fresh = () => ({ pending: {}, checks: {} });

// WHAT: A character saved at t=1000 with 100 collected overall, and an estimate of +3: v:1 on zone 1 and dungeon 50,
//       pet:2 on zone 1. Its next save (t=2000) has 104 collected and still lists pet:2.
const raw1 = { lastUpdated: 1000, global: { progress: 100, total: 900 }, missing: { z: { 1: '0,v:1;0,pet:2' }, i: { 50: '0,v:1' } } };
const est1 = { estimable: true, overall: 3, keyLists: { 'v:1': ['z:1', 'i:50'], 'pet:2': ['z:1'] } };
const raw2 = { lastUpdated: 2000, global: { progress: 104, total: 900 }, missing: { z: { 1: '0,pet:2;0,q:9' } } };

// ------------------------------------------------------------------------------------------------
// Storing
// ------------------------------------------------------------------------------------------------
let st = fresh();
eq('estimate stored as pending', [A.record(st, 'c', raw1, est1), st.pending.c], [true, { base: 1000, saved: 100, gain: 3, keys: est1.keyLists }]);
eq('same estimate again: no change', A.record(st, 'c', raw1, est1), false);
const est1b = { estimable: true, overall: 1, keyLists: { 'v:1': ['z:1'] } };
eq('newer estimate for the same save replaces it', [A.record(st, 'c', raw1, est1b), st.pending.c.gain], [true, 1]);
eq('no gain: nothing stored', A.record(fresh(), 'c', raw1, { estimable: true, overall: 0, keyLists: {} }), false);
eq('not estimable: nothing stored', A.record(fresh(), 'c', raw1, { estimable: false, overall: 0 }), false);

// ------------------------------------------------------------------------------------------------
// Detecting the next save and judging it
// ------------------------------------------------------------------------------------------------
st = fresh(); A.record(st, 'c', raw1, est1);
eq('same save: no check yet', A.check(st, 'c', raw1), false);
eq('new save: checked', A.check(st, 'c', raw2), true);
eq('pending dropped after the check', st.pending.c, undefined);
const c = st.checks.c[0];
eq('confirmed per list and overall', [c.predicted, c.confirmed, c.lists], [3, 2, { 'z:1': { predicted: 2, confirmed: 1 }, 'i:50': { predicted: 1, confirmed: 1 } }]);
eq('wrong things listed', c.wrong, ['pet:2']);
eq('overall est vs scan, played', [c.est, c.scanned, c.played, c.base, c.scan], [103, 104, true, 1000, 2000]);
// WHAT: A scan equal to the estimate isn't "played".
st = fresh(); A.record(st, 'c', raw1, est1); A.check(st, 'c', Object.assign({}, raw2, { global: { progress: 103, total: 900 } }));
eq('scan = estimate: not played', st.checks.c[0].played, false);
// WHAT: The things on the outside-any-row list are checked too.
st = fresh(); A.record(st, 'c', raw1, { estimable: true, overall: 1, keyLists: { 'v:7': ['o'] } });
A.check(st, 'c', { lastUpdated: 2000, global: { progress: 101 }, missing: { z: {}, o: '0,v:7' } });
eq('outside list: still listed = wrong', [st.checks.c[0].confirmed, st.checks.c[0].wrong], [0, ['v:7']]);
// WHAT: A flight path the old save spelled "flightpathID:" and the new one "f:" is still missing, not confirmed.
st = fresh(); A.record(st, 'c', raw1, { estimable: true, overall: 1, keyLists: { 'flightpathID:45': ['z:4'] } });
A.check(st, 'c', { lastUpdated: 2000, global: { progress: 101 }, missing: { z: { 4: '0,f:45' } } });
eq('flight path spellings are the same thing', st.checks.c[0].confirmed, 0);
// WHAT: A new save without lists can't be judged: the check is dropped, not counted.
st = fresh(); A.record(st, 'c', raw1, est1);
eq('new save without lists: dropped', [A.check(st, 'c', { lastUpdated: 2000, global: { progress: 104 } }), st.pending.c, st.checks.c], [true, undefined, undefined]);
// WHAT: Only the last 10 checks are kept.
st = fresh();
for (let i = 1; i <= 12; i++) {
	A.record(st, 'c', Object.assign({}, raw1, { lastUpdated: i * 100 }), est1);
	A.check(st, 'c', Object.assign({}, raw2, { lastUpdated: i * 100 + 50 }));
}
eq('10 checks kept, newest last', [st.checks.c.length, st.checks.c[9].scan], [A._t.MAX_CHECKS, 1250]);

// ------------------------------------------------------------------------------------------------
// Summary (hover card numbers)
// ------------------------------------------------------------------------------------------------
st = fresh();
eq('nothing to show', A.summary(st, 'c'), null);
A.record(st, 'c', raw1, est1);
eq('pending only', A.summary(st, 'c'), { checks: 0, predicted: 0, confirmed: 0, rate: null, last: null, pending: 3 });
A.check(st, 'c', raw2);
A.record(st, 'c', raw2, { estimable: true, overall: 1, keyLists: { 'pet:2': ['z:1'] } });
A.check(st, 'c', { lastUpdated: 3000, global: { progress: 106 }, missing: { z: { 1: '0,q:9' } } });
const s = A.summary(st, 'c');
eq('two checks: 3 of 4 confirmed', [s.checks, s.confirmed, s.predicted, s.rate, s.pending, s.last.scan], [2, 3, 4, 0.75, 0, 3000]);
eq('another character is separate', A.summary(st, 'other'), null);

// ------------------------------------------------------------------------------------------------
// From estimate.js to a check
// ------------------------------------------------------------------------------------------------
// WHAT: A real estimate (zone 1 inside continent 9) feeds the record; the next save confirms it.
const alt = {
	lastUpdated: 1000, attVersion: '5.5.8', mode: 'Mage Unique Mode', filters: [1], global: { progress: 50, total: 500 },
	zones: { 9: { level: 'continent' }, 1: { level: 'zone', parentMapID: 9 } },
	missing: { z: { 1: '0,v:333;0,q:5' } },
};
const est = E.estimateCharacter(alt, { start: 500, entries: [{ ts: 2000, k: 'Transmog', id: 333 }] }, {});
eq('estimate gives the lists per thing', est.keyLists, { 'v:333': ['z:1'] });
st = fresh(); A.record(st, 'forever|Alt', alt, est);
A.check(st, 'forever|Alt', Object.assign({}, alt, { lastUpdated: 3000, global: { progress: 51, total: 500 }, missing: { z: { 1: '0,q:5' } } }));
eq('end to end: confirmed, estimate equal to scan', [st.checks['forever|Alt'][0].confirmed, st.checks['forever|Alt'][0].played], [1, false]);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
