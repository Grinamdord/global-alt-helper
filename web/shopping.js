// shopping.js — the Shopping page's data: missing looks you can buy from a vendor, and missing looks an alt can craft.
//
// WHAT: Pure data shaping (no DOM), shared by shopping-view.js and the tests:
//         - buyList(): every item whose look is still missing and that ATT lists under a vendor ("Stormwind City >
//           Vendors > Bernard Gump"), the generic armour/weapon merchants ("Common Vendor Items") or a battleground's
//           vendors, grouped by zone and vendor. The other faction's capital-city vendors are left out.
//         - craftList(): every missing look one of the user's crafters can make from a recipe it already knows, with
//           the recipe's materials and how many of each the user's characters hold (bags + bank) and where.
// WHY:  User request: a shopping list for missing looks, "and for what we have patterns for". ATT's source paths and
//       the crafters' saved recipes (Crafting.lua) already hold everything needed; prices come from Wowhead's item data
//       through serve.py (/api/item-source, "price" in copper).

(function (root) {
	'use strict';

	// WHAT: Capital cities and starting areas whose vendors serve one faction only.
	const FACTION_ZONE = {
		'Stormwind City': 'Alliance', 'Ironforge': 'Alliance', 'Darnassus': 'Alliance', 'The Exodar': 'Alliance',
		'Orgrimmar': 'Horde', 'Thunder Bluff': 'Horde', 'Undercity': 'Horde', 'Silvermoon City': 'Horde',
	};
	// WHAT: Battlegrounds: their vendors sell for honor / marks, listed in their own group.
	const PVP_ZONES = new Set(['Arathi Basin', 'Warsong Gulch', 'Alterac Valley']);
	const COMMON = 'Armour and weapon merchants (any town)';

	// WHAT: Whether an item's look still counts as missing, like the hunting lists: the item's own look not collected,
	//       and, counting per look, no other item gave the look. Returns { missing, known }.
	function lookState(it, haveLooks, perItem) {
		if (!it || it.ap == null || it.k === 2) return { missing: false, known: false };
		const known = it.k === 1 || haveLooks.has(it.ap);
		return { missing: !known || perItem, known };
	}
	const looksHad = items => {
		const s = new Set();
		for (const it of Object.values(items || {})) if (it && it.ap != null && it.k === 2) s.add(it.ap);
		return s;
	};
	const perItemMode = () => !!(root.AttSets && root.AttSets.getMode() === 'items');

	// WHAT: Where an item is sold, from one ATT source path: { zone, vendor, kind: 'vendor' | 'common' | 'pvp' } or null.
	function vendorOf(path) {
		const parts = String(path).split(' > ').map(s => s.trim());
		if (parts.includes('Common Vendor Items')) return { zone: null, vendor: COMMON, kind: 'common' };
		const vi = parts.indexOf('Vendors');
		if (vi > 0 && parts[vi + 1]) {
			const zone = parts[vi - 1];
			return { zone, vendor: parts[vi + 1], kind: PVP_ZONES.has(zone) ? 'pvp' : 'vendor' };
		}
		if (PVP_ZONES.has(parts[0]) && parts.length >= 2) return { zone: parts[0], vendor: parts[parts.length - 1], kind: 'pvp' };
		return null;
	}

	// WHAT: Missing looks sold by vendors: [{ key, zone, kind, vendors: [{ vendor, items: [{id, n, q, e, known}] }] }],
	//       towns A-Z, then the generic merchants, then battlegrounds. `factions` = the factions to keep (e.g.
	//       ['Alliance']); other-faction capitals are left out (empty / null keeps all).
	function buyList(items, factions) {
		const keep = f => !f || !factions || !factions.length || factions.includes(f);
		const have = looksHad(items), perItem = perItemMode();
		const zones = new Map();
		for (const [rawId, it] of Object.entries(items || {})) {
			const st = lookState(it, have, perItem);
			if (!st.missing) continue;
			const seen = new Set();
			for (const p of [].concat(it.from || [])) {
				const v = vendorOf(p);
				if (!v || !keep(FACTION_ZONE[v.zone])) continue;
				const zkey = v.kind + '|' + (v.zone || '');
				if (seen.has(zkey + '|' + v.vendor)) continue;
				seen.add(zkey + '|' + v.vendor);
				if (!zones.has(zkey)) zones.set(zkey, { key: zkey, zone: v.zone, kind: v.kind, byVendor: new Map() });
				const z = zones.get(zkey);
				if (!z.byVendor.has(v.vendor)) z.byVendor.set(v.vendor, []);
				z.byVendor.get(v.vendor).push({ id: Number(rawId), n: it.n, q: it.q, e: it.e, known: st.known });
			}
		}
		const rank = { vendor: 0, common: 1, pvp: 2 };
		return [...zones.values()].map(z => ({
			key: z.key, zone: z.zone, kind: z.kind,
			vendors: [...z.byVendor.entries()].map(([vendor, list]) => ({ vendor, items: list.sort((a, b) => a.n.localeCompare(b.n)) }))
				.sort((a, b) => a.vendor.localeCompare(b.vendor)),
		})).sort((a, b) => (rank[a.kind] - rank[b.kind]) || String(a.zone || '').localeCompare(String(b.zone || '')));
	}

	// WHAT: How many of an item each character holds (bags + bank): [{ key, n }], most first.
	function holders(inventory, id) {
		const out = [];
		for (const [key, inv] of Object.entries(inventory || {})) {
			const n = ((inv.bags || {})[id] || 0) + ((inv.bank || {})[id] || 0);
			if (n > 0) out.push({ key, n });
		}
		return out.sort((a, b) => b.n - a.n);
	}

	// WHAT: Missing looks a crafter can make: [{ id, n, q, e, known, makers: [{ key, prof, recipe }],
	//       mats: [{ id, need, have, holders }] }], by name. `crafting` = model.crafting (crafters, inventory).
	function craftList(items, crafting) {
		const have = looksHad(items), perItem = perItemMode();
		const c = crafting || {};
		const byItem = new Map();
		for (const [key, cr] of Object.entries(c.crafters || {})) {
			for (const [prof, p] of Object.entries((cr && cr.professions) || {})) {
				for (const [rid, r] of Object.entries((p && p.recipes) || {})) {
					const it = r && r.item != null ? (items || {})[r.item] : null;
					const st = lookState(it, have, perItem);
					if (!st.missing) continue;
					const id = Number(r.item);
					if (!byItem.has(id)) {
						const mats = (r.mats || []).map(([mid, need]) => {
							const h = holders(c.inventory, mid);
							return { id: Number(mid), need, have: h.reduce((s, x) => s + x.n, 0), holders: h };
						});
						byItem.set(id, { id, n: it.n, q: it.q, e: it.e, known: st.known, makers: [], mats });
					}
					byItem.get(id).makers.push({ key, prof, recipe: Number(rid) });
				}
			}
		}
		return [...byItem.values()].sort((a, b) => a.n.localeCompare(b.n));
	}

	// WHAT: "1g 2s 30c" from copper ('' for none).
	function money(copper) {
		copper = Math.round(Number(copper) || 0);
		if (copper <= 0) return '';
		const g = Math.floor(copper / 10000), s = Math.floor((copper % 10000) / 100), c = copper % 100;
		return [g ? g + 'g' : '', s ? s + 's' : '', c ? c + 'c' : ''].filter(Boolean).join(' ');
	}

	const api = { buyList, craftList, vendorOf, holders, money, FACTION_ZONE, COMMON };
	root.AttShopping = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
