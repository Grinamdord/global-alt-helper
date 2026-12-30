// missing-view.js — the Table page's "what's missing" panel: click a character's box for a zone, sub-zone, dungeon /
// raid or profession and see what ATT still lists as missing there, grouped under ATT's headings.
//
// WHAT: Reads the addon's missing lists (MissingList.lua): characters[key].missing = { z, i, p }, each
//       {[id] = "h,k;h,k"} with h an index into attHeads (0 = straight under it) and k a thing key ("q:123"), and
//       attThings = {[thing key] = name}. A zone's panel also shows its sub-zones' lists (the zone's percentage
//       includes them), each under the sub-zone's name.
// WHY:  User request: "When I click a box in the table view, I would like to see a list like what ATT shows me in
//       game". Missing things only (user choice). Single boxes only: a collapsed race column or a continent /
//       expansion header sums several lists and gets no panel. The panel lives outside the re-rendered table (like the
//       hunting panel), so the 5-second data polling doesn't close or reset it.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	// WHAT: thing-types.js (ATT's Thing type of a key): required in node, the page's global in the browser.
	const ThingTypes = (typeof module !== 'undefined' && module.exports) ? require('./thing-types.js') : root.AttThingTypes;
	// WHAT: model.js, for the record section of each row kind.
	const Model = (typeof module !== 'undefined' && module.exports) ? require('./model.js') : root.AttModel;
	const QCOLORS = ['#9d9d9d', '#ffffff', '#1eff00', '#4a9eff', '#b35cff', '#ff8000'];

	// WHAT: Thing types by key code (MissingList.lua KEY_CODES): label and a short badge.
	const TYPES = {
		q: ['Quest', 'Q'], i: ['Item', 'I'], n: ['NPC', 'N'], a: ['Achievement', 'A'], s: ['Spell', 'S'], r: ['Recipe', 'R'],
		f: ['Flight path', 'F'], v: ['Appearance', 'V'], c: ['Criteria', 'C'], rep: ['Reputation', 'Rep'], t: ['Title', 'T'],
		m: ['Mount', 'M'], pet: ['Battle pet', 'Pet'], toy: ['Toy', 'Toy'], o: ['Object', 'O'], map: ['Map', 'Map'],
		x: ['Exploration', 'X'], inst: ['Instance', 'Inst'],
	};

	// ---------------------------------------------------------------------------------------------
	// Data (pure; tested by tests/js/test-missing.js)
	// ---------------------------------------------------------------------------------------------

	// WHAT: The keyed missing lists (zones, instances, professions); the outside-any-row list `o` is a single string.
	// WHY:  The same letters MissingList.lua saves under; exported so accuracy.js reads the lists the same way.
	const LIST_KINDS = ['z', 'i', 'p'];

	// WHAT: "h,k;h,k" -> [{h, k}].
	// WHY:  The one decoder for the saved list format on the page (the panel here, accuracy.js's check).
	function decode(s) {
		const out = [];
		for (const e of String(s || '').split(';')) {
			const i = e.indexOf(',');
			if (i > 0) out.push({ h: Number(e.slice(0, i)), k: e.slice(i + 1) });
		}
		return out;
	}

	// WHAT: Map number -> its direct sub-zones' map numbers, from the characters' zone records (parentMapID).
	function zoneChildren(chars) {
		const kids = new Map();
		for (const ch of chars || []) {
			for (const [id, z] of Object.entries((ch.raw && ch.raw.zones) || {})) {
				if (z.parentMapID == null || z.level === 'continent') continue;
				const p = String(z.parentMapID);
				if (!kids.has(p)) kids.set(p, new Set());
				kids.get(p).add(String(id));
			}
		}
		return kids;
	}

	// WHAT: One box's missing things: [{heading, k}], or null when this character has no lists saved yet. heads = the
	//       heading list of the file the character came from (app.js keeps it as raw._heads; one file: attHeads).
	//       kind 'z' (zone: its own list, then each sub-zone's under the sub-zone's name), 'i' instance, 'p' profession.
	function listFor(raw, kind, id, heads, kids) {
		const m = raw && raw.missing;
		if (!m) return null;
		const headName = h => (h > 0 ? (heads && heads[h - 1]) || '?' : '');
		const join = (a, b) => (a && b ? a + ' › ' + b : a || b);
		const out = [];
		const add = (key, prefix, seen) => {
			if (seen.has(key)) return;
			seen.add(key);
			for (const e of decode(((m[kind] || {})[key]))) out.push({ heading: join(prefix, headName(e.h)), k: e.k });
			if (kind !== 'z') return;
			for (const sub of (kids && kids.get(String(key))) || []) {
				const z = (raw.zones || {})[sub];
				add(sub, join(prefix, z ? z.name : 'Map ' + sub), seen);
			}
		};
		add(String(id), '', new Set());
		return out;
	}

	// WHAT: ATT field names that older addon versions saved in full instead of as their short code.
	// WHY:  MissingList.lua spelled flight paths' field "flightPathID" while ATT's is "flightpathID", so saves made before
	//       issue #1's fix hold "flightpathID:<id>"; each character keeps that spelling until its next logout scan.
	const OLD_CODES = { flightpathID: 'f' };

	// WHAT: A thing key in its current spelling: "flightpathID:123" -> "f:123"; any other key unchanged.
	// WHY:  One spelling per thing, so the panel's label and later comparisons (PRD-001's estimate) treat old and new
	//       saves alike.
	function canonicalKey(k) {
		const s = String(k), i = s.indexOf(':');
		// WHAT: Only the part before the first ":" is a field name; ids never contain one.
		const code = i > 0 ? OLD_CODES[s.slice(0, i)] : null;
		return code ? code + s.slice(i) : s;
	}

	// WHAT: Every spelling a thing key may be saved under: the current one first, then the old long ones
	//       ("f:123" -> ["f:123", "flightpathID:123"]).
	// WHY:  Name lookups in attThings must find a name saved by either addon version.
	function keySpellings(k) {
		const ck = canonicalKey(k), i = ck.indexOf(':');
		if (i <= 0) return [ck];
		const code = ck.slice(0, i), rest = ck.slice(i);
		// WHAT: Old field names whose short code is this key's code.
		return [ck, ...Object.keys(OLD_CODES).filter(f => OLD_CODES[f] === code).map(f => f + rest)];
	}

	// WHAT: A thing's display: {type, badge, name, color}. Names: the addon's shared list, then the item database and
	//       material names; item colours by quality from the item database.
	function thingInfo(k, names, items, itemNames) {
		// WHAT: Type and id from the current spelling; the name from either spelling.
		// WHY:  attThings is merged from every saved file, so a flight path's name may sit under "flightpathID:<id>" (old
		//       save) or "f:<id>" (new save), whichever spelling the character's own list uses.
		const ck = canonicalKey(k);
		const i = ck.indexOf(':');
		const code = i > 0 ? ck.slice(0, i) : ck, id = i > 0 ? ck.slice(i + 1) : '';
		const [type, badge] = TYPES[code] || [code, code.slice(0, 3)];
		const it = code === 'i' && items ? items[id] : null;
		// WHAT: The first spelling of this key that has a saved name.
		const saved = names ? keySpellings(ck).map(s => names[s]).find(Boolean) : null;
		const name = saved || (it && it.n) || (code === 'i' && itemNames && itemNames[id]) || `${type} ${id}`;
		const color = it && it.q != null ? QCOLORS[it.q] || null : null;
		return { code, id, type, badge, name, color };
	}

	// WHAT: The panel list without the things the character's estimate (estimate.js) counts as collected since its save:
	//       { list, hidden } with hidden = how many entries were left out. Keys compare in their current spelling, so an
	//       old "flightpathID:<id>" entry and an "f:<id>" key are the same thing. No estimate, or one that isn't
	//       estimable, leaves the list unchanged (hidden 0); a null list (no lists saved) stays null.
	// WHY:  PRD-001 story 9: an estimated row's number already counts these as collected, so listing them as missing
	//       would make the list and the number disagree. Every occurrence is dropped (a thing on both a zone's and its
	//       sub-zone's list raised the zone row once per list, estimate.js), so the count still matches.
	function hideCollected(list, est) {
		// WHAT: Nothing to hide: keep the list as it is.
		if (!list || !est || !est.estimable || !est.collectedKeys || !est.collectedKeys.length) return { list, hidden: 0 };
		// WHAT: The collected keys in canonical spelling, as a set for one lookup per listed thing.
		const done = new Set(est.collectedKeys.map(canonicalKey));
		const kept = list.filter(x => !done.has(canonicalKey(x.k)));
		return { list: kept, hidden: list.length - kept.length };
	}

	// WHAT: The list without things of the Filter bar's unticked Thing types. None unticked (or no list): unchanged.
	// WHY:  PRD-003 story 22: the panel shows only the kinds of things the player is hunting.
	function hideTypes(list, offTypes) {
		if (!list || !offTypes || !offTypes.length) return list;
		return list.filter(x => !offTypes.includes(ThingTypes.typeOf(x.k)));
	}

	// WHAT: The row's estimated gain ('z:<id>' etc. in est.rows), 0 without an estimable estimate.
	// WHY:  Same rule as model.js estCell, so the panel's "progress / total" matches the Table cell that was clicked.
	function rowGain(est, kind, id) {
		return est && est.estimable && est.rows ? (est.rows[kind + ':' + id] || 0) : 0;
	}

	// WHAT: The list grouped by heading, headings in the order ATT lists them (first seen). Things straight under the
	//       zone go under "General".
	function groupByHeading(list) {
		const groups = new Map();
		for (const x of list) {
			const h = x.heading || 'General';
			if (!groups.has(h)) groups.set(h, []);
			groups.get(h).push(x);
		}
		return [...groups.entries()].map(([heading, things]) => ({ heading, things }));
	}

	// ---------------------------------------------------------------------------------------------
	// Panel
	// ---------------------------------------------------------------------------------------------

	// WHAT: The open box: `key` = its character. WHY: Not its column number: columns move when a character is forgotten,
	//       ignored or new, and the panel would silently show another character's list.
	const st = { open: false, key: null, kind: null, id: null, label: '', model: null, find: '', sig: null, shut: new Set() };
	const panel = () => document.getElementById('misspanel');

	// WHAT: The open box's character and numbers from the newest model (null if the character is gone).
	function current() {
		const ch = st.model && st.model.chars.find(c => c.key === st.key);
		if (!ch) return null;
		const rec = (ch.raw[Model.ROW_FIELDS[st.kind]] || {})[st.id];
		return { ch, rec };
	}

	// WHAT: The Thing types unticked on the tab's Filter bar (filter.js keeps the filter on the model), or [].
	const offTypes = () => (st.model && st.model.filter && st.model.filter.filter.offTypes) || [];

	// WHAT: What the open box shows: the saved list minus things collected since the save (hideCollected), how many were
	//       hidden, `all` = that list's length before the type filter (hideTypes), the row's progress with the estimated
	//       gain added (null without a row record), and `sum` = { progress, total, gain } for the summary line: the ticked
	//       types' numbers under a type filter (filter.js ch.typed), else the row's own.
	// WHY:  One step feeds both the summary line (draw) and the list (bodyHtml), so their counts always agree.
	function shown(cur) {
		const { ch, rec } = cur;
		const M = st.model.missing || {};
		const saved = listFor(ch.raw, st.kind, st.id, ch.raw._heads || M.heads, zoneChildren(st.model.chars));
		const { list: full, hidden } = hideCollected(saved, ch.estimate);
		const list = hideTypes(full, offTypes());
		const gain = rowGain(ch.estimate, st.kind, st.id);
		// WHAT: Saved progress plus the row's gain; the saved number as it is when there's no gain.
		// WHY:  Same number as the clicked Table cell (model.js estCell adds the gain the same way), and a row without an
		//       estimate reads exactly as before this change.
		const progress = rec ? (gain > 0 ? (rec.progress || 0) + gain : rec.progress) : null;
		// WHAT: The summary's numbers. WHY: PRD-003 story 4: the panel shows the same number as the clicked cell, while
		//       `progress` stays ATT's for every type, which bodyHtml compares with the whole list.
		let sum = rec ? { progress, total: rec.total, gain } : null;
		const typed = rec && ch.typed && (ch.typed.raw[Model.ROW_FIELDS[st.kind]] || {})[st.id];
		if (typed) {
			const typedGain = rowGain(ch.typed.est, st.kind, st.id);
			sum = { progress: typed.progress + typedGain, total: typed.total, gain: typedGain };
		}
		return { list, all: full ? full.length : 0, hidden, gain, progress, sum };
	}

	function bodyHtml(cur) {
		const { ch, rec } = cur;
		const M = st.model.missing || {};
		const { list, all, progress } = shown(cur);
		if (!list) {
			return `<p class="hp-empty">No list saved for ${esc(ch.name)} yet. Log this character in and out once with the ` +
				`updated addon (after a full game restart: the update adds a new addon file).</p>`;
		}
		// WHAT: ATT's missing count for this row, from the estimated progress when there is an estimate.
		// WHY:  The list already leaves out what the estimate counts as collected, so it compares with the estimated count.
		const missing = rec ? Math.max(0, (rec.total || 0) - (progress || 0)) : null;
		const items = st.model.itemDB && st.model.itemDB.items;
		const itemNames = st.model.crafting && st.model.crafting.itemNames;
		const q = st.find.trim().toLowerCase();
		const rows = list.map(x => Object.assign({ heading: x.heading }, thingInfo(x.k, M.names, items, itemNames)))
			.filter(x => !q || x.name.toLowerCase().includes(q) || x.heading.toLowerCase().includes(q) || x.type.toLowerCase().includes(q));
		// WHAT: List length vs ATT's count. WHY: They match when the list is complete; a gap (e.g. ATT counting a cost)
		//       is said plainly instead of silently. `all`, not the shown length: things hidden by the type filter are listed
		//       in the save, so they are no gap.
		const gap = missing != null && all !== missing
			? `<p class="hp-hint">ATT counts ${missing} missing here; ${all} ${all === 1 ? 'is' : 'are'} listed${all < missing ? ' (the rest ATT counts without a name, e.g. costs)' : ''}.</p>`
			: '';
		// WHAT: Everything missing here is of unticked types. WHY: "Nothing missing here" would be wrong.
		if (!list.length && all) return gap + `<p class="hp-empty">Nothing of the ticked types is missing here (${all} of other types hidden).</p>`;
		if (!list.length) return gap + `<p class="hp-empty">Nothing missing here. 🎉</p>`;
		const groups = groupByHeading(rows).map(g =>
			`<details class="ms-group"${st.shut.has(g.heading) ? '' : ' open'} data-miss-head="${esc(g.heading)}"><summary>${esc(g.heading)} <span class="ms-n">${g.things.length}</span></summary><ul>` +
			g.things.map(x => `<li title="${esc(x.type)} ${esc(x.id)}"><span class="ms-badge ms-${esc(x.code)}">${esc(x.badge)}</span>` +
				`<span class="ms-name"${x.color ? ` style="color:${x.color}"` : ''}>${esc(x.name)}</span></li>`).join('') +
			`</ul></details>`).join('');
		return gap + (groups || `<p class="hp-empty">Nothing matches “${esc(st.find)}”.</p>`);
	}

	function draw() {
		const el = panel();
		if (!el || !st.open) return;
		const cur = current();
		if (!cur) { close(); return; }
		// WHAT: The shown list's length, the hidden count and the (estimated) progress for the summary line.
		const view = shown(cur);
		const listed = (view.list || []).length;
		// WHAT: Keep the search box (and its caret) when only the list redraws.
		if (!el.querySelector('.ms-body')) {
			el.innerHTML = `<div class="v3-head"><span class="v3-title"></span><button class="v3-close" data-miss-close title="Close">×</button></div>` +
				`<p class="hp-sum"></p><input class="ms-find" type="search" placeholder="Find in this list" data-miss-find><div class="ms-body"></div>`;
		}
		el.querySelector('.v3-title').innerHTML = `<span style="color:${esc(cur.ch.color)}">${esc(cur.ch.name)}</span> · ${esc(st.label)}`;
		// WHAT: "≈" before an estimated progress, and a note with how many things were left out as collected since the save.
		// WHY:  PRD-001 stories 2 and 9: an estimate must look like one, and the player sees why the list is shorter than
		//       the character's own saved list. Rows without an estimate read exactly as before.
		const est = view.sum && view.sum.gain > 0 ? '≈' : '';
		const left = view.hidden > 0
			? ` ${view.hidden} ${view.hidden === 1 ? 'thing' : 'things'} collected by other characters since its last save ${view.hidden === 1 ? 'is' : 'are'} left out.`
			: '';
		// WHAT: "12 of 40 missing shown" while the type filter hides something, else "40 missing".
		// WHY:  A shorter list must say it is filtered; without counts per type the collected numbers say they are of all types.
		const count = listed < view.all ? `${listed} of ${view.all} missing shown (type filter)` : `${listed} missing`;
		el.querySelector('.hp-sum').textContent = `${count}, as ATT lists them${cur.rec ? ` (${est}${view.sum.progress} / ${view.sum.total} collected${cur.ch.noTypes ? ', all types' : ''})` : ''}. ` +
			`${cur.ch.account ? "Updated at each logout in ATT's Account Mode." : 'Updated when this character logs out.'}${left}`;
		el.querySelector('.ms-find').value = st.find;
		el.querySelector('.ms-body').innerHTML = bodyHtml(cur);
	}

	// WHAT: Opens the panel for one box, `ci` = its column in `model` (closing the hunting panel, which uses the same space).
	function open(ci, kind, id, label, model) {
		const el = panel();
		if (!el) return;
		if (root.AttHuntView) root.AttHuntView.close();
		const key = (model.chars[ci] || {}).key;
		const same = st.open && st.key === key && st.kind === kind && st.id === String(id);
		Object.assign(st, { open: true, key, kind, id: String(id), label: label || '', model });
		if (!same) { st.find = ''; st.shut = new Set(); el.innerHTML = ''; }
		el.hidden = false;
		document.body.classList.add('hunt-open');
		place();
		draw();
	}
	function close() {
		const el = panel();
		st.open = false;
		if (el) { el.hidden = true; el.innerHTML = ''; }
		if (!(root.AttHuntView && root.AttHuntView.isOpen && root.AttHuntView.isOpen())) document.body.classList.remove('hunt-open');
	}
	const isOpen = () => st.open;
	// WHAT: Keeps the panel under the sticky toolbar (its height varies).
	function place() {
		const el = panel(), bar = document.getElementById('toolbar');
		if (el && bar) el.style.top = Math.max(0, bar.getBoundingClientRect().bottom) + 'px';
	}

	// WHAT: Called on every page render: closes off the Table view; otherwise redraws only when this box's data changed.
	function sync(model, onTable) {
		if (!st.open) return;
		if (!onTable || !model) { close(); return; }
		// WHAT: Close when the Filter bar now hides the open box's row (filter.js model.rowShown).
		// WHY:  PRD-003 story 4: the panel never shows a row the Table and its numbers leave out.
		if (model.rowShown && !model.rowShown(st.kind, st.id)) { close(); return; }
		st.model = model;
		const cur = current();
		// WHAT: Close when the character is no longer shown (forgotten, ignored, another game tab, Solo / Account).
		if (!cur) { close(); return; }
		// WHAT: The redraw signature also holds the row's estimated gain and the collected keys.
		// WHY:  A new account-wide log entry changes what's hidden without a new save of this character; so does ticking a
		//       Thing type on the Filter bar.
		const est = cur.ch.estimate;
		const sig = JSON.stringify([(cur.ch.raw.missing || {})[st.kind] && cur.ch.raw.missing[st.kind][st.id], cur.rec && cur.rec.progress, cur.ch.raw.lastUpdated,
			rowGain(est, st.kind, st.id), est && est.estimable ? est.collectedKeys : null, offTypes()]);
		if (sig === st.sig) return;
		st.sig = sig;
		draw();
	}

	// WHAT: The attributes that make a box clickable: character column, kind and id (see app.js dataRow).
	const cellAttrs = (ci, kind, id, label) => ` data-miss="${esc(kind)}:${esc(id)}" data-miss-ci="${esc(ci)}" data-miss-label="${esc(label)}"`;

	function handleClick(target, model) {
		const cell = target.closest && target.closest('[data-miss]');
		if (cell && model) {
			const [kind, id] = cell.dataset.miss.split(':');
			open(Number(cell.dataset.missCi), kind, id, cell.dataset.missLabel, model);
			return true;
		}
		if (target.closest && target.closest('[data-miss-close]')) { close(); return true; }
		return false;
	}
	// WHAT: Remembers folded headings, so a data refresh doesn't reopen them. ('toggle' doesn't bubble; app.js passes it.)
	function handleToggle(target) {
		const d = target.closest && target.closest('[data-miss-head]');
		if (!d) return false;
		if (d.open) st.shut.delete(d.dataset.missHead); else st.shut.add(d.dataset.missHead);
		return true;
	}
	function handleInput(target) {
		if (!(target.dataset && 'missFind' in target.dataset)) return false;
		st.find = target.value;
		const cur = current();
		if (cur) panel().querySelector('.ms-body').innerHTML = bodyHtml(cur);
		return true;
	}

	if (typeof window !== 'undefined') window.addEventListener('resize', place);
	// WHAT: decode / canonicalKey / LIST_KINDS are public, not test-only.
	// WHY:  accuracy.js must treat old and new key spellings exactly as the panel does (one OLD_CODES table).
	const api = { cellAttrs, open, close, isOpen, sync, handleClick, handleToggle, handleInput, decode, canonicalKey, LIST_KINDS, _t: { decode, zoneChildren, listFor, thingInfo, groupByHeading, canonicalKey, keySpellings, hideCollected, hideTypes, rowGain } };
	root.AttMissView = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
