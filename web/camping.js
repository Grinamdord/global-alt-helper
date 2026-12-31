// camping.js — the Camping page's logic: which rares there are, who camps where, and what to warn about.
//
// WHAT: rareList() turns the item database into one entry per rare mob with everything it drops; the functions below it
//       flag characters, give them a spot, suggest spots, and work out warnings and "parked" / "on the way". No page code
//       (camping-view.js draws the page) and no lookups: a rare's level is passed in as Wowhead's text.
// WHY:  PRD-004, issue #26. Not built on the hunting lists' result (hunting.js buildHunts): those leave out looks the
//       account already has, and a collected item sells just as well.
// Data: { chars: { "Name-Realm": { spot: null | { npc, name, map } } }, margins: { normal, elite }, limits: { sales, gold },
//       market: null | { region, type } }. A character in `chars` is a Camping character;
//       with the spot inside its entry it can't have two, and unflagging frees it.

(function (root) {
	'use strict';

	const inNode = typeof module !== 'undefined' && module.exports;
	// WHAT: hunting.js reads a rare's place from the source text of items scanned before the `hunt` field.
	const Hunting = inNode ? require('./hunting.js') : root.AttHunting;
	// WHAT: model.js, for comparing ATT versions (visitedZones).
	const Model = inNode ? require('./model.js') : root.AttModel;

	// WHAT: How far below the character a rare's level must be to count as easy to kill, until the player changes it.
	// WHY:  PRD-004's defaults; elites hit harder, so they need more room.
	const MARGIN = { normal: 2, elite: 4 };

	// WHAT: From how many sales a day, at what average price in gold, a drop counts at its auction price, until the player
	//       changes it. WHY: PRD-004: a price nobody pays must not make a spot look good.
	const LIMIT = { sales: 3, gold: 1 };
	// WHAT: The auction houses with prices, as the price site names them. The page offers these to choose from.
	const REGIONS = { us: 'US', eu: 'EU', kr: 'Korea', tw: 'Taiwan' };
	const REALM_TYPES = { normal: 'PvE', pvp: 'PvP', rp: 'RP', rppvp: 'RP-PvP' };

	// WHAT: Each capital city's map number -> the zone around it.
	// WHY:  The game gives cities a map of their own beside the zones, so nothing saved says Ironforge lies in Dun Morogh.
	const CITY_ZONE = { 1453: 1429, 1455: 1426, 1457: 1438, 1454: 1411, 1456: 1412, 1458: 1420 };

	// WHAT: The zones that are one faction's own territory. WHY: PRD-004 story 12: an alt is never sent into the other
	//       faction's. Forever's new zones aren't here: Zephras Isle is shared, and the others are nobody's home.
	const HOME = {
		Alliance: [1429, 1426, 1438, 1436, 1432, 1439],   // Elwynn, Dun Morogh, Teldrassil, Westfall, Loch Modan, Darkshore
		Horde: [1411, 1412, 1420, 1421, 1413],            // Durotar, Mulgore, Tirisfal, Silverpine, The Barrens
	};
	// WHAT: Nighthaven's flight paths (Alliance, Horde). WHY: Only druids can use them, so they are on druids' lists only
	//       and would look known for every other class.
	const DRUID_PATHS = new Set(['63', '62']);
	const SUGGEST_MAX = 5;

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

	// ---------------------------------------------------------------------------------------------
	// Where a character can go
	// ---------------------------------------------------------------------------------------------

	// WHAT: A saved record's missing flight paths: Map path number -> zone it is listed under. Kept per record.
	// WHY:  Every card compares against every other character; reading the lists again each time would be slow.
	const pathCache = new WeakMap();
	function missingPaths(raw) {
		if (pathCache.has(raw)) return pathCache.get(raw);
		const out = new Map();
		for (const [mapID, list] of Object.entries((raw.missing && raw.missing.z) || {})) {
			for (const m of String(list).matchAll(/,(?:f|flightpathID):(\d+)/g)) if (!DRUID_PATHS.has(m[1])) out.set(m[1], Number(mapID));
		}
		pathCache.set(raw, out);
		return out;
	}

	// WHAT: The visited zones the addon saved for a character (Visited.lua), or null: an older save has none.
	const savedZones = ch => (ch.raw && Array.isArray(ch.raw.visited) && ch.raw.visited.length ? ch.raw.visited : null);

	// WHAT: The whole zones a character is known to have been in: the saved list with its logout zone; without a list,
	//       where it logged out and where it knows a flight path.
	// WHY:  The saved list (issue #31) comes from the game's own map, so nothing has to be guessed. Without it, a path
	//       counts as known when it's missing from this character's list but on that of another of its faction. Two cases say nothing: a character without any
	//       path on its lists (an old save, or paths filtered out in ATT), and a list made with a newer ATT, which can
	//       hold paths this character's ATT didn't know.
	function visitedZones(ch, chars, zones) {
		const out = new Set();
		const here = wholeZone(logoutMap(ch, zones), zones);
		if (here) out.add(here);
		const saved = savedZones(ch);
		if (saved) {
			for (const id of saved) out.add(wholeZone(id, zones));
			return out;
		}
		const mine = missingPaths(ch.raw || {});
		if (!mine.size) return out;
		const version = ch.raw.attVersion;
		for (const o of chars) {
			if (o.key === ch.key || o.faction !== ch.faction || !o.raw) continue;
			const theirs = o.raw.attVersion;
			if (theirs !== version && !(theirs && version && Model.compareVersions(theirs, version) < 0)) continue;
			for (const [path, mapID] of missingPaths(o.raw)) if (!mine.has(path)) out.add(wholeZone(mapID, zones));
		}
		return out;
	}

	const otherFaction = ch => (ch.faction === 'Alliance' ? 'Horde' : ch.faction === 'Horde' ? 'Alliance' : null);
	const enemyHome = (ch, zone) => (HOME[otherFaction(ch)] || []).includes(zone);

	// WHAT: How far a zone is from where the character logged out, as the page words it; '' when that isn't known.
	function distance(ch, maps, zones) {
		const here = wholeZone(logoutMap(ch, zones), zones);
		const continent = id => zones.byId[id] && zones.byId[id].continentID;
		if (!here) return '';
		if (maps.includes(here)) return 'already in this zone';
		return maps.some(m => continent(m) && continent(m) === continent(here)) ? 'same continent' : 'other continent';
	}

	// WHAT: The lowest character level at which a rare of level `l` ({ level, elite }) is an easy kill.
	const levelNeeded = (l, margins) => l.level + (l.elite ? margins.elite : margins.normal);

	// WHAT: The rares a character could be sent to: in a visited zone that isn't the other faction's, without another
	//       character, and not its own spot. `taken` counts the ones left out because someone has them.
	function reachable(ctx, ch) {
		const visited = visitedZones(ch, ctx.chars, ctx.zones), own = ctx.data.chars[ch.key];
		const there = ctx.rares.filter(r => r.maps.some(m => visited.has(m) && !enemyHome(ch, m)));
		const free = there.filter(r => !campers(ctx, ch.key, r).length);
		return { visited, taken: there.length - free.length, rares: free.filter(r => !own || findRare(ctx.rares, own.spot) !== r) };
	}

	// WHAT: "A", "A and B", "A, B and C".
	const andList = names => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

	// WHAT: Up to five spots for a character, most gold per kill first: { picks: [{ rare, level, elite, distance, value }], reasons, guessed }.
	//       `guessed` = no saved list of visited zones, so logging in with the current addon can bring more.
	//       `infoOf(npc)` gives Wowhead's level line, `sourceOf(item)` its answer for a drop; value = spotValue(), null without prices. `reasons` says why there are fewer than five, as sentences.
	// WHY:  PRD-004 stories 7 to 17. Without prices, or between equal values, the highest level goes first. A rare whose
	//       value can't be worked out goes last: it may be good, but nothing says so. The distance is only a label.
	function suggest(ctx, ch, infoOf, sourceOf) {
		const { visited, taken, rares } = reachable(ctx, ch), margins = ctx.data.margins;
		const easy = [], needed = [], priced = hasPrices(ctx, ch);
		const worth = p => (p.value && p.value.copper != null ? p.value.copper : -1);
		let unknown = 0;
		for (const rare of rares) {
			const l = levelOf(infoOf(rare.npc));
			if (!l) unknown++;
			else if (ch.level && levelNeeded(l, margins) <= ch.level) easy.push({ rare, level: l.level, elite: l.elite, distance: distance(ch, rare.maps, ctx.zones), value: priced ? spotValue(ctx, ch, rare, sourceOf) : null });
			else needed.push(levelNeeded(l, margins));
		}
		const picks = easy.sort((a, b) => worth(b) - worth(a) || b.level - a.level || rareName(a.rare).localeCompare(rareName(b.rare))).slice(0, SUGGEST_MAX);
		return { picks, reasons: picks.length < SUGGEST_MAX ? reasonsFor(ctx, ch, { visited, taken, unknown, needed, none: !picks.length }) : [], guessed: !savedZones(ch) };
	}
	// WHAT: The sentences behind a short or empty list. WHY: PRD-004 story 16: the player should know what to do about it.
	function reasonsFor(ctx, ch, { visited, taken, unknown, needed, none }) {
		const out = [], s = n => (n === 1 ? '' : 's');
		const name = id => (ctx.zones.byId[id] || {}).name || 'zone ' + id;
		const enemy = [...visited].filter(m => enemyHome(ch, m)), usable = [...visited].filter(m => !enemyHome(ch, m));
		// WHAT: The zones come first. WHY: The sentences after it say "there".
		out.push(usable.length ? `Only ${andList(usable.map(name).sort())} ${usable.length === 1 ? 'is' : 'are'} known to be visited; other zones aren't suggested.`
			: `No ${enemy.length ? 'other ' : ''}visited zone is known, so there is nowhere to suggest.`);
		if (!ch.level) out.push(`${ch.name}'s level isn't saved yet; log in once.`);
		else if (needed.length) {
			const next = Math.min(...needed);
			out.push(none ? `Level ${ch.level} is too low for the rares there: the easiest needs level ${next}.`
				: `${needed.length} more rare${s(needed.length)} there ${needed.length === 1 ? 'is' : 'are'} too high; the next one needs level ${next}.`);
		}
		if (unknown) out.push(`${unknown} rare${s(unknown)} there ${unknown === 1 ? 'has' : 'have'} no known level yet.`);
		if (taken) out.push(`${taken} rare${s(taken)} there ${taken === 1 ? 'is' : 'are'} already camped.`);
		if (enemy.length) out.push(`${andList(enemy.map(name))} ${enemy.length === 1 ? 'is' : 'are'} left out: ${otherFaction(ch)} territory.`);
		return out;
	}

	// ---------------------------------------------------------------------------------------------
	// Drop chances and the background lookup
	// ---------------------------------------------------------------------------------------------

	// WHAT: Own kills needed before the player's own drop rate is used. WHY: PRD-004: fewer say too little.
	const OWN_KILLS = 20;
	// WHAT: The chance (in %) that `rare` drops an item: { pct, own: false } from Wowhead, { pct, own: true } from the
	//       player's own kills, or null when unknown. `source` = the item's { npc, chance } from Wowhead, `stats` = the
	//       rare's kill counts (hunting.js killStats).
	// WHY:  Wowhead's chance belongs to the item's main mob, so it says nothing about a rare that isn't that mob.
	function dropChance(rare, itemID, source, stats) {
		if (source && source.npc && source.npc === rare.npc && source.chance > 0) return { pct: source.chance, own: false };
		if (stats && stats.k >= OWN_KILLS) return { pct: (100 * ((stats.d || {})[itemID] || 0)) / stats.k, own: true };
		return null;
	}

	// ---------------------------------------------------------------------------------------------
	// Value
	// ---------------------------------------------------------------------------------------------

	// WHAT: What a drop is worth to this character, in copper: { copper, from: 'auction' | 'vendor' | null, listed }.
	//       `listed` = the helper's auction price { price, sales, from, day } (null when there is none), also when the drop
	//       counts at its vendor price because they miss a limit. `source` = Wowhead's answer, for the vendor price;
	//       `pending: true` is added while Wowhead hasn't been asked for it yet.
	// WHY:  Issue #29. The helper smooths the price (serve.py AuctionPrices.smooth), so one odd listing doesn't move it. A
	//       price from the player's Auctionator scan has no sales figure: it counts only when the sales limit is 0 (#30).
	//       Each faction has an auction house of its own. Chances saved before vendor prices were read have no `vendor` at
	//       all; that isn't the same as an item no vendor buys (`vendor: null`).
	function dropValue(ctx, ch, itemID, source) {
		const house = ctx.prices && ctx.prices[ch.faction], listed = (house && house.items[itemID]) || null, limits = ctx.data.limits;
		if (listed && (listed.sales || 0) >= limits.sales && listed.price >= limits.gold * 10000) return { copper: listed.price, from: 'auction', listed };
		const vendor = source && source.vendor;
		const value = { copper: vendor || 0, from: vendor ? 'vendor' : null, listed };
		return vendor === undefined || source == null ? Object.assign(value, { pending: true }) : value;
	}

	// WHAT: Whether there are prices for this character's auction house.
	const hasPrices = (ctx, ch) => !!(ctx.prices && ctx.prices[ch.faction] && ctx.prices[ch.faction].day);

	// WHAT: A spot's average value per kill for a character: { copper, unknown, pending, drops: [{ drop, chance, value, share }] }.
	//       copper = the sum of chance x value, null when no drop's chance is known; unknown = how many are left out;
	//       pending = how many count at 0 only because their vendor price hasn't been looked up yet;
	//       share = one drop's part of the sum. `sourceOf(item)` gives Wowhead's answer.
	// WHY:  PRD-004 stories 17 to 19 and 28: a guess must not be counted as a fact, but the reader should see it's missing.
	function spotValue(ctx, ch, rare, sourceOf) {
		const stats = Hunting.killStats(ctx.kills, { npc: rare.npc, mob: rare.name || '' }, null);
		const drops = rare.drops.map(drop => {
			const source = sourceOf(drop.id), chance = dropChance(rare, drop.id, source, stats), value = dropValue(ctx, ch, drop.id, source);
			return { drop, chance, value, share: chance ? (chance.pct / 100) * value.copper : null };
		});
		const known = drops.filter(d => d.chance);
		return { copper: known.length ? known.reduce((n, d) => n + d.share, 0) : null, unknown: drops.length - known.length, pending: known.filter(d => d.value.pending).length, drops };
	}

	// WHAT: 184321 -> "18g 43s", 4321 -> "43s 21c", 7 -> "7c": the two largest coins, rounded.
	// WHY:  An average is never exact to the copper; the third coin would only be noise.
	function moneyText(copper) {
		const n = Math.round(copper >= 10000 ? copper / 100 : copper), high = Math.floor(n / 100), low = n % 100;
		const [a, b] = copper >= 10000 ? ['g', 's'] : ['s', 'c'];
		// WHAT: 9999.6 copper rounds up to a full gold.
		if (a === 's' && high >= 100) return '1g';
		return [high && high + a, low && low + b].filter(Boolean).join(' ') || '0c';
	}

	// WHAT: How far a rare's level usually is above the level its drops need.
	// WHY:  Measured on the player's save (2026-12-30): 0 to 5 above for the 40 rares with a known level, mostly 3.
	const ABOVE_DROPS = 3;

	// WHAT: Every rare, the most useful to look up first: camped ones, then ones easy to kill for a Camping character in a
	//       zone it can go to, then easy ones elsewhere, then the rest; within each, nearest to a character's level first.
	//       `infoOf(npc)` gives Wowhead's level line; without one the level is guessed from what the drops need.
	// WHY:  Issue #28: the whole list takes over half an hour, so what the page can recommend now must come first. A guess
	//       counts as easy when it could be: too early costs nothing, too late leaves a recommendation out.
	function lookupOrder(ctx, infoOf) {
		const camping = ctx.chars.filter(c => ctx.data.chars[c.key]);
		const who = camping.map(ch => ({ ch, level: ch.level || 0, visited: visitedZones(ch, ctx.chars, ctx.zones) }));
		const spots = new Set(camping.map(c => findRare(ctx.rares, ctx.data.chars[c.key].spot)).filter(Boolean));
		const rank = rare => {
			const known = levelOf(infoOf(rare.npc)), drops = Math.max(0, ...rare.drops.map(d => d.rl || 0));
			const l = known || { level: drops + ABOVE_DROPS, elite: false }, least = known || { level: drops, elite: false };
			let tier = 3, gap = Infinity;
			for (const w of who) {
				const easy = levelNeeded(least, ctx.data.margins) <= w.level;
				const t = !easy ? 3 : rare.maps.some(m => w.visited.has(m) && !enemyHome(w.ch, m)) ? 1 : 2;
				const g = Math.abs(w.level - levelNeeded(l, ctx.data.margins));
				if (t < tier || (t === tier && g < gap)) { tier = t; gap = g; }
			}
			return { rare, tier: spots.has(rare) ? 0 : tier, gap };
		};
		return ctx.rares.map(rank).sort((a, b) => a.tier - b.tier || (a.gap === b.gap ? 0 : a.gap - b.gap)).map(x => x.rare);
	}

	// ---------------------------------------------------------------------------------------------
	// The player's choices
	// ---------------------------------------------------------------------------------------------

	// WHAT: A price limit is any number from 0 to 10,000 (0.5 gold makes sense too).
	const goodLimit = n => typeof n === 'number' && n >= 0 && n <= 10000;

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
		// WHAT: A level limit is a whole number from 0 to 60 (the highest level); anything else becomes the default.
		const margin = kind => { const n = data && data.margins && data.margins[kind]; return Number.isInteger(n) && n >= 0 && n <= 60 ? n : MARGIN[kind]; };
		const limit = kind => { const n = data && data.limits && data.limits[kind]; return goodLimit(n) ? n : LIMIT[kind]; };
		const m = data && data.market;
		return { chars, margins: { normal: margin('normal'), elite: margin('elite') }, limits: { sales: limit('sales'), gold: limit('gold') },
			market: m && Object.hasOwn(REGIONS, m.region) && Object.hasOwn(REALM_TYPES, m.type) ? { region: m.region, type: m.type } : null };
	}

	// WHAT: The player's choices; each returns new data and leaves the old alone.
	const withChar = (data, key, entry) => Object.assign({}, data, { chars: Object.assign({}, data.chars, { [key]: entry }) });
	const flag = (data, key) => (data.chars[key] ? data : withChar(data, key, { spot: null }));
	function unflag(data, key) {
		const chars = Object.assign({}, data.chars);
		delete chars[key];
		return Object.assign({}, data, { chars });
	}
	// WHAT: Changes one level limit ("normal" or "elite"); a value that makes no sense changes nothing.
	const setMargin = (data, kind, value) => (Number.isInteger(value) && value >= 0 && value <= 60 ? Object.assign({}, data, { margins: Object.assign({}, data.margins, { [kind]: value }) }) : data);
	// WHAT: Changes one price limit ("sales" or "gold"), and the auction houses to take prices from.
	const setLimit = (data, kind, value) => (goodLimit(value) ? Object.assign({}, data, { limits: Object.assign({}, data.limits, { [kind]: value }) }) : data);
	const setMarket = (data, region, type) => clean(Object.assign({}, data, { market: { region, type } }));
	const assign = (data, key, rare) => withChar(data, key, { spot: { npc: rare.npc, name: rare.name, map: rare.maps[0] || null } });
	const clearSpot = (data, key) => (data.chars[key] ? withChar(data, key, { spot: null }) : data);

	// WHAT: The other characters shown on the page that camp the same rare.
	// WHY:  Only the ones shown (`chars`): an ignored or forgotten character's spot counts as free.
	//       ctx = { data, chars, rares, zones }: the choices, the characters shown, rareList() and zoneIndex().
	const campers = (ctx, key, spot) =>
		ctx.chars.filter(c => c.key !== key && ctx.data.chars[c.key] && sameSpot(ctx.data.chars[c.key].spot, spot, ctx.rares));

	// WHAT: What to warn about when `ch` camps this spot, as sentences; [] when nothing. `info` = Wowhead's level line.
	// WHY:  PRD-004 story 32: a warning, never a block. An unknown level says nothing here; the page shows it as unknown.
	function warnings(ctx, ch, spot, info) {
		const out = [], margins = ctx.data.margins;
		const others = campers(ctx, ch.key, spot);
		if (others.length) out.push(`${others.map(c => c.name).join(', ')} already camp${others.length === 1 ? 's' : ''} this rare.`);
		const l = levelOf(info);
		if (l && ch.level) {
			const need = levelNeeded(l, margins);
			if (need > ch.level) out.push(`Too high for level ${ch.level}: this ${l.elite ? 'elite' : 'rare'} is level ${l.level}, and an easy kill needs level ${need}.`);
		}
		// WHAT: The other faction's territory, else a zone the character isn't known to have been in. WHY: One of the two is
		//       enough: a character that hasn't been to an enemy zone needn't be told twice to stay away.
		const maps = spotZones(ctx, spot), names = maps.map(m => (ctx.zones.byId[m] || {}).name || 'This zone').join(', ');
		if (maps.length && maps.every(m => enemyHome(ch, m))) out.push(`${names} is ${otherFaction(ch)} territory.`);
		else if (maps.length) {
			const visited = visitedZones(ch, ctx.chars, ctx.zones);
			if (!maps.some(m => visited.has(m))) out.push(`${ch.name} isn't known to have visited ${names}.`);
		}
		return out;
	}

	// WHAT: The whole zones of a saved spot: its rare's, or the zone saved with it when the rare is gone.
	function spotZones(ctx, spot) {
		const rare = findRare(ctx.rares, spot);
		return rare ? rare.maps : spot.map ? [wholeZone(spot.map, ctx.zones)] : [];
	}

	// WHAT: 'parked' when the character logged out in the spot's zone, else 'on the way'; null without a spot.
	function status(ctx, ch, spot) {
		if (!spot) return null;
		const here = wholeZone(logoutMap(ch, ctx.zones), ctx.zones);
		return here && spotZones(ctx, spot).includes(here) ? 'parked' : 'on the way';
	}

	const api = { zoneIndex, wholeZone, logoutText, rareList, rareName, rareZone, search, findRare, levelOf, clean, flag, unflag, assign, clearSpot, setMargin,
		visitedZones, reachable, suggest, dropChance, spotValue, hasPrices, moneyText, lookupOrder, setLimit, setMarket, REGIONS, REALM_TYPES, warnings, status };
	if (inNode) module.exports = api;
	else root.AttCamping = api;
})(typeof window !== 'undefined' ? window : globalThis);
