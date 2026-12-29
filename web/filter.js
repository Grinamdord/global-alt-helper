// filter.js — the Filter bar's logic (PRD-003, issue #14): which expansions to count, plus "Outside any expansion"
// and "Professions", applied to a tab's view model.
//
// WHAT: Pure module (no DOM). A filter is { offExp: [unticked expansion keys], outside: bool, prof: bool, offTypes:
//       [unticked Thing types] }. offTypes (issue #15) only hides things on the missing panel (missing-view.js); nothing
//       below counts with it, so it never changes the Table or History. For the rest: with
//       everything ticked the filter is off and the model is left exactly as model.js built it (ATT's own numbers).
//       With a filter on, rows of unticked expansions are hidden, group headers become the sum of their shown rows,
//       and each character's overall (Table, hover card, History, trend) becomes the total of the shown rows, plus
//       Outside any expansion and Professions when ticked.
// WHY:  PRD-003 stories 1-14. The dashboard can only narrow what ATT counted at logout, so the filtered overall is
//       built from the rows ATT saved. Counting units never overlap: zone rows (they already include their sub-zones,
//       as ATT's own numbers do), dungeon / raid rows and profession rows. Everything else in ATT's overall (world
//       drops, continent-wide things that sit in no zone row...) is "Outside any expansion" = overall minus those
//       rows, so with every box ticked the parts add up to ATT's overall exactly. Kept apart from the page so node
//       tests cover it (tests/js/test-filter.js).

