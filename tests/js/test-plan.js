// Tests for crafting-view.js's mail plan. Usage: node test-plan.js <path to web/crafting-view.js>
const V = require('../../web/crafting-view.js');
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// Shape as lua-parse.js produces it: number keys become string keys, positional lists become arrays.
const gloves = { item: 4239, qty: 1, name: 'Embossed Leather Gloves', mats: [[2318, 6], [2320, 2]] };
const boots = { item: 2307, qty: 1, name: 'Fine Leather Boots', mats: [[2318, 7], [2320, 2]] };
const robe = { item: 2572, qty: 1, name: 'Red Linen Robe', mats: [[2996, 3], [2320, 2]] };
const base = () => ({
	characters: { 'Hunter-R': { name: 'Hunter', classColor: 'aad372' }, 'Alt-R': { name: 'Alt' } },
	ignored: { 'Bank-R': 'Bank' },
	crafters: {
		'Hunter-R': { name: 'Hunter', professions: { Leatherworking: { skill: 60, max: 75, recipes: { '10': gloves, '11': boots } } } },
		'Priest-R': { name: 'Priest', professions: { Tailoring: { skill: 60, max: 75, recipes: { '20': robe } } } },
	},
	inventory: {
		'Hunter-R': { name: 'Hunter', bags: { '2318': 2 }, bagsAt: 1 },
		'Priest-R': { name: 'Priest', bags: {}, bagsAt: 1 },
		'Bank-R': { name: 'Bank', bags: { '2318': 10 }, bank: { '2320': 3, '2996': 5 }, bagsAt: 1, bankAt: 1 },
		'Alt-R': { name: 'Alt', bags: { '2320': 4 }, bagsAt: 1 },
	},
	itemNames: { '2318': 'Light Leather', '2320': 'Coarse Thread' },
});

// 1. Default source: the ignored character with inventory.
check('default source is the ignored bank alt', V.defaultSource(base()) === 'Bank-R', V.defaultSource(base()));

// 2. One craft: crafter has 2 leather, needs 6 → bank sends 4 leather + 2 thread; ready = false (needs mail).
let p = V.plan(base(), { 'Hunter-R|10': 1 }, 'Bank-R', { mode: 'gather' });
let h = p.crafters.find(x => x.key === 'Hunter-R');
check('bank sends the shortfall', JSON.stringify(h.send.map(s => [Number(s.id), s.n]).sort()) === JSON.stringify([[2318, 4], [2320, 2]]), h.send);
check('nothing missing', p.missing.length === 0, p.missing);
check('nothing to send to the bank first', p.toSource.length === 0, p.toSource);

// 3. Two crafts share the bank's stock: gloves + boots need 13 leather (crafter 2, bank 10 → 1 missing) and 4 thread
//    (bank 3 → Alt sends 1 to the bank first, which forwards it).
p = V.plan(base(), { 'Hunter-R|10': 1, 'Hunter-R|11': 1 }, 'Bank-R', { mode: 'gather' });
h = p.crafters.find(x => x.key === 'Hunter-R');
const leather = h.send.find(s => Number(s.id) === 2318), thread = h.send.find(s => Number(s.id) === 2320);
check('bank sends all its leather', leather && leather.n === 10, leather);
check('thread includes forwarded unit', thread && thread.n === 4 && thread.viaOthers === 1, thread);
check('alt sends to bank first', p.toSource.length === 1 && p.toSource[0].key === 'Alt-R' && p.toSource[0].items[0].n === 1, p.toSource);
check('1 leather missing', p.missing.length === 1 && Number(p.missing[0].id) === 2318 && p.missing[0].n === 1, p.missing);

// 4. Two crafters compete for thread: the pool is shared, not double-counted (bank 3 + alt 4 = 7 available).
p = V.plan(base(), { 'Hunter-R|10': 1, 'Priest-R|20': 2 }, 'Bank-R', { mode: 'gather' });
const totalThread = p.crafters.flatMap(e => e.send).filter(s => Number(s.id) === 2320).reduce((a, s) => a + s.n, 0);
const missingThread = p.missing.filter(m => Number(m.id) === 2320).reduce((a, m) => a + m.n, 0);
check('thread shared: 6 needed, 7 exist, all covered', totalThread === 6 && missingThread === 0, { totalThread, missingThread });
const pr = p.crafters.find(x => x.key === 'Priest-R');
check('robe ×2 needs 6 bolts, bank has 5 → 1 missing', p.missing.some(m => Number(m.id) === 2996 && m.n === 1) &&
	pr.send.some(s => Number(s.id) === 2996 && s.n === 5), { missing: p.missing, send: pr.send });

