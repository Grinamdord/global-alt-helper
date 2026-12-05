// shopping-view.js — the Shopping page: missing looks an alt can craft from a known pattern, and looks to buy.
//
// WHAT: Two lists from shopping.js:
//         - Craft: each missing look a crafter already has the pattern for, who makes it, and its materials with how
//           many the characters hold and where (red when short).
//         - Buy: missing looks sold by vendors, one foldable group per town (then the generic armour/weapon
//           merchants, then battlegrounds), each vendor with its items. Opening a group looks up its prices on
//           Wowhead through serve.py (/api/item-source, cached on disk), so only the towns you look at are fetched.
//       A menu keeps the other faction's capital-city vendors out (default: the factions your characters belong to).
// WHY:  User request: a shopping list for missing looks, and the same for what the alts have patterns for.

(function (root) {
	'use strict';

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const QCOLORS = ['#9d9d9d', '#ffffff', '#1eff00', '#4a9eff', '#b35cff', '#ff8000'];
	const qColor = q => QCOLORS[q] || QCOLORS[1];
	const Sh = () => root.AttShopping;
	const slotOf = e => (root.AttSets && root.AttSets.SLOT_LABEL[e]) || e || '';

	let rerender = () => {};
	const openZones = new Set();
	const prices = {};          // itemID -> copper (0 = none listed), from /api/item-source
	let priceError = null, loading = false;

	function init(renderFn) { rerender = renderFn || rerender; }

	// WHAT: Faction choice: 'mine' (the characters' factions, the default) or 'all'. Saved per browser.
	const getFaction = () => localStorage.getItem('attsum.shop.faction') === 'all' ? 'all' : 'mine';

	// WHAT: Character display name and colour from any saved section (like the Storage page).
	function who(c, k) {
		const ch = (c.characters || {})[k], inv = (c.inventory || {})[k], cr = (c.crafters || {})[k];
		const name = (ch && ch.name) || (inv && inv.name) || (cr && cr.name) || k;
		const hex = (ch && ch.classColor) || (inv && inv.classColor) || (cr && cr.classColor);
		return `<span class="cr-who"${hex ? ` style="color:#${esc(hex)}"` : ''}>${esc(name)}</span>`;
	}
	const itemName = (c, id) => (root.AttCraftView ? root.AttCraftView.itemName(c, id) : 'item ' + id);

	// WHAT: Looks up prices for item numbers not known yet, 40 per request, then redraws.
	async function loadPrices(ids) {
		const todo = [...new Set(ids)].filter(id => !(id in prices));
		if (!todo.length || loading) return;
		loading = true;
		try {
			for (let i = 0; i < todo.length; i += 40) {
				const r = await fetch('/api/item-source?ids=' + todo.slice(i, i + 40).join(','));
				if (!r.ok) throw new Error('lookup failed (' + r.status + ')');
				const got = await r.json();
				for (const id of todo.slice(i, i + 40)) prices[id] = got[id] ? (got[id].price || 0) : 0;
				rerender();
			}
			priceError = null;
		} catch (e) { priceError = e.message; }
		loading = false;
		rerender();
	}

	function craftHtml(model) {
		const c = model.crafting || {};
		const list = Sh().craftList(model.itemDB.items, c);
		if (!list.length) return `<p class="cr-sub">None: your crafters' known patterns make no look you're missing. Patterns are ` +
			`saved when a crafter opens its profession window.</p>`;
		return `<ul class="shop-craft">` + list.map(x => {
			const makers = x.makers.map(m => `${who(c, m.key)} (${esc(m.prof)})`).join(', ');
			const mats = x.mats.map(m => {
				const short = m.have < m.need;
				const where = m.holders.slice(0, 3).map(h => `${who(c, h.key)} ${h.n}`).join(', ');
				return `<li class="${short ? 'short' : ''}">${m.need} × ${esc(itemName(c, m.id))} <span class="cr-note">` +
					`have ${m.have}${where ? ': ' + where : ''}</span></li>`;
			}).join('');
			return `<li><span style="color:${qColor(x.q)}">${esc(x.n)}</span> <span class="hp-slot">${esc(slotOf(x.e))}</span>` +
				(x.known ? ' <span class="hp-known">look known</span>' : '') +
				`<div class="cr-sub">Made by ${makers}. Tick it on the Crafting page to get the mail list.</div><ul class="shop-mats">${mats}</ul></li>`;
		}).join('') + `</ul>`;
	}

	function buyHtml(model) {
		const chars = Object.values((model.crafting && model.crafting.characters) || {});
		const mine = [...new Set(chars.map(ch => ch && ch.faction).filter(Boolean))];
		const faction = getFaction();
		const zones = Sh().buyList(model.itemDB.items, faction === 'all' ? null : mine);
		const total = zones.reduce((s, z) => s + z.vendors.reduce((t, v) => t + v.items.length, 0), 0);
		const menu = `<select id="shop-faction"><option value="mine"${faction === 'mine' ? ' selected' : ''}>Vendors for ${esc(mine.join(' and ') || 'my factions')}</option>` +
			`<option value="all"${faction === 'all' ? ' selected' : ''}>All vendors</option></select>`;
		const groups = zones.map(z => {
			const n = z.vendors.reduce((t, v) => t + v.items.length, 0);
			const title = z.kind === 'common' ? Sh().COMMON : z.kind === 'pvp' ? `${z.zone} (battleground: honor / marks)` : z.zone;
			const open = openZones.has(z.key);
			let body = '';
			if (open) {
				body = z.vendors.map(v => {
					const sum = v.items.reduce((s, x) => s + (prices[x.id] || 0), 0);
					return `<div class="shop-vendor"><h4>${esc(v.vendor)}${sum ? ` <span class="cr-note">all: ${esc(Sh().money(sum))}</span>` : ''}</h4><ul>` +
						v.items.map(x => `<li><span style="color:${qColor(x.q)}">${esc(x.n)}</span> <span class="hp-slot">${esc(slotOf(x.e))}</span>` +
							(x.known ? ' <span class="hp-known">look known</span>' : '') +
							`<span class="shop-price">${x.id in prices ? esc(Sh().money(prices[x.id]) || (z.kind === 'pvp' ? 'honor / marks' : '')) : '…'}</span></li>`).join('') +
						`</ul></div>`;
				}).join('');
			}
			return `<div class="shop-zone${open ? ' open' : ''}"><div class="shop-head" data-shop-zone="${esc(z.key)}">` +
				`<span class="caret">${open ? '▾' : '▸'}</span> ${esc(title)} <span class="cr-note">${n} look${n === 1 ? '' : 's'}, ` +
				`${z.vendors.length} vendor${z.vendors.length === 1 ? '' : 's'}</span></div>${body}</div>`;
		}).join('');
		return `<div class="shop-controls">${menu}<span class="cr-sub">${total} missing look${total === 1 ? '' : 's'} sold by vendors. ` +
			`Open a town for prices (from Wowhead).</span></div>` +
			(priceError ? `<p class="error">Couldn't look up prices (${esc(priceError)}); is the dashboard server running?</p>` : '') + groups;
	}

	function html(model) {
		if (!model.itemDB || !model.itemDB.items) {
			return `<div class="empty"><h2>Shopping</h2><p>No item database yet. In game, press <b>Scan items</b> in the Global Alt ` +
				`Helper window (or <code>/gah scanitems</code>), then <code>/reload</code>.</p></div>`;
		}
		return `<div class="cr-wrap shop"><h3>Craft from patterns you know</h3>${craftHtml(model)}` +
			`<h3>Buy from vendors</h3>${buyHtml(model)}</div>`;
	}

	// WHAT: A town's header folds / unfolds it; unfolding looks up its prices.
	function handleClick(target, model) {
		const h = target.closest && target.closest('[data-shop-zone]');
		if (!h) return false;
		const key = h.dataset.shopZone;
		if (openZones.has(key)) openZones.delete(key);
		else {
			openZones.add(key);
			const chars = Object.values((model && model.crafting && model.crafting.characters) || {});
			const mine = [...new Set(chars.map(ch => ch && ch.faction).filter(Boolean))];
			const z = Sh().buyList(model.itemDB.items, getFaction() === 'all' ? null : mine).find(x => x.key === key);
			if (z) loadPrices(z.vendors.flatMap(v => v.items.map(x => x.id)));
		}
		return true;
	}
	function handleChange(target) {
		if (target.id !== 'shop-faction') return false;
		localStorage.setItem('attsum.shop.faction', target.value);
		return true;
	}

	root.AttShoppingView = { init, html, handleClick, handleChange };
})(typeof window !== 'undefined' ? window : globalThis);