(function (root) {
	'use strict';

	// WHAT: model.js (percent, cell, sumCells, trendOf): required in node, the page's global in the browser.
	// WHY:  Filtered cells, sums and trends must follow exactly the same rules as the unfiltered model's.
	const Model = (typeof module !== 'undefined' && module.exports) ? require('./model.js') : root.AttModel;

	// WHAT: The key for rows whose save records no expansion, and its label.
	// WHY:  Forever's saves record an expansion for only a few zones and no dungeons; those rows still need a box, or
	//       they could never be counted under a filter. Same wording as the Table's "Zones by expansion" grouping.
	const UNKNOWN = '?';
	const UNKNOWN_NAME = 'Unknown expansion';

	// WHAT: Lua arrays can arrive as arrays or as {1: .., 2: ..} objects from the parser; always give an array.
	// WHY:  Same rule as model.js asList; History's row values are saved as { progress, total } pairs.
	const asList = x => Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.values(x) : []);

	// WHAT: A saved filter (anything, e.g. parsed from browser storage) in its full shape; missing parts mean "ticked".
	// WHY:  Unticked expansions are stored, not ticked ones, so an expansion that appears later (a new one, or a
	//       character on another expansion's zones) starts ticked and never hides itself. A filter saved by an older
	//       page, or a broken one, falls back to "everything counted".
	function normalize(raw) {
		const o = raw && typeof raw === 'object' ? raw : {};
		return {
			offExp: Array.isArray(o.offExp) ? [...new Set(o.offExp.map(String))] : [],
			outside: o.outside !== false,
			prof: o.prof !== false,
			offTypes: Array.isArray(o.offTypes) ? [...new Set(o.offTypes.map(String))] : [],
		};
	}

	// WHAT: The expansion key of a saved zone or instance record ("10"), or UNKNOWN.
	const expKey = rec => (rec && rec.expansionID != null ? String(rec.expansionID) : UNKNOWN);

	// WHAT: The Forever tab's two choices, and the number its new zones and dungeons / raids start above.
	// WHY:  User, 2026-12-29: "Classic" must be everything except the new zones, "Forever" only the new ones. The saved
	//       expansion says the opposite there: ATT stamps only the new zones (and calls them Classic), old zones have
	//       none, and no dungeon or raid has one. Blizzard's own numbers do tell them apart: old maps and instances are
	//       1458 and lower, the ones made for Forever 2482 and higher (checked against ATT's "added in 1.60.1" stamps).
	//       Keys of their own, so a filter saved under the old, misleading boxes is dropped instead of meaning the reverse.
	const FOREVER_NEW_ABOVE = 2000;
	const FOREVER_SETS = { classic: 'Classic', forever: 'Forever' };

	// WHAT: { exp, name } of a zone or instance row: its saved expansion, or on the Forever tab Classic / Forever by id.
	// WHY:  The one place that decides which box a row belongs to, so the Table, missing panel and History agree.
	function expansionOf(id, rec, tabId) {
		if (tabId !== 'forever') return { exp: expKey(rec), name: rec.expansion || null };
		const exp = Number(id) > FOREVER_NEW_ABOVE ? 'forever' : 'classic';
		return { exp, name: FOREVER_SETS[exp] };
	}

	// WHAT: What the filter needs to know about each zone and instance row of a tab, from its characters' records:
	//       zones: id -> { level, exp, name } where exp is the expansion of the zone row it belongs to (a sub-zone takes
	//       its zone's, walking parentMapID); instances: id -> { exp, name }. `chars` = model characters ({ raw }) or
	//       plain saved records; `tabId` = the game tab ('forever' has its own split, see expansionOf).
	// WHY:  A sub-zone is inside its zone's numbers, so it must be shown and hidden with its zone, or the Table would
	//       show a row whose number the total leaves out (Retail: Echo Isles, Cataclysm, sits inside Durotar, Classic).
	//       The union over characters matches model.js unionRecords (first record seen wins).
	function rowIndex(chars, tabId) {
		const zoneRecs = new Map(), instRecs = new Map();
		for (const ch of chars || []) {
			const raw = (ch && ch.raw) || ch || {};
			for (const [id, z] of Object.entries(raw.zones || {})) if (z && !zoneRecs.has(id)) zoneRecs.set(id, z);
			for (const [id, r] of Object.entries(raw.instances || {})) if (r && !instRecs.has(id)) instRecs.set(id, r);
		}
		// WHAT: Continent ids with at least one zone under them; a "continent" without any is a top-level zone.
		// WHY:  ATT files some zones where continents go (Zephras Isle, Nazjatar, Arcantina); model.js shows them as plain
		//       zone rows (no sub-rows) in both groupings, so here they must count, show and hide like any zone row with
		//       their own expansion, or a filter would drop them into Outside any expansion.
		const withZones = new Set([...zoneRecs.values()].filter(z => z.level === 'zone').map(z => String(z.continentID)));
		const zones = new Map();
		for (const [id, z] of zoneRecs) {
			if (z.level === 'continent' && !withZones.has(String(id))) {
				zones.set(id, Object.assign({ level: 'zone', topLevel: true }, expansionOf(id, z, tabId)));
				continue;
			}
			// WHAT: Walk up from a sub-zone to the zone row above it; stop at a continent, an unknown map or a loop.
			let top = z, topId = id;
			const seen = new Set([id]);
			while (top.level === 'subzone' && top.parentMapID != null) {
				const pid = String(top.parentMapID);
				const parent = zoneRecs.get(pid);
				if (!parent || seen.has(pid) || parent.level === 'continent') break;
				seen.add(pid);
				top = parent;
				topId = pid;
			}
			zones.set(id, Object.assign({ level: z.level }, expansionOf(topId, top, tabId)));
		}
		const instances = new Map();
		for (const [id, r] of instRecs) instances.set(id, expansionOf(id, r, tabId));
		return { zones, instances };
	}

	// WHAT: An expansion key's place in the bar: its number; Classic before Forever; "Unknown expansion" last.
	const expOrder = key => (key === UNKNOWN ? Infinity : key in FOREVER_SETS ? Object.keys(FOREVER_SETS).indexOf(key) : Number(key));

	// WHAT: The expansions present in a tab's rows: [{ key, name }], oldest first, "Unknown expansion" last.
	// WHY:  Story 7 / glossary: the bar offers one box per expansion that actually occurs in that tab's rows. Continent
	//       rows are left out: they are never counted (their zones are), so their expansion alone can't add a box.
	function expansionsOf(idx) {
		const names = new Map();
		const add = (key, name) => { if (!names.has(key) || (!names.get(key) && name)) names.set(key, name || null); };
		for (const z of idx.zones.values()) if (z.level === 'zone' || z.level === 'subzone') add(z.exp, z.name);
		for (const r of idx.instances.values()) add(r.exp, r.name);
		return [...names.entries()]
			.sort((a, b) => expOrder(a[0]) - expOrder(b[0]))
			.map(([key, name]) => ({ key, name: key === UNKNOWN ? UNKNOWN_NAME : (name || 'Expansion ' + key) }));
	}

	// WHAT: Whether the filter changes anything for these expansions: an offered expansion unticked, or Outside any
	//       expansion / Professions unticked.
	// WHY:  Story 13: while nothing is unticked the tab shows ATT's own numbers untouched. An unticked key for an
	//       expansion the tab doesn't have (left over from older data) doesn't count as a filter.
	function isActive(filter, expansions) {
		const f = normalize(filter);
		return !f.outside || !f.prof || (expansions || []).some(e => f.offExp.includes(e.key));
	}

	// WHAT: Whether the filter leaves out any of these Thing types (the types the tab's lists have, thing-types.js).
	// WHY:  Apart from isActive on purpose: until saves hold counts per type (issue #17), a type filter changes the missing
	//       panel only, so the Table must keep its "ATT overall" label and numbers. A type the tab doesn't have is no filter.
	function typesActive(filter, types) {
		const f = normalize(filter);
		return (types || []).some(t => f.offTypes.includes(t));
	}

	const expTicked = (f, key) => !f.offExp.includes(key);

	// WHAT: Whether a row is a counting unit: a zone row (level "zone"), a dungeon / raid or a profession.
	// WHY:  Continent rows contain their zones and sub-zone rows are inside their zone, so counting either would count
	//       things twice. A row the index doesn't know (e.g. a History save's row for a zone no longer saved) is not a
	//       unit, so its things fall into Outside any expansion instead of being lost or double counted.
	function isUnit(idx, kind, id) {
		if (kind === 'z') { const z = idx.zones.get(String(id)); return !!z && z.level === 'zone'; }
		if (kind === 'i') return idx.instances.has(String(id));
		return kind === 'p';
	}

	// WHAT: Whether a Table row (kind 'z' zone / sub-zone / continent, 'i' instance, 'p' profession) is shown.
	// WHY:  One rule for the Table, the group headers and the missing panel. Continents answer true: a continent group
	//       is kept or dropped by whether any of its zones is shown (filterSection).
	function rowShown(idx, filter, kind, id) {
		const f = normalize(filter);
		if (kind === 'p') return f.prof;
		if (kind === 'z') {
			const z = idx.zones.get(String(id));
			if (!z || z.level === 'continent') return true;
			return expTicked(f, z.exp);
		}
		if (kind === 'i') {
			const r = idx.instances.get(String(id));
			return expTicked(f, r ? r.exp : UNKNOWN);
		}
		return true;
	}

	// WHAT: The filtered { progress, total } from an overall and its rows ([{ kind, id, progress, total }]): the units
	//       that are shown, plus Outside any expansion (overall minus every unit, never below 0) when ticked.
	// WHY:  The one formula for the Table, the hover card, estimates and History. With everything ticked it returns the
	//       overall itself (units + (overall - units)).
	function combine(idx, f, overall, rows) {
		let p = 0, t = 0, unitP = 0, unitT = 0;
		for (const r of rows) {
			if (!isUnit(idx, r.kind, r.id)) continue;
			unitP += r.progress; unitT += r.total;
			if (rowShown(idx, f, r.kind, r.id)) { p += r.progress; t += r.total; }
		}
		if (f.outside) {
			p += Math.max(0, (overall.progress || 0) - unitP);
			t += Math.max(0, (overall.total || 0) - unitT);
		}
		return { progress: p, total: t };
	}

	// WHAT: A saved character record's rows as [{ kind, id, progress, total }].
	// WHY:  The same three sections History saves (z / i / p), so the Table and History use one formula.
	function savedRows(raw) {
		const out = [];
		const add = (kind, recs) => {
			for (const [id, r] of Object.entries(recs || {})) if (r) out.push({ kind, id: String(id), progress: r.progress || 0, total: r.total || 0 });
		};
		add('z', raw.zones); add('i', raw.instances); add('p', raw.professions);
		return out;
	}

	// WHAT: { [kind]: count } a minus b, dropping counts at or below 0.
	// WHY:  The estimate's breakdown by kind for Outside any expansion = the whole breakdown minus the units' own.
	function subKinds(a, b) {
		const out = {};
		for (const [k, n] of Object.entries(a || {})) { const left = n - ((b && b[k]) || 0); if (left > 0) out[k] = left; }
		return out;
	}
	function addKinds(into, k) { for (const [kind, n] of Object.entries(k || {})) into[kind] = (into[kind] || 0) + n; return into; }

	// WHAT: One character's filtered overall: { cell, saved } where cell is the (estimated) cell shown in the Table and
	//       saved the saved-only one (model.js ch.savedGlobal). An estimable estimate adds each row's gain the way
	//       model.js estCell does; the overall gain left after the units' gains belongs to Outside any expansion.
	// WHY:  Story 14 / issue #14: estimated characters are filtered the same way as scanned ones, and their hover card
	//       still shows "saved -> estimated" with what the gain is made of.
	function charOverall(ch, idx, f) {
		const raw = ch.raw || {};
		if (!raw.global) return { cell: null, saved: null };
		const saved = combine(idx, f, raw.global, savedRows(raw));
		const est = ch.estimate && ch.estimate.estimable ? ch.estimate : null;
		let gain = 0, kinds = {};
		if (est && est.overall > 0) {
			// WHAT: Gains per unit row, from the same row keys model.js estCell reads ('z:<id>', 'i:<id>', 'p:<id>').
			const gainRows = [];
			let unitKinds = {};
			for (const r of savedRows(raw)) {
				const key = r.kind + ':' + r.id;
				const g = est.rows[key] || 0;
				if (!g || !isUnit(idx, r.kind, r.id)) continue;
				gainRows.push({ kind: r.kind, id: r.id, progress: g, total: 0 });
				unitKinds = addKinds(unitKinds, est.rowKinds[key]);
				if (rowShown(idx, f, r.kind, r.id)) kinds = addKinds(kinds, est.rowKinds[key]);
			}
			gain = combine(idx, f, { progress: est.overall, total: 0 }, gainRows).progress;
			if (f.outside) kinds = addKinds(kinds, subKinds(est.breakdown, unitKinds));
		}
		const cell = Model.cell(saved.progress + gain, saved.total);
		if (cell && gain > 0) cell.est = { saved: saved.progress, gain, kinds };
		return { cell, saved: Model.cell(saved.progress, saved.total) };
	}

	// WHAT: History points (model.js historyOf: { t, progress, total, percent, rows? }, oldest first) with each save's
	//       overall filtered. Each save's rows are rebuilt from the first save's full rows plus every later save's
	//       changed rows (the addon's RecordHistory format: rows = { z, i, p } of { [id]: { progress, total } }).
	// WHY:  Issue #14: History's lines and the hover card's trend follow the filter. A save's Outside any expansion is
	//       its own overall minus its own rows, so it is measured at that save, not today. A filter counting nothing
	//       gives 0 % rather than no number, so the chart still has a value to draw.
	//       `raw` = the character's saved record: when the newest save has the record's overall, that save's rows are
	//       the record's own. WHY: the addon saves changed rows but never removed ones, so a row that vanished from the
	//       record (Retail: five characters' dungeons after a 24 December save) would otherwise stay in the rebuilt
	//       rows and the newest History point would disagree with the Table (story 4).
	function filterHistory(points, idx, f, raw) {
		const state = { z: new Map(), i: new Map(), p: new Map() };
		const list = points || [];
		const g = raw && raw.global;
		return list.map((pt, n) => {
			for (const kind of ['z', 'i', 'p']) {
				for (const [id, v] of Object.entries((pt.rows && pt.rows[kind]) || {})) {
					const a = asList(v);
					state[kind].set(String(id), { kind, id: String(id), progress: Number(a[0]) || 0, total: Number(a[1]) || 0 });
				}
			}
			const isRecord = n === list.length - 1 && g && (g.progress || 0) === pt.progress && g.total === pt.total;
			const rows = isRecord ? savedRows(raw) : [...state.z.values(), ...state.i.values(), ...state.p.values()];
			const c = combine(idx, f, { progress: pt.progress, total: pt.total }, rows);
			// WHAT: `att` = the save's own (unfiltered) overall. WHY: The History chart's save card (issue #20) shows it
			//       next to the filtered number and lists a deleted save by ATT's numbers, not by a passing filter's.
			return Object.assign({}, pt, { progress: c.progress, total: c.total, percent: c.total > 0 ? Model.percent(c.progress, c.total) : 0,
				att: { progress: pt.progress, total: pt.total } });
		});
	}

	// WHAT: The kind and id a Table row stands for ('z' + mapID, 'i' + instanceID), or null (profession rows and
	//       computed group headers).
	const rowRef = r => (r.mapID != null ? ['z', r.mapID] : r.instanceID != null ? ['i', r.instanceID] : null);

	// WHAT: A Table section with the filter applied: hidden rows removed, groups without shown rows removed, every group
	//       header recomputed as the sum of its shown units (zone and dungeon / raid rows, not sub-zones); null when
	//       nothing in it is shown.
	// WHY:  Story 8 / 9: the Table shows only what is counted, and its headers add up the same way the overall does.
	//       A continent header loses its continent-wide things (they are in Outside any expansion), so the headers plus
	//       Outside any expansion add up to the overall.
	function filterSection(sec, idx, f, nChars) {
		if (sec.id === 'professions') return f.prof ? sec : null;
		if (!sec.groups) return sec;
		const groups = sec.groups.map(g => {
			// WHAT: A group without rows is a top-level zone drawn as one row (model.js / app.js 'group leaf'): kept as it
			//       is when its own expansion is ticked. WHY: Its header is the zone's own number, already a counted unit.
			if (!g.rows.length) { const ref = rowRef(g.header); return ref && rowShown(idx, f, ref[0], ref[1]) ? g : null; }
			const rows = g.rows.filter(r => { const ref = rowRef(r); return !ref || rowShown(idx, f, ref[0], ref[1]); });
			if (!rows.length) return null;
			const units = rows.filter(r => { const ref = rowRef(r); return ref && isUnit(idx, ref[0], ref[1]); });
			const cells = [];
			for (let i = 0; i < nChars; i++) cells.push(Model.sumCells(units.map(r => r.cells[i])));
			const header = Object.assign({}, g.header, { cells, total: Model.sumCells(cells), filtered: true });
			return Object.assign({}, g, { header, rows });
		}).filter(Boolean);
		return groups.length ? Object.assign({}, sec, { groups }) : null;
	}

	// WHAT: Applies a tab's filter to its view model (model.js buildModel's result), in place, and returns it.
	//       Always sets model.filter = { active, filter, expansions }. When active: model.sections filtered
	//       (the unfiltered ones kept as model.allSections), model.totalRow rebuilt, model.rowShown(kind, id) set, and
	//       per character: global / savedGlobal / history / trend filtered, attGlobal = ATT's own overall,
	//       filtered = true.
	// WHY:  One step after the model is built, so every page of the tab (Table, hover cards, missing panel, History)
	//       reads the same filtered numbers (story 4). When inactive nothing else is touched (story 13).
	function apply(model, rawFilter, tabId) {
		const f = normalize(rawFilter);
		const idx = rowIndex(model.chars, tabId);
		const expansions = expansionsOf(idx);
		const active = isActive(f, expansions);
		model.filter = { active, filter: f, expansions };
		if (!active) return model;
		for (const ch of model.chars) {
			const o = charOverall(ch, idx, f);
			ch.attGlobal = ch.global;
			ch.global = o.cell;
			ch.savedGlobal = o.saved;
			ch.history = filterHistory(ch.history, idx, f, ch.raw);
			ch.trend = Model.trendOf(ch.history);
			ch.filtered = true;
		}
		const cells = model.chars.map(ch => ch.global);
		model.totalRow = Object.assign({}, model.totalRow, { cells, total: Model.sumCells(cells) });
		model.allSections = model.sections;
		model.sections = model.sections.map(s => filterSection(s, idx, f, model.chars.length)).filter(Boolean);
		model.rowShown = (kind, id) => rowShown(idx, f, kind, id);
		return model;
	}

	// ---------------------------------------------------------------------------------------------
	// Changing a filter (the bar's clicks); each returns a new filter
	// ---------------------------------------------------------------------------------------------

	// WHAT: The filter with one expansion ticked or unticked.
	function toggleExp(filter, key) {
		const f = normalize(filter);
		const k = String(key);
		f.offExp = f.offExp.includes(k) ? f.offExp.filter(x => x !== k) : f.offExp.concat(k);
		return f;
	}
	// WHAT: The filter with every given expansion ticked (on) or unticked; Outside / Professions unchanged.
	// WHY:  The bar's All / None: picking one expansion out of twelve shouldn't take eleven clicks.
	function setAllExp(filter, keys, on) {
		const f = normalize(filter);
		const ks = (keys || []).map(String);
		f.offExp = on ? f.offExp.filter(k => !ks.includes(k)) : [...new Set(f.offExp.concat(ks))];
		return f;
	}
	// WHAT: The filter with Outside any expansion ('outside') or Professions ('prof') switched.
	function toggleExtra(filter, which) {
		const f = normalize(filter);
		if (which === 'outside' || which === 'prof') f[which] = !f[which];
		return f;
	}
	// WHAT: The filter with one Thing type ticked or unticked.
	// WHY:  Returns a new filter, like toggleExp: the page saves the result and never edits the saved one in place.
	function toggleType(filter, type) {
		const f = normalize(filter), t = String(type);
		f.offTypes = f.offTypes.includes(t) ? f.offTypes.filter(x => x !== t) : f.offTypes.concat(t);
		return f;
	}
	// WHAT: The filter with every given Thing type ticked (on) or unticked; the rest unchanged.
	// WHY:  The type row's All / None, like the expansions': "mounts only" is None, then Mounts.
	function setAllTypes(filter, types, on) {
		const f = normalize(filter), ts = (types || []).map(String);
		f.offTypes = on ? f.offTypes.filter(t => !ts.includes(t)) : [...new Set(f.offTypes.concat(ts))];
		return f;
	}
	// WHAT: The cleared filter (everything counted). WHY: Story 6, one click back to ATT's own numbers.
	const cleared = () => normalize({});

	const api = {
		normalize, rowIndex, expansionsOf, isActive, typesActive, rowShown, apply, toggleExp, setAllExp, toggleExtra, toggleType, setAllTypes, cleared, UNKNOWN,
		_t: { combine, savedRows, charOverall, filterHistory, filterSection, isUnit, expKey },
	};
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttFilter = api;
})(typeof window !== 'undefined' ? window : globalThis);