// 5. A crafter that already has everything is ready and gets no mail.
const c5 = base(); c5.inventory['Hunter-R'].bags = { '2318': 6, '2320': 2 };
p = V.plan(c5, { 'Hunter-R|10': 1 }, 'Bank-R', { mode: 'gather' });
h = p.crafters[0];
check('ready crafter', h.ready && h.send.length === 0, h);

// 6. Another character's stock reserved for its own crafts isn't promised away.
const c6 = base(); c6.inventory['Priest-R'].bags = { '2320': 2 }; c6.inventory['Bank-R'].bank['2320'] = 0; c6.inventory['Alt-R'].bags = {};
p = V.plan(c6, { 'Hunter-R|10': 1, 'Priest-R|20': 1 }, 'Bank-R', { mode: 'gather' });
check('priest keeps its own thread', !p.toSource.some(t => t.key === 'Priest-R'), p.toSource);
check('hunter thread missing', p.missing.some(m => Number(m.id) === 2320 && m.for === 'Hunter-R' && m.n === 2), p.missing);

// 7. No source chosen: other characters mail straight to the crafter (named), nothing "to send to the bank first".
p = V.plan(base(), { 'Hunter-R|10': 1 }, null);
h = p.crafters[0];
check('direct mail names sender', h.send.some(s => s.from === 'Bank-R' && Number(s.id) === 2318 && s.n === 4), h.send);
check('no to-source list without a source', p.toSource.length === 0, p.toSource);

// 8. Picks for an unknown recipe, zero or junk quantities are ignored.
p = V.plan(base(), { 'Hunter-R|999': 1, 'Hunter-R|10': 0, 'Priest-R|20': 'abc' }, 'Bank-R', { mode: 'gather' });
check('bad picks ignored', p.crafters.length === 0, p.crafters);

// 9. Uncounted places named (incident-008).
const c9 = base(); delete c9.inventory['Alt-R']; c9.inventory['Bank-R'].bankAt = undefined;
const notes = V.uncounted(c9, 'Bank-R');
check('uncounted lists bank and alt bags', notes[0] === "Bank's bank" && notes.includes("Alt's bags"), notes);

// 10. Names: saved name, else a recipe output name, else "item <id>".
check('name from itemNames', V.itemName(base(), 2318) === 'Light Leather');
check('name from recipe output', V.itemName(base(), 4239) === 'Embossed Leather Gloves');
check('fallback name', V.itemName(base(), 5) === 'item 5');

// 11. The page renders without throwing for empty and filled data.
global.localStorage = { getItem: () => null, setItem: () => {} };
const page = V.html({ crafting: base() });
check('page renders recipes', page.includes('Embossed Leather Gloves') && page.includes('Prefer materials from'));
check('empty page', V.html({ crafting: { crafters: {} } }).includes('No recipes saved yet'));

// 12. Fewest mails (default mode).
const senders = p => p.crafters.flatMap(e => e.send.map(s => s.from + '>' + e.key + ':' + Number(s.id) + 'x' + s.n)).sort();
// 12a. Bank covers everything: one mail from the bank.
p = V.plan(base(), { 'Hunter-R|10': 1 }, 'Bank-R');
check('fewest: bank covers all, 1 mail', p.mails === 1 && JSON.stringify(senders(p)) === JSON.stringify(['Bank-R>Hunter-R:2318x4', 'Bank-R>Hunter-R:2320x2']), senders(p));
// 12b. Bank has nothing needed, Alt has it all: Alt mails the crafter directly (gather would take 2 mails).
const c12 = base(); c12.inventory['Bank-R'].bags = {}; c12.inventory['Bank-R'].bank = {}; c12.inventory['Alt-R'].bags = { '2318': 10, '2320': 4 };
p = V.plan(c12, { 'Hunter-R|10': 1 }, 'Bank-R');
check('fewest: direct from alt, 1 mail', p.mails === 1 && senders(p).every(s => s.startsWith('Alt-R>')), senders(p));
const g12 = V.plan(c12, { 'Hunter-R|10': 1 }, 'Bank-R', { mode: 'gather' });
check('gather: same case takes 2 mails', g12.mails === 2 && g12.toSource.length === 1, g12.mails);
// 12c. Bank can cover only part; Alt can cover everything: one sender (Alt), not two.
const c12c = base(); c12c.inventory['Bank-R'].bags = { '2318': 4 }; c12c.inventory['Bank-R'].bank = {}; c12c.inventory['Alt-R'].bags = { '2318': 10, '2320': 4 };
p = V.plan(c12c, { 'Hunter-R|10': 1 }, 'Bank-R');
check('fewest: one full sender beats a partial one', p.mails === 1 && senders(p).every(s => s.startsWith('Alt-R>')), senders(p));
// 12d. Both can cover everything: the preferred source wins the tie.
const c12d = base(); c12d.inventory['Alt-R'].bags = { '2318': 10, '2320': 4 };
p = V.plan(c12d, { 'Hunter-R|10': 1 }, 'Bank-R');
check('fewest: tie goes to the preferred source', senders(p).every(s => s.startsWith('Bank-R>')), senders(p));
// 12e. Nobody alone has enough: two senders, nothing missing.
const c12e = base(); c12e.inventory['Bank-R'].bags = { '2318': 2 }; c12e.inventory['Bank-R'].bank = { '2320': 2 }; c12e.inventory['Alt-R'].bags = { '2318': 2 };
p = V.plan(c12e, { 'Hunter-R|10': 1 }, 'Bank-R');
check('fewest: split across two senders', p.mails === 2 && p.missing.length === 0, { s: senders(p), m: p.missing });
// 12f. Two crafters share the pool: 6 thread needed, 7 exist; nothing double-promised.
p = V.plan(base(), { 'Hunter-R|10': 1, 'Priest-R|20': 2 }, 'Bank-R');
const thr = p.crafters.flatMap(e => e.send).filter(s => Number(s.id) === 2320).reduce((a, s) => a + s.n, 0);
check('fewest: pool shared', thr === 6 && !p.missing.some(m => Number(m.id) === 2320), thr);
// 12g. A crafter's stock for its own crafts isn't sent to another crafter.
p = V.plan(c6, { 'Hunter-R|10': 1, 'Priest-R|20': 1 }, 'Bank-R');
check('fewest: priest keeps its own thread', !senders(p).some(s => s.startsWith('Priest-R>')), senders(p));

