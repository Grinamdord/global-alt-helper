// WHAT: Tests for web/hunting.js (fixtures) plus a real-data pass. Usage: node tests/js/test-hunting.js (real-data pass: tests/run-all.js --real)
const H = require('../../web/hunting.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
const rows = [{ mapID: 27, label: 'Dun Morogh' }, { mapID: 427, label: 'Coldridge Valley' }, { mapID: 56, label: 'Wetlands' }];
const items = {
	1: { n: 'Trogg Hand Axe', q: 1, e: 'WEAPONMAINHAND', ap: 10, k: 0, from: ['Dun Morogh > Coldridge Valley > Zone Drop'] },
	2: { n: 'Frostmane Chain Vest', q: 1, e: 'CHEST', ap: 11, k: 0, from: ['Dun Morogh > Coldridge Valley > Zone Drop'] },
	3: { n: 'Got It', q: 1, e: 'HEAD', ap: 12, k: 2, from: ['Dun Morogh > Coldridge Valley > Zone Drop'] },
	4: { n: 'Shared Look', q: 1, e: 'HEAD', ap: 13, k: 1, from: ['Dun Morogh > Coldridge Valley > Zone Drop'] },
	5: { n: 'Hammer of Spine', q: 3, e: '2HWEAPON', ap: 14, k: 0, from: ['Dun Morogh > Rare > Hammerspine'] },
	6: { n: 'World Thing', q: 2, e: 'LEGS', ap: 15, k: 0, from: ['World Drop > Cloth'] },
	7: { n: 'Quest Thing', q: 2, e: 'LEGS', ap: 16, k: 0, from: ['Northshire Valley > Quests > Bounty'] },
	8: { n: 'Ring', q: 2, e: 'FINGER', k: 0, from: ['Dun Morogh > Coldridge Valley > Zone Drop'] },           // no look
	9: { n: 'Dungeon Drop', q: 2, e: 'LEGS', ap: 17, k: 0, from: ['Dungeons & Raids > Razorfen Kraul > Zone Drop'] },
	10: { n: 'New Style', q: 2, e: 'FEET', ap: 18, k: 0, from: ['whatever'], hunt: [{ m: 427, t: 'z' }, { m: 27, t: 'r', r: 1119, rn: 'Hammerspine' }] },
	11: { n: 'Unknown Zone', q: 2, e: 'FEET', ap: 19, k: 0, from: ['Nowhere > Zone Drop'] },
};
const hunts = H.buildHunts(items, rows);
eq('coldridge: missing zone drops only (collected, shared-look, no-look left out)', (hunts.get(427) || []).map(x => x.id), [1, 2, 10]);
eq('dun morogh: rare from text + rare from hunt field', (hunts.get(27) || []).map(x => x.id + ':' + x.t + ':' + x.rn), ['5:r:Hammerspine', '10:r:Hammerspine']);
eq('world drop, quest, dungeon, unknown zone: nowhere', [...hunts.values()].flat().some(x => [6, 7, 9, 11].includes(x.id)), false);
eq('zones with something', [...hunts.keys()].sort(), [27, 427]);
eq('look count dedupes shared looks', H.lookCount([{ ap: 1 }, { ap: 1 }, { ap: 2 }]), 2);
eq('text: rare name parsed', H.placementsFromText(['Dun Morogh > Rare > Hammerspine']), [{ zone: 'Dun Morogh', t: 'r', rn: 'Hammerspine' }]);
eq('text: world drop skipped', H.placementsFromText(['World Drop > Zone Drop']), []);

const sources = { 1: { npc: 1718, mob: 'Rockjaw Raider' }, 2: { npc: 808, mob: "Grik'nir the Cold" }, 10: { npc: null, mob: null } };
const g = H.groupByMob(hunts.get(427), sources);
eq('grouped by mob, any-mob last', g.map(x => (x.mob || 'ANY') + ':' + x.items.map(i => i.id).join(',')), ["Grik'nir the Cold:2", 'Rockjaw Raider:1', 'ANY:10']);
const g2 = H.groupByMob(hunts.get(27), {});
eq('rares grouped by NPC number', g2.map(x => x.mob + ':' + x.rare + ':' + x.items.length), ['Hammerspine:true:2']);
// WHAT: A zone drop whose Wowhead mob is the same NPC as a rare: one group, marked rare, rare listed first.
const g3 = H.groupByMob([{ id: 20, t: 'z', ap: 1 }, { id: 21, t: 'r', r: 1119, rn: 'Hammerspine', ap: 2 }, { id: 22, t: 'z', ap: 3 }],
	{ 20: { npc: 1119, mob: 'Hammerspine' }, 22: { npc: 50, mob: 'Aardvark' } });
eq('same NPC merges; rare first', g3.map(x => x.mob + ':' + x.rare + ':' + x.items.length), ['Hammerspine:true:2', 'Aardvark:false:1']);

// WHAT: A rare from the old text (name only) gets its NPC number from the item's Wowhead source.
const g4 = H.groupByMob([{ id: 30, t: 'r', rn: 'Hammerspine', ap: 5 }], { 30: { npc: 1119, mob: 'Hammerspine' } });
eq('rare by name gets npc from source', g4.map(x => x.mob + ':' + x.npc), ['Hammerspine:1119']);

// WHAT: Real data, when given (GAH_SAVED, see real-data.js): the zone rows exist and every list's entries are named.
const d = require('./real-data.js')();
if (d && d.itemDB && d.itemDB.items) {
	const M = require('../../web/model.js');
	const model = M.buildModel(d, 'continent', 'name');
	const zoneRows = [];
	for (const s of model.sections) for (const r of [].concat(s.rows || [], ...(s.groups || []).map(gr => [gr.header, ...gr.rows]))) if (r && r.mapID != null) zoneRows.push({ mapID: r.mapID, label: r.label });
	const real = H.buildHunts(d.itemDB.items, zoneRows);
	const cold = zoneRows.find(r => r.label === 'Coldridge Valley');
	eq('real: Coldridge Valley row exists', !!cold, true);
	eq('real: every hunted look has a name', [...real.values()].every(l => l.every(x => typeof x.n === 'string' && x.n)), true);
	const counts = [...real.entries()].map(([m, l]) => [zoneRows.find(r => r.mapID === m).label, H.lookCount(l)]).sort((a, b) => b[1] - a[1]);
	console.log('real: zones with looks to hunt:', counts.length, '| top:', counts.slice(0, 6).map(c => c.join(' ')).join(', '));
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
