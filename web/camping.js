// camping.js — the Camping page's logic: which rares there are, who camps where, and what to warn about.
//
// WHAT: rareList() turns the item database into one entry per rare mob with everything it drops; the functions below it
//       flag characters, give them a spot, and work out warnings and "parked" / "on the way". No page code
//       (camping-view.js draws the page) and no lookups: a rare's level is passed in as Wowhead's text.
// WHY:  PRD-004, issue #26. Not built on the hunting lists' result (hunting.js buildHunts): those leave out looks the
//       account already has, and a collected item sells just as well.
// Data: { chars: { "Name-Realm": { spot: null | { npc, name, map } } } }. A character in `chars` is a Camping character;
//       with the spot inside its entry it can't have two, and unflagging frees it.

(function (root) {
	'use strict';

	const inNode = typeof module !== 'undefined' && module.exports;
	// WHAT: hunting.js reads a rare's place from the source text of items scanned before the `hunt` field.
	const Hunting = inNode ? require('./hunting.js') : root.AttHunting;

	// WHAT: How far below the character a rare's level must be to count as easy to kill. WHY: PRD-004's defaults; elites
	//       hit harder, so they need more room.
	const MARGIN = { normal: 2, elite: 4 };

	// WHAT: Each capital city's map number -> the zone around it.
	// WHY:  The game gives cities a map of their own beside the zones, so nothing saved says Ironforge lies in Dun Morogh.
	const CITY_ZONE = { 1453: 1429, 1455: 1426, 1457: 1438, 1454: 1411, 1456: 1412, 1458: 1420 };

	const lower = s => String(s == null ? '' : s).trim().toLowerCase();

	// WHAT: Every zone any character's save knows: { byId: { id: { name, level, parentMapID } }, byName: Map }.
	// WHY:  Each save lists only the zones ATT showed that character, so they are put together.
	function zoneIndex(records) {
		const byId = {}, byName = new Map();
		for (const c of records || []) {
			for (const [id, z] of Object.entries((c && c.zones) || {})) {
				if (!z || !z.name) continue;
				byId[id] = z;
				byName.set(lower(z.name), Number(id));
			}
		}
		return { byId, byName };
	}

	// WHAT: The whole zone a map number belongs to: a city's surrounding zone, a sub-zone's parent, else itself.
	// WHY:  PRD-004: zones are compared as whole zones. The step limit guards against a parent loop in a damaged save.
	function wholeZone(mapID, zones) {
		let id = Number(mapID) || null;
		for (let i = 0; id && i < 5; i++) {
			if (CITY_ZONE[id]) return CITY_ZONE[id];
			const z = zones.byId[id];
			if (!z || z.level !== 'subzone' || !z.parentMapID) break;
			id = Number(z.parentMapID);
		}
		return id;
	}

	// WHAT: The map number a character logged out on, or null when unknown. The saved zone NAME is only the fallback.
	// WHY:  The game gives an inn as the zone's name ("Lion's Pride Inn"), while the map number says Elwynn Forest.
	function logoutMap(ch, zones) {
		if (ch.currentZone) return Number(ch.currentZone);
		return zones.byName.get(lower(ch.stats && ch.stats.zone)) || null;
	}

	// WHAT: "Elwynn Forest (Lion's Pride Inn)": the zone's own name, with the place inside it when the game named one.
	function logoutText(ch, zones) {
		const z = zones.byId[logoutMap(ch, zones)], s = ch.stats || {};
		const zone = (z && z.name) || s.zone || '';
		const place = [s.subzone, s.zone].find(p => p && lower(p) !== lower(zone));
		return zone ? zone + (place ? ` (${place})` : '') : 'unknown';
	}

	// WHAT: Every outdoor rare: [{ key, npc, name, maps: [zone numbers], drops: [{ id, n, q, e, rl }] }], by name.
	//       npcNames = { npc number: name } from Wowhead, for the odd rare whose item entry has only the number.
	// WHY:  One rare is one target, however its items name it: entries are joined by name, as the hunting lists do, and
	//       numbers are matched to names first so the order of the items doesn't matter. Rares inside dungeons have no
	//       zone number and drop out here (out of scope in PRD-004).
	function rareList(items, zones, npcNames) {
		const seen = [];
		const nameOf = new Map(Object.entries(npcNames || {}).filter(([, n]) => n));
		for (const [rawId, it] of Object.entries(items || {})) {
			if (!it) continue;
			const places = Array.isArray(it.hunt) && it.hunt.length
				? it.hunt.filter(h => h && h.t === 'r').map(h => ({ m: h.m, npc: h.r || null, name: h.rn || null }))
				: Hunting.placementsFromText(it.from).filter(p => p.t === 'r').map(p => ({ m: zones.byName.get(lower(p.zone)), npc: null, name: p.rn || null }));
			for (const p of places) {
				// WHAT: A place without a zone, or a rare with neither number nor name, can't be camped.
				if (p.m == null || (!p.npc && !p.name)) continue;
				if (p.npc && p.name) nameOf.set(String(p.npc), p.name);
				seen.push({ p, id: Number(rawId), it });
			}
		}
		const rares = new Map();
		for (const { p, id, it } of seen) {
			const name = p.name || nameOf.get(String(p.npc)) || null;
			const key = name ? 'n:' + lower(name) : 'id:' + p.npc;
			if (!rares.has(key)) rares.set(key, { key, npc: null, name, maps: [], drops: [] });
			const r = rares.get(key);
			r.npc = r.npc || p.npc;
			const zone = wholeZone(p.m, zones);
			if (!r.maps.includes(zone)) r.maps.push(zone);
			if (!r.drops.some(d => d.id === id)) r.drops.push({ id, n: it.n, q: it.q, e: it.e, rl: it.rl });
		}
		return [...rares.values()].sort((a, b) => rareName(a).localeCompare(rareName(b)));
	}

	// WHAT: A rare's name for the page. WHY: One rare in the item database has only an NPC number.
	const rareName = r => r.name || 'Unnamed rare (NPC ' + r.npc + ')';
	// WHAT: "Silverpine Forest", or several zones joined.
	const rareZone = (r, zones) => r.maps.map(m => (zones.byId[m] ? zones.byId[m].name : 'Zone ' + m)).join(', ');

	// WHAT: The rares whose name or zone contains every word typed; all of them for an empty search.
	function search(rares, text, zones) {
		const words = lower(text).split(/\s+/).filter(Boolean);
		return rares.filter(r => {
			const hay = lower(rareName(r) + ' ' + rareZone(r, zones));
			return words.every(w => hay.includes(w));
		});
	}

	// WHAT: The rare a saved spot means: by NPC number first, then by name; null when the item database lost it.
	// WHY:  PRD-004: a spot saved with only a name keeps working once the number is known, and the other way round.
	function findRare(rares, spot) {
		if (!spot) return null;
		return (spot.npc && rares.find(r => r.npc === spot.npc)) || (spot.name && rares.find(r => lower(r.name) === lower(spot.name))) || null;
	}
	// WHAT: True when two saved spots are the same rare, also when one has only a number and the other only a name.
	function sameSpot(a, b, rares) {
		if (!a || !b) return false;
		const ra = findRare(rares, a), rb = findRare(rares, b);
		if (ra || rb) return ra === rb;
		return !!((a.npc && a.npc === b.npc) || (a.name && lower(a.name) === lower(b.name)));
	}

	// WHAT: Wowhead's level line ("Level 11 - 12 Beast (Rare Elite)") as { level: 12, elite: true }, or null when it names
	//       no level. WHY: PRD-004: for a level range the highest level counts.
	function levelOf(info) {
		const m = /^Level (\d+)(?:\s*-\s*(\d+))?/.exec(info || '');
		return m ? { level: Math.max(Number(m[1]), Number(m[2] || 0)), elite: /\([^)]*Elite[^)]*\)/.test(info) } : null;
	}

	// WHAT: The saved file's contents made safe to use: anything that isn't a known shape is dropped.
	// WHY:  The file can be edited by hand or damaged; one bad entry must not break the page.
	function clean(data) {
		const chars = {};
		const saved = data && data.chars && typeof data.chars === 'object' ? data.chars : {};
		for (const [key, c] of Object.entries(saved)) {
			if (!c || typeof c !== 'object') continue;
			const s = c.spot && typeof c.spot === 'object' ? c.spot : {};
			const npc = Number(s.npc) || null, name = typeof s.name === 'string' && s.name ? s.name : null;
			chars[key] = { spot: npc || name ? { npc, name, map: Number(s.map) || null } : null };
		}
		return { chars };
	}

	// WHAT: The player's choices; each returns new data and leaves the old alone.
	const withChar = (data, key, entry) => ({ chars: Object.assign({}, data.chars, { [key]: entry }) });
	const flag = (data, key) => (data.chars[key] ? data : withChar(data, key, { spot: null }));
	function unflag(data, key) {
		const chars = Object.assign({}, data.chars);
		delete chars[key];
		return { chars };
	}
	const assign = (data, key, rare) => withChar(data, key, { spot: { npc: rare.npc, name: rare.name, map: rare.maps[0] || null } });
	const clearSpot = (data, key) => (data.chars[key] ? withChar(data, key, { spot: null }) : data);

	// WHAT: The other characters shown on the page that camp the same rare.
	// WHY:  Only the ones shown (`chars`): an ignored or forgotten character's spot counts as free.
	const campers = (data, chars, key, spot, rares) =>
		chars.filter(c => c.key !== key && data.chars[c.key] && sameSpot(data.chars[c.key].spot, spot, rares));

	// WHAT: What to warn about when `ch` camps this spot, as sentences; [] when nothing. `info` = Wowhead's level line.
	// WHY:  PRD-004 story 32: a warning, never a block. An unknown level says nothing here; the page shows it as unknown.
	function warnings(data, chars, ch, spot, rares, info) {
		const out = [];
		const others = campers(data, chars, ch.key, spot, rares);
		if (others.length) out.push(`${others.map(c => c.name).join(', ')} already camp${others.length === 1 ? 's' : ''} this rare.`);
		const l = levelOf(info);
		if (l && ch.level) {
			const margin = l.elite ? MARGIN.elite : MARGIN.normal;
			if (l.level > ch.level - margin) {
				out.push(`Too high for level ${ch.level}: this ${l.elite ? 'elite' : 'rare'} is level ${l.level}, and an easy kill needs level ${l.level + margin}.`);
			}
		}
		return out;
	}

	// WHAT: 'parked' when the character logged out in the spot's zone, else 'on the way'; null without a spot.
	function status(ch, spot, rares, zones) {
		if (!spot) return null;
		const rare = findRare(rares, spot);
		const here = wholeZone(logoutMap(ch, zones), zones);
		const there = rare ? rare.maps : spot.map ? [wholeZone(spot.map, zones)] : [];
		return here && there.includes(here) ? 'parked' : 'on the way';
	}

	const api = { zoneIndex, wholeZone, logoutText, rareList, rareName, rareZone, search, findRare, levelOf, clean, flag, unflag, assign, clearSpot, warnings, status };
	if (inNode) module.exports = api;
	else root.AttCamping = api;
})(typeof window !== 'undefined' ? window : globalThis);
