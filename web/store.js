// store.js — loads and saves one of the dashboard's own files (talent plans, crafting ticks, deleted saves...).
//
// WHAT: create({ api, key, what, delay }) gives a store with load(server), save(body, done) and `error`. A choice is
//       kept in two places: the project folder through serve.py (`api`) and the browser's storage (`key`). The folder's
//       copy counts; the browser's is used when the page isn't served or the file can't be read, and when the last save
//       never reached the folder.
// WHY:  Seven modules each had their own copy of this, and all lost the player's choice after a failed save: the page
//       said "kept in this browser", but the next load read only the project folder's older copy.

(function (root) {
	'use strict';

	const RESTART = 'The dashboard server is older than this page: press Stop on the toolbar and start Start Dashboard.cmd again. ';

	// WHAT: opts: api = serve.py address; key = browser storage key; what = start of the error text; delay = ms to wait
	//       for further changes before saving to the folder.
	function create(opts) {
		const what = opts.what || 'Saving to the project folder', delay = opts.delay || 0;
		// WHAT: Set in browser storage while its copy is newer than the project folder's.
		// WHY:  Kept there, not in memory, so it survives the page being closed or reloaded.
		const unsavedKey = opts.key + '.unsaved';
		let useServer = false, timer = null, latest = 0;

		// WHAT: Browser storage that never throws; `put` says whether it worked. WHY: It can be full or blocked, and the
		//       project folder's copy must still be read and saved then.
		const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
		const put = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
		const browserCopy = () => { try { return JSON.parse(get(opts.key) || 'null'); } catch (e) { return null; } };

		// WHAT: Sends one saved text to serve.py and notes how it went. Only the newest save sets the error and the mark.
		// WHY:  Two saves can overlap; an older one's answer says nothing about the newest choice.
		async function send(text, kept, turn) {
			let error = null;
			const where = kept ? '; kept in this browser.' : '.';
			try {
				const res = await fetch(opts.api, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: text });
				// WHAT: 404 = the running server predates this page (it doesn't know the address): say to restart it.
				if (!res.ok) error = res.status === 404 ? RESTART + (kept ? 'Kept in this browser meanwhile.' : '') : `${what} failed (${res.status})${where}`;
			} catch (e) {
				error = `${what} failed${where}`;
			}
			if (turn !== latest) return;
			store.error = error;
			if (!error) put(unsavedKey, '');
		}

		const store = {
			// WHAT: What went wrong with the newest save, as a sentence for the page; null when it worked.
			error: null,
			// WHAT: The saved data, or null when there is none. `server` = the page is served by serve.py.
			async load(server) {
				useServer = !!server;
				if (!useServer) return browserCopy();
				// WHAT: The browser's copy never reached the project folder: use it, and send it again now.
				// WHY:  It holds the player's newest choice, which the page promised to keep.
				const mine = get(unsavedKey) ? browserCopy() : null;
				if (mine) {
					await send(JSON.stringify(mine), true, ++latest);
					return mine;
				}
				try {
					const res = await fetch(opts.api, { cache: 'no-store' });
					const data = await res.json();
					if (data && data.error) throw new Error(data.error);
					return data;
				} catch (e) {
					// WHAT: An older server or an unreadable file: the browser's copy is the next best.
					return browserCopy();
				}
			},
			// WHAT: Keeps `body` in the browser at once and, when served, in the project folder after `delay`; `done` runs
			//       after that attempt (not for a save replaced by a newer one while waiting).
			save(body, done) {
				const text = JSON.stringify(body);
				const kept = put(opts.key, text);
				if (!useServer) return;
				// WHAT: Marked before sending. WHY: The page may be closed before the answer, or before the wait is over.
				if (kept) put(unsavedKey, '1');
				const turn = ++latest;
				const go = () => send(text, kept, turn).then(() => { if (done) done(); });
				clearTimeout(timer);
				if (delay) timer = setTimeout(go, delay); else go();
			},
		};
		return store;
	}

	// WHAT: Export for the browser (window.AttStore) and for Node (tests).
	const api = { create };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
