// craft-looks.js — data for the Crafting page's "Missing looks you can make" section.
//
// WHAT: Pure data shaping (no DOM), shared by crafting-view.js and the tests. craftList() returns every missing look
//       one of the user's crafters can make from a recipe it already knows, with the recipe's materials and how many
//       of each the user's characters hold (bags + bank) and where.
// WHY:  User request: a list of missing looks "for what we have patterns for", shown on the Crafting page (where the
//       mail list for a craft is made). A vendor list by town was tried and dropped: the Table view and ATT's own
//       window already show where missing looks are sold.

(function (root) {
	'use strict';

	// WHAT: Whether an item's look still counts as missing, like the hunting lists: the item's own look not collected,
	//       and, counting per look, no other item gave the look. Returns { missing, known }.
	// WHY:  Same rule as the Sets page (sets.js mode), so the counts agree with ATT's setting.
	function lookState(it, haveLooks, perItem) {
		if (!it || it.ap == null || it.k === 2) return { missing: false, known: false };
		const known = it.k === 1 || haveLooks.has(it.ap);
		return { missing: !known || perItem, known };
	}
	// WHAT: The set of looks already collected through some item. WHY: An item's look may come from a different item.
	const looksHad = items => {
		const s = new Set();
		for (const it of Object.values(items || {})) if (it && it.ap != null && it.k === 2) s.add(it.ap);
		return s;
	};
	// WHAT: True when the dashboard counts per item (ATT Completionist). WHY: Then a look known via another item is still missing.
	const perItemMode = () => !!(root.AttSets && root.AttSets.getMode() === 'items');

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
	//       canMail(a, b) (optional): whether two characters can mail each other; only stock that can reach the first
	//       maker counts. WHY: Mail never crosses factions, so the other side's materials don't help.
	function craftList(items, crafting, canMail) {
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
					// WHAT: One entry per item; several crafters who can make it are listed together.
					if (!byItem.has(id)) {
						const mats = (r.mats || []).map(([mid, need]) => {
							const h = holders(c.inventory, mid).filter(x => !canMail || canMail(x.key, key));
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

	const api = { craftList, holders, lookState };
	root.AttCraftLooks = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