// 13. Upgrades: craftable now vs why not; the ignored bank alt is left out.
const cu = base();
cu.characters['Alt-R'].level = 12;
cu.upgrades = {
	'Alt-R': { name: 'Alt', level: 10, scanned: 1, items: [
		{ slot: 'Hands', item: 4239, prof: 'Leatherworking', skill: 40, gain: 1.5 },
		{ slot: 'Feet', item: 9999, prof: 'Leatherworking', skill: 200, gain: 0.5 },
		{ slot: 'Chest', item: 8888, prof: 'Tailoring', skill: 10 },
		{ slot: 'Neck', item: 7777, prof: 'Jewelcrafting', skill: 5, gain: 2, empty: true },
	] },
	'Bank-R': { name: 'Bank', level: 1, scanned: 1, items: [{ slot: 'Hands', item: 4239, prof: 'Leatherworking', skill: 40, gain: 1 }] },
};
const ups = V.altUpgrades(cu);
check('bank alt left out', !ups.some(u => u.key === 'Bank-R') && ups.some(u => u.key === 'Alt-R'), ups.map(u => u.key));
const ua = ups.find(u => u.key === 'Alt-R');
check('craftable now', ua.can.length === 1 && ua.can[0].maker.key === 'Hunter-R' && ua.can[0].maker.rid === '10', ua.can);
const why = Object.fromEntries(ua.cannot.map(x => [x.u.item, x.why]));
check('skill too low', why[9999] === 'Hunter needs Leatherworking 200 (has 60)', why[9999]);
check('could learn', why[8888] === 'Priest could learn it (Tailoring 10)', why[8888]);
check('nobody has it', why[7777] === 'Jewelcrafting 5, none of your characters has it', why[7777]);
check('stale level noted', ua.stale === 12, ua.stale);
// 13b. A bind-on-pickup piece only counts as craftable when the alt itself knows the recipe.
// WHY: It can't be mailed; Hunter-R knows item 4239, so for Alt-R it's "nobody can make", for Hunter-R it's its own.
const altItems = cu.upgrades['Alt-R'].items;
cu.upgrades['Alt-R'].items = [{ slot: 'Hands', item: 4239, prof: 'Leatherworking', skill: 40, gain: 3, bop: true }];
cu.upgrades['Hunter-R'] = { name: 'Hunter', level: 10, scanned: 1, items: [{ slot: 'Hands', item: 4239, prof: 'Leatherworking', skill: 40, gain: 3, bop: true }] };
const ub = V.altUpgrades(cu);
check('BoP: another crafter does not count', ub.find(u => u.key === 'Alt-R').can.length === 0);
check('BoP: the alt makes its own', ub.find(u => u.key === 'Hunter-R').can[0].maker.key === 'Hunter-R');
delete cu.upgrades['Hunter-R'];
cu.upgrades['Alt-R'].items = altItems;

