// hunt-view.js — the Table page's hunting marker and panel (data from hunting.js).
//
// WHAT: A "🎯 N" marker after every zone name that still has N looks to collect from zone drops or rare mobs; clicking
//       it opens a panel on the right listing them grouped by the mob to kill, each mob with its zone map, a dot per
//       spawn point, and a TomTom /way line to copy (no Wowhead page to open: user request).
// WHY:  User request: a hunting list per zone on the first page, so the last few random drops of a "finished" zone
//       can be farmed from the right mobs. The panel lives outside the re-rendered table (like the 3D panel), so the
//       5-second data polling doesn't close or reset it.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const QCOLORS = ['#9d9d9d', '#ffffff', '#1eff00', '#4a9eff', '#b35cff', '#ff8000'];
	const qColor = q => QCOLORS[q] || QCOLORS[1];
	const H = () => root.AttHunting;

	// WHAT: The zone and instance rows of a model ({mapID, label} / {instanceID, label}), for matching ATT's zone and
	//       dungeon names to their numbers.
	function zoneRows(model) {
		const out = [];
		// WHAT: Every row, also those the Filter bar hides (filter.js keeps them as model.allSections).
		// WHY:  The lists are cached per item database; built from a filtered Table they would miss the hidden zones
		//       after the filter is cleared.
		for (const s of model.allSections || model.sections || []) {
			for (const r of [].concat(s.rows || [], ...(s.groups || []).map(g => [g.header, ...(g.rows || [])]))) {
				if (r && r.mapID != null) out.push({ mapID: r.mapID, label: r.label });
				if (r && r.instanceID != null) out.push({ instanceID: r.instanceID, label: r.label });
			}
		}
		return out;
	}
	// WHAT: A row's hunting-list key: its map number, or 'i:' + instance ID for a dungeon / raid row (hunting.js).
	const rowKey = row => (row.mapID != null ? row.mapID : row.instanceID != null ? 'i:' + row.instanceID : null);
	const isDungeon = key => typeof key === 'string' && key.startsWith('i:');

	// WHAT: Hunting lists, rebuilt only when the item database changes (each file re-read makes a new object).
	//       Also rebuilt when the counting mode changes (sets.js: per item keeps looks known through another item).
	let cache = { items: null, mode: null, hunts: new Map() };
	function huntsOf(model) {
		const items = model && model.itemDB && model.itemDB.items;
		const mode = root.AttSets ? root.AttSets.getMode() : null;
		if (items !== cache.items || mode !== cache.mode) cache = { items, mode, hunts: items ? H().buildHunts(items, zoneRows(model)) : new Map() };
		return cache.hunts;
	}

	// WHAT: The marker after a zone's name, or '' when there's nothing to hunt there (or no item scan yet).
	function markerHtml(row, model) {
		const key = rowKey(row);
		if (!root.AttHunting || key == null || !(model && model.itemDB)) return '';
		const n = H().lookCount(huntsOf(model).get(key));
		if (!n) return '';
		const what = isDungeon(key) ? 'boss and trash drops' : 'zone drops and rare mobs';
		return `<button class="hunt-mark" data-hunt="${esc(key)}" data-hunt-label="${esc(row.label)}" ` +
			`title="${n} look${n === 1 ? '' : 's'} left to hunt here (${what}). Click for the list.">🎯 ${n}</button>`;
	}

	// ---------------------------------------------------------------------------------------------
	// Panel
	// ---------------------------------------------------------------------------------------------

	const st = { open: false, mapID: null, label: '', model: null };
	const sources = {};  // item number -> {npc, mob} (serve.py answers, kept for the page's lifetime)
	const npcMaps = {};  // NPC number -> {name, info, zone, floor, coords} (serve.py answers)
	const panel = () => document.getElementById('huntpanel');

	// WHAT: Fills `cache` for the numbers not looked up yet, 40 per request, from one of serve.py's lookup routes.
	// WHY:  Item sources give each item's mob; NPC maps give each mob's spawn points. Both are cached on disk by
	//       serve.py, so only a zone's first opening waits on Wowhead.
	async function lookup(route, ids, cache) {
		const todo = [...new Set(ids)].filter(id => id && !(id in cache));
		for (let i = 0; i < todo.length; i += 40) {
			const r = await fetch(route + '?ids=' + todo.slice(i, i + 40).join(','));
			if (!r.ok) throw new Error('lookup failed (' + r.status + ')');
			const got = await r.json();
			for (const id of todo.slice(i, i + 40)) if (got[id]) cache[id] = got[id];
		}
	}

	// WHAT: One item row; `stats` = the group's kill counts (hunting.js killStats) for the drop-rate line under it,
	//       `g` = its mob group, for Wowhead's expected-kills line.
	function itemRow(x, stats, g) {
		const slot = (root.AttSets && root.AttSets.SLOT_LABEL[x.e]) || x.e;
		// WHAT: "look known" note: counting per item (ATT Completionist), the look came from another item already.
		const known = x.known ? ' <span class="hp-known" title="You already have this look through another item; ATT (Completionist) still counts this item.">look known</span>' : '';
		const rate = H().rateText(stats, x.id);
		// WHAT: Wowhead's drop chance, only when it is for the mob this item is listed under.
		// WHY:  Wowhead's chance is its main mob's; under a different mob (a rare ATT names that Wowhead doesn't rank
		//       first) the estimate would be for the wrong kills. Your kills count only when they're of that mob.
		const s = sources[x.id];
		const odds = s && s.chance != null && g && g.npc && s.npc === g.npc
			? H().oddsText(s.chance, stats && stats.scope === 'mob' ? stats.k : 0, stats && stats.d[x.id]) : '';
		return `<li><span style="color:${qColor(x.q)}">${esc(x.n)}</span>${known}<span class="hp-slot">${esc(slot)}</span>` +
			(rate ? `<span class="hp-rate">${esc(rate)}</span>` : '') +
			(odds ? `<span class="hp-rate hp-odds" title="Estimate from Wowhead's drop chance for ${esc(g.mob)} (refreshed weekly). Every kill is a fresh roll, so past kills don't bring the drop closer.">${esc(odds)}</span>` : '') + `</li>`;
	}

	// WHAT: The spawn point nearest the middle of all of them (a real spawn, not an average in empty space).
	// WHY:  The /way line points somewhere the mob actually stands.
	function centrePoint(coords) {
		const cx = coords.reduce((s, p) => s + p[0], 0) / coords.length, cy = coords.reduce((s, p) => s + p[1], 0) / coords.length;
		return coords.reduce((best, p) => (Math.hypot(p[0] - cx, p[1] - cy) < Math.hypot(best[0] - cx, best[1] - cy) ? p : best), coords[0]);
	}

	// WHAT: How to zoom the map onto the spawns: the area around all points (padded, at least a quarter of the map
	//       across), scaled up to 4x, centred, and kept inside the map's edges. Returns the inner box's CSS.
	// WHY:  Zone maps cover a whole zone (Dun Morogh) while a mob lives in a corner (Coldridge Valley): unzoomed, the
	//       dots were a tiny cluster.
	function zoomFor(coords) {
		const xs = coords.map(p => p[0]), ys = coords.map(p => p[1]);
		const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 12;
		const zoom = Math.max(1, Math.min(4, 100 / Math.max(span, 25)));
		const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
		const clamp = (v, lo) => Math.min(0, Math.max(lo, v));
		const left = clamp(50 - cx * zoom, 100 - 100 * zoom), top = clamp(50 - cy * zoom, 100 - 100 * zoom);
		return { zoom, style: `width:${100 * zoom}%;height:${100 * zoom}%;left:${left}%;top:${top}%` };
	}

	// WHAT: A mob's zone map with a dot per spawn point, its level line, and a TomTom /way line to copy.
	// WHY:  User request: see where the mob spawns in the dashboard itself, without opening Wowhead's page. The map
	//       image is Wowhead's (relayed and cached by serve.py, /wmap/); points are % of the map, as Wowhead gives them.
	function mapHtml(g, loading) {
		const m = g.npc ? npcMaps[g.npc] : null;
		if (!g.npc) return '';
		if (!m) return `<p class="hp-hint">${loading ? 'Loading the map…' : 'No spawn map for this mob.'}</p>`;
		const info = m.info ? `<p class="hp-info">${esc(m.info)}</p>` : '';
		if (!m.zone || !(m.coords && m.coords.length)) return info + `<p class="hp-hint">Wowhead has no spawn map for this mob.</p>`;
		const img = m.floor ? `${m.zone}-${m.floor}.jpg` : `${m.zone}.jpg`;
		const dots = m.coords.map(p => `<span class="hp-dot" style="left:${p[0]}%;top:${p[1]}%" title="${p[0]}, ${p[1]}"></span>`).join('');
		const c = centrePoint(m.coords);
		const way = `/way ${c[0]} ${c[1]} ${g.mob || m.name}`;
		const z = zoomFor(m.coords);
		// WHAT: The map is zoomed in on the spawns; a click shows the whole zone and back (see handleClick).
		// WHY:  The /way line sits above the map so it's in reach without scrolling past the image (user request, 2026-12-30).
		return info + `<div class="hp-way"><code>${esc(way)}</code><button data-hunt-copy="${esc(way)}" title="Copy, then paste it into WoW chat (needs TomTom; works while you're in the zone)">Copy</button></div>` +
			`<div class="hp-mapbox" data-hunt-zoom title="Click to show the whole zone / zoom back in">` +
			`<div class="hp-mapin" style="${z.style}" data-zoom-style="${z.style}"><img src="/wmap/${img}" alt="Spawn map" loading="lazy" ` +
			`onerror="if(!this.dataset.f){this.dataset.f=1;this.src='/wmap/${m.zone}.jpg'}">${dots}</div></div>`;
	}

	// WHAT: The date kill counting began, for hovers ("since 12/5/2026"); "the update" before any kill is saved.
	const sinceText = kills => (kills && kills.since ? new Date(kills.since * 1000).toLocaleDateString() : 'the update');

	function bodyHtml(list, loading, error) {
		if (!list.length) return `<p class="hp-empty">Nothing to wear left to hunt here. 🎉 If the zone isn't at 100%, the rest ` +
			`is quests, flight paths or other things.</p>`;
		const groups = H().groupByMob(list, sources);
		const kills = st.model && st.model.kills;
		const html = groups.map(g => {
			const dungeon = isDungeon(st.mapID);
			const name = g.mob == null ? (dungeon ? 'Trash: any mob in the dungeon' : 'Any mob in this zone') : esc(g.mob);
			const tag = g.rare ? '<span class="hp-rare">Rare</span>' : g.boss ? '<span class="hp-rare">Boss</span>' : '';
			// WHAT: Your kills of this mob (or of every mob in the zone) since counting began, beside its name.
			const stats = H().killStats(kills, g, st.mapID);
			const count = stats ? `<span class="hp-kills" title="Counted by the addon since ${esc(sinceText(kills))}">${stats.k} kill${stats.k === 1 ? '' : 's'}${stats.scope === 'zone' ? ' in this zone' : ''}</span>` : '';
			const hint = g.mob == null ? `<p class="hp-hint">${loading ? 'Looking up which mob drops these…' : `No single mob is known for these; they drop from mobs across the ${dungeon ? 'dungeon' : 'zone'}.`}</p>` : '';
			return `<div class="hp-group"><div class="hp-mob">${name}${tag}${count}</div>${hint}<ul>${g.items.map(x => itemRow(x, stats, g)).join('')}</ul>${mapHtml(g, loading)}</div>`;
		}).join('');
		return (error ? `<p class="hp-hint">Couldn't look up the mobs (${esc(error)}); is the dashboard server running?</p>` : '') + html;
	}

	// WHAT: The item-scan hint paragraph, or '' (no hint, or att-update.js not loaded).
	function scanHintHtml(model) {
		const U = root.AttUpdate;
		const text = U && model ? U.itemScanHintText(U.itemScanBehind(model.itemDB, model.newestAttVersion)) : '';
		return text ? `<p class="hp-hint">${esc(text)}</p>` : '';
	}

	// WHAT: Redraws the panel for the open zone: lists first, then item mobs, then mob maps (each lookup cached).
	let drawSeq = 0;
	async function draw() {
		const el = panel();
		if (!el || !st.open) return;
		const seq = ++drawSeq;
		const list = huntsOf(st.model).get(st.mapID) || [];
		const n = H().lookCount(list);
		const head = `<div class="v3-head"><span class="v3-title">${esc(st.label)}</span><button class="v3-close" data-hunt-close title="Close">×</button></div>` +
			`<p class="hp-sum">${n} look${n === 1 ? '' : 's'} left to hunt: ${isDungeon(st.mapID) ? 'boss and trash drops' : 'zone drops and rare mobs'}. ` +
			`World drops, quest rewards and vendor items aren't listed. Dots show where each mob spawns. Kill counts are your ` +
			`own, counted by the addon since ${esc(sinceText(st.model && st.model.kills))}; expected kills come from Wowhead's drop chances.</p>` +
			// WHAT: The item-scan hint when ATT is newer than the item database (att-update.js itemScanBehind).
			// WHY:  Items that update added can't be on this list until the next item scan.
			scanHintHtml(st.model);
		const render = (loading, error) => { const body = el.querySelector('.hp-body'); if (body) body.innerHTML = bodyHtml(list, loading, error); };
		el.innerHTML = head + `<div class="hp-body"></div>`;
		// WHAT: Wowhead's source for every item: the mob for items without a known one (zone drops, rares known only by
		//       name), and the drop chance for all of them, rares included (user request: expected kills).
		const needSource = list.map(x => x.id);
		const npcIds = () => H().groupByMob(list, sources).map(g => g.npc).filter(Boolean);
		const pending = needSource.some(id => !(id in sources)) || npcIds().some(id => !(id in npcMaps));
		render(pending);
		if (!pending) return;
		let error = null;
		try {
			await lookup('/api/item-source', needSource, sources);
			if (seq !== drawSeq || !st.open) return;
			render(true);
			await lookup('/api/npc-map', npcIds(), npcMaps);
		} catch (e) { error = e.message; }
		if (seq !== drawSeq || !st.open) return;
		render(false, error);
	}

	function open(mapID, label, model) {
		const el = panel();
		if (!el) return;
		// WHAT: Close the missing-things panel (missing-view.js). WHY: Both use the same space on the right.
		if (root.AttMissView) root.AttMissView.close();
		// WHAT: Zone keys are map numbers; dungeon keys stay 'i:<instance ID>' (hunting.js).
		Object.assign(st, { open: true, mapID: isDungeon(mapID) ? mapID : Number(mapID), label: label || '', model });
		el.hidden = false;
		document.body.classList.add('hunt-open');
		place();
		draw();
	}
	function close() {
		const el = panel();
		st.open = false;
		if (el) { el.hidden = true; el.innerHTML = ''; }
		// WHAT: Keep the page's right margin while the missing-things panel is open (they share the space).
		if (!(root.AttMissView && root.AttMissView.isOpen())) document.body.classList.remove('hunt-open');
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
		// WHAT: Click a map: whole zone <-> zoomed on the spawns.
		const mb = target.closest && target.closest('[data-hunt-zoom]');
		if (mb) {
			const inner = mb.querySelector('.hp-mapin');
			const whole = 'width:100%;height:100%;left:0%;top:0%';
			inner.setAttribute('style', inner.getAttribute('style') === whole ? inner.dataset.zoomStyle : whole);
			return true;
		}
		// WHAT: Copy a /way line to the clipboard (then paste in WoW chat); the button says "Copied" briefly.
		const cp = target.closest && target.closest('[data-hunt-copy]');
		if (cp) {
			const done = ok => { cp.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(() => { cp.textContent = 'Copy'; }, 1500); };
			if (navigator.clipboard) navigator.clipboard.writeText(cp.dataset.huntCopy).then(() => done(true), () => done(false));
			else done(false);
			return true;
		}
		return false;
	}

	if (typeof window !== 'undefined') window.addEventListener('resize', place);
	const isOpen = () => st.open;
	// WHAT: The spawn map with its /way line, the lookup behind it and the scan hint, shared with the Camping page
	//       (camping-view.js). handleClick above answers its Copy button and map clicks too, on every page.
	// WHY:  One map, one lookup cache: a rare opened here is already known there (PRD-004).
	const npcInfo = npc => npcMaps[npc] || null;
	const lookupNpcs = ids => lookup('/api/npc-map', ids, npcMaps);
	// WHAT: An item's { npc, mob, chance } from Wowhead, null while unknown; and adding details that arrived another way.
	// WHY:  The Camping page gets hundreds of both from the background lookup (issue #28); kept here once, a zone's
	//       hunting list opened later has them too.
	const itemSource = id => sources[id] || null;
	function remember(found) { Object.assign(npcMaps, found.npcs); Object.assign(sources, found.items); }
	root.AttHuntView = { markerHtml, open, close, isOpen, sync, handleClick, zoneRows, mapHtml, npcInfo, lookupNpcs, itemSource, remember, scanHintHtml, qColor };
})(typeof window !== 'undefined' ? window : globalThis);
