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

	// WHAT: "h,k;h,k" -> [{h, k}].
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

	const st = { open: false, ci: null, kind: null, id: null, label: '', model: null, find: '', sig: null, shut: new Set() };
	const panel = () => document.getElementById('misspanel');

	// WHAT: The open box's character and numbers from the newest model (null if the character is gone).
	function current() {
		const ch = st.model && st.model.chars[st.ci];
		if (!ch) return null;
		const rec = st.kind === 'z' ? (ch.raw.zones || {})[st.id] : st.kind === 'i' ? (ch.raw.instances || {})[st.id] : (ch.raw.professions || {})[st.id];
		return { ch, rec };
	}

	function bodyHtml(cur) {
		const { ch, rec } = cur;
		const M = st.model.missing || {};
		const list = listFor(ch.raw, st.kind, st.id, ch.raw._heads || M.heads, zoneChildren(st.model.chars));
		if (!list) {
			return `<p class="hp-empty">No list saved for ${esc(ch.name)} yet. Log this character in and out once with the ` +
				`updated addon (after a full game restart: the update adds a new addon file).</p>`;
		}
		const missing = rec ? Math.max(0, (rec.total || 0) - (rec.progress || 0)) : null;
		const items = st.model.itemDB && st.model.itemDB.items;
		const itemNames = st.model.crafting && st.model.crafting.itemNames;
		const q = st.find.trim().toLowerCase();
		const rows = list.map(x => Object.assign({ heading: x.heading }, thingInfo(x.k, M.names, items, itemNames)))
			.filter(x => !q || x.name.toLowerCase().includes(q) || x.heading.toLowerCase().includes(q) || x.type.toLowerCase().includes(q));
		// WHAT: List length vs ATT's count. WHY: They match when the list is complete; a gap (e.g. ATT counting a cost)
		//       is said plainly instead of silently.
		const gap = missing != null && list.length !== missing
			? `<p class="hp-hint">ATT counts ${missing} missing here; ${list.length} ${list.length === 1 ? 'is' : 'are'} listed${list.length < missing ? ' (the rest ATT counts without a name, e.g. costs)' : ''}.</p>`
			: '';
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
		const listed = (listFor(cur.ch.raw, st.kind, st.id, cur.ch.raw._heads || (st.model.missing || {}).heads, zoneChildren(st.model.chars)) || []).length;
		// WHAT: Keep the search box (and its caret) when only the list redraws.
		if (!el.querySelector('.ms-body')) {
			el.innerHTML = `<div class="v3-head"><span class="v3-title"></span><button class="v3-close" data-miss-close title="Close">×</button></div>` +
				`<p class="hp-sum"></p><input class="ms-find" type="search" placeholder="Find in this list" data-miss-find><div class="ms-body"></div>`;
		}
		el.querySelector('.v3-title').innerHTML = `<span style="color:${esc(cur.ch.color)}">${esc(cur.ch.name)}</span> · ${esc(st.label)}`;
		el.querySelector('.hp-sum').textContent = `${listed} missing, as ATT lists them${cur.rec ? ` (${cur.rec.progress} / ${cur.rec.total} collected)` : ''}. ` +
			`Updated when this character logs out.`;
		el.querySelector('.ms-find').value = st.find;
		el.querySelector('.ms-body').innerHTML = bodyHtml(cur);
	}

	// WHAT: Opens the panel for one box (closing the hunting panel, which uses the same space).
	function open(ci, kind, id, label, model) {
		const el = panel();
		if (!el) return;
		if (root.AttHuntView) root.AttHuntView.close();
		const same = st.open && st.ci === ci && st.kind === kind && st.id === String(id);
		Object.assign(st, { open: true, ci, kind, id: String(id), label: label || '', model });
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
		st.model = model;
		const cur = current();
		const sig = cur ? JSON.stringify([(cur.ch.raw.missing || {})[st.kind] && cur.ch.raw.missing[st.kind][st.id], cur.rec && cur.rec.progress, cur.ch.raw.lastUpdated]) : null;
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
	const api = { cellAttrs, open, close, isOpen, sync, handleClick, handleToggle, handleInput, _t: { decode, zoneChildren, listFor, thingInfo, groupByHeading, canonicalKey, keySpellings } };
	root.AttMissView = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
