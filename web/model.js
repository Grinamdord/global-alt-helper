// model.js — turns the parsed GlobalAltHelper SavedVariable into the rows/columns the dashboard renders.
//
// WHAT: Pure data shaping (no DOM): character columns grouped by faction + race, and row sections for zones,
//       dungeons/raids and professions, with per-group subtotals and per-row "all characters" totals.
// WHY:  Keeping this separate from rendering lets it be tested in Node against a real export file, and keeps
//       app.js focused on HTML.

(function (root) {
	'use strict';

	// WHAT: The estimate module (estimate.js): required in node, the page's global in the browser (loaded before this).
	// WHY:  Stale alts show estimated numbers (PRD-001 D); the module stays standalone and testable on its own.
	const Est = (typeof module !== 'undefined' && module.exports) ? require('./estimate.js') : root.AttEstimate;
	// WHAT: The ATT-update-size module (att-update.js), loaded the same way. WHY: model.attUpdate feeds the older-ATT note.
	const AttUpd = (typeof module !== 'undefined' && module.exports) ? require('./att-update.js') : root.AttUpdate;

	// ------------------------------------------------------------------------------------------------
	// Constants
	// ------------------------------------------------------------------------------------------------

	// WHAT: Race display order within each faction (race tokens as returned by UnitRace's 2nd value).
	// WHY:  User asked for Alliance first, then Horde; within a faction, the classic in-game order is familiar.
	//       Unknown/new races fall to the end of their faction, alphabetically.
	const RACE_ORDER = {
		Alliance: ['Human', 'Dwarf', 'NightElf', 'Gnome', 'Draenei', 'Worgen', 'Pandaren', 'VoidElf',
			'LightforgedDraenei', 'DarkIronDwarf', 'KulTiran', 'Mechagnome', 'Dracthyr', 'EarthenDwarf'],
		Horde: ['Orc', 'Scourge', 'Tauren', 'Troll', 'BloodElf', 'Goblin', 'Pandaren', 'Nightborne',
			'HighmountainTauren', 'MagharOrc', 'ZandalariTroll', 'Vulpera', 'Dracthyr', 'EarthenDwarf'],
	};
	const FACTION_ORDER = ['Alliance', 'Horde'];

	// WHAT: Shorter display names for some races, keyed by the name the game saves.
	// WHY:  User request: "High Order Skyborne" is just "Skyborne" in the dashboard. Renamed here, not in the addon,
	//       so characters saved earlier get the short name too.
	const RACE_LABELS = { 'High Order Skyborne': 'Skyborne' };

	// WHAT: The race name to show for a saved or model character.
	// WHY:  One place for the fallbacks and renames; the Crafting page reads saved characters, not model ones.
	const raceLabel = c => RACE_LABELS[c.raceName] || c.raceName || c.race || 'Unknown';

	// WHAT: Fallback class colours (RRGGBB) for exports made before the addon saved classColor.
	// WHY:  New exports carry the in-game colour; these are WoW's standard RAID_CLASS_COLORS values.
	const CLASS_COLORS = {
		WARRIOR: 'c69b6d', PALADIN: 'f48cba', HUNTER: 'aad372', ROGUE: 'fff468', PRIEST: 'ffffff',
		DEATHKNIGHT: 'c41e3a', SHAMAN: '0070dd', MAGE: '3fc7eb', WARLOCK: '8788ee', MONK: '00ff98',
		DRUID: 'ff7c0a', DEMONHUNTER: 'a330c9', EVOKER: '33937f',
	};

	// WHAT: Recommended level ranges [min, max] for the original (Classic) zones, keyed by UiMapID.
	// WHY:  The game's C_Map.GetMapLevels returns nothing for open-world zones on _forever_ (1 of 60 zones had a level
	//       in the export) and ATT doesn't store zone levels. _forever_ uses the Classic UiMapIDs (Elwynn = 1429), so the
	//       well-known Classic ranges fill the gap. Used only when the export has no level for a zone. Capital cities and
	//       _forever_-only zones (Zephras Isle, Riverglades, ...) are intentionally absent: no reliable source.
	const CLASSIC_ZONE_LEVELS = {
		// Eastern Kingdoms
		1426: [1, 10], 1429: [1, 10], 1420: [1, 10], 1436: [10, 20], 1432: [10, 20], 1421: [10, 20],
		1433: [15, 25], 1431: [18, 30], 1424: [20, 30], 1437: [20, 30], 1416: [30, 40], 1417: [30, 40],
		1434: [30, 45], 1418: [35, 45], 1435: [35, 45], 1425: [40, 50], 1427: [43, 50], 1419: [45, 55],
		1428: [50, 58], 1422: [51, 58], 1423: [53, 60], 1430: [55, 60],
		// Kalimdor
		1438: [1, 10], 1411: [1, 10], 1412: [1, 10], 1439: [10, 20], 1413: [10, 25], 1442: [15, 27],
		1440: [18, 30], 1441: [25, 35], 1443: [30, 40], 1445: [35, 45], 1444: [40, 50], 1446: [40, 50],
		1447: [45, 55], 1448: [48, 55], 1449: [48, 55], 1451: [55, 60], 1452: [55, 60],
		// Starting areas (sub-zones)
		425: [1, 5], 427: [1, 5], 460: [1, 5], 461: [1, 5], 462: [1, 5], 465: [1, 5],
	};

	// WHAT: Secondary professions in display order (Cooking, Fishing, First Aid, Archaeology).
	// WHY:  Each gets its own row; anything else is primary and goes into "Primary 1/2".
	const SECONDARY_ORDER = [185, 356, 129, 794];

	// ------------------------------------------------------------------------------------------------
	// Number helpers
	// ------------------------------------------------------------------------------------------------

	// WHAT: Percentage truncated to 2 decimals, capped at 100 — identical to the addon and to ATT's display.
	// WHY:  ATT truncates (Color.lua GetNumberWithZeros); rounding would show 83.12 where ATT shows 83.11.
	function percent(progress, total) {
		if (!total || total <= 0) return null;
		return Math.floor(Math.min(1, progress / total) * 10000 + 1e-7) / 100;
	}

	// WHAT: A save's date and time of day as text, in the computer's own format; `t` in ms.
	// WHY:  The History chart, its cards and the deleted-saves list must show one save the same way.
	const whenText = t => new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

	// WHAT: The saved record's section for each row kind ('z:1' = zone 1...).
	const ROW_FIELDS = { z: 'zones', i: 'instances', p: 'professions' };

	// WHAT: From [id, zone record] pairs, a test (id, record) => is this a top-level zone with no zones under it?
	// WHY:  ATT files some zones where continents go (Zephras Isle, Nazjatar, Arcantina). The Table and the Filter bar
	//       (filter.js) must agree on which these are, or a filtered total stops matching the shown rows.
	function loneZones(pairs) {
		const withZones = new Set([...pairs].filter(([, z]) => z.level === 'zone').map(([, z]) => String(z.continentID)));
		return (id, z) => z.level === 'continent' && !withZones.has(String(id));
	}

	// WHAT: A cell value { progress, total, percent } or null when there's nothing collectible.
	// WHY:  null renders as "—" (not applicable), which is different from 0%.
	function cell(progress, total) {
		if (!total || total <= 0) return null;
		return { progress, total, percent: percent(progress, total) };
	}

	// WHAT: Adds cells together (sum of progress and total), skipping nulls. The sum is marked estimated (`est`, with
	//       the summed saved progress and gain) when any part is.
	// WHY:  Group subtotals and "all characters" totals are weighted by size, not averages of percentages. A sum that
	//       includes an estimate is itself an estimate and must look like one (PRD-001 story 2).
	//       Cells without counts per type (noTypesCell) add nothing; `skipped` says how many there were, and a sum of
	//       nothing else is itself one. WHY: PRD-003 story 24: a sum must not pass for complete, nor "unknown" for "nothing".
	function sumCells(cells) {
		let p = 0, t = 0, gain = 0, est = false, skipped = 0;
		for (const c of cells) if (c) {
			if (c.noTypes) { skipped++; continue; }
			p += c.progress; t += c.total;
			if (c.est) { est = true; gain += c.est.gain; }
		}
		const out = cell(p, t);
		if (!out) return skipped ? noTypesCell() : null;
		if (est) out.est = { saved: p - gain, gain };
		if (skipped) out.skipped = skipped;
		return out;
	}

	// WHAT: The cell of a character whose save has no counts per type, while a type filter is on (filter.js).
	// WHY:  Not null: null means "nothing to collect" and is drawn as done. This one is unknown until its next login.
	const noTypesCell = () => ({ noTypes: true, progress: 0, total: 0, percent: null });

	// WHAT: A cell with this character's estimated gain for the row added (rowKey 'z:<mapID>', 'i:<instanceID>',
	//       'p:<skillID>'); marked `est = { saved, gain, kinds }` when there is a gain. Totals are never changed.
	// WHY:  One place applies the estimate, so zone, instance and profession cells and their sums agree.
	function estCell(ch, rowKey, progress, total) {
		const gain = ch.estimate && ch.estimate.estimable ? (ch.estimate.rows[rowKey] || 0) : 0;
		const c = cell(progress + gain, total);
		if (c && gain > 0) c.est = { saved: progress, gain, kinds: ch.estimate.rowKinds[rowKey] || {} };
		return c;
	}

	// ------------------------------------------------------------------------------------------------
	// Characters / columns
	// ------------------------------------------------------------------------------------------------

	// WHAT: ATT's expansion filters by the names the addon saves (`x`, GlobalAltHelper.lua EXPANSION_FILTERS), oldest first.
	// WHY:  The Last Titan is left out: ATT itself skips it when it checks whether a filter is on, and it has no content yet.
	const EXPANSION_FILTERS = {
		Classic: 'Classic', TBC: 'The Burning Crusade', Wrath: 'Wrath of the Lich King', Cata: 'Cataclysm', MoP: 'Mists of Pandaria',
		WoD: 'Warlords of Draenor', Legion: 'Legion', BfA: 'Battle for Azeroth', SL: 'Shadowlands', DF: 'Dragonflight', TWW: 'The War Within', MID: 'Midnight',
	};

	// WHAT: The ATT settings a save was made with: { mode, exp, key } or null when the save doesn't say. mode = ATT's
	//       mode label without colour codes and with "Solo" for the character's class (`className`), exp = "Midnight only",
	//       "all but Legion", "all expansions"..., key = equal for saves that may share a line.
	// WHY:  Issue #18: numbers counted with other settings must never be joined. The key leaves digits out: with ATT's
	//       level filter on, the label starts with the character's level, and every level-up would start a new line.
	//       ATT writes a Solo mode as the class ("Priest Unique Mode"); without it, one setting is the same for every
	//       character, which the History page's setting picker needs.
	function settingsOf(save, className) {
		if (typeof save.m !== 'string' && typeof save.x !== 'string') return null;
		const label = (save.m || '').replace(/\|c[0-9a-f]{8}|\|r/gi, '').trim();
		// WHAT: () => 'Solo' and only when there is a class. WHY: replace('') would put "Solo" in front of the account's label.
		const mode = className ? label.replace(className, () => 'Solo') : label;
		const all = Object.keys(EXPANSION_FILTERS);
		const on = typeof save.x !== 'string' ? null : save.x === 'all' ? all : all.filter(k => save.x.split(',').includes(k));
		const off = on && all.filter(k => !on.includes(k));
		const names = list => list.map(k => EXPANSION_FILTERS[k]).join(', ');
		// WHAT: Up to three names in full, on or off; in between the short names. WHY: Always says exactly which set it is.
		const exp = !on ? 'unknown expansions' : !off.length ? 'all expansions' : !on.length ? 'no expansions'
			: on.length <= 3 ? names(on) + ' only' : off.length <= 3 ? 'all but ' + names(off) : on.join(', ');
		return { mode, exp, key: mode.replace(/\d+/g, '') + '|' + (on ? on.join(',') : '?') };
	}

	// WHAT: Turns the addon's snapshot list into [{ t: ms timestamp, progress, total, percent }], oldest first.
	// WHY:  The addon appends a snapshot at every save (GlobalAltHelper.lua RecordHistory).
	//       `ts` is the save time; very early test files had only `d` (a local date), read as local midnight. A parse of
	//       an empty Lua table may come back as [] or {}, so accept both and drop malformed entries.
	function historyOf(list, className) {
		const arr = Array.isArray(list) ? list : Object.values(list || {});
		return arr
			.filter(s => s && typeof s.t === 'number' && (typeof s.ts === 'number' || typeof s.d === 'string'))
			.map(s => {
				const t = typeof s.ts === 'number' ? s.ts * 1000 : new Date(s.d + 'T00:00:00').getTime();
				// WHAT: `id` = the save's own key: its `ts`, or `d` on very early saves (the key merge.js uses).
				// WHY:  PRD-003 issue #20: a save clicked on the History chart is deleted by this id (deleted-saves.js).
				const point = { t, id: typeof s.ts === 'number' ? String(s.ts) : s.d, progress: s.p || 0, total: s.t, percent: percent(s.p || 0, s.t) };
				// WHAT: The ATT version the addon recorded on this snapshot (`v`), only on snapshots where it changed.
				// WHY:  PRD-002: measuring an ATT update's size needs the snapshots on each side of a version change.
				//       Named attVersion here because the History chart already uses `v` for its plotted values.
				if (typeof s.v === 'string') point.attVersion = s.v;
				// WHAT: The rows saved with this snapshot (z/i/p: every row on the first save, the changed ones after).
				// WHY:  PRD-003: the Filter bar (filter.js) rebuilds each save's rows to filter History's overall lines.
				if (s.rows) point.rows = s.rows;
				// WHAT: The counts per type saved with it (`k`: all of them on the first such save, the changed ones after),
				//       and the ATT settings it was made with. WHY: Issue #18: the type filter and the separate lines.
				if (s.k) point.counts = s.k;
				const settings = settingsOf(s, className);
				if (settings) point.settings = settings;
				return point;
			})
			.sort((a, b) => a.t - b.t);
	}

	// WHAT: The most two totals may differ, as a share of the larger, to count as made with the same ATT settings.
	// WHY:  On the player's saves ATT's updates moved a total by up to 7% between two saves, while another expansion filter or
	//       Account Mode changed it by 17% or more (checked on 2026-12-31).
	const SAME_TOTAL = 0.1;

	// WHAT: Gives saves that recorded no settings (made before version 0.6) the settings their total matches, marked
	//       `guessed`. Per character from the newest save back: first its own settings, by the total each had on the next
	//       later save; else the settings recorded on any character. A save that matches none stays without.
	// WHY:  User, 2026-12-31: the "older saves" lines split almost every character for no reason. ATT's total says which
	//       filters were on: 82,005 with every expansion, 14,717 with one. Stepping back from save to save follows the slow
	//       growth from ATT's updates, which over a month can add up to more than SAME_TOTAL.
	function guessSettings(chars) {
		const recorded = chars.flatMap(ch => ch.history).filter(pt => pt.settings).map(pt => ({ settings: pt.settings, total: pt.total }));
		if (!recorded.length) return;
		const apart = (a, b) => Math.abs(a - b) / Math.max(a, b, 1);
		// WHAT: The candidate with the nearest total, or null when even that one is too far off.
		const nearest = (list, total) => {
			let best = null;
			for (const c of list) if (apart(c.total, total) <= SAME_TOTAL && (!best || apart(c.total, total) < apart(best.total, total))) best = c;
			return best;
		};
		for (const ch of chars) {
			// WHAT: This character's settings: key → { settings, total on the save last looked at }.
			const own = new Map();
			for (const pt of [...ch.history].reverse()) {
				if (!pt.settings) {
					const match = nearest(own.values(), pt.total) || nearest(recorded, pt.total);
					if (match) pt.settings = Object.assign({}, match.settings, { guessed: true });
				}
				if (pt.settings) own.set(pt.settings.key, { settings: pt.settings, total: pt.total });
			}
		}
	}

	// WHAT: A save's settings key, null when they are unknown: none recorded and none that match (guessSettings).
	const settingsKey = pt => (pt.settings ? pt.settings.key : null);

	// WHAT: The saves the hover card compares: those with the newest save's settings.
	// WHY:  Progress keeps counting across saves from before the settings were recorded (user, 2026-12-29), because
	//       guessSettings gives those their settings. Different settings are never mixed (14,700 against 81,000 things is no
	//       progress), and a save that matched nothing was counted differently too.
	const comparable = hist => {
		const key = hist.length ? settingsKey(hist[hist.length - 1]) : null;
		return hist.filter(pt => settingsKey(pt) === key);
	};

	// WHAT: Collected-item gains: last session (since the previous snapshot), last 7 / 30 days, since tracking began.
	// WHY:  Counts (not % points) are the honest measure: ATT adding content raises the total and lowers the %, even on a
	//       day the character collected things. The baseline for "last N days" is the newest snapshot at least N days
	//       older than the latest one; if none is that old, `partial` is set (the window isn't covered yet).
	//       `hist` in the result = the saves compared, for the card's small chart.
	function trendOf(history) {
		const hist = comparable(history);
		if (!hist.length) return null;
		const last = hist[hist.length - 1];
		const since = days => {
			const cutoff = last.t - days * 86400000;
			let base = null;
			for (const s of hist) if (s.t <= cutoff) base = s;
			const partial = !base;
			base = base || hist[0];
			return { gain: last.progress - base.progress, from: base, partial };
		};
		const prev = hist.length > 1 ? hist[hist.length - 2] : null;
		return {
			hist, first: hist[0], last, points: hist.length,
			session: prev ? { gain: last.progress - prev.progress, from: prev } : null,
			week: since(7), month: since(30), all: since(Infinity),
		};
	}

	// WHAT: Compares dotted version strings numerically ("5.4.19" < "5.4.20"); non-numeric parts compare as text.
	// WHY:  estimate.js's function, not a copy: the newest ATT version (here) and the estimate's "older than the
	//       newest" check must use the same rule. Still exported from this module for app.js and the update notice.
	const compareVersions = Est.compareVersions;

	// WHAT: The newest ATT version any of these characters was scanned with, or null when none recorded one.
	// WHY:  The single source for "older than the newest" (PRD-002): applyEstimates passes it to the estimate, whose
	//       Older ATT flag feeds the older-ATT note and name marker, so every place that shows it agrees.
	function newestAttVersion(chars) {
		const versions = chars.map(ch => ch.raw.attVersion).filter(Boolean);
		return versions.length ? versions.reduce((a, b) => compareVersions(a, b) >= 0 ? a : b) : null;
	}

	// WHAT: Lua arrays can arrive as arrays or as {1: .., 2: ..} objects from the parser; always give an array.
	const asList = x => Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.values(x) : []);

	// WHAT: Base profession skill IDs. WHY: A recipe needing one of these is skipped for characters without it; any other
	//       required skill (e.g. a specialisation) isn't exported per character, so it's treated as usable (safe side).
	const BASE_PROFESSIONS = new Set([129, 164, 165, 171, 182, 185, 186, 197, 202, 333, 356, 393, 755, 773, 794]);

	// WHAT: Whether a logged account-wide collection can count for this character, by ATT's own rules:
	//       its item type (f) and equip slot (loc) must be in the character's ATT filters, and its class / race /
	//       faction / profession limits must match. A "bulk" entry (too many to list) counts for everyone.
	// WHY:  User: a mail appearance shouldn't flag a mage. Mirrors ATT's per-character filters (Filter.lua).
	function usableBy(e, raw, filters) {
		if (e.bulk) return true;
		if (e.f != null && !filters.has(e.f)) return false;
		if (e.f != null && e.loc != null && !filters.has(e.loc)) return false;
		const c = asList(e.c);
		if (c.length && raw.classID != null && !c.includes(raw.classID)) return false;
		const races = asList(e.races);
		if (races.length && raw.raceID != null && !races.includes(raw.raceID)) return false;
		if (e.r != null && raw.factionID != null && e.r !== raw.factionID) return false;
		if (e.sk != null && BASE_PROFESSIONS.has(e.sk) && !(raw.professions && raw.professions[e.sk])) return false;
		return true;
	}

	// WHAT: "2 appearances, 1 mount" from the relevant log entries, plus "N items from an ATT refresh" for bulk entries.
	// WHY:  The words come from estimate.js describeBreakdown, so the chip and the estimate's hover text read alike.
	function describeThings(entries) {
		const counts = {};
		let bulk = 0;
		for (const e of entries) {
			if (e.bulk) { bulk += e.bulk; continue; }
			counts[e.k] = (counts[e.k] || 0) + 1;
		}
		const words = Est.describeBreakdown(counts);
		const refresh = bulk ? `${bulk} items from an ATT refresh` : '';
		return [words, refresh].filter(Boolean).join(', ');
	}

	// WHAT: Sets ch.stale = { reasons: [...] } (or null) on each character: does its column probably need a login?
	// WHY:  Logging into every alt just to refresh is tedious (user). An alt's numbers only change without playing it
	//       when something account-wide (appearance, recipe, mount...) was collected on another character: the
	//       account's account-wide count grew since this character's save, compared only among characters from the same
	//       file (= same WoW account). Entries saved before the addon recorded these fields can't be checked and say
	//       so. "Stale" means "may be out of date": only the game knows whether a new appearance is usable by this alt.
	//       An ATT update is not a staleness reason (PRD-002): the estimate's Older ATT flag covers it (applyEstimates).
	function markStale(chars, awLogs = {}) {
		const bySrc = new Map();
		for (const ch of chars) {
			const src = ch.raw._src || '';
			if (!bySrc.has(src)) bySrc.set(src, []);
			bySrc.get(src).push(ch);
		}
		for (const [src, group] of bySrc) {
			const counts = group.map(ch => ch.raw.accountWide).filter(n => typeof n === 'number');
			const maxCount = counts.length ? Math.max(...counts) : null;
			const log = awLogs[src];
			const entries = log ? asList(log.entries) : [];
			for (const ch of group) {
				const reasons = [];
				const own = ch.raw.accountWide;
				const saved = ch.raw.lastUpdated || 0;
				// WHAT: Use the per-item log when it covers everything since this character's save and the character
				//       exported its filters; otherwise fall back to the plain account-wide count below.
				const logCovers = log && ch.raw.filters && typeof log.start === 'number' && saved >= log.start;
				if (logCovers) {
					const filters = new Set(asList(ch.raw.filters));
					const relevant = entries.filter(e => e && e.ts > saved && usableBy(e, ch.raw, filters));
					const n = relevant.reduce((s, e) => s + (e.bulk || 1), 0);
					if (n > 0) {
						reasons.push({ kind: 'account', gain: n, text: `New on other characters since its last save, usable by this one: ${describeThings(relevant)}` });
					}
				} else if (typeof own !== 'number') {
					reasons.push({ kind: 'unknown', text: 'Saved before staleness tracking. Log in once to start checking it.' });
				} else if (maxCount > own) {
					const n = maxCount - own;
					reasons.push({ kind: 'account', gain: n, text: `${n} account-wide collection${n === 1 ? '' : 's'} (appearances, recipes, mounts…) made on other characters since its last save (any armour/weapon type; log in once to check only what it can use)` });
				}
				ch.stale = reasons.length ? { reasons } : null;
			}
		}
	}

	// WHAT: Runs the estimate (estimate.js) for every shown character with its own WoW account's log, and updates
	//       staleness to match: ch.estimate = the module's result; ch.global = estimated overall progress; an estimable
	//       character no longer "needs a login" (ch.stale = null); a stale one that can't be estimated keeps its reasons
	//       and gets ch.stale.blocked = { reason, short, text } (why it can't be estimated). ch.olderAtt = the estimate's
	//       Older ATT flag ({ scanned, newest } or null), set estimable or not.
	// WHY:  PRD-001 D: the Table, totals and the All characters column use estimated progress for estimable stale alts,
	//       and the "needs a login" chip lists only the alts the dashboard can't estimate. Ignored characters never get
	//       here (buildColumns drops them first), exactly as for staleness. History (ch.history) is never touched.
	//       `items` = the item database's items (itemDB.items) for Unique-mode shared looks (issue #4), or null.
	function applyEstimates(chars, awLogs, items) {
		const newest = newestAttVersion(chars);
		// WHAT: The shared-look index, built once for every character. WHY: ~10,000 items; one pass, not one per alt.
		const shared = items ? Est.sharedLooks(items) : null;
		for (const ch of chars) {
			const est = Est.estimateCharacter(ch.raw, awLogs[ch.raw._src || ''] || null, { newestAttVersion: newest, shared });
			ch.estimate = est;
			// WHAT: Copy the Older ATT flag onto the character. WHY: The note, name marker and hover card read it there.
			ch.olderAtt = est.olderAtt;
			if (est.estimable) {
				// WHAT: Account-wide collections it can't use simply don't match its lists, so it is current as estimated.
				ch.stale = null;
				if (est.overall > 0 && ch.global) {
					ch.global = cell(ch.global.progress + est.overall, ch.global.total);
					ch.global.est = { saved: ch.savedGlobal.progress, gain: est.overall, kinds: est.breakdown };
				}
			} else if (ch.stale) {
				ch.stale.blocked = { reason: est.reason, short: est.reasonShort, text: est.reasonText };
			}
		}
	}

	// WHAT: XP and rested XP for a character, with rested estimated up to `nowSec`.
	// WHY:  The value saved at logout goes stale while the character is offline. WoW grants rested XP offline at
	//       5% of the level's XP per 8 hours in an inn or city, a quarter of that elsewhere, capped at 1.5 levels.
	//       Returns null without XP data, { max: true } at max level.
	const RESTED_PER_8H = 0.05, RESTED_OUTSIDE = 0.25, RESTED_CAP = 1.5;
	function restedOf(stats, level, nowSec) {
		const s = stats || {};
		if (s.maxLevel && level != null && level >= s.maxLevel) return { max: true };
		if (!(s.xpMax > 0) || s.xp == null) return null;
		const cap = s.xpMax * RESTED_CAP;
		const rate = s.xpMax * RESTED_PER_8H * (s.resting ? 1 : RESTED_OUTSIDE) / (8 * 3600); // XP per second
		const since = s.lastSeen ? Math.max(0, nowSec - s.lastSeen) : 0;
		const now = Math.min(cap, (s.rested || 0) + rate * since);
		return {
			xpPct: s.xp / s.xpMax * 100,
			rested: Math.round(now),
			restedPct: now / s.xpMax * 100,          // in levels × 100 (150 = full)
			capPct: now / cap * 100,                 // 0..100, for the bar
			fullInSec: now >= cap ? 0 : (cap - now) / rate,
			resting: !!s.resting,
			estimated: since > 0 && now > (s.rested || 0),
		};
	}

	// WHAT: Normalises one exported character into a column descriptor.
	function makeCharacter(key, c) {
		const dash = key.lastIndexOf('-');
		return {
			key,
			// WHAT: Prefer the game's own display name; fall back to the key.
			// WHY:  Splitting "Name-Realm" is unreliable (see addon comment on `name`).
			name: c.name || key,
			realm: c.realm || (dash > 0 ? key.slice(dash + 1) : ''),
			className: c.class || c.classFile || '?',
			classFile: c.classFile || '',
			color: '#' + (c.classColor || CLASS_COLORS[c.classFile] || 'cccccc'),
			race: c.race || 'Unknown',
			raceName: raceLabel(c),
			faction: c.faction || 'Neutral',
			level: c.level,
			lastUpdated: c.lastUpdated,
			mode: c.mode,
			stats: c.stats || {},
			global: c.global ? cell(c.global.progress, c.global.total) : null,
			// WHAT: The saved overall cell, kept when `global` is replaced by an estimate (applyEstimates).
			savedGlobal: c.global ? cell(c.global.progress, c.global.total) : null,
			currentZone: c.currentZone,
			rested: restedOf(c.stats, c.level, Date.now() / 1000),
			raw: c,
		};
	}

	// WHAT: The Account column's key, name and colour (ATT's own colour for Account Mode).
	// WHY:  Issue #19. The key can't be a character's: those are always "Name-Realm".
	const ACCOUNT = { key: '*account*', name: 'Account', color: '#00ccff' };

	// WHAT: The export data as the Account view reads it: `accountView` = the account's record (GlobalAltHelper.lua
	//       WriteAccount) and its History under ACCOUNT.key; null when no Account Mode logout has been saved.
	// WHY:  buildModel, the deleted saves and the Filter bar then work on the account exactly as on a character. The
	//       characters stay in the data for the pages that aren't about collection numbers.
	function accountData(data) {
		const a = data && data.account;
		if (!a || !a.record || !a.record.global) return null;
		return Object.assign({}, data, { accountView: a.record, history: { [ACCOUNT.key]: a.history || [] } });
	}

	// WHAT: The Account view's one column. No estimate, "needs a login" mark or race: `account` tells the page to leave
	//       a character's details out.
	// WHY:  PRD-003 story 31: an account count is one number. An estimate adds what *other* characters collected since an
	//       alt's save, which means nothing for the whole account.
	function accountColumn(data) {
		const ch = Object.assign(makeCharacter(ACCOUNT.key, data.accountView),
			{ account: true, name: ACCOUNT.name, color: ACCOUNT.color, className: '', race: ACCOUNT.name, raceName: ACCOUNT.name, attRanks: null, stale: null, estimate: null });
		ch.history = historyOf((data.history || {})[ch.key]);
		guessSettings([ch]);
		ch.trend = trendOf(ch.history);
		return { chars: [ch], groups: [{ faction: ch.faction, race: ch.race, raceName: ch.raceName, chars: [ch] }] };
	}

	// WHAT: Sort key for a race within its faction.
	function raceRank(faction, race) {
		const list = RACE_ORDER[faction] || [];
		const i = list.indexOf(race);
		return i < 0 ? 1000 : i;
	}

	// WHAT: Builds the ordered character list and the race groups for the merged header row.
	// WHY:  Order = faction (Alliance, Horde, others) → race → class name → character name, so each class sits in the
	//       same relative position across race groups (user request).
	function buildColumns(data) {
		if (data.accountView) return accountColumn(data);
		// WHAT: Skip characters on the addon's ignore list (/gah ignore).
		// WHY:  The addon keeps their entry (un-ignoring restores it; their gold still counts, see hiddenGold) but hides it.
		const ignored = data.ignored || {};
		const chars = Object.keys(data.characters || {}).filter(k => !ignored[k]).map(k => makeCharacter(k, data.characters[k]));
		// WHAT: Attach ATT's saved profession levels ({ skillID: rank }) by character name.
		// WHY:  Available for every character without relogging (see app.js loadFromServer).
		const attRanks = data.attRanks || {};
		chars.forEach(ch => { ch.attRanks = attRanks[String(ch.name).toLowerCase()] || null; });
		// WHAT: Attach each character's daily progress history and the derived deltas (hover card + trend line).
		const history = data.history || {};
		chars.forEach(ch => { ch.history = historyOf(history[ch.key], ch.className); });
		// WHAT: Once every character's saves are read, and before the deltas. WHY: It compares characters with each other.
		guessSettings(chars);
		chars.forEach(ch => { ch.trend = trendOf(ch.history); });
		// WHAT: Logs per source file; a file picked directly (no server) has its log at the top level and no _src.
		const awLogs = Object.assign({}, data.awLogs || {});
		if (data.awLog) awLogs[''] = data.awLog;
		markStale(chars, awLogs);
		applyEstimates(chars, awLogs, data.itemDB && data.itemDB.items);
		const factionRank = f => { const i = FACTION_ORDER.indexOf(f); return i < 0 ? 99 : i; };
		chars.sort((a, b) =>
			factionRank(a.faction) - factionRank(b.faction) ||
			raceRank(a.faction, a.race) - raceRank(b.faction, b.race) ||
			a.raceName.localeCompare(b.raceName) ||
			a.className.localeCompare(b.className) ||
			a.name.localeCompare(b.name));

		// WHAT: Consecutive characters with the same faction + race form one merged header cell.
		const groups = [];
		for (const ch of chars) {
			const last = groups[groups.length - 1];
			if (last && last.faction === ch.faction && last.race === ch.race) last.chars.push(ch);
			else groups.push({ faction: ch.faction, race: ch.race, raceName: ch.raceName, chars: [ch] });
		}
		return { chars, groups };
	}

	// ------------------------------------------------------------------------------------------------
	// Rows
	// ------------------------------------------------------------------------------------------------

	// WHAT: Collects one table per character for a section (zones / instances / professions) and the union of row IDs.
	// WHY:  Characters exported at different times may have slightly different rows; the union shows them all.
	function unionRecords(chars, field) {
		const meta = new Map();
		for (const ch of chars) {
			const t = ch.raw[field] || {};
			for (const id of Object.keys(t)) if (!meta.has(id)) meta.set(id, t[id]);
		}
		return meta;
	}

	// WHAT: Row ordering inside a group: by name, or by recommended level (unknown levels last), then name.
	// WHY:  User wants to sort zones/dungeons/raids by recommended level. Works on any object with
	//       name/label + levelMin/levelMax.
	function makeSorter(sortBy) {
		const nameOf = r => r.label || r.name || '';
		const lvl = r => (r.levelMin != null ? r.levelMin : (r.levelMax != null ? r.levelMax : Infinity));
		if (sortBy === 'level') {
			return (a, b) => (lvl(a) - lvl(b)) || ((a.levelMax || 0) - (b.levelMax || 0)) || nameOf(a).localeCompare(nameOf(b));
		}
		return (a, b) => nameOf(a).localeCompare(nameOf(b));
	}

	// WHAT: Level fields for a row: the export's own level, else (zones only, via mapID) the Classic table.
	// WHY:  See CLASSIC_ZONE_LEVELS. Instances pass no mapID, so they only ever use the exported level.
	const levelOf = (rec, mapID) => {
		if (rec.levelMin != null) return { levelMin: rec.levelMin, levelMax: rec.levelMax != null ? rec.levelMax : rec.levelMin };
		const known = mapID != null && CLASSIC_ZONE_LEVELS[mapID];
		return known ? { levelMin: known[0], levelMax: known[1] } : { levelMin: null, levelMax: null };
	};

	// WHAT: A row: label + one cell per character + an all-characters total.
	function makeRow(id, label, chars, getCell, opts) {
		const cells = chars.map(getCell);
		return Object.assign({
			id, label, cells,
			total: (opts && opts.noTotal) ? null : sumCells(cells),
		}, opts || {});
	}

	// WHAT: Zones grouped by continent: the continent's own row is the group header, zones (and their sub-zones,
	//       indented) are the group's rows.
	// WHY:  ATT's continent row already includes its zones, so a collapsed continent shows a correct total without
	//       double counting.
	function buildZonesByContinent(chars, meta, sorter) {
		const byId = id => ch => { const z = (ch.raw.zones || {})[id]; return z ? estCell(ch, 'z:' + id, z.progress, z.total) : null; };
		// WHAT: Sort [id, record] pairs using the same level fallback the rows display.
		const withLevel = ([id, z]) => Object.assign({ name: z.name }, levelOf(z, Number(id)));
		const pairSort = (a, b) => sorter(withLevel(a), withLevel(b));
		const continents = [...meta.entries()].filter(([, z]) => z.level === 'continent');
		const groups = continents.map(([cid, cz]) => {
			const zoneIds = [...meta.entries()]
				.filter(([, z]) => z.level === 'zone' && String(z.continentID) === cid)
				.sort(pairSort);
			const rows = [];
			for (const [zid, z] of zoneIds) {
				rows.push(makeRow('zone:' + zid, z.name, chars, byId(zid), Object.assign({ mapID: Number(zid), indent: 0 }, levelOf(z, Number(zid)))));
				// WHAT: Sub-zones directly under their zone, indented (sorted the same way, but kept under their zone).
				const subs = [...meta.entries()]
					.filter(([, s]) => s.level === 'subzone' && String(s.parentMapID) === zid)
					.sort(pairSort);
				for (const [sid, s] of subs) rows.push(makeRow('zone:' + sid, s.name, chars, byId(sid), Object.assign({ mapID: Number(sid), indent: 1 }, levelOf(s, Number(sid)))));
			}
			return {
				id: 'continent:' + cid,
				header: makeRow('zone:' + cid, cz.name, chars, byId(cid), Object.assign({ mapID: Number(cid) }, levelOf(cz, Number(cid)))),
				rows,
			};
		});
		return groups.sort((a, b) => a.header.label.localeCompare(b.header.label));
	}

	// WHAT: Zones grouped by the expansion they were added in; group header = sum of the group's zones.
	// WHY:  Retail users think in expansions. Continent rows are left out here (their zones are listed instead) so the
	//       sum isn't double counted, except a top-level zone with no zones under it (Nazjatar, Arcantina): nothing else
	//       stands for it, so leaving it out dropped it from the table and from its expansion's sum. Sub-zones are
	//       left out of the sum because their zone already includes them.
	function buildZonesByExpansion(chars, meta, sorter) {
		const byId = id => ch => { const z = (ch.raw.zones || {})[id]; return z ? estCell(ch, 'z:' + id, z.progress, z.total) : null; };
		const buckets = new Map();
		const isLone = loneZones(meta);
		for (const [id, z] of meta.entries()) {
			if (z.level !== 'zone' && !isLone(id, z)) continue;
			const key = z.expansionID != null ? String(z.expansionID) : '?';
			if (!buckets.has(key)) buckets.set(key, { name: z.expansion || 'Unknown expansion', ids: [] });
			buckets.get(key).ids.push(id);
		}
		return [...buckets.entries()]
			.sort((a, b) => (Number(a[0]) || 999) - (Number(b[0]) || 999))
			.map(([key, b]) => {
				const rows = b.ids.map(id => makeRow('zone:' + id, meta.get(id).name, chars, byId(id), Object.assign({ mapID: Number(id), indent: 0 }, levelOf(meta.get(id), Number(id)))))
					.sort(sorter);
				return {
					id: 'zexp:' + key,
					header: makeRow('zexp:' + key, b.name, chars, (_, i) => sumCells(rows.map(r => r.cells[i]))),
					rows,
				};
			});
	}

	// WHAT: Dungeons/raids grouped by expansion; dungeons first, then raids, each alphabetical; header = group sum.
	// WHY:  Instances have no parent row in the export, so the expansion header is a computed subtotal.
	function buildInstances(chars, meta, sorter) {
		const byId = id => ch => { const r = (ch.raw.instances || {})[id]; return r ? estCell(ch, 'i:' + id, r.progress, r.total) : null; };
		// WHAT: Group by expansion when the data has expansions; otherwise group into "Dungeons" and "Raids".
		// WHY:  _forever_'s ATT database lists instances without expansion headers, which would put everything in a
		//       single "Other" group.
		const hasExpansions = [...meta.values()].some(r => r.expansionID != null);
		const buckets = new Map();
		for (const [id, r] of meta.entries()) {
			const key = hasExpansions ? (r.expansionID != null ? String(r.expansionID) : '?') : (r.type === 'raid' ? '2' : '1');
			const name = hasExpansions ? (r.expansion || 'Other') : (r.type === 'raid' ? 'Raids' : 'Dungeons');
			if (!buckets.has(key)) buckets.set(key, { name, ids: [] });
			buckets.get(key).ids.push(id);
		}
		return [...buckets.entries()]
			.sort((a, b) => (Number(a[0]) || 999) - (Number(b[0]) || 999))
			.map(([key, b]) => {
				const rows = b.ids
					.map(id => {
						const r = meta.get(id);
						// WHAT: Dungeon/Raid tag only when grouped by expansion (Retail).
						// WHY:  When the groups themselves are "Dungeons" / "Raids", the tag repeats the group name.
						// WHAT: instanceID: the dungeon hunting lists (hunt-view.js) find the row's instance by it.
						return makeRow('inst:' + id, r.name, chars, byId(id), Object.assign({ tag: hasExpansions ? (r.type === 'raid' ? 'Raid' : 'Dungeon') : null, typeOrder: r.type === 'raid' ? 1 : 0, indent: 0, instanceID: Number(id) }, levelOf(r)));
					})
					.sort((x, y) => (x.typeOrder - y.typeOrder) || sorter(x, y));
				return {
					id: 'iexp:' + key,
					header: makeRow('iexp:' + key, b.name, chars, (_, i) => sumCells(rows.map(r => r.cells[i]))),
					rows,
				};
			});
	}

	// WHAT: Gathering professions' skill line IDs: Herbalism, Mining, Skinning.
	// WHY:  User rule: a character's crafting profession goes in the "Primary" row and gathering in "Secondary".
	const GATHERING = new Set([182, 186, 393]);

	// WHAT: Profession rows: Primary, Secondary (the two primary-profession slots), then one row per secondary
	//       profession (Cooking, Fishing, ...) any character has.
	// WHY:  User layout. Slot cells carry the profession (icon/name/rank) since it differs per character.
	function buildProfessions(chars) {
		// WHAT: The account: one row per profession, by name. WHY: It has all of them, not one character's two slots.
		if (chars.length === 1 && chars[0].account) {
			return Object.entries(chars[0].raw.professions || {}).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, p]) =>
				makeRow('prof:' + id, p.name, chars, ch => Object.assign(estCell(ch, 'p:' + id, p.progress, p.total) || { progress: 0, total: 0, percent: null },
					{ skillID: Number(id), name: p.name }), { profession: true, skillID: Number(id), indent: 0 }));
		}
		// WHAT: Per character: primaries ordered crafting before gathering, then by name; secondaries by skill ID.
		// WHY:  Crafting-first is the user's chosen rule (e.g. Blacksmithing over Mining). The name tie-break keeps two
		//       crafting (or two gathering) professions in a stable order from save to save.
		const perChar = chars.map(ch => {
			const profs = ch.raw.professions || {};
			const list = Object.keys(profs).map(id => {
				const p = Object.assign({ skillID: Number(id) }, profs[id]);
				// WHAT: Prefer ATT's saved skill level; keep the export's max only if it still fits.
				// WHY:  ATT's level exists for every character; the export's level is missing for characters scanned at
				//       logout. ATT doesn't store the max (training cap), so it's shown only when the export has one
				//       that's not below the level.
				const attRank = ch.attRanks && ch.attRanks[id];
				if (attRank != null) {
					p.rank = attRank;
					if (p.maxRank != null && p.maxRank < attRank) p.maxRank = null;
				}
				return p;
			});
			const isSecondary = p => p.kind ? p.kind === 'secondary' : SECONDARY_ORDER.includes(p.skillID);
			return {
				primary: list.filter(p => !isSecondary(p)).sort((a, b) =>
					(GATHERING.has(a.skillID) - GATHERING.has(b.skillID)) || a.name.localeCompare(b.name)),
				secondary: new Map(list.filter(isSecondary).map(p => [p.skillID, p])),
			};
		});
		// WHAT: ch = the column's character, for its estimated gain on this profession (row key 'p:<skillID>').
		const profCell = (p, ch) => p ? Object.assign(estCell(ch, 'p:' + p.skillID, p.progress, p.total) || { progress: 0, total: 0, percent: null },
			{ skillID: p.skillID, name: p.name, rank: p.rank, maxRank: p.maxRank }) : null;

		const rows = [];
		// WHAT: Row labels for the two primary-profession slots.
		// WHY:  User preference: "Primary" / "Secondary" instead of "Primary 1" / "Primary 2". (Cooking, Fishing and
		//       First Aid keep their own rows below.)
		const SLOT_LABELS = ['Primary', 'Secondary'];
		for (let slot = 0; slot < 2; slot++) {
			rows.push(makeRow('prof:primary' + (slot + 1), SLOT_LABELS[slot], chars,
				// WHAT: All-characters total included (weighted sum across whatever professions sit in this slot).
				// WHY:  User asked for it even though it mixes different professions; it reads as "overall progress
				//       on everyone's Primary / Secondary profession".
				(ch, i) => profCell(perChar[i].primary[slot], ch), { profession: true, indent: 0 }));
		}
		// WHAT: Secondary rows in fixed order, then any unexpected secondary IDs.
		const present = new Set();
		perChar.forEach(pc => pc.secondary.forEach((_, id) => present.add(id)));
		const ids = SECONDARY_ORDER.filter(id => present.has(id)).concat([...present].filter(id => !SECONDARY_ORDER.includes(id)));
		for (const id of ids) {
			const name = perChar.map(pc => pc.secondary.get(id)).find(Boolean).name;
			rows.push(makeRow('prof:' + id, name, chars, (ch, i) => profCell(perChar[i].secondary.get(id), ch),
				{ profession: true, skillID: id, indent: 0 }));
		}
		return rows;
	}

	// ------------------------------------------------------------------------------------------------
	// Per-character stats for the hover card
	// ------------------------------------------------------------------------------------------------

	// WHAT: Derived stats: zones/instances at 100%, best and worst zone.
	// WHY:  Shown in the hover card; computed here because they need the whole character record.
	function derivedStats(ch) {
		const zones = Object.values(ch.raw.zones || {}).filter(z => z.level !== 'continent' && z.total > 0);
		const inst = Object.values(ch.raw.instances || {}).filter(r => r.total > 0);
		const withPct = zones.map(z => ({ name: z.name, pct: percent(z.progress, z.total) }));
		// WHAT: Best = highest % not yet complete; worst = lowest % (ignoring 100% and empty zones).
		const open = withPct.filter(z => z.pct < 100).sort((a, b) => b.pct - a.pct);
		return {
			zonesComplete: withPct.filter(z => z.pct >= 100).length,
			zonesTotal: withPct.length,
			instancesComplete: inst.filter(r => r.progress >= r.total).length,
			instancesTotal: inst.length,
			closestZone: open[0] || null,
			furthestZone: open.length ? open[open.length - 1] : null,
		};
	}

	// ------------------------------------------------------------------------------------------------
	// Entry point
	// ------------------------------------------------------------------------------------------------

	// WHAT: Each hidden character's gold: the newer of the inventory record's (Inventory.lua, saved with every bag read)
	//       and the old dashboard save's; null when neither has any.
	// WHY:  Hidden characters get no dashboard save, so their gold was either missing (hidden before the first save) or
	//       frozen at the last save before hiding (user report: "includes only 2 of the 4 bankers"). The inventory record
	//       is kept for hidden characters too.
	function hiddenGold(data) {
		return Object.keys(data.ignored || {}).map(k => {
			const c = (data.characters || {})[k];
			const inv = (data.inventory || {})[k];
			const saved = c && c.stats && typeof c.stats.gold === 'number' ? { gold: c.stats.gold, at: c.lastUpdated || 0 } : null;
			const live = inv && typeof inv.money === 'number' ? { gold: inv.money, at: inv.bagsAt || 0 } : null;
			// WHAT: Prefer the newer reading; the inventory one wins a tie since it's taken during play.
			const best = saved && live ? (live.at >= saved.at ? live : saved) : (live || saved);
			const ignoredName = typeof data.ignored[k] === 'string' ? data.ignored[k] : null;
			return { name: (c && c.name) || (inv && inv.name) || ignoredName || k, gold: best ? best.gold : null };
		});
	}

	// WHAT: Builds the full view model for one SavedVariables file.
	// WHY:  zoneGrouping = "continent" | "expansion" switches the Zones section's grouping;
	//       sortBy = "name" | "level" orders rows within each group.
	function buildModel(data, zoneGrouping, sortBy) {
		const sorter = makeSorter(sortBy);
		const { chars, groups } = buildColumns(data);
		const zoneMeta = unionRecords(chars, 'zones');
		const instMeta = unionRecords(chars, 'instances');
		chars.forEach(ch => { ch.derived = derivedStats(ch); });
		// WHAT: Number of distinct known expansions among zones.
		// WHY:  The "group zones by expansion" switch is only offered when it would actually split zones (Retail).
		const zoneExpansions = new Set([...zoneMeta.values()].filter(z => z.level === 'zone' && z.expansionID != null).map(z => z.expansionID));
		// WHAT: The newest ATT version any shown character was scanned with, worked out once for the model.
		// WHY:  The same value applyEstimates used (the order of chars doesn't change it); exposed so the update size and
		//       the tests read the model's own answer instead of recomputing it.
		const newest = newestAttVersion(chars);
		return {
			canGroupByExpansion: zoneExpansions.size > 1,
			// WHAT: True for the Account view (accountData). WHY: The page then draws one column without character details.
			account: !!data.accountView,
			chars,
			// WHAT: Gold held by ignored (hidden) characters: [{ name, gold }], gold null when none is saved yet.
			// WHY:  User: a bank alt is hidden from the table but its money still belongs in the gold total.
			hiddenGold: hiddenGold(data),
			// WHAT: The shown characters on an older ATT than the newest (ch.olderAtt), in column order.
			// WHY:  PRD-002: the toolbar's "N on older ATT" note counts and lists them. Ignored characters are already
			//       out (buildColumns), exactly as for the "needs a login" chip.
			olderAtt: chars.filter(ch => ch.olderAtt),
			// WHAT: The newest ATT version any shown character was scanned with, or null (newestAttVersion).
			newestAttVersion: newest,
			// WHAT: The newest ATT update's size ({ from, to, character, delta, percent } or null, att-update.js), measured
			//       on the first shown character (column order) with history on both sides of the change.
			// WHY:  PRD-002 / issue #13: the older-ATT note says how big the update was. Shown only, never applied to totals.
			attUpdate: AttUpd.updateSize(chars, newest),
			raceGroups: groups,
			totalRow: makeRow('total', 'Total', chars, ch => ch.global),
			sections: [
				{
					id: 'zones', title: 'Zones',
					groups: zoneGrouping === 'expansion' ? buildZonesByExpansion(chars, zoneMeta, sorter) : buildZonesByContinent(chars, zoneMeta, sorter),
				},
				{ id: 'instances', title: 'Dungeons & Raids', groups: buildInstances(chars, instMeta, sorter) },
				{ id: 'professions', title: 'Professions', rows: buildProfessions(chars) },
			],
			meta: data.meta || {},
			// WHAT: The addon's item database (ItemScan.lua) for the Sets view (sets.js / sets-view.js), untouched.
			itemDB: data.itemDB || null,
			// WHAT: Kill counts and drops per mob and zone (Kills.lua), for the hunting lists' drop rates.
			kills: data.kills || null,
			// WHAT: Shared names and headings of the per-character missing lists (MissingList.lua; missing-view.js).
			missing: { names: data.attThings || {}, heads: data.attHeads || [] },
			// WHAT: Raw crafting data for the Crafting view (crafting-view.js), passed through untouched.
			// WHY:  It covers ignored characters too (the bank alt holds the materials), unlike `chars`.
			crafting: {
				crafters: data.crafters || {}, inventory: data.inventory || {}, itemNames: data.itemNames || {},
				characters: data.characters || {}, ignored: data.ignored || {}, upgrades: data.upgrades || {},
				// WHAT: Item types {c, sc} for the Storage view's rules (Inventory.lua).
				itemInfo: data.itemInfo || {},
			},
		};
	}

	// WHAT: What the update banner should say. release = serve.py's /api/latest-release answer ({latest, url, dashboard, installed});
	//       addon = the newest addon version in the saved files (config.lastVersion); seen = the newest version other
	//       players' copies announced in game (config.newestSeen, VersionCheck.lua). Returns null when all is current,
	//       else { latest, addon: true if the addon is older, dashboard: true if the dashboard is older, url,
	//       restart: true if its files on disk are already new enough and only the running one is old }.
	// WHY:  User request: a notice when Global Alt Helper is out of date. The newest of the online release and the
	//       in-game hint wins, so the notice works offline too. Pure, so tests cover it without a browser.
	function updateNotice(release, addon, seen) {
		const r = release || {};
		const known = [r.latest, seen].filter(v => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v));
		if (!known.length) return null;
		const latest = known.reduce((a, b) => compareVersions(a, b) >= 0 ? a : b);
		const addonOld = !!addon && compareVersions(addon, latest) < 0;
		const dashOld = !!r.dashboard && compareVersions(r.dashboard, latest) < 0;
		if (!addonOld && !dashOld) return null;
		// WHAT: `installed` is missing when an older serve.py is still running; then it can't be told and stays false.
		const restart = dashOld && !!r.installed && compareVersions(r.installed, latest) >= 0;
		return { latest, addon: addonOld, dashboard: dashOld, restart, addonVersion: addon || null, dashboardVersion: r.dashboard || null,
			url: latest === r.latest ? (r.url || null) : null };
	}

	// WHAT: trendOf / sumCells / cell / estCell / noTypesCell / derivedStats are exported too. WHY: The Filter bar
	//       (filter.js) rebuilds trends, cells, sums and the hover card's stats from filtered numbers with the same rules.
	// NOTE: raceRank / FACTION_ORDER are shared so the Crafting view groups races in the same order as the table.
	const api = { buildModel, accountData, percent, whenText, ROW_FIELDS, loneZones, restedOf, CLASS_COLORS, raceRank, raceLabel, FACTION_ORDER, updateNotice, compareVersions, trendOf, settingsKey, sumCells, cell, estCell, noTypesCell, derivedStats };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
