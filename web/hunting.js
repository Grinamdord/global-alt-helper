// hunting.js — the Table page's hunting lists: per zone, the looks still to collect from zone drops and rare mobs.
//
// WHAT: From the addon's item database, every item whose look the account doesn't have yet and that ATT lists under a
//       zone's "Zone Drop" or "Rare" header, keyed by the zone's map number (the same number the Table page's zone
//       rows carry). groupByMob() then sorts a zone's items under the mob to kill: a rare under its own name, a zone
//       drop under Wowhead's main drop mob (serve.py /api/item-source), anything else under "Any mob in this zone".
// WHY:  User request: in "finished" zones a few random drops stay missing (e.g. Coldridge Valley); they want to see
//       which mobs to kill instead of guessing. World drops (can drop anywhere), quest rewards and vendor goods
//       aren't hunted, so they're left out. Dungeons and raids aren't included yet.
// Data: each item's `hunt` list ({m map, t "z"/"r", r rare NPC, rn rare name}, written by the addon's item scan).
//       Items scanned before that field existed fall back to ATT's source text ("Dun Morogh > Coldridge Valley >
//       Zone Drop", "Dun Morogh > Rare > Hammerspine"), matched to the Table page's zone names.

(function (root) {
	'use strict';

	// WHAT: Counting mode from sets.js (per item like ATT's Completionist, or per look); per look when it isn't loaded.
	const perItem = () => !!(root.AttSets && root.AttSets.getMode() === 'items');

	// WHAT: Placements from the source text, for items scanned before the `hunt` field: [{zone name, t, rn}].
	// WHY:  Works on today's data straight away; the next item-scan Update replaces it with exact map numbers.
	function placementsFromText(from) {
		const out = [];
		for (const line of [].concat(from || [])) {
			const parts = String(line).split(' > ').map(s => s.trim());
			if (parts.some(p => /World Drop/i.test(p)) || parts.includes('Dungeons & Raids')) continue;
			const zi = parts.findIndex(p => p === 'Zone Drop' || p === 'Zone Drops');
			if (zi > 0) { out.push({ zone: parts[zi - 1], t: 'z' }); continue; }
			const ri = parts.findIndex(p => p === 'Rare' || p === 'Rares');
			if (ri > 0) out.push({ zone: parts[ri - 1], t: 'r', rn: parts[ri + 1] || null });
		}
		return out;
	}

	// WHAT: Per zone (map number), the missing looks to hunt: Map mapID -> [{id, n, q, e, ap, t, r, rn}].
	//       zoneRows = [{mapID, label}] from the Table page, used to turn zone names into map numbers.
	function buildHunts(items, zoneRows) {
		const byName = new Map();
		for (const z of zoneRows || []) if (z.mapID != null && z.label) byName.set(String(z.label).toLowerCase(), z.mapID);
		const out = new Map();
		// WHAT: Looks the account has through some item (k = 2), like sets.js. WHY: Counting per look, an item whose
		//       look came from another item has nothing new to show and is left off the list; counting per item (ATT
		//       Completionist) it stays, marked "look known", since ATT still counts it as missing.
		const haveLooks = new Set();
		for (const it of Object.values(items || {})) if (it && it.ap != null && it.k === 2) haveLooks.add(it.ap);
		const items1 = perItem();
		for (const [rawId, it] of Object.entries(items || {})) {
			if (it.ap == null || it.k === 2) continue;
			const known = it.k === 1 || haveLooks.has(it.ap);
			if (known && !items1) continue;
			const id = Number(rawId);
			const places = Array.isArray(it.hunt) && it.hunt.length
				? it.hunt.map(h => ({ m: h.m, t: h.t, r: h.r || null, rn: h.rn || null }))
				: placementsFromText(it.from).map(p => ({ m: byName.get(String(p.zone).toLowerCase()), t: p.t, r: null, rn: p.rn || null }));
			const seen = new Set();
			for (const p of places) {
				if (p.m == null) continue;
				const key = p.m + p.t + (p.r || p.rn || '');
				if (seen.has(key)) continue;
				seen.add(key);
				if (!out.has(p.m)) out.set(p.m, []);
				out.get(p.m).push({ id, n: it.n, q: it.q, e: it.e, ap: it.ap, t: p.t, r: p.r, rn: p.rn, known });
			}
		}
		return out;
	}

	// WHAT: Still missing in one zone's list: per look, items sharing a look count once; per item, each item counts.
	const lookCount = list => new Set((list || []).map(x => (perItem() ? x.id : x.ap))).size;

	// WHAT: One zone's items grouped by the mob to kill: [{key, mob, npc, rare, items}], rares first, then by name,
	//       "Any mob in this zone" (mob null) last. sources = {itemID: {npc, mob}} from /api/item-source.
	// WHY:  Grouped by mob NAME, keeping the NPC number when any entry has it: a rare known only by name (from the old
	//       source text) and the same rare with its number (from a newer scan), or a rare that is also Wowhead's main
	//       mob for a zone drop, end up as one group. Two mobs sharing a name are one target for the hunter anyway.
	function groupByMob(list, sources) {
		const groups = new Map();
		for (const x of list || []) {
			let mob, npc, rare = false;
			if (x.t === 'r') {
				// WHAT: A rare known only by name (old source text) takes its NPC number from Wowhead's main source.
				const s = sources && sources[x.id];
				npc = x.r || (s && s.npc) || null; mob = x.rn || (s && s.mob) || 'Rare mob'; rare = true;
			} else {
				const s = sources && sources[x.id];
				if (s && s.npc) { npc = s.npc; mob = s.mob || ('Mob ' + s.npc); } else { npc = null; mob = null; }
			}
			const key = mob == null ? 'any' : 'mob:' + mob.toLowerCase();
			if (!groups.has(key)) groups.set(key, { key, mob, npc, rare, items: [] });
			const g = groups.get(key);
			g.rare = g.rare || rare;
			g.npc = g.npc || npc;
			if (!g.items.some(i => i.id === x.id)) g.items.push(x);
		}
		return [...groups.values()].sort((a, b) =>
			(a.mob == null) - (b.mob == null) || (b.rare - a.rare) || String(a.mob).localeCompare(String(b.mob)));
	}

	const api = { buildHunts, groupByMob, lookCount, placementsFromText };
	root.AttHunting = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
