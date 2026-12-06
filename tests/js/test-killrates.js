// WHAT: Tests for hunting.js killStats / rateText (keys as the Lua parser gives them: strings).
const H = require('../../web/hunting.js');
let pass = 0, fail = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); ok ? pass++ : fail++; if (!ok) console.log('FAIL', n, JSON.stringify(g), 'want', JSON.stringify(w)); };
const kills = { since: 1, npc: { '1234': { k: 143, d: { '100': 1 } } }, zone: { '27': { k: 500, d: { '200': 3 } } } };
const mob = H.killStats(kills, { npc: 1234, mob: 'Kobold' }, 27);
eq('mob stats', [mob.k, mob.scope], [143, 'mob']);
eq('rate', H.rateText(mob, 100), 'dropped 1× in 143 kills (0.7%)');
eq('not yet', H.rateText(mob, 999), 'not yet in 143 kills');
const zone = H.killStats(kills, { npc: null, mob: null }, 27);
eq('zone stats for "any mob"', [zone.k, zone.scope], [500, 'zone']);
eq('zone rate', H.rateText(zone, 200), 'dropped 3× in 500 kills (0.6%)');
eq('named mob not killed: no zone fallback', H.killStats(kills, { npc: 5, mob: 'Other' }, 27), null);
eq('no kills saved', H.killStats(null, { npc: 1234 }, 27), null);
eq('big rate rounded', H.rateText({ k: 4, d: { 1: 1 } }, 1), 'dropped 1× in 4 kills (25%)');
eq('one kill', H.rateText({ k: 1, d: {} }, 1), 'not yet in 1 kill');
// WHAT: Dungeon placements and lists.
eq('boss drop', H.dungeonPlacements(["Dungeons & Raids > The Deadmines > Rhahk'Zor"]), [{ inst: 'The Deadmines', t: 'b', rn: "Rhahk'Zor" }]);
eq('trash drop', H.dungeonPlacements(['Dungeons & Raids > The Deadmines > Zone Drop']), [{ inst: 'The Deadmines', t: 'z' }]);
eq('quests and non-dungeon paths skipped', H.dungeonPlacements(['Dungeons & Raids > The Deadmines > Quests > X', 'The Deadmines > Quests > Oh Brother...', 'World Drop > Cloth']), []);
const items = {
	1: { n: 'Rockslicer', ap: 5, k: 0, from: ["Dungeons & Raids > The Deadmines > Rhahk'Zor"] },
	2: { n: 'Defias Rapier', ap: 6, k: 0, from: ['Dungeons & Raids > The Deadmines > Zone Drop'] },
	3: { n: 'Have it', ap: 7, k: 2, from: ['Dungeons & Raids > The Deadmines > Zone Drop'] },
};
const hunts = H.buildHunts(items, [{ instanceID: 63, label: 'The Deadmines' }]);
eq('dungeon list keyed i:63, collected left out', (hunts.get('i:63') || []).map(x => [x.id, x.t]), [[1, 'b'], [2, 'z']]);
const groups = H.groupByMob(hunts.get('i:63'), {});
eq('boss group first, trash last', groups.map(g => [g.mob, g.boss]), [["Rhahk'Zor", true], [null, false]]);
console.log(`${pass} passed, ${fail} failed`);
