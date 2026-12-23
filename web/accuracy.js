// accuracy.js — the estimates' track record (PRD-001 module E, issue #6).
//
// WHAT: When the dashboard estimates a stale alt (estimate.js), the things the estimate counted as collected are kept
//       as a pending check for that alt's save. When the alt's next real save arrives (the player logged into it),
//       each of those things should be gone from its new missing lists: confirmed, or still listed (the estimate was
//       wrong about it). The result is kept per character (last 10 checks) with the estimated vs scanned overall
//       progress, and the character's hover card shows the checks and a hit rate (confirmed / predicted).
// WHY:  Estimates need a track record before the player trusts them (PRD-001 stories 12, 13). Checking thing by thing
//       (player's choice) isn't distorted by what the alt collected itself while logged in; the overall numbers are
//       shown too, marked "played" when the scan is higher than the estimate. Kept in data/estimate-accuracy.json via
//       serve.py (/api/accuracy), the browser's storage as fallback, like reported.js.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const LS_KEY = 'attsum.accuracy';
	// WHAT: How many past checks are kept per character. WHY: Enough for a hit rate; keeps the file small.
	const MAX_CHECKS = 10;

	// WHAT: The missing-list helpers of the side panel (missing-view.js): required in node, the page's global in the
	//       browser (loaded before this file).
	// WHY:  One decoder and one table of old key spellings for the panel and this check, so they can't drift apart.
	const MV = (typeof module !== 'undefined' && module.exports) ? require('./missing-view.js') : root.AttMissView;

	// WHAT: A thing key in its current spelling ("flightpathID:12" -> "f:12"), by missing-view.js's OLD_CODES table.
	// WHY:  Saves made before issue #1 spelled flight paths the long way; the next save uses "f:", and the same flight
	//       path must not look "gone" (falsely confirmed) just because its spelling changed.
	const canonical = MV.canonicalKey;

	// WHAT: Every thing key on a character's saved missing lists (zones, instances, professions, outside any row), in
	//       canonical spelling; null when it has no lists at all.
	// WHY:  The check needs "is this thing still missing"; a save without lists can't answer that.
	function listedKeys(missing) {
		if (!missing || typeof missing !== 'object') return null;
		const out = new Set();
		// WHAT: Adds one list's thing keys. WHY: The same decoding as the panel (MV.decode).
		const eat = s => { for (const e of MV.decode(s)) out.add(canonical(e.k)); };
		for (const kind of MV.LIST_KINDS) for (const s of Object.values(missing[kind] || {})) eat(s);
		if (typeof missing.o === 'string') eat(missing.o);
		return out;
	}

	// WHAT: Keeps the estimate of one character as its pending check: { base (save time), saved and gain (overall
	//       progress), keys: { thing key: [lists] } }. A newer estimate for the same save replaces it; nothing is
	//       stored for an estimate with no gain (there's nothing to check). Returns true when the store changed.
	// WHY:  Only the latest estimate per character per base save is kept (issue #6).
	function record(store, key, raw, est) {
		if (!est || !est.estimable || !(est.overall > 0) || !raw || !raw.lastUpdated) return false;
		const saved = raw.global ? raw.global.progress || 0 : 0;
		const next = { base: raw.lastUpdated, saved, gain: est.overall, keys: est.keyLists || {} };
		const old = store.pending[key];
		if (old && JSON.stringify(old) === JSON.stringify(next)) return false;
		store.pending[key] = next;
		return true;
	}

	// WHAT: When the character's save is newer than its pending check, judges each predicted thing against the new
	//       lists and appends the result to its checks (newest last, at most MAX_CHECKS):
	//       { base, scan (new save time), predicted, confirmed, wrong: [thing keys still listed],
	//         lists: { list: { predicted, confirmed } }, est (estimated overall), scanned (real overall), played }.
	//       played = the scan's overall is higher than the estimate (the alt collected things itself). A new save with
	//       no lists drops the check instead of counting it. Returns true when the store changed.
	// WHY:  The check needs no extra step from the player: it happens whenever an estimated alt is logged into (story 13).
	function check(store, key, raw) {
		const p = store.pending[key];
		if (!p || !raw || !(raw.lastUpdated > p.base)) return false;
		delete store.pending[key];
		const now = listedKeys(raw.missing);
		if (!now) return true;
		const lists = {};
		const wrong = [];
		let predicted = 0, confirmed = 0;
		for (const [thing, on] of Object.entries(p.keys || {})) {
			const gone = !now.has(canonical(thing));
			if (!gone) wrong.push(thing);
			// WHAT: Counted once per list it was on, like the estimate's own gain.
			for (const list of on || []) {
				const l = lists[list] = lists[list] || { predicted: 0, confirmed: 0 };
				l.predicted += 1; predicted += 1;
				if (gone) { l.confirmed += 1; confirmed += 1; }
			}
		}
		const est = p.saved + p.gain;
		const scanned = raw.global ? raw.global.progress || 0 : null;
		const result = { base: p.base, scan: raw.lastUpdated, predicted, confirmed, wrong, lists, est, scanned, played: scanned != null && scanned > est };
		const all = store.checks[key] = store.checks[key] || [];
		all.push(result);
		if (all.length > MAX_CHECKS) all.splice(0, all.length - MAX_CHECKS);
		return true;
	}

	// WHAT: The hover card's numbers: { checks, predicted, confirmed, rate (0..1 or null), last, pending (things
	//       waiting for the next scan, 0 if none) }; null when there is nothing to show.
	function summary(store, key) {
		const all = store.checks[key] || [];
		const p = store.pending[key];
		const pending = p ? Object.values(p.keys || {}).reduce((n, on) => n + (on || []).length, 0) : 0;
		if (!all.length && !pending) return null;
		const predicted = all.reduce((n, c) => n + c.predicted, 0);
		const confirmed = all.reduce((n, c) => n + c.confirmed, 0);
		return { checks: all.length, predicted, confirmed, rate: predicted ? confirmed / predicted : null, last: all[all.length - 1] || null, pending };
	}

	// ------------------------------------------------------------------------------------------------
	// Storage and the dashboard
	// ------------------------------------------------------------------------------------------------

	let store = { pending: {}, checks: {} };
	let useServer = false, loaded = false, saveError = null;

	// WHAT: Loads the record from serve.py, else from the browser. WHY: Same pattern as reported.js / forget.js.
	async function init(renderFn, server) {
		useServer = !!server;
		let data = null;
		try {
			if (!useServer) throw new Error('no server');
			const res = await fetch('/api/accuracy', { cache: 'no-store' });
			data = await res.json();
			if (data && data.error) throw new Error(data.error);
		} catch (e) {
			try { data = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e2) { data = null; }
		}
		store = {
			pending: (data && data.pending && typeof data.pending === 'object') ? data.pending : {},
			checks: (data && data.checks && typeof data.checks === 'object') ? data.checks : {},
		};
		loaded = true;
		if (renderFn) renderFn();
	}

	// WHAT: Writes the record to the browser and, when served, to the project folder.
	// WHY:  The browser copy is the fallback when the server is older than this page (no /api/accuracy yet).
	async function save() {
		try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { /* storage full or blocked: the server copy still counts */ }
		if (!useServer) return;
		try {
			const res = await fetch('/api/accuracy', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: JSON.stringify(store) });
			saveError = res.ok ? null : `Saving the estimate accuracy record failed (${res.status}); kept in this browser.`;
		} catch (e) {
			saveError = 'Saving the estimate accuracy record failed; kept in this browser.';
		}
	}

	// WHAT: Runs the checks and records the estimates of every shown character of one tab; saves when anything changed.
	//       Character keys are prefixed with the tab ("forever|Humaan-Maige") so two game flavours never mix.
	// WHY:  Called after every model build; does nothing before init has loaded the record, so an empty record never
	//       overwrites the saved one.
	function update(tabId, chars) {
		if (!loaded) return;
		let changed = false;
		for (const ch of chars || []) {
			const key = tabId + '|' + ch.key;
			// WHAT: Check first: a new save closes the old pending check before the new estimate (if any) opens one.
			if (check(store, key, ch.raw)) changed = true;
			if (record(store, key, ch.raw, ch.estimate)) changed = true;
		}
		if (changed) save();
	}

	// WHAT: The hover card's "Accuracy" row for a character, or [] when it has no checks and nothing pending.
	// WHY:  The player's choice of place (issue #6): next to the "Estimated" row.
	function cardRows(tabId, ch) {
		const s = loaded ? summary(store, tabId + '|' + ch.key) : null;
		if (!s) return [];
		const parts = [];
		if (s.checks) {
			parts.push(`${s.checks} check${s.checks === 1 ? '' : 's'} · ${s.confirmed} of ${s.predicted} confirmed` +
				(s.rate != null ? ` (${Math.round(s.rate * 100)}%)` : ''));
			const l = s.last;
			const when = d => new Date(d * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
			const vs = l.scanned == null ? '' : l.scanned === l.est ? `, overall est ${l.est.toLocaleString()} = scan`
				: `, overall est ${l.est.toLocaleString()} vs scan ${l.scanned.toLocaleString()}${l.played ? ' (played)' : ''}`;
			parts.push(`<span style="color:var(--muted)">Last: ${esc(when(l.base))} → ${esc(when(l.scan))} scan: ${l.confirmed} of ${l.predicted} confirmed${esc(vs)}</span>`);
		}
		if (s.pending) parts.push(`<span style="color:var(--muted)">Checks ${s.pending} thing${s.pending === 1 ? '' : 's'} at its next scan</span>`);
		if (saveError) parts.push(`<span class="warn">${esc(saveError)}</span>`);
		return [['Accuracy', parts.join('<br>')]];
	}

	const api = { init, update, cardRows, record, check, summary, _t: { listedKeys, canonical, MAX_CHECKS } };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.AttAccuracy = api;
})(typeof window !== 'undefined' ? window : globalThis);
