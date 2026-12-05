// forget.js — "Forget character" on the dashboard: a list of every known character with Forget / Undo.
//
// WHAT: Forgotten characters are kept in a small list (data/forgotten-characters.json via serve.py, the browser's
//       storage as fallback) and removed from the export data before any page is built: table, history, crafting,
//       storage, sets. The Storage page's "Copy for game" carries the list, and the addon then deletes their saved
//       data on import, the same as /gah forget.
// WHY:  User request: a delete dialog on the dashboard for deleted characters (e.g. an emptied bank alt) instead of
//       typing /gah forget. The dashboard can't edit the game's saved file itself (WoW rewrites it at every logout
//       and /reload, so two writers would undo or damage each other's changes), so it hides them at once and lets
//       the game clean up through the pasted plan.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const LS_KEY = 'attsum.forgotten';
	// WHAT: The saved-data sections keyed by character (Name-Realm).
	const KEYED = ['characters', 'history', 'inventory', 'crafters', 'upgrades', 'ignored'];

	let list = {};            // key -> { name, at }
	let useServer = false, rerender = () => {}, saveError = null;
	let open = false, confirmKey = null;

	async function init(renderFn, server) {
		rerender = renderFn || rerender;
		useServer = !!server;
		let data = null;
		try {
			if (!useServer) throw new Error('no server');
			const res = await fetch('/api/forgotten', { cache: 'no-store' });
			data = await res.json();
			if (data && data.error) throw new Error(data.error);
		} catch (e) {
			try { data = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e2) { data = null; }
		}
		list = (data && data.keys && typeof data.keys === 'object') ? data.keys : {};
	}

	async function save() {
		const body = { keys: list };
		localStorage.setItem(LS_KEY, JSON.stringify(body));
		if (!useServer) return;
		try {
			const res = await fetch('/api/forgotten', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: JSON.stringify(body) });
			// WHAT: 404 = the running server predates this page (it doesn't know the address): say to restart it.
			saveError = res.ok ? null : res.status === 404
				? 'The dashboard server is older than this page: press Stop on the toolbar and start Start Dashboard.cmd again. Kept in this browser meanwhile.'
				: `Saving to the project folder failed (${res.status}); kept in this browser.`;
		} catch (e) {
			saveError = 'Saving to the project folder failed; kept in this browser.';
		}
		rerender();
	}

	// WHAT: A copy of the export data without forgotten characters (pure; `keys` = { key: ... }).
	// WHY:  Every page builds from this, so a forgotten character disappears everywhere at once.
	function filter(data, keys) {
		keys = keys || list;
		if (!data || !Object.keys(keys).length) return data;
		const out = Object.assign({}, data);
		for (const sec of KEYED) {
			if (!data[sec] || typeof data[sec] !== 'object') continue;
			const copy = Object.assign({}, data[sec]);
			for (const k of Object.keys(keys)) delete copy[k];
			out[sec] = copy;
		}
		return out;
	}

	// WHAT: Every character the data knows: [{ key, name, color, level, cls, ignored, forgotten }], by name.
	function known(data) {
		const keys = new Set();
		for (const sec of ['characters', 'inventory', 'crafters', 'ignored', 'upgrades']) for (const k of Object.keys((data && data[sec]) || {})) keys.add(k);
		for (const k of Object.keys(list)) keys.add(k);
		return [...keys].map(k => {
			const ch = ((data && data.characters) || {})[k], inv = ((data && data.inventory) || {})[k], cr = ((data && data.crafters) || {})[k];
			const ign = ((data && data.ignored) || {})[k];
			const name = (ch && ch.name) || (inv && inv.name) || (cr && cr.name) || (typeof ign === 'string' ? ign : null) || (list[k] && list[k].name) || k;
			const hex = (ch && ch.classColor) || (inv && inv.classColor) || (cr && cr.classColor);
			return { key: k, name, color: hex ? '#' + hex : null, level: ch && ch.level, cls: ch && ch.class, ignored: !!ign, forgotten: !!list[k] };
		}).sort((a, b) => (a.forgotten - b.forgotten) || a.name.localeCompare(b.name));
	}

	// WHAT: The dialog (an overlay with the list), or '' when closed. `data` is the unfiltered export.
	function dialogHtml(data) {
		if (!open) return '';
		const rows = known(data).map(c => {
			const desc = [c.level ? 'level ' + c.level : '', c.cls || '', c.ignored ? 'ignored' : ''].filter(Boolean).join(' · ');
			const name = `<span class="fg-name"${c.color ? ` style="color:${esc(c.color)}"` : ''}>${esc(c.name)}</span>`;
			let act;
			if (c.forgotten) act = `<span class="fg-gone">forgotten</span><button data-fg-undo="${esc(c.key)}">Undo</button>`;
			else if (confirmKey === c.key) act = `<span class="fg-ask">Forget ${esc(c.name)}?</span><button class="fg-yes" data-fg-yes="${esc(c.key)}">Yes, forget</button><button data-fg-cancel>Cancel</button>`;
			else act = `<button data-fg-ask="${esc(c.key)}">Forget…</button>`;
			return `<li class="${c.forgotten ? 'gone' : ''}">${name}<span class="fg-desc">${esc(desc)}</span><span class="fg-act">${act}</span></li>`;
		}).join('');
		return `<div class="fg-overlay" data-fg-close-bg><div class="fg-box" role="dialog" aria-label="Characters">` +
			`<div class="v3-head"><span class="v3-title">Characters</span><button class="v3-close" data-fg-close title="Close">×</button></div>` +
			`<p class="fg-help">Forget a character you deleted in game: it disappears from every page here at once. Its saved data in the game ` +
			`is removed the next time you import a mail plan there (Storage page → Copy for game), or right away with ` +
			`<code>/gah forget Name-Realm</code>. Undo brings it back.</p>` +
			(saveError ? `<p class="error">${esc(saveError)}</p>` : '') + `<ul class="fg-list">${rows}</ul></div></div>`;
	}

	// WHAT: Clicks; returns true when the page must re-render.
	function handleClick(target, data) {
		const t = target.closest ? target : null;
		if (!t) return false;
		if (t.closest('#fg-open')) { open = true; confirmKey = null; return true; }
		if (!open) return false;
		if (t.closest('[data-fg-close]') || (t.hasAttribute && t.hasAttribute('data-fg-close-bg'))) { open = false; confirmKey = null; return true; }
		const ask = t.closest('[data-fg-ask]');
		if (ask) { confirmKey = ask.dataset.fgAsk; return true; }
		if (t.closest('[data-fg-cancel]')) { confirmKey = null; return true; }
		const yes = t.closest('[data-fg-yes]');
		if (yes) {
			const k = yes.dataset.fgYes;
			const c = known(data).find(x => x.key === k);
			list[k] = { name: c ? c.name : k, at: Math.floor(Date.now() / 1000) };
			confirmKey = null;
			save();
			return true;
		}
		const undo = t.closest('[data-fg-undo]');
		if (undo) { delete list[undo.dataset.fgUndo]; save(); return true; }
		return false;
	}
	function handleKey(ev) {
		if (open && ev.key === 'Escape') { open = false; confirmKey = null; return true; }
		return false;
	}

	const keys = () => Object.keys(list);
	const api = { init, filter, known, dialogHtml, handleClick, handleKey, keys, _set: l => { list = l || {}; } };
	root.AttForget = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
