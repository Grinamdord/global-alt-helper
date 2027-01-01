// forget.js — "Forget character" on the dashboard: a list of every known character with Forget / Undo.
//
// WHAT: Forgotten characters are kept in a small list (data/forgotten-characters.json via serve.py, the browser's
//       storage as fallback) and removed from the export data before any page is built: table, history, crafting,
//       storage, sets. serve.py writes the list into the addon's CharacterList.lua, and the game deletes their saved
//       data at the next login or /reload, the same as /gah forget. Where that can't work (an older addon, a page
//       opened without serve.py), the Storage page's "Copy for game" carries the list instead.
// WHY:  User request: a delete dialog on the dashboard for deleted characters (e.g. an emptied bank alt) instead of
//       typing /gah forget. The dashboard can't edit the game's saved file itself (WoW rewrites it at every logout
//       and /reload, so two writers would undo or damage each other's changes), so it hides them at once and lets
//       the game clean up by itself.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	// WHAT: Loads and saves this module's file (store.js): required in node, the page's global in the browser.
	const Store = (typeof module !== 'undefined' && module.exports) ? require('./store.js') : root.AttStore;
	const disk = Store.create({ api: '/api/forgotten', key: 'attsum.forgotten' });
	// WHAT: The saved-data sections keyed by character (Name-Realm).
	const KEYED = ['characters', 'history', 'inventory', 'crafters', 'upgrades', 'ignored'];

	let list = {};            // key -> { name, at }
	let rerender = () => {};
	let open = false, confirmKey = null;
	// WHAT: Whether the list reaches the game by itself: serve.py's answer ({ state }), 'off' when not served.
	let game = { state: 'off' }, served = false;

	// WHAT: Asks serve.py how the game's copy is doing. An older server or no answer counts as 'off'.
	async function checkGame() {
		game = { state: 'off' };
		if (!served) return;
		try {
			const res = await fetch('/api/character-list', { cache: 'no-store' });
			if (res.ok) game = await res.json();
		} catch (e) { /* stays 'off': the mail plan carries the list */ }
	}

	// WHAT: Whether a character still counts as forgotten: not when it was played after the Forget click.
	// WHY:  A new character can get a deleted one's name. The game keeps it by the same rule (MailTasks.lua ForgetIfOlder).
	function isGone(data, k, entry) {
		const ch = ((data && data.characters) || {})[k], inv = ((data && data.inventory) || {})[k];
		const seen = Math.max((ch && ch.lastUpdated) || 0, (inv && inv.bagsAt) || 0);
		return !(entry && entry.at && seen > entry.at);
	}

	// WHAT: Loads the list (project folder when served, else the browser's copy).
	async function init(renderFn, server) {
		rerender = renderFn || rerender;
		served = !!server;
		const data = await disk.load(server);
		await checkGame();
		list = (data && data.keys && typeof data.keys === 'object') ? data.keys : {};
	}
	// WHAT: Saves the list, then redraws. WHY: The open dialog shows whether saving failed.
	const save = () => disk.save({ keys: list }, () => checkGame().then(() => rerender()));

	// WHAT: A copy of the export data without forgotten characters (pure; `keys` = { key: ... }).
	// WHY:  Every page builds from this, so a forgotten character disappears everywhere at once.
	function filter(data, keys) {
		keys = keys || list;
		const gone = data ? Object.keys(keys).filter(k => isGone(data, k, keys[k])) : [];
		if (!gone.length) return data;
		const out = Object.assign({}, data);
		for (const sec of KEYED) {
			if (!data[sec] || typeof data[sec] !== 'object') continue;
			const copy = Object.assign({}, data[sec]);
			for (const k of gone) delete copy[k];
			out[sec] = copy;
		}
		return out;
	}

	// WHAT: Every character the data knows: [{ key, name, color, level, cls, ignored, forgotten }], by name.
	function known(data) {
		const keys = new Set();
		for (const sec of ['characters', 'inventory', 'crafters', 'ignored', 'upgrades']) for (const k of Object.keys((data && data[sec]) || {})) keys.add(k);
		for (const k of Object.keys(list)) keys.add(k);
		// WHAT: Storage roles by character (storage-view.js). WHY: This is the list of who can be mailed, so it says who stores what.
		const roleOf = {};
		for (const roles of Object.values((root.AttStorageView && root.AttStorageView.roles()) || {})) {
			for (const [role, k] of Object.entries(roles || {})) if (k) (roleOf[k] = roleOf[k] || []).push(role);
		}
		return [...keys].map(k => {
			const ch = ((data && data.characters) || {})[k], inv = ((data && data.inventory) || {})[k], cr = ((data && data.crafters) || {})[k];
			const ign = ((data && data.ignored) || {})[k];
			const name = (ch && ch.name) || (inv && inv.name) || (cr && cr.name) || (typeof ign === 'string' ? ign : null) || (list[k] && list[k].name) || k;
			const hex = (ch && ch.classColor) || (inv && inv.classColor) || (cr && cr.classColor);
			return { key: k, name, color: hex ? '#' + hex : null, level: ch && ch.level, cls: ch && ch.class, ignored: !!ign,
				faction: (ch && ch.faction) || (inv && inv.faction) || '', roles: roleOf[k] || [],
				forgotten: !!list[k] && isGone(data, k, list[k]), inGame: !!(ch || inv || cr || ign) };
		}).sort((a, b) => (a.forgotten - b.forgotten) || a.name.localeCompare(b.name));
	}

	// WHAT: How the forgotten characters leave the game, for the dialog: by itself, or what to do when that can't work.
	function gameHelp() {
		if (game.state === 'ok') return `In the game it leaves the mailbox's Alts list, and its saved data is deleted, at your next login or <code>/reload</code>. ` +
			`There's nothing to paste. Undo works until then.`;
		const why = game.state === 'old-addon' ? 'Your installed addon is too old to get this list by itself: update it, then restart the game.'
			: game.state === 'error' ? `The list couldn't be written to the game's AddOns folder (${esc(game.error)}).`
				: game.state === 'no-addon' ? "The addon wasn't found in the game's AddOns folder, so the list can't reach it by itself."
					: "This page can't send the list to the game by itself.";
		return `<b>${why}</b> Until then, remove it in the game with <code>/gah forget Name-Realm</code>, or by importing a mail plan (Storage page → Copy for game).`;
	}

	// WHAT: The dialog (an overlay with the list), or '' when closed. `data` is the unfiltered export.
	function dialogHtml(data) {
		if (!open) return '';
		const rows = known(data).map(c => {
			const desc = [c.faction, c.level ? 'level ' + c.level : '', c.cls || '', c.roles.length && !c.forgotten ? 'stores ' + c.roles.join(', ') : '', c.ignored ? 'ignored' : ''].filter(Boolean).join(' · ');
			const name = `<span class="fg-name"${c.color ? ` style="color:${esc(c.color)}"` : ''}>${esc(c.name)}</span>`;
			let act;
			if (c.forgotten) act = `<span class="fg-gone">${c.inGame ? (game.state === 'ok' ? 'leaves the game at your next login or /reload' : 'still in the game') : 'forgotten'}</span><button data-fg-undo="${esc(c.key)}">Undo</button>`;
			else if (confirmKey === c.key) act = `<span class="fg-ask">Forget ${esc(c.name)}?</span><button class="fg-yes" data-fg-yes="${esc(c.key)}">Yes, forget</button><button data-fg-cancel>Cancel</button>`;
			else act = `<button data-fg-ask="${esc(c.key)}">Forget…</button>`;
			return `<li class="${c.forgotten ? 'gone' : ''}">${name}<span class="fg-desc">${esc(desc)}</span><span class="fg-act">${act}</span></li>`;
		}).join('');
		return `<div class="fg-overlay" data-fg-close-bg><div class="fg-box" role="dialog" aria-label="Characters">` +
			`<div class="v3-head"><span class="v3-title">Characters</span><button class="v3-close" data-fg-close title="Close">×</button></div>` +
			`<p class="fg-help">Forget a character you deleted in game: it disappears from every page here at once. ${gameHelp()} ` +
			`A new character with the same name shows up again once you've played it.</p>` +
			(disk.error ? `<p class="error">${esc(disk.error)}</p>` : '') + `<ul class="fg-list">${rows}</ul></div></div>`;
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

	// WHAT: Forgotten characters the mail plan must carry: none when the list reaches the game by itself.
	// WHY:  The plan is only the list of mails to send. `data` leaves out a character that came back under the same name.
	const keys = data => (game.state === 'ok' ? [] : Object.keys(list).filter(k => isGone(data, k, list[k])));
	const api = { init, filter, known, dialogHtml, handleClick, handleKey, keys, sendsItself: () => game.state === 'ok',
		_set: (l, state) => { list = l || {}; if (state) game = { state }; } };
	root.AttForget = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