// 14. Tick for alts: one more per alt, untick takes it back; the mail list names the alt.
V.toggleUpgrade('Hunter-R|10', 'Alt-R');
V.toggleUpgrade('Hunter-R|10', 'Other-R');
let pk = V._picks();
check('two ticks, two made', pk.qty['Hunter-R|10'] === 2 && pk.forAlts['Hunter-R|10'].join() === 'Alt-R,Other-R', pk);
V.toggleUpgrade('Hunter-R|10', 'Other-R');
check('untick one', pk.qty['Hunter-R|10'] === 1 && pk.forAlts['Hunter-R|10'].join() === 'Alt-R', pk);
p = V.plan(cu, pk.qty, 'Bank-R', { forAlts: pk.forAlts });
check('craft remembers its alt', p.crafters[0].crafts[0].forAlts.join() === 'Alt-R', p.crafters[0].crafts);
V.toggleUpgrade('Hunter-R|10', 'Alt-R');
check('untick last clears', !pk.qty['Hunter-R|10'] && !pk.forAlts['Hunter-R|10'], pk);

// 15. The page shows the upgrades section and the fewest-mails list.
V.toggleUpgrade('Hunter-R|10', 'Alt-R');
const page2 = V.html({ crafting: cu });
check('upgrades section', page2.includes('Upgrades for your alts') && page2.includes('✓ Ticked') && page2.includes('3 more nobody can make yet'));
check('fewest list', page2.includes(', mail</h4>') && page2.includes('mail to') && page2.includes('1</b> mail in all'), page2.match(/<b>\d+<\/b> mails?/));

// 16. Material crafts: a missing material a crafter can make is made, not "missing".
const mk = () => {
	const c = base();
	c.inventory['Bank-R'].bank = { '2320': 3 };            // no bolts anywhere
	c.inventory['Alt-R'].bags = { '2589': 10 };           // linen cloth
	c.crafters['Priest-R'].professions.Tailoring.recipes['21'] = { item: 2996, qty: 1, name: 'Bolt of Linen Cloth', mats: [[2589, 2]] };
	return c;
};
// 16a. The crafter that needs the bolts makes them itself from linen mailed by Alt.
p = V.plan(mk(), { 'Priest-R|20': 1 }, 'Bank-R');
let pe = p.crafters.find(e => e.key === 'Priest-R');
check('own material craft added first', pe.crafts[0].auto && pe.crafts[0].qty === 3 && pe.crafts[0].name === 'Bolt of Linen Cloth', pe.crafts);
check('linen mailed for it', pe.send.some(s => s.from === 'Alt-R' && Number(s.id) === 2589 && s.n === 6), pe.send);
check('nothing missing after making', p.missing.length === 0, p.missing);
check('noConvert keeps it missing', V.plan(mk(), { 'Priest-R|20': 1 }, 'Bank-R', { noConvert: true }).missing.some(m => Number(m.id) === 2996));
// 16b. Another crafter needs bolts it can't make: Priest makes them and mails them, and comes first in the list.
const c16b = mk();
c16b.crafters['Hunter-R'].professions.Leatherworking.recipes['12'] = { item: 5555, qty: 1, name: 'Bolt Thing', mats: [[2996, 2]] };
p = V.plan(c16b, { 'Hunter-R|12': 1 }, 'Bank-R');
check('maker listed first', p.crafters[0].key === 'Priest-R' && p.crafters[0].crafts[0].auto && p.crafters[0].crafts[0].forAlts.join() === 'Hunter-R', p.crafters.map(e => e.key));
const hb = p.crafters.find(e => e.key === 'Hunter-R');
check('made bolts mailed, flagged', hb.send.some(s => s.from === 'Priest-R' && Number(s.id) === 2996 && s.n === 2 && s.made), hb.send);
// 16c. Chain: linen itself is made from another item (two rounds of material crafts).
const c16c = mk();
c16c.inventory['Alt-R'].bags = { '5000': 10 };
c16c.crafters['Hunter-R'].professions.Leatherworking.recipes['13'] = { item: 2589, qty: 1, name: 'Linen Cloth', mats: [[5000, 1]] };
p = V.plan(c16c, { 'Priest-R|20': 1 }, 'Bank-R');
const hc = p.crafters.find(e => e.key === 'Hunter-R');
check('chain: linen made by hunter', hc && hc.crafts[0].auto && hc.crafts[0].qty === 6 && p.missing.length === 0, { hc, missing: p.missing });
// 16d. A recipe that uses its own output is never chosen (no loop).
const c16d = mk();
c16d.crafters['Priest-R'].professions.Tailoring.recipes['21'].mats = [[2996, 1]];
p = V.plan(c16d, { 'Priest-R|20': 1 }, 'Bank-R');
check('self-using recipe skipped', p.missing.some(m => Number(m.id) === 2996 && m.n === 3), p.missing);

