// storage-view.js — the Storage view: storage roles, rules, item exceptions, the organizing mail, "Copy for game".
//
// WHAT: Set which character fills each storage role per faction, which role each item type goes to, and exceptions
//       for single items. Below: the organizing mail (who mails what to which storage alt), and a button that copies
//       the rules plus the Crafting page's mail list as text to paste into the game (the in-game mail checklist).
// WHY:  User request: storage alts per material type replace the bank alt; "rules that tell me what to move where"
//       for crafting and for putting things where they belong, and a list in game to tick off while mailing.
// Data: storage.js (rules, plan, export text); crafting-view.js craftMailLines() (the crafting part); settings saved
//       by serve.py in data/storage-rules.json, with the browser's storage as fallback.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const S = () => root.AttStorage;
	const LS_KEY = 'attsum.storage';
	const FACTIONS = ['Alliance', 'Horde'];

	let settings = null, useServer = false, rerender = () => {}, saveTimer = null, saveError = null, copied = '';

	// WHAT: Loads saved settings (project file when served, else the browser's copy).
	async function init(renderFn, server) {
		rerender = renderFn || rerender;
		useServer = !!server;
		let data = null;
		try {
			if (!useServer) throw new Error('no server');
			const res = await fetch('/api/storage', { cache: 'no-store' });
			data = await res.json();
			if (data && data.error) throw new Error(data.error);
		} catch (e) {
			try { data = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e2) { data = null; }
		}
		settings = S().normalise(data && Object.keys(data).length ? data : null);
	}
	const get = () => settings || (settings = S().normalise(null));

	// WHAT: Saves shortly after the last change (browser copy always, project file when served).
	function save() {
		localStorage.setItem(LS_KEY, JSON.stringify(settings));
		if (!useServer) return;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(async () => {
			try {
				const res = await fetch('/api/storage', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: JSON.stringify(settings) });
				// WHAT: 404 = the running server predates this page: say to restart it (see forget.js).
				saveError = res.ok ? null : res.status === 404
					? 'The dashboard server is older than this page: press Stop on the toolbar and start Start Dashboard.cmd again. Kept in this browser meanwhile.'
					: `Saving to the project folder failed (${res.status}); kept in this browser.`;
			} catch (e) {
				saveError = 'Saving to the project folder failed; kept in this browser.';
			}
			if (saveError) rerender();
		}, 400);
	}

	const CV = () => root.AttCraftView;
	const who = (c, k) => {
		const ch = (c.characters || {})[k], inv = (c.inventory || {})[k], cr = (c.crafters || {})[k], ign = (c.ignored || {})[k];
		const name = (ch && ch.name) || (inv && inv.name) || (cr && cr.name) || (typeof ign === 'string' ? ign : null) || k;
		const hex = (ch && ch.classColor) || (inv && inv.classColor) || (cr && cr.classColor);
		return { key: k, name, color: hex ? '#' + hex : null };
	};
	const nameHtml = w => `<span class="cr-who"${w.color ? ` style="color:${esc(w.color)}"` : ''}>${esc(w.name)}</span>`;
	const itemName = (c, id) => (CV() ? CV().itemName(c, id) : 'item ' + id);

	// WHAT: Characters to offer for a faction's roles: that faction's, plus any with no known faction (storage alts are
	//       usually ignored, so they have bags counted but no dashboard record).
	//       One already filling a role counts as that faction's, so it isn't offered to the other side.
	function candidates(c, faction) {
		const keys = new Set([...Object.keys(c.inventory || {}), ...Object.keys(c.characters || {})]);
		return [...keys].filter(k => { const f = S().factionOf(c, get(), k); return !f || f === faction; })
			.map(k => who(c, k)).sort((a, b) => a.name.localeCompare(b.name));
	}

	function html(model) {
		const c = model.crafting || {};
		const s = get();
		const craft = CV() ? CV().craftMailLines(c) : { lines: [], needs: {} };
		const mails = S().organize(c, s, craft);
		const roleOpts = (cur, extra) => (extra || '') + S().ROLES.map(([r, l]) => `<option value="${r}"${r === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');

		// WHAT: Roles per faction (a faction section appears once it has characters or a filled role).
		let rolesHtml = '';
		for (const f of FACTIONS) {
			const cands = candidates(c, f);
			if (!cands.length && !s.roles[f]) continue;
			const r = s.roles[f] || {};
			// WHAT: A side with characters but no storage alts yet says how to add them.
			// WHY:  Its materials aren't organized until then, and "Everything is where it belongs" would hide that.
			const empty = !Object.values(r).some(Boolean);
			rolesHtml += `<div class="sg-fac"><h4>${esc(f)}</h4>` + (empty ? `<p class="cr-sub">No ${esc(f)} storage characters yet, so ${esc(f)} ` +
				`materials aren't organized. Log in once on each new bank character, then choose it here.</p>` : '') + S().ROLES.map(([role, label]) =>
				`<div class="sg-row"><span>${esc(label)}</span><select data-sg-role="${esc(f)}|${role}"><option value="">${role === 'general' ? '(nobody)' : '(use General)'}</option>` +
				cands.map(w => `<option value="${esc(w.key)}"${w.key === r[role] ? ' selected' : ''}>${esc(w.name)}</option>`).join('') + `</select></div>`).join('') + `</div>`;
		}

		// WHAT: Per type: a role, "leave where it is" (an explicit 'keep'), or, for the specific types, no rule of its own
		//       ("same as Other trade goods"). WHY: An empty value would fall through to the catch-all, so "leave it"
		//       must be stored as 'keep' to actually leave it.
		const rulesHtml = S().CATEGORIES.map(([cat, label]) => {
			const cur = s.rules[cat];
			const follow = cat === '7/*' ? '' : `<option value=""${!cur ? ' selected' : ''}>(same as Other trade goods)</option>`;
			return `<div class="sg-row"><span>${esc(label)}</span><select data-sg-rule="${cat}">` +
				roleOpts(cur, follow + `<option value="keep"${cur === 'keep' || (cat === '7/*' && !cur) ? ' selected' : ''}>Leave where it is</option>`) + `</select></div>`;
		}).join('');

		const exHtml = Object.entries(s.items).map(([id, role]) => `<div class="sg-row"><span>${esc(itemName(c, id))}</span>` +
			`<select data-sg-item="${esc(id)}">${roleOpts(role, `<option value="keep"${role === 'keep' ? ' selected' : ''}>Leave where it is</option>`)}` +
			`<option value="">(remove exception)</option></select></div>`).join('') || '<p class="cr-sub">None yet.</p>';
		// WHAT: Items that can get an exception: everything counted somewhere with a known name.
		const known = new Set();
		for (const inv of Object.values(c.inventory || {})) for (const o of [inv.bags, inv.bank]) for (const id of Object.keys(o || {})) if ((c.itemNames || {})[id]) known.add(id);
		const addEx = `<select data-sg-additem><option value="">Add an exception for…</option>` + [...known].filter(id => !s.items[id])
			.map(id => [id, itemName(c, id)]).sort((a, b) => a[1].localeCompare(b[1]))
			.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('') + `</select>`;

		// WHAT: The organizing mail, grouped by sender (log in once per sender, send everything).
		const bySender = new Map();
		for (const m of mails) { if (!bySender.has(m.from)) bySender.set(m.from, []); bySender.get(m.from).push(m); }
		let planHtml = '';
		for (const [from, list] of [...bySender.entries()].sort((a, b) => who(c, a[0]).name.localeCompare(who(c, b[0]).name))) {
			planHtml += `<div class="cr-block"><h4>On ${nameHtml(who(c, from))}, mail</h4>` + list.map(m => `<div class="sg-to">to ${nameHtml(who(c, m.to))}<ul>` +
				m.items.map(x => `<li><b>${esc(x.n)}</b> × ${esc(itemName(c, x.id))}${x.bank ? ' <span class="cr-note">(take from the bank first)</span>' : ''}</li>`).join('') +
				`</ul></div>`).join('') + `</div>`;
		}
		const untyped = S().untyped(c);
		const craftCount = new Set(craft.lines.map(l => l.from + '|' + l.to)).size;
		const filled = Object.values(s.roles).some(r => Object.values(r).some(Boolean));

		// WHAT: "Copy for game" as the first, accent-coloured thing in the right column, with the in-game steps under it.
		// WHY:  User request: it was a small button top-left that had to be searched for; it's the page's main action and
		//       belongs with the mail list it exports.
		const copyBox = `<div class="sg-copybox"><button id="sg-copy" class="sg-copy"${filled ? '' : ' disabled'}>📋 Copy for game</button>` +
			`<p class="sg-copyhelp">${copied ? `<b>${esc(copied)}</b>` : 'Copies these mails and the Crafting page\'s mail list.'}<br>` +
			`In game: minimap button → <b>Mail tasks → Import…</b>, paste with <b>Ctrl+V</b>, Import. The checklist opens at any mailbox.</p></div>`;
		return `<div class="cr-wrap sg">` +
			(saveError ? `<div class="cr-top"><span class="error">${esc(saveError)}</span></div>` : '') +
			`<div class="cr-cols"><div class="cr-list">` +
			`<h3>Storage characters</h3><p class="cr-sub">Mail never crosses factions, so each faction fills the roles with its own characters. An empty role uses General.</p>${rolesHtml}` +
			`<h3>Rules</h3><p class="cr-sub">Where each kind of material goes. Soulbound items and gear are never moved.</p>${rulesHtml}` +
			`<h3>Exceptions</h3>${exHtml}<div class="sg-add">${addEx}</div>` +
			`</div><div class="cr-mail">${copyBox}<h3>Organizing mail</h3>` +
			(untyped ? `<p class="cr-warn">${untyped} item${untyped === 1 ? '' : 's'} have no known type yet: log in once on each character (and open the bank on the storage alts) so the addon can record them.</p>` : '') +
			(!filled ? '<p class="cr-sub">Choose your storage characters on the left to build the list.</p>'
				: mails.length ? planHtml : '<p class="cr-sub">Everything is where it belongs.</p>') +
			`<p class="cr-sub">Crafting mail (from the Crafting page): ${craftCount} mail${craftCount === 1 ? '' : 's'}, sent first; included in "Copy for game".</p>` +
			`</div></div></div>`;
	}

	// WHAT: Copies the export text; the button's line says whether it worked.
	async function copyForGame(model) {
		const c = model.crafting || {};
		const craft = CV() ? CV().craftMailLines(c) : { lines: [], needs: {} };
		// WHAT: Forgotten characters (forget.js) ride along, so the game deletes their saved data on import.
		const text = S().exportText(c, get(), craft, k => who(c, k).name, null, root.AttForget ? root.AttForget.keys() : []);
		try { await navigator.clipboard.writeText(text); copied = `Copied (${text.split('\n').length} lines). Now paste it in game.`; }
		catch (e) { copied = 'Copy failed: your browser blocked the clipboard.'; }
		rerender();
	}

	function handleChange(target) {
		const s = get();
		if (target.dataset.sgRole) {
			const [f, role] = target.dataset.sgRole.split('|');
			s.roles[f] = s.roles[f] || {};
			if (target.value) s.roles[f][role] = target.value; else delete s.roles[f][role];
		} else if (target.dataset.sgRule) {
			// WHAT: No rule of its own = delete it; except gems and vendor materials, kept as '' so their defaults
			//       (Mining, leave where it is) aren't added back on load.
			if (target.value) s.rules[target.dataset.sgRule] = target.value;
			else if (target.dataset.sgRule === 'gems' || target.dataset.sgRule === 'vendor') s.rules[target.dataset.sgRule] = '';
			else delete s.rules[target.dataset.sgRule];
		} else if (target.dataset.sgItem) {
			if (target.value) s.items[target.dataset.sgItem] = target.value; else delete s.items[target.dataset.sgItem];
		} else if (target.hasAttribute('data-sg-additem')) {
			if (target.value) s.items[target.value] = 'general';
		} else return false;
		copied = '';
		save();
		return true;
	}
	function handleClick(target, model) {
		if (target.id === 'sg-copy') { copyForGame(model); return true; }
		return false;
	}

	// WHAT: roles(): the storage roles per faction. WHY: crafting-view.js reads a hidden bank alt's faction from them.
	root.AttStorageView = { init, html, handleChange, handleClick, roles: () => get().roles };
})(typeof window !== 'undefined' ? window : globalThis);
