// item-pack.js — reads the packed form of the addon's item database.
//
// WHAT: Turns itemDB.packed (long strings of 200 items each, written by the addon's SaveGuard.lua) back into
//       itemDB.items, the form every page uses. A database in the plain form is returned unchanged.
// WHY:  Issue #22: a full Retail item scan has too many different values for the game to load, so the addon packs a big
//       database at logout. The format is described at the top of SaveGuard.lua; keep the two in step.

(function (root) {
	'use strict';

	// WHAT: The item's fields after its number, in the order SaveGuard.lua writes them, with their kind.
	const FIELDS = [['n', 'text'], ['q', 'number'], ['e', 'text'], ['c', 'number'], ['sc', 'number'], ['il', 'number'],
		['rl', 'number'], ['set', 'number'], ['ic', 'number'], ['ap', 'number'], ['src', 'number'], ['k', 'number'],
		['from', 'from'], ['hunt', 'hunt']];

	// WHAT: Escaped text back to plain; "%-" is an empty text. WHY: Separators inside a name are written as %XX.
	const text = s => s === '%-' ? '' : s.includes('%') ? s.replace(/%([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : s;

	const DECODE = {
		text,
		number: Number,
		from: s => s.split('~').map(text),
		hunt: s => s.split('~').map(place => {
			const [m, t, r, rn] = place.split(',');
			const out = { m: Number(m), t: text(t) };
			// WHAT: A zone drop has no mob: left out, as the parser does for a missing field.
			if (r) out.r = Number(r);
			if (rn) out.rn = text(rn);
			return out;
		}),
	};

	// WHAT: Unpacks `idb` in place and returns it (undefined stays undefined).
	function unpackItemDB(idb) {
		if (!idb || !idb.packed) return idb;
		const items = {};
		for (const chunk of Object.values(idb.packed)) {
			for (const entry of chunk.split(';')) {
				if (!entry) continue;
				const parts = entry.split('^');
				const it = {};
				FIELDS.forEach(([name, kind], i) => { if (parts[i + 1]) it[name] = DECODE[kind](parts[i + 1]); });
				items[parts[0]] = it;
			}
		}
		// WHAT: Items the addon couldn't pack are still plain; they win over a packed copy, as in the addon.
		idb.items = Object.assign(items, idb.items);
		delete idb.packed;
		delete idb.packedCount;
		return idb;
	}

	// WHAT: Export for the browser (window.ItemPack) and for Node (tests, tools).
	const api = { unpackItemDB };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.ItemPack = api;
})(typeof window !== 'undefined' ? window : globalThis);
