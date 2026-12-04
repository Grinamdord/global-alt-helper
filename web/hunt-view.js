// hunt-view.js — the Table page's hunting marker and panel (data from hunting.js).
//
// WHAT: A "🎯 N" marker after every zone name that still has N looks to collect from zone drops or rare mobs; clicking
//       it opens a panel on the right listing them grouped by the mob to kill, with links to Wowhead (the mob's page
//       has its spawn map and drop chances; the item's page its full drop list).
// WHY:  User request: a hunting list per zone on the first page, so the last few random drops of a "finished" zone
//       can be farmed from the right mobs. The panel lives outside the re-rendered table (like the 3D panel), so the
//       5-second data polling doesn't close or reset it.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const QCOLORS = ['#9d9d9d', '#ffffff', '#1eff00', '#4a9eff', '#b35cff', '#ff8000'];
	const qColor = q => QCOLORS[q] || QCOLORS[1];
	const WOWHEAD = 'https://www.wowhead.com/forever/';
	const H = () => root.AttHunting;

	// WHAT: The zone rows of a model ({mapID, label}), for matching ATT's zone names to map numbers.
	function zoneRows(model) {
		const out = [];
		for (const s of model.sections || []) {
			for (const r of [].concat(s.rows || [], ...(s.groups || []).map(g => [g.header, ...(g.rows || [])]))) {
				if (r && r.mapID != null) out.push({ mapID: r.mapID, label: r.label });
			}
		}
		return out;
	}

	// WHAT: Hunting lists, rebuilt only when the item database changes (each file re-read makes a new object).
	let cache = { items: null, hunts: new Map() };
	function huntsOf(model) {
		const items = model && model.itemDB && model.itemDB.items;
		if (items !== cache.items) cache = { items, hunts: items ? H().buildHunts(items, zoneRows(model)) : new Map() };
		return cache.hunts;
	}

	// WHAT: The marker after a zone's name, or '' when there's nothing to hunt there (or no item scan yet).
	function markerHtml(row, model) {
		if (!root.AttHunting || row.mapID == null || !(model && model.itemDB)) return '';
		const n = H().lookCount(huntsOf(model).get(row.mapID));
		if (!n) return '';
		return `<button class="hunt-mark" data-hunt="${esc(row.mapID)}" data-hunt-label="${esc(row.label)}" ` +
			`title="${n} look${n === 1 ? '' : 's'} left to hunt here (zone drops and rare mobs). Click for the list.">🎯 ${n}</button>`;
	}

	// ---------------------------------------------------------------------------------------------
	// Panel
	// ---------------------------------------------------------------------------------------------

	const st = { open: false, mapID: null, label: '', model: null };
	const sources = {};  // item number -> {npc, mob} (serve.py answers, kept for the page's lifetime)
	const panel = () => document.getElementById('huntpanel');

	// WHAT: Fills `sources` for zone-drop items not looked up yet. WHY: Rares already carry their mob from ATT.
	async function lookup(ids) {
		const todo = [...new Set(ids)].filter(id => !(id in sources));
		for (let i = 0; i < todo.length; i += 40) {
			const r = await fetch('/api/item-source?ids=' + todo.slice(i, i + 40).join(','));
			if (!r.ok) throw new Error('lookup failed (' + r.status + ')');
			const got = await r.json();
			for (const id of todo.slice(i, i + 40)) if (got[id]) sources[id] = got[id];
		}
	}

	function itemRow(x) {
		const slot = (root.AttSets && root.AttSets.SLOT_LABEL[x.e]) || x.e;
		return `<li><a href="${WOWHEAD}item=${x.id}" target="_blank" rel="noopener" style="color:${qColor(x.q)}" ` +
			`title="Open on Wowhead: full drop list and chances">${esc(x.n)}</a><span class="hp-slot">${esc(slot)}</span></li>`;
	}

	function bodyHtml(list, loading, error) {
		if (!list.length) return `<p class="hp-empty">Nothing to wear left to hunt here. 🎉 If the zone isn't at 100%, the rest ` +
			`is quests, flight paths or other things.</p>`;
		const groups = H().groupByMob(list, sources);
		const html = groups.map(g => {
			const name = g.mob == null ? 'Any mob in this zone' : esc(g.mob);
			const link = g.npc ? `<a class="hp-map" href="${WOWHEAD}npc=${g.npc}" target="_blank" rel="noopener" ` +
				`title="Open the mob on Wowhead: where it spawns, and its drop chances">Map ↗</a>` : '';
			const tag = g.rare ? '<span class="hp-rare">Rare</span>' : '';
			const hint = g.mob == null ? `<p class="hp-hint">${loading ? 'Looking up which mob drops these…' : 'Wowhead names no single mob; they drop from mobs across the zone.'}</p>` : '';
			return `<div class="hp-group"><div class="hp-mob">${name}${tag}${link}</div>${hint}<ul>${g.items.map(itemRow).join('')}</ul></div>`;
		}).join('');
		return (error ? `<p class="hp-hint">Couldn't look up the mobs (${esc(error)}); is the dashboard server running?</p>` : '') + html;
	}

	// WHAT: Redraws the panel for the open zone; looks up zone-drop mobs first time (cached by serve.py after that).
	let drawSeq = 0;
	async function draw() {
		const el = panel();
		if (!el || !st.open) return;
		const seq = ++drawSeq;
		const list = huntsOf(st.model).get(st.mapID) || [];
		const n = H().lookCount(list);
		const head = `<div class="v3-head"><span class="v3-title">${esc(st.label)}</span><button class="v3-close" data-hunt-close title="Close">×</button></div>` +
			`<p class="hp-sum">${n} look${n === 1 ? '' : 's'} left to hunt: zone drops and rare mobs. World drops, quest rewards and vendor ` +
			`items aren't listed. Mob links show where they spawn.</p>`;
		const drops = list.filter(x => x.t === 'z').map(x => x.id);
		const pending = drops.some(id => !(id in sources));
		el.innerHTML = head + `<div class="hp-body">${bodyHtml(list, pending)}</div>`;
		if (!pending) return;
		let error = null;
		try { await lookup(drops); } catch (e) { error = e.message; }
		if (seq !== drawSeq || !st.open) return;
		el.querySelector('.hp-body').innerHTML = bodyHtml(list, false, error);
	}

	function open(mapID, label, model) {
		const el = panel();
		if (!el) return;
		Object.assign(st, { open: true, mapID: Number(mapID), label: label || '', model });
		el.hidden = false;
		document.body.classList.add('hunt-open');
		place();
		draw();
	}
	function close() {
		const el = panel();
		st.open = false;
		if (el) { el.hidden = true; el.innerHTML = ''; }
		document.body.classList.remove('hunt-open');
	}
	// WHAT: Keeps the panel under the sticky toolbar (its height varies).
	function place() {
		const el = panel(), bar = document.getElementById('toolbar');
		if (el && bar) el.style.top = Math.max(0, bar.getBoundingClientRect().bottom) + 'px';
	}

	// WHAT: Called on every page render: closes off the Table view, otherwise follows the newest data.
	function sync(model, onTable) {
		if (!st.open) return;
		if (!onTable || !model) { close(); return; }
		if (model.itemDB && st.model && model.itemDB.items === st.model.itemDB.items) { st.model = model; return; }
		st.model = model;
		place();
		draw();
	}

	// WHAT: Clicks: a marker opens its zone (and must not also fold the table group it sits in); × closes.
	function handleClick(target, model) {
		const m = target.closest && target.closest('[data-hunt]');
		if (m) { open(m.dataset.hunt, m.dataset.huntLabel, model); return true; }
		if (target.closest && target.closest('[data-hunt-close]')) { close(); return true; }
		return false;
	}

	if (typeof window !== 'undefined') window.addEventListener('resize', place);
	root.AttHuntView = { markerHtml, open, close, sync, handleClick, zoneRows };
})(typeof window !== 'undefined' ? window : globalThis);
