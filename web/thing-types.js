// thing-types.js — which of ATT's Thing types a missing-list key belongs to ("q:123" -> "Quests"), and which types occur
// in a tab's saved data (PRD-003, issue #15); plus reading the counts per code each save holds (issue #17).
//
// WHAT: Pure module (no DOM). A thing key is "<code>:<id>"; the code is MissingList.lua's short code (KEY_CODES) or, for
//       fields without one, ATT's own field name ("decorID"). TYPE_OF maps each code to the ATT setting that decides
//       whether ATT counts it.
// WHY:  The Filter bar offers types under the names in ATT's settings (story 17), so the mapping follows ATT's code, not
//       what a thing looks like. Checked in ATT 5.5.12: src/Settings/Pages/General.lua (the checkboxes) and each class's
//       `collectible` (src/Classes, src/Expansions). Kept apart from the page so node tests cover it.

(function (root) {
	'use strict';

	// WHAT: Anything no ATT checkbox stands for. WHY: Story 20: nothing is lost, and nothing is counted under two types.
	const OTHER = 'Other';

	// WHAT: The types in the order of ATT's settings page (account things, then general things), "Other" last.
	// WHY:  The player finds a box where ATT has it. Names are ATT's labels, except "Toys" (ATT shows Blizzard's "Toy
	//       Box"), which PRD-003 and the glossary use.
	const ORDER = ['Appearances', 'Heirlooms', 'Illusions', 'Mounts', 'Battle Pets', 'Toys', 'Warband Scenes', 'Decor',
		'Mount Modifications', 'Runecarving Powers', 'Achievements', 'Character Unlocks', 'Exploration', 'Flight Paths', 'Quests',
		'Recipes', 'Reputations', 'Titles', 'Profession Nodes', 'Followers & Companions', 'Azerite Essences', 'Conduits', OTHER];

	// WHAT: Key code -> Thing type.
	// WHY:  The ones that aren't obvious, from ATT's `collectible` rules:
	//       - c (criteria) follow the Achievements setting (story 19);
	//       - i (plain item): ATT only counts one when it raises a reputation (Item.lua "WithFaction"); all 116 plain items
	//         on the player's Retail lists have a factionID in ATT's database;
	//       - s (spell): plain spells are never collectible, only Character Unlock spells are (CharacterUnlock.lua);
	//       - garrison buildings follow Recipes (Warlords.lua), artifacts Appearances (Legion.lua), PvP ranks Titles
	//         (PVP Ranks.lua); first crafts and heirloom upgrades are extras of Recipes and Heirlooms.
	//       Limit: ATT counts some quests and hunter recipes as Character Unlocks, but saves them under the same field, so
	//       the key can't tell and they stay under Quests / Recipes.
	const TYPE_OF = {
		v: 'Appearances', artifactID: 'Appearances',
		heirloomUnlockID: 'Heirlooms', heirloomLevelID: 'Heirlooms',
		illusionID: 'Illusions', m: 'Mounts', pet: 'Battle Pets', toy: 'Toys', campsiteID: 'Warband Scenes', decorID: 'Decor',
		mountmodID: 'Mount Modifications', runeforgepowerID: 'Runecarving Powers',
		a: 'Achievements', c: 'Achievements',
		s: 'Character Unlocks', x: 'Exploration',
		// WHAT: "flightpathID" is the spelling saves made before issue #1 used (missing-view.js OLD_CODES).
		f: 'Flight Paths', flightpathID: 'Flight Paths',
		q: 'Quests', r: 'Recipes', firstcraftID: 'Recipes', garrisonbuildingID: 'Recipes',
		rep: 'Reputations', i: 'Reputations', t: 'Titles', pvprankID: 'Titles',
		professionnodeID: 'Profession Nodes', followerID: 'Followers & Companions', azeriteessenceID: 'Azerite Essences',
		conduitID: 'Conduits',
	};

	// WHAT: The Thing type of a key code. hasOwnProperty: a code like "constructor" must not find Object's own members.
	const typeOfCode = code => (Object.prototype.hasOwnProperty.call(TYPE_OF, code) ? TYPE_OF[code] : OTHER);

	// WHAT: The Thing type of a whole thing key ("q:123" -> "Quests"); a key without ":" is taken as a bare code.
	function typeOf(key) {
		const s = String(key), i = s.indexOf(':');
		return typeOfCode(i > 0 ? s.slice(0, i) : s);
	}

	// WHAT: The key codes in one saved list string "h,k;h,k", added to a Set.
	// WHY:  Finds each entry's "," and ":" directly instead of decoding every entry: a Retail tab holds about a million
	//       entries, and only the handful of distinct codes matter.
	function addCodes(list, codes) {
		const s = String(list || '');
		let at = 0;
		while (at < s.length) {
			let end = s.indexOf(';', at);
			if (end < 0) end = s.length;
			const comma = s.indexOf(',', at), colon = comma < 0 ? -1 : s.indexOf(':', comma);
			// WHAT: Skip an entry without both marks instead of reading into the next one.
			if (comma >= 0 && comma < end && colon >= 0 && colon < end) codes.add(s.slice(comma + 1, colon));
			at = end + 1;
		}
	}

	// WHAT: A character's codes, remembered per `missing` table.
	// WHY:  The page redraws on every click, but a character's lists only change when its save is read again, which
	//       makes a new table. A WeakMap forgets the old one by itself.
	const known = new WeakMap();
	function codesOf(missing) {
		if (!missing || typeof missing !== 'object') return new Set();
		let codes = known.get(missing);
		if (codes) return codes;
		codes = new Set();
		for (const kind of ['z', 'i', 'p']) for (const list of Object.values(missing[kind] || {})) addCodes(list, codes);
		// WHAT: `o`, the things outside any row, too. WHY: Types also filter the overall number (issue #17), which counts
		//       them; some types occur only there (Azerite Essences on Retail).
		addCodes(missing.o, codes);
		known.set(missing, codes);
		return codes;
	}

	// WHAT: One set of saved counts "q=5/12,v=3/80" -> { q: [5, 12], v: [3, 80] }; malformed parts are skipped.
	// WHY:  The format is MissingList.lua EncodeCounts' (ADR-005); both must change together.
	function parseCounts(text) {
		const out = {};
		for (const part of String(text || '').split(',')) {
			const m = /^(.+)=(-?\d+)\/(-?\d+)$/.exec(part);
			if (m) out[m[1]] = [Number(m[2]), Number(m[3])];
		}
		return out;
	}

	// WHAT: A saved row list "id:counts;id:counts" -> [[id, counts]]; a row without counts ("id:") gives {}.
	// WHY:  Shared by a character's record (countsOf) and its History saves (filter.js), which use the same text.
	function parseRows(text) {
		const out = [];
		for (const row of String(text || '').split(';')) {
			const at = row.indexOf(':');
			if (at > 0) out.push([row.slice(0, at), parseCounts(row.slice(at + 1))]);
		}
		return out;
	}

	// WHAT: A character's counts per code: { all: counts, z / i / p: Map of row id -> counts }, or null when its save has
	//       none (saved before the addon counted them). Remembered per `types` table, like codesOf.
	// WHY:  null, not zeros: a character without counts must show "no counts", never 0 (stories 24, 25).
	const knownCounts = new WeakMap();
	function countsOf(types) {
		if (!types || typeof types !== 'object' || typeof types.all !== 'string') return null;
		let counts = knownCounts.get(types);
		if (counts) return counts;
		counts = { all: parseCounts(types.all) };
		for (const kind of ['z', 'i', 'p']) counts[kind] = new Map(parseRows(types[kind]));
		knownCounts.set(types, counts);
		return counts;
	}

	// WHAT: { progress, total } of one set of counts without the unticked types.
	// WHY:  A type ATT didn't track has no counts, so it adds nothing here (story 28).
	function sumTicked(counts, offTypes) {
		let progress = 0, total = 0;
		for (const [code, [p, t]] of Object.entries(counts || {})) if (!offTypes.includes(typeOfCode(code))) { progress += p; total += t; }
		return { progress, total };
	}

	// WHAT: The Thing types in these saved character records (missing lists and counts), in ATT's order.
	// WHY:  Story 18: a tab only offers the types its data has (no Decor on Forever). The counts add types a character has
	//       completed, which are on no missing list but still in its numbers.
	function typesIn(records) {
		const types = new Set();
		for (const raw of records || []) {
			for (const code of codesOf(raw && raw.missing)) types.add(typeOfCode(code));
			const counts = countsOf(raw && raw.types);
			if (counts) for (const code of Object.keys(counts.all)) types.add(typeOfCode(code));
		}
		return ORDER.filter(t => types.has(t));
	}

	const api = { typeOf, typesIn, countsOf, parseCounts, parseRows, sumTicked, ORDER, OTHER, _t: { TYPE_OF, addCodes, codesOf } };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttThingTypes = api;
})(typeof window !== 'undefined' ? window : globalThis);
