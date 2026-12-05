// reported.js — keeps track of which "not in ATT's sources" items the user has already reported to ATT.
//
// WHAT: Items in the item database with no ATT source path are listed in a dialog (Sets page: "22 not reported"). The
//       user reports them to ATT themselves (Discord / GitHub), ticks them off here ("Mark reported", one or all), and
//       from then on only new ones count: "1 not reported". "Copy list" puts the not-reported ones on the clipboard as
//       plain text to paste into a report. Nothing is ever sent anywhere by the dashboard.
// WHY:  User request: no report button ("I do not want to spam them with reports"), but "it would be nice if '22 not
//       reported items' and if another one appears '1 not reported'". Kept in data/reported-items.json via serve.py
//       (/api/reported), the browser's storage as fallback, like forget.js.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const LS_KEY = 'attsum.reported';
	const QCOLORS = ['#9d9d9d', '#ffffff', '#1eff00', '#4a9eff', '#b35cff', '#ff8000'];

	let list = {};            // itemID -> time marked reported (seconds)
	let useServer = false, rerender = () => {}, saveError = null, open = false, copied = '';

	async function init(renderFn, server) {
		rerender = renderFn || rerender;
		useServer = !!server;
		let data = null;
		try {
			if (!useServer) throw new Error('no server');
			const res = await fetch('/api/reported', { cache: 'no-store' });
			data = await res.json();
			if (data && data.error) throw new Error(data.error);
		} catch (e) {
			try { data = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e2) { data = null; }
		}
		list = (data && data.items && typeof data.items === 'object') ? data.items : {};
	}

	async function save() {
		const body = { items: list };
		localStorage.setItem(LS_KEY, JSON.stringify(body));
		if (!useServer) return;
		try {
			const res = await fetch('/api/reported', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: JSON.stringify(body) });
			saveError = res.ok ? null : res.status === 404
				? 'The dashboard server is older than this page: press Stop on the toolbar and start Start Dashboard.cmd again. Kept in this browser meanwhile.'
				: `Saving to the project folder failed (${res.status}); kept in this browser.`;
		} catch (e) {
			saveError = 'Saving to the project folder failed; kept in this browser.';
		}
		rerender();
	}

	// WHAT: Items with no ATT source path, by name: [{ id, n, q, reported }]. Pure (`marks` defaults to the saved list).
	function unsourced(items, marks) {
		marks = marks || list;
		return Object.entries(items || {})
			.filter(([, it]) => it && it.n && !(it.from && [].concat(it.from).length))
			.map(([id, it]) => ({ id: Number(id), n: it.n, q: it.q, reported: !!marks[id] }))
			.sort((a, b) => (a.reported - b.reported) || a.n.localeCompare(b.n));
	}
	const notReported = items => unsourced(items).filter(x => !x.reported).length;

	// WHAT: The Sets page's line: "22 items not in ATT's sources, 22 not reported · Review…"; '' when there are none.
	function summaryHtml(items) {
		const all = unsourced(items);
		if (!all.length) return '';
		const left = all.filter(x => !x.reported).length;
		return `<span class="rp-line">${all.length} item${all.length === 1 ? '' : 's'} not in ATT's sources` +
			(left ? `, <b class="rp-left">${left} not reported</b>` : ', all reported') +
			` <button id="rp-open" title="List them, copy them for a report to ATT, and tick off what you've reported">Review…</button></span>`;
	}

	// WHAT: Plain-text list of the not-reported items for a report: "Name (item 1234) https://www.wowhead.com/forever/item=1234".
	function reportText(items) {
		return unsourced(items).filter(x => !x.reported)
			.map(x => `${x.n} (item ${x.id}) https://www.wowhead.com/forever/item=${x.id}`).join('\n');
	}

	function dialogHtml(items) {
		if (!open) return '';
		const all = unsourced(items);
		const left = all.filter(x => !x.reported).length;
		const rows = all.map(x => `<li class="${x.reported ? 'gone' : ''}"><span class="fg-name" style="color:${QCOLORS[x.q] || QCOLORS[1]}">${esc(x.n)}</span>` +
			`<span class="fg-desc">item ${x.id}</span><span class="fg-act">` +
			(x.reported ? `<span class="fg-gone">reported</span><button data-rp-undo="${x.id}">Undo</button>`
				: `<button data-rp-mark="${x.id}">Mark reported</button>`) + `</span></li>`).join('');
		return `<div class="fg-overlay" data-rp-close-bg><div class="fg-box" role="dialog" aria-label="Items not in ATT's sources">` +
			`<div class="v3-head"><span class="v3-title">Not in ATT's sources</span><button class="v3-close" data-rp-close title="Close">×</button></div>` +
			`<p class="fg-help">ATT knows these items but doesn't say where they come from. If you know, you can tell ATT's ` +
			`team (their Discord or GitHub); nothing is sent from here. Tick off what you've reported, and only new ones count ` +
			`as "not reported" from then on.</p>` +
			`<p class="rp-actions"><button id="rp-copy"${left ? '' : ' disabled'}>📋 Copy the ${left} not reported</button>` +
			`<button id="rp-all"${left ? '' : ' disabled'}>Mark all reported</button>${copied ? ` <span class="rp-copied">${esc(copied)}</span>` : ''}</p>` +
			(saveError ? `<p class="error">${esc(saveError)}</p>` : '') + `<ul class="fg-list">${rows}</ul></div></div>`;
	}

	// WHAT: Clicks; returns true when the page must re-render. `items` = the item database's items.
	function handleClick(target, items) {
		const t = target.closest ? target : null;
		if (!t) return false;
		if (t.closest('#rp-open')) { open = true; copied = ''; return true; }
		if (!open) return false;
		if (t.closest('[data-rp-close]') || (t.hasAttribute && t.hasAttribute('data-rp-close-bg'))) { open = false; return true; }
		const now = Math.floor(Date.now() / 1000);
		const mark = t.closest('[data-rp-mark]');
		if (mark) { list[mark.dataset.rpMark] = now; save(); return true; }
		const undo = t.closest('[data-rp-undo]');
		if (undo) { delete list[undo.dataset.rpUndo]; save(); return true; }
		if (t.closest('#rp-all')) { for (const x of unsourced(items)) if (!x.reported) list[x.id] = now; save(); return true; }
		if (t.closest('#rp-copy')) {
			const text = reportText(items);
			const done = ok => { copied = ok ? 'Copied. Paste it into your report.' : 'Copy failed: the browser blocked the clipboard.'; rerender(); };
			if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); else done(false);
			return false;
		}
		return false;
	}
	function handleKey(ev) {
		if (open && ev.key === 'Escape') { open = false; return true; }
		return false;
	}

	const api = { init, unsourced, notReported, summaryHtml, reportText, dialogHtml, handleClick, handleKey, _set: l => { list = l || {}; } };
	root.AttReported = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