// 16f. Two crafters can make bolts; the one that needs them makes its own even with lower skill (no extra mail).
const c16f = mk();
c16f.crafters['Hunter-R'].professions.Leatherworking.skill = 300;
c16f.crafters['Hunter-R'].professions.Leatherworking.recipes['14'] = { item: 2996, qty: 1, name: 'Bolt of Linen Cloth', mats: [[2589, 2]] };
p = V.plan(c16f, { 'Priest-R|20': 1 }, 'Bank-R');
check('needing crafter makes its own', !p.crafters.some(e => e.key === 'Hunter-R') && p.crafters[0].crafts[0].auto, p.crafters.map(e => e.key));
// 16g. The self-using recipe is never added as a material craft.
p = V.plan(c16d, { 'Priest-R|20': 1 }, 'Bank-R');
check('no self-using material craft', p.crafters[0].crafts.length === 1 && !p.crafters[0].crafts[0].auto, p.crafters[0].crafts);

// 17. Consumables by spec.
check('fury warrior: str + agi + healing, no mana', V.kindsFor('WARRIOR', 'fury').join() === 'strength,agility,healing,bandage,food', V.kindsFor('WARRIOR', 'fury'));
check('holy paladin: intellect + both potions', V.kindsFor('PALADIN', 'holy').join() === 'mana,healing,manapot,bandage,food', V.kindsFor('PALADIN', 'holy'));
check('unknown spec uses class default', V.kindsFor('HUNTER', null).join() === 'agility,scope,healing,manapot,bandage,food', V.kindsFor('HUNTER', null));
check('unknown class: nothing', V.kindsFor(undefined, null).length === 0);
const cc = base();
cc.crafters['Mage-R'] = { name: 'Mage', professions: { Alchemy: { skill: 100, max: 150, recipes: {
	'40': { item: 2454, qty: 1, name: "Elixir of Lion's Strength", req: 1, mats: [[765, 1], [2449, 1]] },
	'41': { item: 3391, qty: 1, name: "Elixir of Ogre's Strength", req: 20, mats: [[2449, 2]] },
	'42': { item: 118, qty: 1, name: 'Minor Healing Potion', req: 1, mats: [[2447, 1], [765, 1]] },
	'43': { item: 858, qty: 1, name: 'Lesser Healing Potion', req: 3, mats: [[118, 1], [2450, 1]] },
} } } };
cc.inventory['Bank-R'].bags = { '765': 20, '2449': 20, '2447': 20 };
check('best strength at 12 is Lion', V.bestOfKind(cc, 'strength', 12).rid === '40', V.bestOfKind(cc, 'strength', 12));
check('best strength at 25 is Ogre', V.bestOfKind(cc, 'strength', 25).rid === '41');
check('no agility recipe', V.bestOfKind(cc, 'agility', 25) === null);
cc.characters['Alt-R'] = { name: 'Alt', level: 12, classFile: 'WARRIOR' };
let ep = V.effectivePicks(cc, { qty: { 'Hunter-R|10': 1 }, forAlts: {}, alt: { 'Alt-R': { strength: 5, healing: 3, bogus: 2 } } });
check('amounts become crafts', ep.qty['Mage-R|40'] === 5 && ep.qty['Mage-R|43'] === 3 && ep.qty['Hunter-R|10'] === 1, ep.qty);
check('consumables mailed to the alt', ep.forAlts['Mage-R|40'].join() === 'Alt-R' && ep.forAlts['Mage-R|43'].join() === 'Alt-R', ep.forAlts);
// The lesser healing potion uses a minor one: the plan makes 3 minor potions first (material craft).
p = V.plan(cc, ep.qty, 'Bank-R', { forAlts: ep.forAlts });
const mg = p.crafters.find(e => e.key === 'Mage-R');
check('chained potion: minor made first', mg && mg.crafts.some(x => x.auto && x.name === 'Minor Healing Potion' && x.qty === 3), mg && mg.crafts);
const uc = V.altUpgrades(cc).find(u => u.key === 'Alt-R');
check('panel spec from class default', uc.spec === 'arms' && uc.kinds.map(k => k.id).join() === 'strength,agility,healing,bandage,food', uc.kinds.map(k => k.id));
check('kind hint when no recipe', /no Alchemy recipe/.test(V.html({ crafting: cc })), 'hint');

