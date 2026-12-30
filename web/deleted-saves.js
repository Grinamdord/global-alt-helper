// deleted-saves.js — "Delete this save" on the History chart: a per-tab list of History saves the dashboard skips.
//
// WHAT: Deleted saves (per tab: character key + save id, with the save's name, numbers and time for the list) are kept
//       in a small list (data/deleted-saves.json via serve.py, the browser's storage as fallback) and removed from the
//       export's `history` section before the model is built. The History chart, the hover card's trend line and gains
//       (model.js ch.history / ch.trend) and the ATT update size (model.attUpdate) are all built from that section, so
//       they all skip a deleted save at once. The Table reads `characters` (each character's latest record), which is
//       never touched. A line under the chart lists the deleted saves with Undo.
// WHY:  PRD-003 issue #20: the player may not want some saves on the chart (e.g. saves made with different ATT
//       settings, such as "current expansion only", which sit far from the character's other saves and stretch the
//       chart's scale). The dashboard never writes the game's saved file (WoW
//       rewrites it at every logout and /reload, so two writers would undo each other), so, like forget.js, it hides
//       them on the dashboard only and keeps the choice next to its other choices.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const LS_KEY = 'attsum.deletedSaves';
	const API = '/api/deleted-saves';

	// WHAT: tabId -> character key -> save id -> { name, p, total, t, at }.
	// WHY:  Per tab, because Forever and Retail are different saved files whose characters and saves never mix.
	let tabs = {};
	let useServer = false, rerender = () => {}, saveError = null;
	// WHAT: Tabs whose deleted list is expanded ("Show"). WHY: Page state only; the list opens collapsed after a reload.
	const showing = new Set();

	// WHAT: A raw history entry's id: its save time `ts` (seconds), or its date `d` on very early saves; null if neither.
	// WHY:  The same key app.js's merge de-duplicates saves by (`s.ts || s.d`) and model.js historyOf puts on each point
	//       (`id`), so a save clicked on the chart is found again in the raw data, also after a merge of several files.
	const saveId = s => typeof s.ts === 'number' ? String(s.ts) : typeof s.d === 'string' ? s.d : null;
	// WHAT: A raw entry's time in ms, read exactly as model.js historyOf reads it. WHY: To keep saves in time order.
	const saveTime = s => typeof s.ts === 'number' ? s.ts * 1000 : new Date(s.d + 'T00:00:00').getTime();

	// WHAT: Loads the list: from serve.py when the page is served, else (or when that fails) from browser storage.
	async function init(renderFn, server) {
		rerender = renderFn || rerender;
		useServer = !!server;
		let data = null;
		try {
			if (!useServer) throw new Error('no server');
			const res = await fetch(API, { cache: 'no-store' });
			data = await res.json();
			if (data && data.error) throw new Error(data.error);
		} catch (e) {
			try { data = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e2) { data = null; }
		}
		tabs = (data && data.tabs && typeof data.tabs === 'object') ? data.tabs : {};
	}

	// WHAT: Writes the list to browser storage and, when served, to the project folder; then redraws.
	// WHY:  Browser storage first, so a failed or missing server still keeps the choice (the forget.js pattern).
	async function save() {
		const body = { tabs };
		localStorage.setItem(LS_KEY, JSON.stringify(body));
		if (useServer) {
			try {
				const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: JSON.stringify(body) });
				// WHAT: 404 = the running server predates this page (it doesn't know the address): say to restart it.
				saveError = res.ok ? null : res.status === 404
					? 'The dashboard server is older than this page: press Stop on the toolbar and start Start Dashboard.cmd again. Kept in this browser meanwhile.'
					: `Saving to the project folder failed (${res.status}); kept in this browser.`;
			} catch (e) {
				saveError = 'Saving to the project folder failed; kept in this browser.';
			}
		}
		rerender();
	}

	// WHAT: A copy of the export data without this tab's deleted saves in `history` (pure; `list` overrides the
	//       stored list, for tests). Returns `data` itself when nothing applies.
	// WHY:  Everything History-based is built from this, so a deleted save disappears from the chart, the trend line and
	//       the update size together; every other section (the Table's `characters` above all) is the same object.
	// WHAT: Saved rows { z, i, p } of { [id]: { progress, total } } with `later`'s rows laid over `earlier`'s (new
	//       objects; neither input is changed). WHY: Carries a deleted save's rows into the next kept save (filter).
	function mergeRows(earlier, later) {
		const out = {};
		for (const kind of ['z', 'i', 'p']) {
			const a = (earlier && earlier[kind]) || {}, b = (later && later[kind]) || {};
			if (Object.keys(a).length || Object.keys(b).length) out[kind] = Object.assign({}, a, b);
		}
		return out;
	}

	// WHAT: The same for counts per type (`k` = { all, z, i, p } as text, GlobalAltHelper.lua ChangedCounts): the later
	//       overall wins, and row lists are joined with the later ones last.
	// WHY:  Issue #18. A reader takes the last entry of a row id (filter.js), so joining the text is enough.
	function mergeCounts(earlier, later) {
		const out = Object.assign({}, earlier, later);
		for (const kind of ['z', 'i', 'p']) {
			const parts = [earlier && earlier[kind], later && later[kind]].filter(Boolean);
			if (parts.length) out[kind] = parts.join(';');
		}
		return out;
	}

	function filter(data, tabId, list) {
		list = list || tabs[tabId] || {};
		if (!data || !data.history || typeof data.history !== 'object') return data;
		const keys = Object.keys(list).filter(k => data.history[k] && Object.keys(list[k] || {}).length);
		if (!keys.length) return data;
		const history = Object.assign({}, data.history);
		for (const k of keys) {
			const gone = list[k];
			// WHAT: The character's saves in time order (a parsed file gives an array, the served merge an object by ts).
			const saves = (Array.isArray(history[k]) ? history[k] : Object.values(history[k] || {}))
				.filter(s => s && saveId(s) != null)
				.sort((a, b) => saveTime(a) - saveTime(b));
			const out = [];
			// WHAT: The ATT version (`v`) recorded on a deleted save, waiting for the next kept save.
			// WHY:  The addon records `v` only on the save where ATT's version changed. Dropping it with the deleted save
			//       would put the later saves on the old version, so the update size (att-update.js) would never find
			//       the change; the next kept save is on that version, so it takes the tag unless it has its own.
			let carry;
			// WHAT: The rows (z / i / p) saved on deleted saves, waiting for the next kept save; its own rows win.
			// WHY:  The addon saves every row only on the first save and the changed rows after, and the Filter bar
			//       (filter.js) rebuilds each save's rows from that chain. Dropping a deleted save's rows (above all the
			//       first one's) would lose rows from every later save, and a filtered History line would be wrong.
			let carryRows = null;
			// WHAT: The same for the counts per type on deleted saves.
			let carryCounts = null;
			for (const s of saves) {
				if (gone[saveId(s)]) {
					if (typeof s.v === 'string') carry = s.v;
					if (s.rows) carryRows = mergeRows(carryRows, s.rows);
					if (s.k) carryCounts = mergeCounts(carryCounts, s.k);
					continue;
				}
				let kept = carry !== undefined && typeof s.v !== 'string' ? Object.assign({}, s, { v: carry }) : s;
				if (carryRows) kept = Object.assign({}, kept, { rows: mergeRows(carryRows, kept.rows) });
				// WHAT: Only onto a save that has counts. WHY: One without any failed to count; the next holds every count again.
				if (carryCounts && kept.k) kept = Object.assign({}, kept, { k: mergeCounts(carryCounts, kept.k) });
				out.push(kept);
				carry = undefined;
				carryRows = null;
				carryCounts = null;
			}
			history[k] = out;
		}
		return Object.assign({}, data, { history });
	}

	// WHAT: Marks a save deleted / restores it (Undo). `e` = { key, id, name, p, total, t } from the chart's card.
	// WHY:  The name and numbers are kept with the entry so the list under the chart can describe a save the model no
	//       longer has.
	function add(tabId, e) {
		if (!e || typeof e.key !== 'string' || typeof e.id !== 'string') return false;
		const tab = tabs[tabId] = tabs[tabId] || {};
		const ch = tab[e.key] = tab[e.key] || {};
		ch[e.id] = { name: String(e.name || e.key), p: Number(e.p) || 0, total: Number(e.total) || 0, t: Number(e.t) || 0, at: Math.floor(Date.now() / 1000) };
		return true;
	}
	function remove(tabId, key, id) {
		const tab = tabs[tabId];
		if (!tab || !tab[key] || !tab[key][id]) return false;
		delete tab[key][id];
		// WHAT: Drop emptied character and tab entries. WHY: Keeps the saved file small and `filter` quick.
		if (!Object.keys(tab[key]).length) delete tab[key];
		if (!Object.keys(tab).length) delete tabs[tabId];
		return true;
	}

	// WHAT: This tab's deleted saves, newest first: [{ key, id, name, p, total, t, at }].
	function list(tabId) {
		const out = [];
		for (const [key, saves] of Object.entries(tabs[tabId] || {})) {
			// WHAT: Fields coerced to their types. WHY: The list comes from a file or browser storage, which could hold
			//       anything; the line under the chart formats these as numbers and text.
			for (const [id, e] of Object.entries(saves || {})) {
				const x = e || {};
				out.push({ key, id, name: String(x.name || key), p: Number(x.p) || 0, total: Number(x.total) || 0, t: Number(x.t) || 0, at: Number(x.at) || 0 });
			}
		}
		return out.sort((a, b) => b.t - a.t || a.name.localeCompare(b.name));
	}

	// WHAT: Date and time of a save for the list (same format as the chart's tooltip heading).
	const fmtWhen = t => new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
	// WHAT: Percent rounded down to 2 decimals, as model.js percent does. WHY: Matches ATT and the chart's card.
	const pct = (p, total) => total ? (Math.floor(Math.min(1, p / total) * 10000 + 1e-7) / 100).toFixed(2) + '%' : '';

	// WHAT: The line under the chart ("3 saves deleted · Show") and, when shown, the list with Undo; '' with none.
	// WHY:  PRD-003 story 41: a deletion must be easy to see and to undo.
	function lineHtml(tabId) {
		const items = list(tabId);
		if (!items.length) return saveError ? `<p class="error">${esc(saveError)}</p>` : '';
		const open = showing.has(tabId);
		let out = `<p class="hist-deleted">${items.length} save${items.length === 1 ? '' : 's'} deleted · ` +
			`<a data-ds-show>${open ? 'Hide' : 'Show'}</a></p>`;
		if (saveError) out += `<p class="error">${esc(saveError)}</p>`;
		if (open) {
			out += `<ul class="hist-deleted-list">` + items.map(e =>
				`<li><span class="n">${esc(e.name)}</span><span class="d">${esc(fmtWhen(e.t))}</span>` +
				`<span class="v">${esc(e.p.toLocaleString())} / ${esc(e.total.toLocaleString())} ${esc(pct(e.p, e.total))}</span>` +
				`<button data-ds-undo="${esc(e.key)}" data-ds-id="${esc(e.id)}">Undo</button></li>`).join('') + `</ul>`;
		}
		return out;
	}

	// WHAT: Clicks: Delete this save (the chart's card), Show/Hide, Undo. Returns true when the page must re-render.
	function handleClick(target, tabId) {
		const t = target && target.closest ? target : null;
		if (!t) return false;
		const del = t.closest('[data-ds-del]');
		if (del) {
			let e = null;
			try { e = JSON.parse(del.dataset.dsDel); } catch (err) { e = null; }
			if (!add(tabId, e)) return false;
			save();
			return true;
		}
		if (t.closest('[data-ds-show]')) {
			if (showing.has(tabId)) showing.delete(tabId); else showing.add(tabId);
			return true;
		}
		const undo = t.closest('[data-ds-undo]');
		if (undo) {
			if (remove(tabId, undo.dataset.dsUndo, undo.dataset.dsId)) save();
			return true;
		}
		return false;
	}

	const api = { init, filter, add, remove, list, lineHtml, handleClick, saveId, _set: l => { tabs = l || {}; } };
	root.AttDeletedSaves = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
