// estimate.js — works out a stale alt's current ATT numbers from data the dashboard already has (PRD-001 C).
//
// WHAT: Pure module (no DOM): one character's saved record + its WoW account's account-wide log (awLog) in; per-row
//       gains, overall gain, the thing keys now counted as collected, a by-kind breakdown and `estimable` + reason out.
//       A logged collection newer than the character's save that sits on one of its saved missing lists
//       (MissingList.lua: missing = { z = zones, i = instances, p = professions }) raises that row, every ancestor
//       row (sub-zone > zone > continent) and the overall progress by one. One on the outside-any-row list
//       (missing.o: World Drops, vendor headers, unlearned professions ...) raises the overall progress only.
//       Totals never change.
// WHY:  An alt's own state can't change while it's logged out; only account-wide collections made on other characters
//       can, and GAH logs those. Adding them to the saved numbers spares the player a login per alt (PRD-001 story 1).
//       Standalone with plain inputs/outputs so node tests cover it without a browser or the game (story 20).
//       Exact things, plus for a Unique-mode character the other items sharing a logged look (issue #4, see
//       sharedLooks). The outside list feeds only the overall number because it belongs to no row (issue #3).

(function (root) {
	'use strict';

	// WHAT: Lua arrays can arrive as arrays or as {1: .., 2: ..} objects from the parser; always give an array.
	// WHY:  Same rule as model.js asList; repeated here so this module has no dependencies.
	const asList = x => Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.values(x) : []);

	// WHAT: For each logged kind (awLog entry `k` = ATT's AccountWide setting name), the missing-list thing-key prefixes
	//       its id can appear under. A key is "<prefix>:<id>" (MissingList.lua ThingKey: KEY_CODES[ATT key] or the raw
	//       ATT key when it has no short code).
	// WHY:  The log's id is the key of ATT's account-wide table (GlobalAltHelper.lua THING_SEARCH_FIELDS), and that
	//       is the same id ATT's class for the thing uses as its key (ATT 5.5.8 src/Classes):
	//         Transmog: Sources[sourceID] -> "v";  BattlePets: speciesID -> "pet";  Mounts: Mounts[spellID], class key
	//         mountID = the spell -> "m";  Toys: toyID -> "toy";  Titles -> "t";  Achievements -> "a";
	//         Reputations: factionID -> "rep";  Quests -> "q";  Exploration -> "x";  Illusions: illusionID has no short
	//         code, so it saves under its own name;  Recipes: Spells[spellID] -> recipe groups ("r") or spell groups
	//         ("s");  FlightPaths: "f", plus "flightpathID" for files saved before issue #1 fixed the short code.
	//       Heirlooms are not matched: the log holds the item ID (HeirloomRanks) while ATT's heirloom groups are keyed
	//       by heirloomUnlockID, so the two can't be matched reliably. Such entries count as not matched (no gain).
	const KIND_KEYS = {
		Transmog: ['v'], BattlePets: ['pet'], Mounts: ['m'], Toys: ['toy'], Titles: ['t'], Achievements: ['a'],
		Reputations: ['rep'], Quests: ['q'], Exploration: ['x'], Illusions: ['illusionID'], Recipes: ['r', 's'],
		FlightPaths: ['f', 'flightpathID'],
	};

	// WHAT: The missing-list kinds and the row-key prefix each one feeds ('z:1429', 'i:36', 'p:171').
	// WHY:  The same letters MissingList.lua saves under; model.js reads gains back with the same keys.
	const LIST_KINDS = ['z', 'i', 'p'];
	// WHAT: The outside-any-row list's key in `missing` and in the index below (a single list, not keyed by id).
	// WHY:  MissingList.lua saves it as missing.o (issue #3); its matches raise the overall progress only.
	const OUTSIDE = 'o';

	// WHAT: Why a character can't be estimated: a short label (the "needs a login" chip) and a sentence (hover text).
	// WHY:  The player must see which logins are still necessary and why (PRD-001 story 10).
	const REASONS = {
		'no-log': ['no log yet', 'No account-wide log for its WoW account yet (log any character out once with this addon version).'],
		'before-log': ['saved before the log', 'Saved before the account-wide log began, so what other characters collected since is unknown.'],
		'no-lists': ['no lists saved', 'No missing lists saved for it yet (log it in and out once with this addon version).'],
		'no-filters': ['no filters saved', 'Its ATT filters were not saved yet (log it in and out once with this addon version).'],
		// WHAT: No 'version' reason: an older ATT is a flag on the result (olderAttOf), never a block.
		// WHY:  ADR-001 amended 2026-12-23 / PRD-002: an ATT update changes totals slightly, not which things an alt
		//       has collected, so the gains stay right and the alt is still estimated.
		'bulk': ['ATT refresh', 'An ATT refresh on another character logged too many collections to list them one by one.'],
	};

	// WHAT: "h,k;h,k" -> the thing keys (k), skipping malformed parts.
	// WHY:  Same list format missing-view.js decodes (its decode is the page's shared one); repeated here so this module
	//       has no dependencies. Old key spellings are matched through KIND_KEYS rather than respelled.
	function keysOf(s) {
		const out = [];
		for (const e of String(s || '').split(';')) {
			const i = e.indexOf(',');
			if (i > 0) out.push(e.slice(i + 1));
		}
		return out;
	}

	// WHAT: The ATT count mode from the saved mode text ("|cff..Priest|r Unique Mode"): 'unique', 'completionist' or null.
	// WHY:  Returned so callers (and issue #4's shared-look matching) know which rule applies; exact-item matching,
	//       the only matching in this slice, is correct in both modes.
	function countModeOf(mode) {
		const m = String(mode || '');
		if (/completionist/i.test(m)) return 'completionist';
		if (/unique/i.test(m)) return 'unique';
		return null;
	}

	// WHAT: Simple dotted-version comparison ("5.5.8" < "5.5.10"); text parts compare as text.
	// WHY:  The one copy: model.js uses this function (exported below) for the newest ATT version, so "newest" and
	//       "older than the newest" (olderAttOf) can't disagree. Kept here so this module stays standalone.
	function compareVersions(a, b) {
		const pa = String(a).split(/[.\-]/), pb = String(b).split(/[.\-]/);
		for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
			const x = pa[i] || '0', y = pb[i] || '0';
			const nx = Number(x), ny = Number(y);
			const c = (isNaN(nx) || isNaN(ny)) ? x.localeCompare(y) : nx - ny;
			if (c) return c;
		}
		return 0;
	}

	// WHAT: The first reason this character can't be estimated, or null when it can. `since` = log entries newer than
	//       its save.
	// WHY:  Order = most fundamental first, so the chip names the one thing a login would fix. The ATT version is not
	//       a reason (see olderAttOf).
	function blockReason(raw, log, since) {
		if (!log) return 'no-log';
		const saved = raw.lastUpdated || 0;
		if (typeof log.start !== 'number' || saved < log.start) return 'before-log';
		if (!raw.missing || typeof raw.missing !== 'object') return 'no-lists';
		if (!raw.filters) return 'no-filters';
		if (since.some(e => e.bulk)) return 'bulk';
		return null;
	}

	// WHAT: { scanned, newest } when the character was scanned with an older ATT than the newest any shown character
	//       was scanned with; null otherwise (same version, newer, or no version recorded on either side).
	// WHY:  PRD-002: such an alt is estimated but marked Older ATT, because its totals may be slightly off until its
	//       next login. A save with no recorded version isn't known to be older, so it isn't flagged (the rule
	//       model.js markStale used for its "ATT updated" signal before this flag replaced it).
	function olderAttOf(raw, newestAttVersion) {
		if (!newestAttVersion || !raw.attVersion) return null;
		return compareVersions(raw.attVersion, newestAttVersion) < 0 ? { scanned: raw.attVersion, newest: newestAttVersion } : null;
	}

	// WHAT: Map thing key -> the rows ('z:<id>' etc.) whose own missing list holds it, once per list it's on; 'o' for
	//       each time it's on the outside-any-row list.
	// WHY:  One pass over the character's lists; each log entry is then a few map lookups.
	function indexLists(missing) {
		const idx = new Map();
		const add = (k, list) => { if (!idx.has(k)) idx.set(k, []); idx.get(k).push(list); };
		for (const kind of LIST_KINDS) {
			for (const [id, s] of Object.entries((missing && missing[kind]) || {})) {
				for (const k of keysOf(s)) add(k, kind + ':' + id);
			}
		}
		// WHAT: The outside list (a string; absent in saves made before issue #3).
		if (missing && typeof missing[OUTSIDE] === 'string') for (const k of keysOf(missing[OUTSIDE])) add(k, OUTSIDE);
		return idx;
	}

	// WHAT: The slot a look is worn in, from the item's equip location (ItemScan.lua `e`, INVTYPE_ removed): a robe and
	//       a chest piece are one slot, and so are a one-hand and a main-hand weapon.
	// WHY:  ATT's Unique mode only credits a look between items of the same transmog slot (src/Classes/Transmog.lua
	//       FilterItemSourceUnique: same inventory type, robe vs armour, or the same slot).
	const SLOT_SAME = { ROBE: 'CHEST', WEAPON: 'WEAPONMAINHAND' };
	const slotOf = e => SLOT_SAME[e] || e || '';
	// WHAT: Armour class 4, subclass 5 = Cosmetic. WHY: ATT lets a cosmetic item share a look with any armour type.
	const isCosmetic = it => it.c === 4 && it.sc === 5;

	// WHAT: The shared-look index from the addon's item database (itemDB.items: { [itemID]: { ap, src, c, sc, e } }):
	//       bySrc = source ID -> { ap, c, sc, slot }; byAp = appearance ID -> [source IDs]. Items without `src` (saved
	//       before issue #4, until the next logout fills it in) are left out, so they share no look.
	// WHY:  Built once and passed to every character's estimate (opts.shared); the game's own appearance data is
	//       complete on Forever (checked in game, issue #4), and its source IDs are ATT's (the missing lists' "v:").
	function sharedLooks(items) {
		const bySrc = new Map(), byAp = new Map();
		for (const it of Object.values(items || {})) {
			if (!it || it.ap == null || it.src == null) continue;
			bySrc.set(it.src, { ap: it.ap, c: it.c, sc: it.sc, slot: slotOf(it.e) });
			if (!byAp.has(it.ap)) byAp.set(it.ap, []);
			byAp.get(it.ap).push(it.src);
		}
		return { bySrc, byAp };
	}

	// WHAT: The other source IDs a collected source also counts as collected in ATT's Unique mode: same appearance,
	//       same item class and subclass (or either one cosmetic), same slot.
	// WHY:  The player's choice for issue #4: most of ATT's rule from data the item scan saves. ATT also checks
	//       class/race/faction limits; they aren't saved, so a rare class-locked item may be credited once too often.
	function sameLookSources(shared, src) {
		const me = shared && shared.bySrc.get(src);
		if (!me) return [];
		return (shared.byAp.get(me.ap) || []).filter(s => {
			if (s === src) return false;
			const o = shared.bySrc.get(s);
			const sameType = (o.c === me.c && o.sc === me.sc) || isCosmetic(o) || isCosmetic(me);
			return sameType && o.slot === me.slot;
		});
	}

	// WHAT: A zone row key and every ancestor row key above it ('z:425' -> ['z:425', 'z:1429', 'z:1415']).
	// WHY:  A sub-zone's things are on the sub-zone's own list only, not on its parent's (MissingList.lua), but ATT's
	//       zone and continent numbers include them. Walks the saved parentMapID (continentID when a non-continent row
	//       has none); stops at a continent, an unknown map or a loop.
	function withAncestors(rowKey, zones) {
		const out = [rowKey];
		if (!rowKey.startsWith('z:')) return out;
		const seen = new Set([rowKey.slice(2)]);
		let z = zones[rowKey.slice(2)];
		while (z && z.level !== 'continent') {
			const parent = z.parentMapID != null ? z.parentMapID : z.continentID;
			if (parent == null) break;
			const pid = String(parent);
			if (seen.has(pid) || !zones[pid]) break;
			seen.add(pid);
			out.push('z:' + pid);
			z = zones[pid];
		}
		return out;
	}

	// WHAT: Adds gains ([{ key, kind, rows }]: one thing on one list, with every row it raises) up into the estimate's
	//       numbers: { rows, rowKinds, overall, breakdown }.
	// WHY:  One adding-up for the whole estimate and for one narrowed to some Thing types (narrow).
	function tally(gains) {
		const out = { rows: {}, rowKinds: {}, overall: 0, breakdown: {} };
		for (const g of gains) {
			for (const rowKey of g.rows) {
				out.rows[rowKey] = (out.rows[rowKey] || 0) + 1;
				const kinds = out.rowKinds[rowKey] = out.rowKinds[rowKey] || {};
				kinds[g.kind] = (kinds[g.kind] || 0) + 1;
			}
			out.overall += 1;
			out.breakdown[g.kind] = (out.breakdown[g.kind] || 0) + 1;
		}
		return out;
	}

	// WHAT: The same estimate with only the gains whose thing key passes keep(key); null stays null.
	// WHY:  PRD-003 story 27: under a type filter an alt gains only things of the ticked types. By key, not by logged kind:
	//       a logged recipe can be a Recipe or a Character Unlock, and only the key tells which list entry it raised.
	const narrow = (est, keep) => (est ? Object.assign({}, est, tally((est.gains || []).filter(g => keep(g.key)))) : null);

	// WHAT: The estimate for one character.
	//   raw  = its saved record (characters[key]: lastUpdated, missing, filters, attVersion, mode, zones...)
	//   log  = the awLog of the same WoW account ({ start, entries }), or null
	//   opts = { newestAttVersion, countMode, shared } (the newest ATT version any shown character was scanned with; the
	//          count mode 'unique' / 'completionist', read from the saved mode text when not given; the shared-look
	//          index from sharedLooks, used in Unique mode only)
	// Returns { estimable, reason, reasonShort, reasonText, olderAtt, countMode, rows, rowKinds, overall, collectedKeys,
	//           keyLists, breakdown, gains, matched, unmatched }. rows/rowKinds/breakdown are plain objects; gains are 0 when not
	//           estimable. keyLists = { thing key: [the lists it was on: 'z:1429', 'i:36', 'p:171', 'o'] } (accuracy.js
	//           checks them). olderAtt = { scanned, newest } or null (olderAttOf), set whether or not it is estimable.
	function estimateCharacter(raw, log, opts) {
		const o = opts || {};
		const r = raw || {};
		const saved = r.lastUpdated || 0;
		// WHAT: Entries collected after this character's save (its own collections share its save time, so they're out).
		const since = log ? asList(log.entries).filter(e => e && typeof e.ts === 'number' && e.ts > saved) : [];
		const reason = blockReason(r, log, since);
		const result = {
			estimable: !reason, reason, reasonShort: reason ? REASONS[reason][0] : null, reasonText: reason ? REASONS[reason][1] : null,
			// WHAT: The Older ATT flag, independent of the block reason.
			// WHY:  An alt both on an older ATT and blocked for another reason is still listed in the older-ATT note.
			olderAtt: olderAttOf(r, o.newestAttVersion),
			countMode: o.countMode || countModeOf(r.mode), rows: {}, rowKinds: {}, overall: 0, collectedKeys: [], keyLists: {}, breakdown: {}, gains: [],
			matched: 0, unmatched: 0,
		};
		if (reason || !since.length) return result;
		const idx = indexLists(r.missing);
		const zones = r.zones || {};
		const keys = new Set();
		// WHAT: Each logged thing counts once per list it's on; a thing logged twice (two sessions) counts once.
		// WHY:  Collected is collected; ATT counts a thing once per place it lists it.
		const done = new Set();
		const unique = result.countMode === 'unique' && o.shared;
		for (const e of since) {
			// WHAT: The thing keys this entry collects: its own, plus in Unique mode the other items sharing its look.
			// WHY:  ATT's Unique mode counts a look once for every item that has it (issue #4); Completionist counts
			//       each item on its own, so it keeps the exact key only.
			const candidates = (KIND_KEYS[e.k] || []).map(p => p + ':' + e.id);
			if (unique && e.k === 'Transmog') for (const s of sameLookSources(o.shared, e.id)) candidates.push('v:' + s);
			let hit = false;
			for (const key of candidates) {
				if (done.has(key)) { hit = true; continue; }
				const lists = idx.get(key);
				if (!lists) continue;
				done.add(key);
				hit = true;
				keys.add(key);
				// WHAT: Which lists it was on. WHY: Issue #6 checks each thing per list at the character's next scan.
				result.keyLists[key] = lists.slice();
				for (const list of lists) {
					// WHAT: +1 to the list's own row and every ancestor row (none for the outside list); +1 overall per
					//       list occurrence.
					// WHY:  ATT's overall total counts a thing once per place it lists it, rows and outside alike.
					result.gains.push({ key, kind: e.k, rows: list === OUTSIDE ? [] : withAncestors(list, zones) });
				}
			}
			if (hit) result.matched += 1; else result.unmatched += 1;
		}
		Object.assign(result, tally(result.gains));
		result.collectedKeys = [...keys];
		return result;
	}

	// WHAT: Singular/plural words for every logged kind, for the breakdown ("+2: 1 appearance, 1 pet").
	// WHY:  The one word list: model.js's "needs a login" text uses describeBreakdown too, so the two read alike.
	//       Heirlooms are never an estimate's gain (see KIND_KEYS) but do appear in the staleness text.
	const KIND_WORDS = {
		Transmog: ['appearance', 'appearances'], Recipes: ['recipe', 'recipes'], Mounts: ['mount', 'mounts'],
		BattlePets: ['pet', 'pets'], Toys: ['toy', 'toys'], Titles: ['title', 'titles'], Heirlooms: ['heirloom', 'heirlooms'],
		Illusions: ['illusion', 'illusions'],
		Achievements: ['achievement', 'achievements'], Reputations: ['reputation', 'reputations'], Quests: ['quest', 'quests'],
		Exploration: ['area', 'areas'], FlightPaths: ['flight path', 'flight paths'],
	};
	// WHAT: "1 appearance, 1 pet" from a { kind: count } object, largest first; '' when empty.
	function describeBreakdown(kinds) {
		return Object.entries(kinds || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
			const w = KIND_WORDS[k] || [k, k];
			return `${n} ${n === 1 ? w[0] : w[1]}`;
		}).join(', ');
	}

	const api = { estimateCharacter, narrow, describeBreakdown, sharedLooks, compareVersions, KIND_KEYS, REASONS, _t: { keysOf, withAncestors, countModeOf, indexLists, sameLookSources, slotOf } };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttEstimate = api;
})(typeof window !== 'undefined' ? window : globalThis);