// 18. Food and bandages: best by level, own recipe preferred, food told apart from other Cooking results.
const cf = base();
cf.crafters['Hunter-R'].professions.Cooking = { skill: 50, max: 75, recipes: {
	'60': { item: 2681, qty: 1, name: 'Roasted Boar Meat', req: 5, cls: 0, sub: 5, mats: [[769, 1]] },
	'61': { item: 279981, qty: 1, name: 'Basic Campfire', req: 1, cls: 15, sub: 4, mats: [[4470, 1]] },
	'62': { item: 724, qty: 1, name: 'Goretusk Liver Pie', req: 15, cls: 0, sub: 5, mats: [[723, 1]] },
} };
cf.crafters['Alt-R'] = { name: 'Alt', professions: { Cooking: { skill: 10, max: 75, recipes: {
	'63': { item: 2681, qty: 1, name: 'Roasted Boar Meat', req: 5, cls: 0, sub: 5, mats: [[769, 1]] },
} }, 'First Aid': { skill: 10, max: 75, recipes: { '64': { item: 1251, qty: 1, name: 'Linen Bandage', mats: [[2589, 1]] } } } } };
check('food: best by level, campfire never', V.bestOfKind(cf, 'food', 20, 'Bank-R').rid === '62', V.bestOfKind(cf, 'food', 20, 'Bank-R'));
check('food: alt makes its own on a tie', V.bestOfKind(cf, 'food', 10, 'Alt-R').key === 'Alt-R', V.bestOfKind(cf, 'food', 10, 'Alt-R'));
check('food: higher skill wins tie for others', V.bestOfKind(cf, 'food', 10, 'Bank-R').key === 'Hunter-R');
check('food: campfire not food even at level 1', V.bestOfKind(cf, 'food', 1, 'Bank-R') === null);
check('bandage found', V.bestOfKind(cf, 'bandage', 10, 'Alt-R').rid === '64');
const old = base();
old.crafters['Hunter-R'].professions.Cooking = { skill: 1, recipes: { '65': { item: 279981, qty: 1, name: 'Basic Campfire', mats: [] }, '66': { item: 2679, qty: 1, name: 'Charred Wolf Meat', mats: [] } } };
check('food fallback without categories', V.bestOfKind(old, 'food', 10, 'X').rid === '66', V.bestOfKind(old, 'food', 10, 'X'));

// 19. Bandages have no required level: item level ranks Heavy Linen above Linen, even over "makes its own".
const cb = base();
cb.crafters['Alt-R'] = { name: 'Alt', professions: { 'First Aid': { skill: 40, recipes: { '70': { item: 1251, name: 'Linen Bandage', ilvl: 3, mats: [] } } } } };
cb.crafters['Hunter-R'].professions['First Aid'] = { skill: 80, recipes: { '71': { item: 2581, name: 'Heavy Linen Bandage', ilvl: 13, mats: [] } } };
// incident-010: First Aid is never farmed out — Alt makes its own Linen even though Hunter knows Heavy Linen.
check('own bandage, not another character\'s better one', V.bestOfKind(cb, 'bandage', 10, 'Alt-R').rid === '70', V.bestOfKind(cb, 'bandage', 10, 'Alt-R'));
check('the other character makes its own heavier one', V.bestOfKind(cb, 'bandage', 10, 'Hunter-R').rid === '71', V.bestOfKind(cb, 'bandage', 10, 'Hunter-R'));
cb.crafters['Alt-R'].professions['First Aid'].recipes['72'] = { item: 2581, name: 'Heavy Linen Bandage', ilvl: 13, mats: [] };
check('item level still ranks own recipes', V.bestOfKind(cb, 'bandage', 10, 'Alt-R').rid === '72', V.bestOfKind(cb, 'bandage', 10, 'Alt-R'));
check('no own First Aid saved: nobody else makes it', V.bestOfKind(cb, 'bandage', 10, 'Priest-R') === null, V.bestOfKind(cb, 'bandage', 10, 'Priest-R'));
// Alchemy healing potions can still come from the alchemist; First Aid potions only from the character itself.
cb.crafters['Priest-R'].professions.Alchemy = { skill: 50, recipes: { '80': { item: 118, name: 'Minor Healing Potion', req: 1, ilvl: 5, mats: [] } } };
cb.crafters['Hunter-R'].professions['First Aid'].recipes['81'] = { item: 858, name: 'Lesser Healing Potion', req: 3, ilvl: 13, mats: [] };
const hp = V.bestOfKind(cb, 'healing', 10, 'Alt-R');
check('alchemy potion still shared, First Aid potion not', hp && hp.rid === '80', hp);
// The page hint names the character's own First Aid window.
const faPage = V.html({ crafting: Object.assign(cb, { characters: { 'Dwarf-R': { name: 'Dwarf', level: 10, classFile: 'WARRIOR' } } }) });
check('hint: open First Aid on the character itself', faPage.includes('open First Aid on Dwarf once'), faPage.match(/open First Aid[^<]*/));
// Healing potions are First Aid on Forever: never an "Alchemy" hint.
check('healing potion hint names First Aid', !faPage.includes('no Alchemy recipe for this yet') || !/Healing potions[\s\S]{0,400}?no Alchemy recipe/.test(faPage), faPage.match(/Healing potions[\s\S]{0,300}/));
const cnone = base(); cnone.crafters['Alt-R'] = { name: 'Alt', professions: { 'First Aid': { skill: 1, recipes: {} } } };
cnone.characters['Alt-R'].classFile = 'WARRIOR'; cnone.characters['Alt-R'].level = 5;
const hpPage = V.html({ crafting: cnone });
check('own First Aid without a potion: First Aid hint', /Healing potions<\/span><span class="cr-mats">no First Aid recipe for this yet</.test(hpPage), hpPage.match(/Healing potions[\s\S]{0,300}/));

