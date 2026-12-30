// Tests for web/sets.js. Usage: node test-sets.js <path to sets.js>
const S = require('../../web/sets.js');
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// WHAT: Item maker: c 4 armour / 2 weapon, sc armour type, e slot, il item level, k collected, ap look.
let next = 1, nextLook = 10000;
// WHAT: Each test item gets its own look unless one is given. WHY: Items sharing a look now count each other as collected.
const it = (n, e, o = {}) => ({ n, e, c: o.c ?? 4, sc: o.sc ?? 1, q: o.q ?? 2, il: o.il ?? 10, rl: o.rl ?? 5, k: o.k ?? 0, ap: 'ap' in o ? o.ap : nextLook++, set: o.set });
const db = list => Object.fromEntries(list.map(x => [next++, x]));
const find = (sets, name) => sets.find(s => s.name === name);

check('stem', S.stemOf("Disciple's Gloves") === "Disciple's" && S.stemOf('Gloves') === null);
check('common words', S.commonWords(["The Postmaster's Tunic", "The Postmaster's Seal"]) === "The Postmaster's");

// 1. A no-bonus family: 3+ body slots qualifies; cloak and off-hand join; weapon and ring don't.
let sets = S.buildSets(db([
	it("Disciple's Gloves", 'HAND', { k: 2 }), it("Disciple's Boots", 'FEET'), it("Disciple's Vest", 'CHEST'), it("Disciple's Robe", 'ROBE'),
	it("Disciple's Cloak", 'CLOAK', { sc: 1 }), it("Disciple's Stein", 'HOLDABLE', { sc: 0, k: 1 }),
	it("Disciple's Sword", 'WEAPON', { c: 2, sc: 7 }), it("Disciple's Ring", 'FINGER', { sc: 0, ap: null }),
]));
let d = find(sets, "Disciple's");
check('family found', d && !d.bonus, sets.map(s => s.name));
check('extras joined, weapon/ring left out', d && d.pieces.length === 6, d && d.pieces.map(p => p.n));
check('counts: own + shared look collected', d && d.collected === 2 && d.total === 6, d && [d.collected, d.total]);
check('armour type', d && d.armor === 1);
check('slot order', d && d.pieces[0].e === 'CLOAK' && d.pieces[d.pieces.length - 1].e === 'HOLDABLE', d && d.pieces.map(p => p.e));

// 2. Chest + robe count as one slot: 2 real slots don't qualify.
sets = S.buildSets(db([it('Pair Vest', 'CHEST'), it('Pair Robe', 'ROBE'), it('Pair Boots', 'FEET')]));
check('chest+robe = one slot', !find(sets, 'Pair'), sets.map(s => s.name));

// 3. Same name, far item levels -> two sets; extras join the nearest.
sets = S.buildSets(db([
	it("Crusader's Helm", 'HEAD', { il: 20 }), it("Crusader's Boots", 'FEET', { il: 21 }), it("Crusader's Belt", 'WAIST', { il: 22 }),
	it("Crusader's Gauntlets", 'HAND', { il: 50 }), it("Crusader's Leggings", 'LEGS', { il: 52 }), it("Crusader's Armor", 'CHEST', { il: 55 }),
	it("Crusader's Cloak", 'CLOAK', { il: 51 }),
]));
const cr = sets.filter(s => s.name.startsWith("Crusader's"));
check('split by item level', cr.length === 2, cr.map(s => s.name));
check('level in name', cr.every(s => /item level/.test(s.name)), cr.map(s => s.name));
const high = cr.find(s => s.pieces.some(p => p.n === "Crusader's Armor"));
check('cloak joins the near set', high && high.pieces.some(p => p.n === "Crusader's Cloak"));

// 4. Two armour types under one name -> two sets named by type.
sets = S.buildSets(db([
	it('Brigade Helm', 'HEAD', { sc: 3 }), it('Brigade Boots', 'FEET', { sc: 3 }), it('Brigade Belt', 'WAIST', { sc: 3 }),
	it('Brigade Cap', 'HEAD', { sc: 2 }), it('Brigade Shoes', 'FEET', { sc: 2 }), it('Brigade Sash', 'WAIST', { sc: 2 }),
]));
check('split by armour type', find(sets, 'Brigade (Mail)') && find(sets, 'Brigade (Leather)'), sets.map(s => s.name));

