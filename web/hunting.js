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

	// WHAT: Dungeon placements from the source text: "Dungeons & Raids > The Deadmines > Rhahk'Zor" = a boss drop
	//       (t 'b', rn boss name), "... > The Deadmines > Zone Drop" = a trash drop (t 'z'). [{inst name, t, rn}]
	// WHY:  User request: hunting lists for dungeons too. Quest rewards and vendor goods under an instance aren't hunted.
	const NOT_HUNTED = new Set(['Quests', 'Vendors', 'Rewards', 'Achievements', 'Treasures']);
	function dungeonPlacements(from) {
		const out = [];
		for (const line of [].concat(from || [])) {
			const parts = String(line).split(' > ').map(s => s.trim());
			if (parts[0] !== 'Dungeons & Raids' || parts.length < 3 || parts.some(p => NOT_HUNTED.has(p))) continue;
			const last = parts[parts.length - 1];
			if (last === 'Zone Drop' || last === 'Zone Drops' || last === 'Common Boss Drops') out.push({ inst: parts[1], t: 'z' });
			else out.push({ inst: parts[1], t: 'b', rn: last });
		}
		return out;
	}

	// WHAT: Per zone (map number) and per dungeon ('i:' + instance ID), the missing looks to hunt:
	//       Map key -> [{id, n, q, e, ap, t, r, rn, known}]. zoneRows = [{mapID, label}] and [{instanceID, label}] from
	//       the Table page, used to turn zone and instance names into their numbers.
	function buildHunts(items, zoneRows) {
		const byName = new Map(), byInst = new Map();
		for (const z of zoneRows || []) {
			if (z.mapID != null && z.label) byName.set(String(z.label).toLowerCase(), z.mapID);
			if (z.instanceID != null && z.label) byInst.set(String(z.label).toLowerCase(), 'i:' + z.instanceID);
		}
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
			// WHAT: Dungeon boss and trash drops (always from the source text; the scan's `hunt` field covers zones only).
			for (const p of dungeonPlacements(it.from)) places.push({ m: byInst.get(String(p.inst).toLowerCase()), t: p.t, r: null, rn: p.rn || null });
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
			let mob, npc, rare = false, boss = false;
			if (x.t === 'r' || x.t === 'b') {
				// WHAT: A rare (or dungeon boss, t 'b') known only by name takes its NPC number from Wowhead's main source.
				const s = sources && sources[x.id];
				npc = x.r || (s && s.npc) || null; mob = x.rn || (s && s.mob) || (x.t === 'b' ? 'Boss' : 'Rare mob');
				rare = x.t === 'r'; boss = x.t === 'b';
			} else {
				const s = sources && sources[x.id];
				if (s && s.npc) { npc = s.npc; mob = s.mob || ('Mob ' + s.npc); } else { npc = null; mob = null; }
			}
			const key = mob == null ? 'any' : 'mob:' + mob.toLowerCase();
			if (!groups.has(key)) groups.set(key, { key, mob, npc, rare, boss, items: [] });
			const g = groups.get(key);
			g.rare = g.rare || rare;
			g.boss = g.boss || boss;
			g.npc = g.npc || npc;
			if (!g.items.some(i => i.id === x.id)) g.items.push(x);
		}
		// WHAT: Bosses and rares first, then other mobs by name, "any mob" last.
		return [...groups.values()].sort((a, b) =>
			(a.mob == null) - (b.mob == null) || ((b.rare || b.boss) - (a.rare || a.boss)) || String(a.mob).localeCompare(String(b.mob)));
	}

	// WHAT: Your kill counts for one mob group (Kills.lua's saved `kills`): { k kills, d {itemID: times dropped}, scope }
	//       for the group's mob ('mob'), or for "Any mob in this zone", the zone's totals ('zone'); null when not counted.
	// WHY:  User request: see how many kills it took to get a drop, as a rate. Zone drops come from any mob in the zone,
	//       so their denominator is the zone's kills.
	function killStats(kills, group, mapID) {
		const e = group && group.npc && kills && kills.npc && kills.npc[group.npc];
		if (e && e.k) return { k: e.k, d: e.d || {}, scope: 'mob' };
		const z = group && group.mob == null && kills && kills.zone && kills.zone[mapID];
		if (z && z.k) return { k: z.k, d: z.d || {}, scope: 'zone' };
		return null;
	}

	// WHAT: "dropped 2× in 143 kills (1.4%)" / "not yet in 143 kills" for an item, '' without counts.
	function rateText(stats, itemID) {
		if (!stats || !stats.k) return '';
		const n = stats.d[itemID] || 0;
		const kills = `${stats.k} kill${stats.k === 1 ? '' : 's'}`;
		if (!n) return `not yet in ${kills}`;
		const pct = (100 * n) / stats.k;
		return `dropped ${n}× in ${kills} (${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%)`;
	}

	// WHAT: 1234567 -> "1,234,567" (fixed format, not the browser's locale). WHY: Tests compare exact text.
	const thousands = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

	// WHAT: What to expect from Wowhead's drop chance (in %) for one mob:
	//       "Wowhead: 1 in 23 kills (4.35%)" / "9 in 10 hunters have it by 52", and with your own kills of that mob
	//       and no drop yet, "After your 30 kills, 74% would have it"; one per line. '' without a usable chance.
	// WHY:  "Wowhead: 1 in N" puts the source right next to the number (user request, 2026-12-30).
	//       User request (2026-12-18): for a rare or zone drop, say in how many kills to expect it. Each kill is an
	//       independent roll at chance p, so the average wait is 1/p kills, the chance of having it within k kills is
	//       1 - (1-p)^k, and 90% of hunters have it by ln(0.1) / ln(1-p) kills. Kills already made don't shorten the
	//       wait (the rolls have no memory), so the "after your kills" part says how (un)lucky you've been instead.
	//       `dropped` (times it already dropped for you) leaves that part off: the luck question is answered.
	function oddsText(chance, kills, dropped) {
		const p = Number(chance) / 100;
		if (!(p > 0)) return '';
		const pct = Number(chance) >= 10 ? String(Math.round(chance)) : String(Number(Number(chance).toFixed(2)));
		const avg = Math.max(1, Math.round(1 / p));
		const by90 = p >= 1 ? 1 : Math.max(1, Math.ceil(Math.log(0.1) / Math.log(1 - p)));
		let out = `Wowhead: 1 in ${thousands(avg)} kill${avg === 1 ? '' : 's'} (${pct}%)\n9 in 10 hunters have it by ${thousands(by90)}`;
		if (kills > 0 && !dropped) {
			const had = p >= 1 ? 100 : Math.round(100 * (1 - Math.pow(1 - p, kills)));
			out += `\nAfter your ${thousands(kills)} kill${kills === 1 ? '' : 's'}, ${had}% would have it`;
		}
		return out;
	}

	const api = { buildHunts, groupByMob, lookCount, placementsFromText, dungeonPlacements, killStats, rateText, oddsText };
	root.AttHunting = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