// 20. Mail. Bank already mailed Hunter 4 leather + 2 thread: the gloves need no more mail, only collecting.
const cm = base();
cm.inventory['Hunter-R'].incoming = [{ from: 'Bank-R', at: 50, items: { '2318': 4, '2320': 2 } }];
cm.inventory['Bank-R'].bags = { '2318': 6 }; cm.inventory['Bank-R'].bank = { '2996': 5, '2320': 1 };
p = V.plan(cm, { 'Hunter-R|10': 1 }, 'Bank-R', {});
h = p.crafters.find(x => x.key === 'Hunter-R');
check('mailed items count: no mail needed', p.mails === 0 && h.ready && !p.missing.length, p);
let col = V.mailToCollect(cm, p, null);
check('collect only what bags lack', col.length === 1 && col[0].key === 'Hunter-R' &&
	JSON.stringify(col[0].items.map(x => [Number(x.id), x.n]).sort()) === JSON.stringify([[2318, 4], [2320, 2]]), col);
// Older than the last mailbox read: already in that read (here: collected, so not counted).
cm.inventory['Hunter-R'].mailAt = 60; cm.inventory['Hunter-R'].mail = {};
check('sent before the mailbox read is ignored', V.held(cm, 'Hunter-R', '2318') === 2, V.held(cm, 'Hunter-R', '2318'));
// Read mailbox contents count, and a lua-parse {1: …} object works as a list.
cm.inventory['Hunter-R'].mail = { '2318': 1 };
cm.inventory['Hunter-R'].incoming = { '1': { from: 'Bank-R', at: 70, items: { '2318': 3 } } };
check('mailbox + later mail counted', V.inMail(cm, 'Hunter-R', '2318') === 4 && V.held(cm, 'Hunter-R', '2318') === 6, V.inMail(cm, 'Hunter-R', '2318'));
// Bags already enough: nothing to collect.
cm.inventory['Hunter-R'].bags = { '2318': 6, '2320': 2 };
p = V.plan(cm, { 'Hunter-R|10': 1 }, 'Bank-R', {});
check('bags enough: no collect line', V.mailToCollect(cm, p, null).length === 0, V.mailToCollect(cm, p, null));
// A sender whose stock is in its mailbox must collect before mailing it on (gather mode: the source's lines).
const cg = base();
cg.inventory['Bank-R'].bags = { '2318': 2 }; cg.inventory['Bank-R'].mail = { '2318': 8 }; cg.inventory['Bank-R'].mailAt = 5;
p = V.plan(cg, { 'Hunter-R|10': 1 }, 'Bank-R', { mode: 'gather' });
col = V.mailToCollect(cg, p, 'Bank-R');
const bankCol = col.find(x => x.key === 'Bank-R');
check('source collects before forwarding', bankCol && Number(bankCol.items[0].id) === 2318 && bankCol.items[0].n === 2, col);