// 5. Bonus sets: by set number, named by shared words; lookless ring listed but not counted; items not reused.
sets = S.buildSets(db([
	it("The Postmaster's Tunic", 'CHEST', { set: 81, k: 2 }), it("The Postmaster's Treads", 'FEET', { set: 81 }),
	it("The Postmaster's Band", 'FINGER', { set: 81, sc: 0, ap: null }),
	it("Lonely Dagger", 'WEAPON', { set: 9, c: 2 }),
]));
const pm = find(sets, "The Postmaster's");
check('bonus set', pm && pm.bonus && pm.setID === 81 && pm.pieces.length === 3);
check('ring listed, not counted', pm && pm.total === 2 && pm.collected === 1, pm && [pm.collected, pm.total]);
check('one-word name falls back to shared words', find(sets, 'Lonely Dagger'), sets.map(s => s.name));
check('bonus items not reused in families', !sets.some(s => !s.bonus && s.name.startsWith("The Postmaster's")));

// 5b. Several looks per slot (Forever Tier 0.5): split into styles by appearance order; weapons/cloak in every style.
const slots = ['HEAD', 'SHOULDER', 'CHEST', 'HAND', 'LEGS', 'FEET'];
const t05 = [];
slots.forEach((e, i) => {
	t05.push(it('Soulforge A' + e, e, { set: 1673, sc: 4, rl: 0, il: 60, ap: 100 + i, k: i === 0 ? 2 : 0 }));
	t05.push(it('Soulforge B' + e, e, { set: 1673, sc: 4, rl: 0, il: 60, ap: 900 + i }));
	t05.push(it('Soulforge C' + e, e, { set: 1673, sc: 4, rl: 0, il: 60, ap: 500 + i }));
});
t05.push(it('Soulforge Cape', 'CLOAK', { set: 1673, sc: 1, rl: 0, il: 60, ap: 50 }));
sets = S.buildSets(db(t05));
const styles = sets.filter(s => s.setID === 1673);
check('3 styles', styles.length === 3 && styles.every(s => / \(style \d of 3\)$/.test(s.name)), styles.map(s => s.name));
check('style 1 = lowest looks', styles[0] && styles[0].pieces.filter(p => p.e !== 'CLOAK').every(p => p.n.startsWith('Soulforge A')), styles[0] && styles[0].pieces.map(p => p.n));
check('style 2 = middle looks (C)', styles[1] && styles[1].pieces.filter(p => p.e !== 'CLOAK').every(p => p.n.startsWith('Soulforge C')));
check('cloak in every style', styles.every(s => s.pieces.some(p => p.e === 'CLOAK')));
check('no required level -> estimated from item level', styles[0] && styles[0].maxLevel === 55 && styles[0].levelGuessed === true, styles[0] && styles[0].maxLevel);
check('collected counted per style', styles[0] && styles[0].collected === 1 && styles[1].collected === 0);

// 5c. Two weapons in one slot are not styles; a spare chest in one slot isn't either.
sets = S.buildSets(db([it('Venomspitter', 'WEAPON', { set: 65, c: 2 }), it('Fang of the Crystal Spider', 'WEAPON', { set: 65, c: 2 })]));
check('weapon pair stays one set', sets.filter(s => s.setID === 65).length === 1, sets.map(s => s.name));
sets = S.buildSets(db([it('Bloodmail Hauberk', 'CHEST', { set: 7, sc: 3 }), it('Bloodmail Vest', 'CHEST', { set: 7, sc: 3 }),
	it('Bloodmail Belt', 'WAIST', { set: 7, sc: 3 }), it('Bloodmail Boots', 'FEET', { set: 7, sc: 3 })]));
check('spare chest stays one set', sets.filter(s => s.setID === 7).length === 1, sets.map(s => s.name));

