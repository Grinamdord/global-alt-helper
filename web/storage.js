// storage.js — storage rules (which storage alt keeps which kind of material) and the mail that puts things there.
//
// WHAT: Roles (Mining, Herbalism, Skinning, Cloth, General) are filled per faction by a character each. Rules send an
//       item type (the game's item class / subclass, e.g. 7/7 "Metal & Stone") to a role; single items can be sent
//       elsewhere or kept where they are. organize() then lists, per holder, what to mail to which storage alt: every
//       rule-covered, mailable item not already where it belongs, minus what crafting still needs on that character.
//       exportText() packs the roles, rules, names and the crafting mail into the text the game imports.
// WHY:  User request: four (now five) Alliance storage alts replace the single bank alt (ore and bars on the mining alt,
//       herbs on the herbalist, leather on the skinner, cloth on the cloth alt, other trade goods on the general one),
//       nothing kept on crafters beyond what ticked crafts use, Horde storage alts to follow. Roles instead of names
//       because mail never crosses factions: each faction fills the same roles with its own characters.

(function (root) {
	'use strict';

	const ROLES = [['mining', 'Mining'], ['herbalism', 'Herbalism'], ['skinning', 'Skinning'], ['cloth', 'Cloth'], ['general', 'General']];
	const ROLE_LABEL = Object.fromEntries(ROLES);

	// WHAT: Item types the rules can name: [category, label]. "7/*" = any other trade good.
	// WHY:  Standard trade-goods subclasses, checked on Wowhead's Forever data (Copper Ore and Copper Bar 7/7, Peacebloom
	//       7/9, Light Leather 7/6, Linen Cloth 7/5, Strange Dust 7/12, Elemental Earth 7/10, Copper Bolts 7/1, meat 7/8).
	// WHAT: Gems that mining yields, by item number (this game version has no "gem" item type: they're "other trade
	//       goods", 7/11). WHY: User question: Pyrite (Metal & Stone) went to the mining alt but Malachite, Tigerseye
	//       and Shadowgem to General; gems from mining belong with the miner. Forever-only gems can be added as
	//       exceptions. Classic-era list: Malachite, Tigerseye, Shadowgem, Moss Agate, Lesser Moonstone, Jade, Citrine,
	//       Aquamarine, Star Ruby, Blue Sapphire, Arcane Crystal, Huge Emerald, Large Opal, Azerothian Diamond, Black Diamond.
	const GEM_IDS = new Set([774, 818, 1210, 1206, 1705, 1529, 3864, 7909, 7910, 12361, 12363, 12364, 12799, 12800, 11754]);
	// WHAT: Crafting materials sold by trade-supplies / profession vendors in every town, by item number: fluxes,
	//       threads, vials, salt, spices, dyes and bleach, rods and wood, stocks, ink and parchment, poison reagents.
	// WHY:  User: "flux is a purchased item, do we even want to store it on the bank?? transferring it would cost more
	//       than just buying it again". These are never mailed for crafting (the crafter buys what it lacks, see
	//       crafting-view.js) and by default are left where they are by the storage rules (rule 'vendor').
	const VENDOR_MAT_IDS = new Set([
		2880, 3466,                                   // Weak Flux, Strong Flux
		2320, 2321, 4291, 8343, 14341,                // Coarse, Fine, Silken, Heavy Silken, Rune Thread
		3371, 3372, 8925, 18256,                      // Empty, Leaded, Crystal, Imbued Vial
		4289, 2678, 2692, 3713, 159, 1179,            // Salt, Mild / Hot / Soothing Spices, Spring Water, Ice Cold Milk
		2324, 2325, 2604, 2605, 4340, 4341, 4342, 6260, 6261, 10290,   // Bleach and dyes
		6217, 4470, 11291,                            // Copper Rod, Simple Wood, Star Wood
		4399, 4400, 3857, 10647, 10648,               // Wooden / Heavy Stock, Coal, Engineer's Ink, Blank Parchment
		2928, 8924, 5173, 2930, 8923,                 // Poison reagents: Dust of Decay / Deterioration, Deathweed, Essences
	]);
	const CATEGORIES = [
		['gems', 'Gems (from mining)'],
		['vendor', 'Bought from vendors (flux, thread, vials, dyes…)'],
		['7/7', 'Ore, bars & stone'], ['7/9', 'Herbs'], ['7/6', 'Leather & hides'], ['7/5', 'Cloth'],
		['7/12', 'Enchanting materials'], ['7/10', 'Elemental'], ['7/8', 'Meat & fish'], ['7/1', 'Parts'],
		['7/*', 'Other trade goods'],
	];
	const CATEGORY_LABEL = Object.fromEntries(CATEGORIES);

	// WHAT: Starting rules (user's split): ore/bars/stone -> Mining, herbs -> Herbalism, leather -> Skinning,
	//       cloth -> Cloth, every other trade good -> General.
	//       Vendor-bought materials stay where they are.
	const DEFAULT_RULES = { gems: 'mining', vendor: 'keep', '7/7': 'mining', '7/9': 'herbalism', '7/6': 'skinning', '7/5': 'cloth', '7/*': 'general' };

	// WHAT: A complete settings object from whatever was saved (missing parts filled with defaults).
	// WHY:  Settings saved before the gems / vendor rules existed get them too (Mining / leave where it is), unless
	//       the user set them.
	function normalise(s) {
		s = s && typeof s === 'object' ? s : {};
		const rules = s.rules && typeof s.rules === 'object' ? s.rules : Object.assign({}, DEFAULT_RULES);
		if (!('gems' in rules)) rules.gems = DEFAULT_RULES.gems;
		if (!('vendor' in rules)) rules.vendor = DEFAULT_RULES.vendor;
		return {
			roles: s.roles && typeof s.roles === 'object' ? s.roles : {},          // { faction: { role: charKey } }
			rules,
			items: s.items && typeof s.items === 'object' ? s.items : {},          // { itemID: role | 'keep' }
		};
	}

	// WHAT: Where an item goes: its own exception, else the gems rule for a mined gem, else the rule for its exact
	//       type, else its class's catch-all. Returns a role, 'keep' (leave it where it is), or null (not organized).
	function roleFor(s, id, info) {
		const own = s.items[id];
		if (own) return own;
		if (GEM_IDS.has(Number(id)) && s.rules.gems) return s.rules.gems;
		if (VENDOR_MAT_IDS.has(Number(id)) && s.rules.vendor) return s.rules.vendor;
		if (!info || info.c == null) return null;
		return s.rules[info.c + '/' + info.sc] || s.rules[info.c + '/*'] || null;
	}

	// WHAT: The character filling a role for a faction; an unfilled role falls back to General.
	// WHY:  E.g. no cloth alt yet: cloth waits on the general alt instead of staying everywhere.
	function holderFor(s, faction, role) {
		const r = (s.roles || {})[faction] || {};
		return r[role] || r.general || null;
	}

	// WHAT: A character's faction: from its saved record, else its bag record, else from the roles it fills. WHY: Storage alts are ignored
	//       (no dashboard record) but the user assigns them to a faction's roles.
	function factionOf(c, s, key) {
		const ch = (c.characters || {})[key];
		if (ch && ch.faction) return ch.faction;
		const inv = (c.inventory || {})[key];
		if (inv && inv.faction) return inv.faction;
		for (const [f, roles] of Object.entries(s.roles || {})) if (Object.values(roles).includes(key)) return f;
		return null;
	}

	// WHAT: The organizing mail: [{ from, to, items: [{ id, n, bank }] }], senders and recipients by name.
	//   c       crafting data (inventory with bags / bank / bagsBound / bankBound, itemInfo, characters)
	//   craft   { lines, needs } from the crafting page: what each character must keep for crafting (as a crafter) or
	//           is already sending for crafting.
	// Rules: only items with a role (not 'keep'); not soulbound; never from a character to itself; bank stock counts
	//        (marked bank: the list says "take from the bank first"); a character's crafting needs and crafting sends
	//        are taken off what it holds first. Mailbox contents aren't moved (collect them first).
	function organize(c, s, craft) {
		s = normalise(s);
		const keep = {};   // key -> { id: n } reserved for crafting
		const addTo = (o, k, id, n) => { const x = o[k] = o[k] || {}; x[id] = (x[id] || 0) + n; };
		for (const [k, items] of Object.entries((craft && craft.needs) || {})) for (const [id, n] of Object.entries(items)) addTo(keep, k, id, Number(n) || 0);
		for (const l of (craft && craft.lines) || []) addTo(keep, l.from, l.id, Number(l.n) || 0);
		const out = new Map();   // "from|to" -> { from, to, items }
		for (const [key, inv] of Object.entries(c.inventory || {})) {
			const faction = factionOf(c, s, key);
			if (!faction) continue;
			const place = (src, bound, bank) => {
				for (const [id, raw] of Object.entries(src || {})) {
					let n = Number(raw) || 0;
					if (n <= 0 || (bound || {})[id]) continue;
					const role = roleFor(s, id, (c.itemInfo || {})[id]);
					if (!role || role === 'keep') continue;
					const to = holderFor(s, faction, role);
					if (!to || to === key) continue;
					// WHAT: Crafting reservations come out of the bags first, then the bank.
					const res = (keep[key] || {})[id] || 0;
					const used = Math.min(res, n);
					if (used) { keep[key][id] = res - used; n -= used; }
					if (n <= 0) continue;
					const mk = key + '|' + to;
					if (!out.has(mk)) out.set(mk, { from: key, to, items: [] });
					out.get(mk).items.push({ id: Number(id), n, bank: !!bank });
				}
			};
			place(inv.bags, inv.bagsBound, false);
			place(inv.bank, inv.bankBound, true);
		}
		return [...out.values()];
	}

	// WHAT: Items with saved counts but no known type yet (the addon records types as it counts bags and banks).
	// WHY:  Such items can't be matched to a rule; the page says how many, so "nothing to move" isn't misread.
	function untyped(c) {
		const ids = new Set();
		for (const inv of Object.values(c.inventory || {})) for (const o of [inv.bags, inv.bank]) for (const id of Object.keys(o || {})) if (!(c.itemInfo || {})[id]) ids.add(id);
		return ids.size;
	}

	// WHAT: The text the game imports: one record per line, fields split by "|" (names can't contain "|"; WoW uses it
	//       for colour codes, never in character names). Order doesn't matter except the header first.
	//   GAH-MAIL|1|<time>                 header: format version, when it was made (the game uses it to reset ticks)
	//   name|<key>|<name>                 a character's mail name
	//   role|<faction>|<role>|<key>       storage roles
	//   rule|<class>|<subclass or *>|<role>
	//   item|<itemID>|<role or keep>
	//   keep|<key>|<itemID>|<n>           crafting: what a crafter uses
	//   craft|<from>|<to>|<itemID>|<n>|<step>   crafting mail
	//   buy|<key>|<itemID>|<n>            a vendor material a crafter buys itself (older addons ignore the line)
	//   forget|<key>                      a forgotten character, when CharacterList.lua can't reach the game: it deletes its data
	// WHY:  The game can't read the dashboard's files, but text can be pasted into it. The game works out the
	//       organizing mail itself from its live bags with these rules; the crafting mail comes as made here.
	function exportText(c, s, craft, nameOf, now, forgotten) {
		s = normalise(s);
		const clean = v => String(v == null ? '' : v).replace(/[|\r\n]/g, ' ');
		const lines = ['GAH-MAIL|1|' + Math.floor(now || Date.now() / 1000)];
		const keys = new Set();
		for (const roles of Object.values(s.roles)) for (const k of Object.values(roles)) if (k) keys.add(k);
		for (const l of (craft && craft.lines) || []) { keys.add(l.from); keys.add(l.to); }
		for (const k of keys) lines.push(`name|${clean(k)}|${clean(nameOf(k))}`);
		for (const [f, roles] of Object.entries(s.roles)) for (const [r, k] of Object.entries(roles)) if (k) lines.push(`role|${clean(f)}|${r}|${clean(k)}`);
		for (const [cat, role] of Object.entries(s.rules)) {
			if (cat === 'gems' || cat === 'vendor') continue;
			const [cl, sc] = cat.split('/');
			if (role) lines.push(`rule|${cl}|${sc}|${role}`);
		}
		// WHAT: The gems rule travels as one item line per gem (the game has no gem type to match on); a user's own
		//       exception for a gem wins. WHY: Keeps the game's reading of the plan simple and unchanged.
		const items = Object.assign({}, s.items);
		if (s.rules.gems) for (const id of GEM_IDS) if (!items[id]) items[id] = s.rules.gems;
		// WHAT: Same for vendor-bought materials (usually 'keep': the game then leaves them where they are).
		if (s.rules.vendor) for (const id of VENDOR_MAT_IDS) if (!items[id]) items[id] = s.rules.vendor;
		for (const [id, role] of Object.entries(items)) if (role) lines.push(`item|${id}|${role}`);
		// WHAT: Vendor materials each crafter buys itself (shown in the game's checklist; never mailed).
		for (const b of (craft && craft.buys) || []) lines.push(`buy|${clean(b.key)}|${b.id}|${Number(b.n)}`);
		for (const [k, items] of Object.entries((craft && craft.needs) || {})) for (const [id, n] of Object.entries(items)) if (Number(n) > 0) lines.push(`keep|${clean(k)}|${id}|${Number(n)}`);
		for (const l of (craft && craft.lines) || []) lines.push(`craft|${clean(l.from)}|${clean(l.to)}|${l.id}|${Number(l.n)}|${l.step || 2}`);
		for (const k of forgotten || []) lines.push(`forget|${clean(k)}`);
		return lines.join('\n');
	}

	const api = { ROLES, ROLE_LABEL, CATEGORIES, CATEGORY_LABEL, DEFAULT_RULES, GEM_IDS, VENDOR_MAT_IDS, normalise, roleFor, holderFor, factionOf, organize, untyped, exportText };
	root.AttStorage = api;
	if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