// 20. Two factions: mail never crosses, each side has its own bank alt (user: Horde characters next to Alliance ones).
// WHY: Planned as one pool, a Horde crafter was told to get Alliance materials, which the game refuses to mail.
const two = () => ({
	characters: { 'AHunter-R': { name: 'AHunter', faction: 'Alliance', level: 10, classFile: 'HUNTER' }, 'HHunter-R': { name: 'HHunter', faction: 'Horde', level: 10, classFile: 'HUNTER' } },
	ignored: { 'ABank-R': 'ABank', 'HBank-R': 'HBank' },
	crafters: {
		'AHunter-R': { name: 'AHunter', professions: { Leatherworking: { skill: 60, max: 75, recipes: { '10': gloves } } } },
		'HHunter-R': { name: 'HHunter', professions: { Leatherworking: { skill: 40, max: 75, recipes: { '10': gloves } } } },
	},
	inventory: {
		'AHunter-R': { bags: {}, bagsAt: 1 }, 'HHunter-R': { bags: {}, bagsAt: 1 },
		'ABank-R': { name: 'ABank', faction: 'Alliance', bags: { '2318': 20 }, bagsAt: 1, bankAt: 1 },
		'HBank-R': { name: 'HBank', faction: 'Horde', bags: { '2318': 4 }, bagsAt: 1, bankAt: 1 },
	},
	itemNames: { '2318': 'Light Leather' },
	upgrades: { 'HHunter-R': { name: 'HHunter', level: 10, scanned: 1, items: [{ slot: 'Hands', item: 4239, prof: 'Leatherworking', skill: 40, gain: 1 },
		{ slot: 'Feet', item: 9999, prof: 'Leatherworking', skill: 60, gain: 1 }, { slot: 'Chest', item: 8888, prof: 'Tailoring', skill: 10, gain: 1 }] } },
});
const crossed = lines => lines.filter(l => l.from[0] !== l.to[0]);
Object.assign(V._picks(), { source: null, sources: {}, qty: { 'AHunter-R|10': 1, 'HHunter-R|10': 1 }, forAlts: { 'AHunter-R|10': ['HHunter-R'] }, mode: 'fewest', alt: {} });
check('two factions: a bank alt each', JSON.stringify(V.sourcesFor(two())) === JSON.stringify({ Alliance: 'ABank-R', Horde: 'HBank-R' }), V.sourcesFor(two()));
for (const mode of ['fewest', 'gather']) {
	V._picks().mode = mode;
	const r = V.craftMailLines(two());
	check(mode + ': both sides mailed, none crossing', r.lines.length === 2 && !crossed(r.lines).length, r.lines);
	check(mode + ': Horde shortfall is missing, though Alliance has it', r.missing.some(m => m.for === 'HHunter-R' && Number(m.id) === 2318 && m.n === 2) &&
		!r.missing.some(m => m.for === 'AHunter-R' && Number(m.id) === 2318), r.missing);
}
const twoPage = V.html({ crafting: two() });
check('page: a picker per faction', twoPage.includes('data-cr-source="Alliance"') && twoPage.includes('data-cr-source="Horde"'));
const hordePicker = twoPage.split('data-cr-source="Horde"')[1].split('</select>')[0];
check('page: the Horde picker offers only Horde', hordePicker.includes('HBank') && !hordePicker.includes('ABank'), hordePicker);
check('page: says the other faction has some', twoPage.includes("the other faction has 16") || twoPage.includes("the other faction has 20"));
// 20b. An older save's single source stays in use for its own side; a pick per side wins over it.
V._picks().source = 'AHunter-R';
check('old source kept for its side', V.sourcesFor(two()).Alliance === 'AHunter-R' && V.sourcesFor(two()).Horde === 'HBank-R', V.sourcesFor(two()));
V.handleChange({ dataset: { crSource: 'Horde' }, value: 'HHunter-R' });
check('picking for Horde leaves Alliance alone', V.sourcesFor(two()).Alliance === 'AHunter-R' && V.sourcesFor(two()).Horde === 'HHunter-R', V.sourcesFor(two()));
Object.assign(V._picks(), { source: null, sources: {}, qty: {}, forAlts: {}, mode: 'fewest', alt: {} });
// 20c. Upgrades: made by a crafter of the same side; the reason names the side.
const hu = V.altUpgrades(two()).find(a => a.key === 'HHunter-R');
check('upgrade made on its own side', hu.can.length === 1 && hu.can[0].maker.key === 'HHunter-R', hu.can);
check('why not: Horde crafters only', hu.cannot[0].why === 'HHunter needs Leatherworking 60 (has 40)' &&
	hu.cannot[1].why === 'Tailoring 10, none of your Horde characters has it', hu.cannot.map(x => x.why));
// 20d. A hidden bank alt with no known faction is left out and named; a storage role places it.
const un = two(); delete un.inventory['HBank-R'].faction;
check('unknown faction: not planned, named', V.factionOf(un, 'HBank-R') === null && !V.canMail(un, 'HBank-R', 'HHunter-R') &&
	/Faction not known yet[^<]*HBank/.test(V.html({ crafting: un })));
global.AttStorageView = { roles: () => ({ Horde: { general: 'HBank-R' } }) };
check('a storage role gives the faction', V.factionOf(un, 'HBank-R') === 'Horde' && V.sourcesFor(un).Horde === 'HBank-R');
delete global.AttStorageView;
// 20e. One faction only: an unknown bank alt is taken to be on it.
const one = two(); for (const s of ['characters', 'inventory', 'crafters', 'upgrades', 'ignored']) for (const k of Object.keys(one[s])) if (k[0] === 'H') delete one[s][k];
delete one.inventory['ABank-R'].faction;
check('one faction: unknown counts as that one', V.factionOf(one, 'ABank-R') === 'Alliance');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
