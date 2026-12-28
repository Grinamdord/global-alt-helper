// Tests: top-level zones with no zones under them (Zephras Isle, Nazjatar) in both zone groupings (model.js).
// Usage: node tests/js/test-zonegroups.js
const M = require('../../web/model.js');
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// WHAT: Continent 9 holds zone 1, which holds sub-zone 2; map 5 is saved as a continent with nothing under it.
// WHY:  The shape ATT gives Nazjatar: a single zone filed where continents go.
const exp = { expansionID: 8, expansion: 'Battle for Azeroth' };
const data = {
	characters: {
		'A-R': {
			name: 'A', lastUpdated: 10, zones: {
				9: { name: 'Continent', level: 'continent', continentID: 9, progress: 50, total: 500, ...exp },
				1: { name: 'Zone', level: 'zone', parentMapID: 9, continentID: 9, progress: 10, total: 100, ...exp },
				2: { name: 'Sub', level: 'subzone', parentMapID: 1, continentID: 9, progress: 5, total: 20, ...exp },
				5: { name: 'Lone', level: 'continent', continentID: 5, progress: 3, total: 30, ...exp },
			},
		},
	},
};
const zones = grouping => M.buildModel(data, grouping, 'name').sections.find(s => s.id === 'zones').groups;

const byExp = zones('expansion');
check('one expansion group', byExp.length === 1, byExp.map(g => g.header.label));
check('lone zone listed, real continent and sub-zone not', byExp[0].rows.map(r => r.label).join() === 'Lone,Zone', byExp[0].rows.map(r => r.label));
check('expansion sum counts the lone zone once', byExp[0].header.total.progress === 13 && byExp[0].header.total.total === 130, byExp[0].header.total);

// WHAT: By continent it stays a group without rows, which app.js draws as a plain clickable row.
const lone = zones('continent').find(g => g.header.label === 'Lone');
check('by continent: a header without rows', lone && lone.rows.length === 0 && lone.header.mapID === 5, lone);

// WHAT: Race display names: the game's long Skyborne name is shortened, other names and the fallbacks are kept.
// WHY:  User request; the table header and the Crafting page both use raceLabel.
check('High Order Skyborne shown as Skyborne', M.raceLabel({ race: 'Skyborne', raceName: 'High Order Skyborne' }) === 'Skyborne');
check('other race names unchanged', M.raceLabel({ race: 'Scourge', raceName: 'Undead' }) === 'Undead');
check('race fallbacks', M.raceLabel({ race: 'Orc' }) === 'Orc' && M.raceLabel({}) === 'Unknown');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
