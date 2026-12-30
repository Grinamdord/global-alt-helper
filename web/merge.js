// merge.js — joins the saved files of one game tab (one per WoW account) into one set of data for model.js.
//
// WHAT: mergeFiles([{ path, text, attText }]) parses each file and merges it section by section, field by field.
// WHY:  Every new saved section or field must be added here, or the served dashboard never sees it (incident-011,
//       incident-026). Kept apart from the page (app.js) so node tests cover it (tests/js/test-merge.js).

(function (root) {
	'use strict';

	// WHAT: The parser, item unpacking and version compare: required in node, the page's globals in the browser.
	const inNode = typeof module !== 'undefined' && module.exports;
	const LuaSV = inNode ? require('./lua-parse.js') : root.LuaSV;
	const ItemPack = inNode ? require('./item-pack.js') : root.ItemPack;
	const Model = inNode ? require('./model.js') : root.AttModel;

	// WHAT: The merged data of every file with Global Alt Helper data. If a character appears twice, the most recently
	//       scanned copy wins. A file that can't be read throws; the page then shows the error.
	function mergeFiles(files) {
		const merged = { characters: {}, meta: null, ignored: {}, attRanks: {}, history: {}, awLogs: {}, crafters: {}, inventory: {}, itemNames: {}, itemInfo: {}, upgrades: {} };
		for (const f of files) {
			// WHAT: Profession skill levels from ATT's own saved data, keyed by lower-case character name.
			// WHY:  ATT stores them for every character, so levels show without logging into each one.
			//       A parse failure here only loses the levels, never the dashboard.
			if (f.attText) {
				try {
					const att = LuaSV.parseSavedVariables(f.attText).ATTCharacterData || {};
					for (const c of Object.values(att)) {
						if (c && c.name && c.ProfessionRanks) merged.attRanks[String(c.name).toLowerCase()] = c.ProfessionRanks;
					}
				} catch (e) { /* keep going without ATT levels */ }
			}
			const sv = LuaSV.parseSavedVariables(f.text).GlobalAltHelper;
			if (!sv) continue;
			merged.meta = merged.meta || sv.meta;
			// WHAT: Addon versions for the update banner: the installed one (config.lastVersion, set at each login) and
			//       the newest other players' copies announced in game (config.newestSeen, VersionCheck.lua); newest wins.
			// WHY:  incident-011 / incident-026: a field not copied here never reaches the served dashboard.
			const cfg = sv.config || {};
			const newer = (a, b) => (!a ? b : !b ? a : Model.compareVersions(a, b) >= 0 ? a : b);
			merged.addonVersion = newer(merged.addonVersion, cfg.lastVersion);
			merged.newestSeen = newer(merged.newestSeen, cfg.newestSeen);
			// WHAT: Union of every account's ignore list.
			Object.assign(merged.ignored, sv.ignored || {});
			// WHAT: Each account's log of account-wide collections, keyed like ch._src.
			// WHY:  Account-wide collections only affect characters of the same WoW account (model.js markStale).
			if (sv.awLog) merged.awLogs[f.path] = sv.awLog;
			for (const [key, ch] of Object.entries(sv.characters || {})) {
				// WHAT: Remember which file (= WoW account) the entry came from.
				// WHY:  Account-wide collection counts are per account; staleness only compares within one account.
				ch._src = f.path;
				// WHAT: The headings of this file's missing lists (MissingList.lua), kept with the character.
				// WHY:  A list's heading numbers index its own file's attHeads; with several account files the lists
				//       can't share one pooled heading list (missing-view.js reads raw._heads first).
				if (sv.attHeads) ch._heads = sv.attHeads;
				const prev = merged.characters[key];
				if (!prev || (ch.lastUpdated || 0) > (prev.lastUpdated || 0)) merged.characters[key] = ch;
			}
			// WHAT: The account's record and History from ATT's Account Mode (GlobalAltHelper.lua WriteAccount): the newest
			//       record wins and brings its own History; where it came from and its headings as for a character.
			// WHY:  Issue #19 / incident-011: a section not copied here never reaches the dashboard. Two WoW accounts are
			//       two different collections, so their Histories are never mixed.
			const acc = sv.account;
			if (acc && acc.record && (!merged.account || (acc.record.lastUpdated || 0) > (merged.account.record.lastUpdated || 0))) {
				acc.record._src = f.path;
				if (sv.attHeads) acc.record._heads = sv.attHeads;
				merged.account = acc;
			}
			// WHAT: Crafting data (Crafting.lua / Inventory.lua): per character, the newest copy of each profession, of the
			//       bags and of the bank wins; material names are pooled.
			// WHY:  A character copied between accounts would otherwise keep whichever file happened to load last.
			for (const [key, cr] of Object.entries(sv.crafters || {})) {
				const into = merged.crafters[key] = merged.crafters[key] || { name: cr.name, classColor: cr.classColor, professions: {} };
				for (const [prof, p] of Object.entries(cr.professions || {})) {
					const prev = into.professions[prof];
					if (!prev || (p.scanned || 0) > (prev.scanned || 0)) into.professions[prof] = p;
				}
			}
			for (const [key, inv] of Object.entries(sv.inventory || {})) {
				const into = merged.inventory[key] = merged.inventory[key] || { name: inv.name, classColor: inv.classColor };
				// WHAT: Faction (Inventory.lua), from the newest record that has one. WHY: Hidden bank alts have no
				//       dashboard record, and the mail plans keep factions apart (incident-026: copy new fields here).
				if (inv.faction && (inv.bagsAt || 0) >= (into.factionAt || 0)) { into.faction = inv.faction; into.factionAt = inv.bagsAt || 0; }
				if ((inv.bagsAt || 0) >= (into.bagsAt || 0) && inv.bags) { into.bags = inv.bags; into.bagsAt = inv.bagsAt; }
				if ((inv.bankAt || 0) >= (into.bankAt || 0) && inv.bank) { into.bank = inv.bank; into.bankAt = inv.bankAt; }
				// WHAT: Mailbox: the newest read wins; sent-mail records from every file are kept (each file's
				//       sender wrote its own), once each. WHY: crafting-view.js drops those older than the read.
				if ((inv.mailAt || 0) >= (into.mailAt || 0) && inv.mail) { into.mail = inv.mail; into.mailAt = inv.mailAt; }
				// WHAT: Gold, saved with each bag read (Inventory.lua): goes with the newest bag read.
				// WHY:  The gold total's hidden characters (model.js hiddenGold). incident-026: a field left out here never
				//       reaches the served dashboard, even though the file has it.
				if (typeof inv.money === 'number' && (inv.bagsAt || 0) >= (into.moneyAt || 0)) { into.money = inv.money; into.moneyAt = inv.bagsAt || 0; }
				const inc = Array.isArray(inv.incoming) ? inv.incoming : Object.values(inv.incoming || {});
				if (inc.length) {
					// WHAT: Skip only records an earlier file already gave. WHY: Two mails within one second in the
					//       same file are both real.
					const seen = new Set((into.incoming || []).map(x => x.from + '|' + x.at));
					into.incoming = (into.incoming || []).concat(inc.filter(m => m && !seen.has(m.from + '|' + m.at)));
				}
			}
			Object.assign(merged.itemNames, sv.itemNames || {});
			// WHAT: Names of the things in the missing lists (MissingList.lua), pooled: a key names the same thing in
			//       every file. WHY: incident-011 / incident-026: a section not copied here never reaches the dashboard.
			merged.attThings = Object.assign(merged.attThings || {}, sv.attThings || {});
			// WHAT: Item types (Inventory.lua, for the Storage view's rules). WHY: A new top-level section must be copied
			//       here or the served dashboard never sees it (incident-011).
			Object.assign(merged.itemInfo, sv.itemInfo || {});
			// WHAT: Item database (ItemScan.lua, Sets view): the one scanned or refreshed most recently wins.
			// WHY:  It describes the whole account, not a character; a newer copy already holds everything older ones
			//       have. Missing from this merge, the served dashboard said "do a scan" though the file had one.
			//       Unpacked first: a big (Retail) database is saved as packed strings (item-pack.js, issue #22).
			const idb = ItemPack.unpackItemDB(sv.itemDB);
			const stamp = d => Math.max((d && d.collectedAt) || 0, (d && d.scannedAt) || 0);
			if (idb && idb.items && (!merged.itemDB || stamp(idb) > stamp(merged.itemDB))) merged.itemDB = idb;
			// WHAT: Kill counts and drops (Kills.lua): account-wide like the item database; with several files the one
			//       counting the most kills wins. WHY: A new section must be copied here or the served dashboard never
			//       sees it (incident-011). Kills aren't added across files: the same kills could be in two copies.
			const killTotal = k => Object.values((k && k.npc) || {}).reduce((n, e) => n + ((e && e.k) || 0), 0);
			if (sv.kills && sv.kills.npc && killTotal(sv.kills) >= killTotal(merged.kills)) merged.kills = sv.kills;
			// WHAT: GearQuest upgrade lists (Upgrades.lua): the newest check of each character wins.
			for (const [key, up] of Object.entries(sv.upgrades || {})) {
				if (!merged.upgrades[key] || (up.scanned || 0) > (merged.upgrades[key].scanned || 0)) merged.upgrades[key] = up;
			}
			// WHAT: Merge progress history per character, de-duplicated by save time (ts).
			// WHY:  A character copied between accounts would otherwise show every point twice.
			for (const [key, list] of Object.entries(sv.history || {})) {
				const byTs = merged.history[key] || {};
				for (const s of (Array.isArray(list) ? list : Object.values(list || {}))) {
					if (s && (s.ts || s.d)) byTs[s.ts || s.d] = s;
				}
				merged.history[key] = byTs;
			}
		}
		return merged;
	}

	// WHAT: Export for the browser (window.AttMerge) and for Node (tests).
	const api = { mergeFiles };
	if (inNode) module.exports = api;
	else root.AttMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);