sets = S.buildSets(db([
	it('Twin Helm', 'HEAD', { set: 8, sc: 3 }), it('Twin Belt', 'WAIST', { set: 8, sc: 3 }), it('Twin Boots', 'FEET', { set: 8, sc: 3 }),
	it('Twin Blade', 'WEAPON', { set: 8, c: 2 }), it('Twin Dirk', 'WEAPON', { set: 8, c: 2 }),
	it('Twin Band', 'FINGER', { set: 8, sc: 0, ap: null }), it('Twin Loop', 'FINGER', { set: 8, sc: 0, ap: null }),
	it('Twin Idol', 'TRINKET', { set: 8, sc: 0, ap: null }), it('Twin Charm', 'TRINKET', { set: 8, sc: 0, ap: null }),
]));
check('paired weapons/rings/trinkets are not styles', sets.filter(s => s.setID === 8).length === 1, sets.map(s => s.name));

// 5d. Names: shared end ("... of The Five Thunders"), and mixed PvP ranks.
sets = S.buildSets(db([it('Coif of The Five Thunders', 'HEAD', { set: 519, sc: 3 }), it('Kilt of The Five Thunders', 'LEGS', { set: 519, sc: 3 })]));
check('name from shared end', find(sets, 'The Five Thunders'), sets.map(s => s.name));
sets = S.buildSets(db([it("Champion's Silk Hood", 'HEAD', { set: 341 }), it("Legionnaire's Silk Robes", 'ROBE', { set: 341 }), it("Blood Guard's Silk Footwraps", 'FEET', { set: 341 })]));
check('PvP name from head piece stem', find(sets, "Champion's Silk"), sets.map(s => s.name));
sets = S.buildSets(db([it('Mark of the Pack Leader', 'NECK', { set: 2132, sc: 0 }), it('Raptor Hide Cloak', 'CLOAK', { set: 2132 })]));
check('nothing shared -> Set N', find(sets, 'Set 2132'), sets.map(s => s.name));

// 5e. Same look collected through another item counts (the game's own check doesn't fire on Forever).
sets = S.buildSets(db([
	it('Knitted Sandals', 'FEET', { ap: 777, k: 2 }), it('Tattered Sandals', 'FEET', { ap: 777, k: 0 }),
	it('Tattered Vest', 'CHEST', { ap: 778 }), it('Tattered Belt', 'WAIST', { ap: 779 }), it('Tattered Gloves', 'HAND', { ap: 780 }),
]));
const tat = find(sets, 'Tattered');
check('shared look counts as collected', tat && tat.collected === 1 && tat.pieces.find(p => p.n === 'Tattered Sandals').k === 1, tat && tat.collected);

// 5f. One piece per look: a re-added item with the same look counts once (collected copy kept); same name with
//     different looks (race versions) stays separate.
sets = S.buildSets(db([
	it("Neophyte's Robe", 'ROBE', { ap: 1, k: 2 }), it("Neophyte's Robe", 'ROBE', { ap: 2 }), it("Neophyte's Robe", 'ROBE', { ap: 3 }),
	it("Neophyte's Boots", 'FEET', { ap: 4 }), it("Neophyte's Boots", 'FEET', { ap: 4, k: 2 }),
	it("Neophyte's Pants", 'LEGS', { ap: 5 }), it("Neophyte's Belt", 'WAIST', { ap: 6 }),
]));
const neo = find(sets, "Neophyte's");
check('same look counted once', neo && neo.total === 6 && neo.pieces.filter(p => p.n === "Neophyte's Boots").length === 1, neo && neo.total);
check('collected copy kept', neo && neo.pieces.find(p => p.n === "Neophyte's Boots").k === 2 && neo.collected === 2, neo && neo.collected);
check('race versions stay', neo && neo.pieces.filter(p => p.n === "Neophyte's Robe").length === 3);

// 5g. Bonus sets sharing a name are told apart (issue #21).
// WHAT: `ids` builds a database with chosen item numbers: [[id, item], ...]. WHY: Old/new is judged by item number.
const ids = pairs => Object.fromEntries(pairs);
// WHAT: One bonus set: a piece per body slot (`looks` per slot), item numbers counting up from `start`, head collected.
// WHY:  Four body slots are enough for a style split, and one collected piece shows whether labels disturb the counts.
const body = ['HEAD', 'SHOULDER', 'CHEST', 'HAND'];
const make = (setID, start, name, looks = 1) => body.flatMap((e, i) => Array.from({ length: looks },
	(_, l) => [start + i * looks + l, it(name(e), e, { set: setID, ap: setID * 1000 + l * 100 + i, k: i === 0 ? 2 : 0 })]));
const namesOf = list => list.map(s => s.name).sort();

