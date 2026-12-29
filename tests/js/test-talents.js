// Tests for the GearQuest spec check (issue #7): talents.js specMismatch, every draft build's gqSpecs, and
// talents-view.js specWarning. Usage: node tests/js/test-talents.js
// WHAT: talents-view.js and forever-builds.js are browser scripts (they attach to window); this runs them in Node by
//       pointing window at globalThis and stubbing the localStorage they read on load.
// WHY:  The warning's slot choice and draft fallback live in the view; testing it here beats only eyeballing it.
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

const T = require('../../web/talents.js');
const { SPEC_KINDS } = require('../../web/crafting-view.js');
// WHAT: Browser globals the view scripts expect. WHY: forever-builds.js writes window.ATT_TALENT_BUILDS; talents-view.js
//       reads root.AttTalents and localStorage when it loads.
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.AttTalents = T;
require('../../web/talents/forever-builds.js');
require('../../web/talents-view.js');
const V = globalThis.AttTalentView;
const BUILDS = globalThis.ATT_TALENT_BUILDS;

// 1–5. specMismatch: match, mismatch, a build fitting several specs, and unknown sides → no warning.
check('match → null', T.specMismatch(['protection'], 'protection') === null);
const mm = T.specMismatch(['protection'], 'arms');
check('mismatch → want/have', mm && mm.have === 'arms' && mm.want.join() === 'protection', mm);
check('second of several specs matches', T.specMismatch(['feral', 'bear'], 'bear') === null);
check('no build specs → null', T.specMismatch(undefined, 'arms') === null && T.specMismatch([], 'arms') === null);
check('no GearQuest spec → null', T.specMismatch(['protection'], null) === null && T.specMismatch(['protection'], '') === null);

// 6. Every draft build names at least one spec, and only GearQuest spec ids its class has.
for (const [cls, list] of Object.entries(BUILDS)) {
	for (const b of list) {
		const known = Object.keys(SPEC_KINDS[cls] || {});
		const ok = Array.isArray(b.gqSpecs) && b.gqSpecs.length > 0 && b.gqSpecs.every(s => known.includes(s));
		check(`${b.id} gqSpecs are ${cls} GearQuest specs`, ok, b.gqSpecs);
	}
}

// 7–13. specWarning on the active slot.
const KEY = 'Rawrrior-Realm';
const plansWith = (assign, builds) => V._test.setPlans({ assignments: { [KEY]: assign }, builds: builds || {} });

plansWith({ primary: 'warrior-prot' });
const w = V.specWarning(KEY, 'WARRIOR', { active: 1 }, 'arms');
check('prot build vs GearQuest arms → warning naming both', /Arms/.test(w) && /Protection/.test(w) && /GearQuest's options/.test(w), w);
check('default class is tl-warn', /^<div class="tl-warn">/.test(w), w);
check('Crafting panel passes its own class', /^<div class="cr-warn">/.test(V.specWarning(KEY, 'WARRIOR', { active: 1 }, 'arms', 'cr-warn')));
check('prot build vs GearQuest protection → none', V.specWarning(KEY, 'WARRIOR', { active: 1 }, 'protection') === '');
check('GearQuest not checked (no spec) → none', V.specWarning(KEY, 'WARRIOR', { active: 1 }, null) === '');
check('no talents recorded yet → primary slot used', /Protection/.test(V.specWarning(KEY, 'WARRIOR', undefined, 'arms')));

plansWith({ primary: 'warrior-arms', secondary: 'warrior-prot' });
check('secondary active → compares the secondary build', /Protection/.test(V.specWarning(KEY, 'WARRIOR', { active: 2, numGroups: 2 }, 'arms')));
check('primary active → arms build matches arms', V.specWarning(KEY, 'WARRIOR', { active: 1, numGroups: 2 }, 'arms') === '');

plansWith({});
check('no build chosen → none', V.specWarning(KEY, 'WARRIOR', { active: 1 }, 'arms') === '');

// 14. A saved edit of a draft (full copy, no gqSpecs) falls back to the draft's specs.
const editedProt = { id: 'warrior-prot', cls: 'WARRIOR', name: 'My prot', edited: true, points: [] };
plansWith({ primary: 'warrior-prot' }, { 'warrior-prot': editedProt });
check('edited draft uses the draft\'s gqSpecs', /Protection/.test(V.specWarning(KEY, 'WARRIOR', { active: 1 }, 'arms')));

// 15. A build made from scratch has no gqSpecs → never warns.
const custom = { id: 'custom-1', cls: 'WARRIOR', name: 'Mine', points: [] };
plansWith({ primary: 'custom-1' }, { 'custom-1': custom });
check('custom build → none', V.specWarning(KEY, 'WARRIOR', { active: 1 }, 'arms') === '');

// 16. mismatchChipHtml: counts only real clashes, names both specs, and is empty when nothing clashes.
globalThis.ATT_TALENT_TREES = { WARRIOR: { trees: [] } };
const warrior = name => ({ key: name + '-Realm', name, classFile: 'WARRIOR', color: '#fff', raw: { talents: { active: 1 } } });
const chipModel = specs => ({ chars: Object.keys(specs).map(warrior),
	crafting: { upgrades: Object.fromEntries(Object.entries(specs).map(([n, spec]) => [n + '-Realm', { spec }])) } });
V._test.setPlans({ assignments: { 'Aa-Realm': { primary: 'warrior-prot' }, 'Bb-Realm': { primary: 'warrior-prot' }, 'Cc-Realm': { primary: 'warrior-prot' } }, builds: {} });
const chip = V.mismatchChipHtml(chipModel({ Aa: 'arms', Bb: 'protection', Cc: null, Dd: 'arms' }));
check('chip counts one clash', /1 GearQuest spec doesn't match/.test(chip), chip);
check('chip lists only the clashing character, both specs', /data-tl-page="Aa-Realm"/.test(chip) && !/Bb|Cc|Dd/.test(chip) && /GearQuest: Arms, build: Protection/.test(chip), chip);
check('chip plural', /2 GearQuest specs don't match/.test(V.mismatchChipHtml(chipModel({ Aa: 'arms', Bb: 'fury' }))));
check('no clash → no chip', V.mismatchChipHtml(chipModel({ Bb: 'protection' })) === '');
check('no crafting data → no chip', V.mismatchChipHtml({ chars: [warrior('Aa')] }) === '');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