// WHAT: Original + re-issue with two styles; a set with a unique name beside them.
sets = S.buildSets(ids([...make(1675, 226945, e => 'Virtuous ' + e, 2), ...make(514, 22078, e => 'Virtuous ' + e), ...make(9, 100, e => 'Lone ' + e)]));
check('original / newer version, with styles', JSON.stringify(namesOf(sets)) === JSON.stringify(['Lone', 'Virtuous (newer version, style 1 of 2)',
	'Virtuous (newer version, style 2 of 2)', 'Virtuous (original)']), namesOf(sets));
check('original = lower item numbers', find(sets, 'Virtuous (original)') && find(sets, 'Virtuous (original)').setID === 514);
check('labels leave counts alone', sets.every(s => s.collected === 1 && s.total === 4), sets.map(s => [s.name, s.collected, s.total]));

// WHAT: Premier sets: each piece has its own rank title; the head piece's rank and the material name the set.
const RANK = { HEAD: "Warlord's", SHOULDER: "General's", CHEST: "Warlord's", HAND: "Champion's" };
const RANK_A = { HEAD: "Field Marshal's", SHOULDER: "Marshal's", CHEST: "Field Marshal's", HAND: "Lieutenant Commander's" };
sets = S.buildSets(ids([...make(391, 1000, e => `Premier ${RANK[e]} Felweave ${e}`), ...make(388, 2000, e => `Premier ${RANK_A[e]} Silk ${e}`)]));
check('Premier named by rank and material', JSON.stringify(namesOf(sets)) === JSON.stringify(["Premier Field Marshal's Silk", "Premier Warlord's Felweave"]), namesOf(sets));

// WHAT: Overlapping item numbers -> numbered by set number, whatever order the items come in.
const mixed = [...make(2107, 5002, e => 'Justice B' + e), ...make(2106, 5000, e => 'Justice A' + e).map(([id, x]) => [id * 10, x]), ...make(2108, 5004, e => 'Justice C' + e).map(([id, x]) => [id * 10 + 1, x])];
const numbered = db0 => Object.fromEntries(S.buildSets(db0).map(s => [s.setID, s.name]));
const want = { 2106: 'Justice (set 1 of 3)', 2107: 'Justice (set 2 of 3)', 2108: 'Justice (set 3 of 3)' };
check('numbered by set number', JSON.stringify(numbered(ids(mixed))) === JSON.stringify(want), numbered(ids(mixed)));
// WHAT: Two sets made together ("<piece> of Conviction", interleaved numbers) are numbered, not old/new.
sets = S.buildSets(ids([...make(2105, 700, e => e + ' of Conviction').map(([id, x]) => [id * 2, x]), ...make(2104, 700, e => e + 'S of Conviction').map(([id, x]) => [id * 2 + 1, x])]));
check('overlapping pair is numbered', find(sets, 'Conviction (set 1 of 2)') && find(sets, 'Conviction (set 1 of 2)').setID === 2104, namesOf(sets));

// WHAT: The real item database (run-all.js --real): no two bonus-set cards share a name, in either counting mode.
const saved = require('./real-data.js')();
if (saved && saved.itemDB && saved.itemDB.items) {
	for (const mode of ['items', 'looks']) {
		S.setMode(mode);
		const cards = S.buildSets(saved.itemDB.items).filter(s => s.bonus);
		const seen = new Set(), dup = cards.filter(s => seen.size === seen.add(s.name).size).map(s => s.name);
		check(`real: bonus-set names are unique (${mode})`, dup.length === 0, dup);
		const premier = cards.filter(s => /^Premier (Warlord's|Field Marshal's) \S+$/.test(s.name));
		check(`real: 30 Premier rank sets (${mode})`, premier.length === 30, premier.length);
	}
	S.setMode('looks');
}

// 6. forClass: own armour type or no armour type.
check('forClass', S.forClass({ armor: 3 }, 'HUNTER') && !S.forClass({ armor: 1 }, 'HUNTER') && S.forClass({ armor: null }, 'MAGE'));

// 7. Empty / missing input.
check('no items', S.buildSets(null).length === 0 && S.buildSets({ 1: { e: 'HEAD' } }).length === 0);

console.log(pass + ' passed, ' + fail + ' failed');
