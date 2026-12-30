// app.js — Global Alt Helper dashboard (rendering + file handling).
//
// WHAT: Loads GlobalAltHelper.lua for each game flavor (one tab each) via the File System Access API, builds the
//       view model (model.js) and renders the Characters x Zones/Instances/Professions matrix.
// WHY:  Zero-build vanilla JS so it can be opened straight from disk; the file handle is remembered so a later
//       visit (or simply switching back to the tab after a /reload in game) re-reads fresh data without re-picking.

(function () {
	'use strict';

	// ------------------------------------------------------------------------------------------------
	// Configuration
	// ------------------------------------------------------------------------------------------------

	// WHAT: One tab per WoW flavor, with the folder hint shown in the empty state.
	// WHY:  Retail and _forever_ have different zones/IDs, so they're separate grids (user decision).
	const TABS = [
		{ id: 'forever', label: 'Forever', folder: 'C:\\Program Files (x86)\\World of Warcraft\\_forever_\\WTF\\Account\\<ACCOUNT>\\SavedVariables\\' },
		{ id: 'retail', label: 'Retail', folder: 'C:\\Program Files (x86)\\World of Warcraft\\_retail_\\WTF\\Account\\<ACCOUNT>\\SavedVariables\\' },
	];
	const FILE_NAME = 'GlobalAltHelper.lua';

	// WHAT: Per-tab runtime state. `server` = true when served by serve.py (automatic loading, no file picking).
	// WHAT: link = connection to serve.py: 'live' (answering), 'down' (stopped answering), 'file' (page opened without
	//       it), 'preview' (test pages with preloaded data: no light, no banner). checkedAt = last successful poll (ms).
	const state = {
		server: false,
		link: 'file',
		checkedAt: 0,
		serverSeen: {},
		active: localStorage.getItem('attsum.tab') || TABS[0].id,
		tabs: Object.fromEntries(TABS.map(t => [t.id, { handle: null, data: null, error: null, fileName: null, lastModified: null, needsPermission: false }])),
	};

	// ------------------------------------------------------------------------------------------------
	// Small helpers
	// ------------------------------------------------------------------------------------------------

	// WHAT: HTML-escapes a value.
	// WHY:  Names, zones and guilds come from a file; never inject them as raw HTML.
	const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

	// WHAT: Removes WoW colour codes (|cffRRGGBB ... |r) from text.
	// WHY:  ATT's mode string is pre-coloured for the game UI.
	const stripCodes = s => String(s || '').replace(/\|c[0-9a-fA-F]{8}/g, '').replace(/\|r/g, '');

	// WHAT: Red (0%) → yellow (50%) → green (just under 100%) background; complete (100%) is blue.
	// WHY:  Heat map requested by the user; HSL hue 0..120 gives the ramp directly. Blue makes "done" (100%, and
	//       0/0 "nothing to collect" cells, which use heat(100)) stand out from "almost done" green.
	const DONE_COLOR = 'hsl(212, 72%, 60%)';
	const heat = pct => pct >= 100 ? DONE_COLOR : `hsl(${Math.round(Math.max(0, pct) * 1.2)}, 68%, 52%)`;

	// WHAT: Profession skill line ID → in-game icon name, loaded from Wowhead's icon server.
	// WHY:  The public dashboard doesn't redistribute Blizzard's icon art (user decision, 2026-11-26). Unknown skills
	//       get an invisible placeholder so the cell's grid stays aligned.
	const PROF_ICONS = {
		129: 'spell_holy_sealofsacrifice', 164: 'trade_blacksmithing', 165: 'inv_misc_armorkit_17', 171: 'trade_alchemy',
		182: 'spell_nature_naturetouchgrow', 185: 'inv_misc_food_15', 186: 'trade_mining', 197: 'trade_tailoring',
		202: 'trade_engineering', 333: 'trade_engraving', 356: 'trade_fishing', 393: 'inv_misc_pelt_wolf_01',
		755: 'inv_misc_gem_01', 773: 'inv_inscription_tradeskill01', 794: 'trade_archaeology',
	};

	// WHAT: "83.11%" — numbers are already truncated to 2 decimals by the model.
	const fmtPct = pct => pct.toFixed(2) + '%';

	// WHAT: Copper → "12g 34s 56c", leaving out leading zero units ("38s 82c", "45c").
	// WHY:  Low-level characters rarely have gold; "0g 38s 82c" read as "no money".
	const fmtGold = copper => {
		if (copper == null) return null;
		const g = Math.floor(copper / 10000), s = Math.floor(copper / 100) % 100, c = copper % 100;
		if (g > 0) return `${g.toLocaleString()}g ${s}s ${c}c`;
		if (s > 0) return `${s}s ${c}c`;
		return `${c}c`;
	};
	const fmtDate = secs => secs ? new Date(secs * 1000).toLocaleString() : null;

	// ------------------------------------------------------------------------------------------------
	// Persistence: file handles (IndexedDB) and collapse state (localStorage)
	// ------------------------------------------------------------------------------------------------

	// WHAT: Minimal IndexedDB key/value store for FileSystemFileHandle objects.
	// WHY:  Handles can't go in localStorage; IndexedDB can store them so the user picks each file only once.
	function idb() {
		return new Promise((resolve, reject) => {
			const req = indexedDB.open('att-global-summary', 1);
			req.onupgradeneeded = () => req.result.createObjectStore('handles');
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	}
	async function idbGet(key) {
		const db = await idb();
		return new Promise((resolve, reject) => {
			const r = db.transaction('handles').objectStore('handles').get(key);
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
	}
	async function idbSet(key, value) {
		const db = await idb();
		return new Promise((resolve, reject) => {
			const tx = db.transaction('handles', 'readwrite');
			tx.objectStore('handles').put(value, key);
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
	}

	// WHAT: Collapsed section/group IDs per tab, remembered across visits.
	const collapsedKey = tab => 'attsum.collapsed.' + tab;
	const getCollapsed = tab => new Set(JSON.parse(localStorage.getItem(collapsedKey(tab)) || '[]'));
	const setCollapsed = (tab, set) => localStorage.setItem(collapsedKey(tab), JSON.stringify([...set]));
	const getGrouping = tab => localStorage.getItem('attsum.grouping.' + tab) || 'continent';
	// WHAT: Collapsed race column groups per tab (keys "Faction:RaceToken"), remembered across visits.
	const raceKey = g => g.faction + ':' + g.race;
	const getCollapsedRaces = tab => new Set(JSON.parse(localStorage.getItem('attsum.races.' + tab) || '[]'));
	const setCollapsedRaces = (tab, set) => localStorage.setItem('attsum.races.' + tab, JSON.stringify([...set]));
	// WHAT: Row sort order per tab ("name" | "level"), remembered across visits.
	const getSort = tab => localStorage.getItem('attsum.sort.' + tab) || 'name';
	// WHAT: The tab's Filter bar choices (filter.js), remembered across visits; a broken entry means "count everything".
	// WHY:  PRD-003 stories 2 / 3: Retail and Forever keep their own filter, and it survives a reload or a restart.
	const getFilter = tab => {
		try { return AttFilter.normalize(JSON.parse(localStorage.getItem('attsum.filter.' + tab) || '{}')); }
		catch (e) { return AttFilter.normalize({}); }
	};
	const setFilter = (tab, f) => localStorage.setItem('attsum.filter.' + tab, JSON.stringify(AttFilter.normalize(f)));
	// WHAT: The tab's Solo | Account choice: 'solo' (one column per character) or 'account' (the account's record).
	// WHY:  PRD-003 story 29. Kept apart from the filter, so Clear filters doesn't change whose numbers are shown.
	const getScope = tab => (localStorage.getItem('attsum.scope.' + tab) === 'account' ? 'account' : 'solo');
	const setScope = (tab, s) => localStorage.setItem('attsum.scope.' + tab, s);

	// ------------------------------------------------------------------------------------------------
	// Loading files
	// ------------------------------------------------------------------------------------------------

	// WHAT: Parses file text into the tab's state.
	// WHY:  Shared by the File System Access path and the plain <input type=file> fallback.
	function ingest(tabId, text, fileName, lastModified) {
		const t = state.tabs[tabId];
		try {
			const parsed = LuaSV.parseSavedVariables(text);
			if (!parsed.GlobalAltHelper) throw new Error('This file has no GlobalAltHelper data. Pick ' + FILE_NAME + '.');
			t.data = parsed.GlobalAltHelper;
			// WHAT: A big (Retail) item database is saved as packed strings (item-pack.js, issue #22).
			ItemPack.unpackItemDB(t.data.itemDB);
			t.error = null;
		} catch (e) {
			t.data = null;
			t.error = e.message;
		}
		t.fileName = fileName;
		t.lastModified = lastModified;
	}

	// ------------------------------------------------------------------------------------------------
	// Server mode (serve.py): automatic loading
	// ------------------------------------------------------------------------------------------------

	// WHAT: Downloads and merges every export for a tab from serve.py (one file per WoW account).
	// WHY:  Browsers block picking files under Program Files; serve.py reads them for us. Characters from several
	//       accounts are merged; if the same character appears twice, the most recently scanned copy wins.
	async function loadFromServer(tabId) {
		const t = state.tabs[tabId];
		try {
			const res = await fetch('/api/file/' + tabId, { cache: 'no-store' });
			const files = await res.json();
			if (!files.length) {
				t.data = null;
				t.error = null;
				t.fileName = null;
				t.lastModified = null;
				return;
			}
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
				const newer = (a, b) => (!a ? b : !b ? a : AttModel.compareVersions(a, b) >= 0 ? a : b);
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
			t.data = merged;
			t.error = null;
			t.fileName = files.length === 1 ? FILE_NAME : `${files.length} × ${FILE_NAME}`;
			t.lastModified = Math.max(...files.map(f => f.modified)) * 1000;
		} catch (e) {
			t.error = 'Could not load the export: ' + e.message;
		}
	}

	// WHAT: Checks serve.py's file list and reloads any tab whose export changed.
	// WHY:  WoW rewrites the file on every /reload or logout; polling every few seconds makes the dashboard update
	//       on its own ("percentages update automatically").
	async function pollServer() {
		try {
			const res = await fetch('/api/files', { cache: 'no-store' });
			const list = await res.json();
			let changed = false;
			for (const tab of TABS) {
				const sig = JSON.stringify((list[tab.id] || []).map(f => [f.path, f.modified, f.attModified]));
				if (state.serverSeen[tab.id] !== sig) {
					state.serverSeen[tab.id] = sig;
					await loadFromServer(tab.id);
					changed = true;
				}
			}
			state.checkedAt = Date.now();
			// WHAT: Back from 'down': clear the banner and redraw (the data reloaded above if anything changed meanwhile).
			const recovered = state.link !== 'live';
			state.link = 'live';
			// WHAT: Don't redraw while the user is typing a build name (it would drop the cursor); the next poll catches up.
			if ((changed || recovered) && !AttTalentView.isTyping()) render(); else updateLinkLight();
		} catch (e) {
			// WHAT: Server stopped (its window was closed): show the banner on every view instead of silently keeping
			//       stale data; polling carries on, so the page reconnects by itself when the server is back.
			if (state.link !== 'down') { state.link = 'down'; render(); }
		}
	}

	// WHAT: The toolbar's connection light and its hover text, without a full redraw.
	// WHY:  The hover text shows when the server last answered; updating it on every 5-second poll by re-rendering
	//       the whole page would be wasteful (and would reset scroll-sensitive views).
	function linkLightHtml() {
		if (state.link === 'preview') return '';
		const label = { live: 'Live', down: 'Server stopped', file: 'Not connected' }[state.link];
		// WHAT: "Stop" beside the light while live. WHY: The server now runs without a window (Start Dashboard.cmd uses
		//       pythonw), so this is how it's stopped.
		const stop = state.link === 'live' ? `<button id="srv-stop" class="srv-stop" title="Stop the dashboard server (start it again with Start Dashboard.cmd)">Stop</button>` : '';
		return `<span class="link-light ${state.link}" title="${esc(linkTitle())}"><span class="dot"></span>${label}</span>${stop}`;
	}
	function linkTitle() {
		const t = state.tabs[state.active];
		const time = ms => new Date(ms).toLocaleTimeString();
		if (state.link === 'live') return `The dashboard server is running (checked ${time(state.checkedAt)}).` +
			(t.lastModified ? ` The game last saved your data at ${new Date(t.lastModified).toLocaleString()}.` : '') +
			' This page updates by itself.';
		if (state.link === 'down') return 'The dashboard server stopped answering' + (state.checkedAt ? ` (last reply ${time(state.checkedAt)})` : '') +
			'. Double-click Start Dashboard.cmd; this page reconnects by itself.';
		return 'This page was opened without the dashboard server. Double-click Start Dashboard.cmd instead.';
	}
	function updateLinkLight() {
		const el = document.querySelector('.link-light');
		if (el) el.title = linkTitle();
	}
	// WHAT: The banner under the toolbar when the server is stopped or was never used; empty when live.
	function linkBannerHtml() {
		if (state.link === 'down') return `<div class="link-banner down"><b>⚠ The dashboard server stopped</b>, so this page isn't ` +
			`updating. Double-click <b>Start Dashboard.cmd</b> to start it again; this page reconnects by itself.</div>`;
		if (state.link === 'file') return `<div class="link-banner file">This page was opened directly, so it can't update by itself, ` +
			`save talent plans or crafting ticks, or show 3D previews. Double-click <b>Start Dashboard.cmd</b> instead.</div>`;
		return '';
	}

	// WHAT: The "new version" banner (model.js updateNotice), on every view; '' when current or dismissed for this version.
	// WHY:  User request: a notice when Global Alt Helper is out of date. The addon updates through CurseForge; the
	//       dashboard is a download from the GitHub release. Dismissing hides it until an even newer version comes out.
	const CURSEFORGE_URL = 'https://www.curseforge.com/wow/addons/global-alt-helper';
	function updateBannerHtml() {
		const datas = Object.values(state.tabs).map(t => t.data).filter(Boolean);
		const pick = f => datas.map(f).filter(Boolean).reduce((a, b) => (!a || AttModel.compareVersions(b, a) > 0 ? b : a), null);
		const n = AttModel.updateNotice(state.release, pick(d => d.addonVersion), pick(d => d.newestSeen));
		if (!n || localStorage.getItem('gah.updateDismissed') === n.latest) return '';
		const parts = [];
		if (n.addon) parts.push(`the addon (you have ${esc(n.addonVersion)}): update it in the CurseForge app or from ` +
			`<a href="${CURSEFORGE_URL}" target="_blank" rel="noopener">its CurseForge page</a>, then restart the game`);
		if (n.dashboard) parts.push(`this dashboard (you have ${esc(n.dashboardVersion)}): download it from ` +
			(n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener">the release page</a>` : 'the GitHub release page'));
		return `<div class="link-banner update"><b>⬆ Global Alt Helper ${esc(n.latest)} is out.</b> Update ${parts.join('; and ')}. ` +
			`<button class="update-dismiss" data-update-dismiss="${esc(n.latest)}">Hide</button></div>`;
	}

	// WHAT: Asks serve.py for the latest release (it asks GitHub at most every 6 hours), then redraws the banner.
	async function checkRelease() {
		try {
			state.release = await (await fetch('/api/latest-release', { cache: 'no-store' })).json();
			const linkbar = document.getElementById('linkbar');
			if (linkbar) linkbar.innerHTML = linkBannerHtml() + updateBannerHtml();
			// WHAT: Re-fit the table's scroll box. WHY: a banner arriving after the table was drawn moves the box down.
			fitMatrixWrap();
		} catch (e) { /* offline or old server: no banner */ }
	}

	// WHAT: Reads the tab's remembered file handle (asking for permission only if `interactive`).
	// WHY:  Browsers require a click before re-granting file access after a restart; on silent refreshes we just
	//       mark the tab as needing a "Reconnect" click instead.
	async function readHandle(tabId, interactive) {
		const t = state.tabs[tabId];
		if (!t.handle) return false;
		let perm = await t.handle.queryPermission({ mode: 'read' });
		if (perm !== 'granted' && interactive) perm = await t.handle.requestPermission({ mode: 'read' });
		t.needsPermission = perm !== 'granted';
		if (t.needsPermission) return false;
		const file = await t.handle.getFile();
		// WHAT: Skip re-parsing when the file hasn't changed.
		// WHY:  Refresh runs on every window focus; parsing a multi-MB file each time is wasteful.
		if (t.data && file.lastModified === t.lastModified) return false;
		ingest(tabId, await file.text(), file.name, file.lastModified);
		return true;
	}

	// WHAT: Lets the user pick the file for the active tab.
	// WHY:  Uses the File System Access API (remembers the file) when available, otherwise a one-off file input.
	async function pickFile(tabId) {
		if (window.showOpenFilePicker) {
			try {
				const [handle] = await window.showOpenFilePicker({
					id: 'attsum-' + tabId,
					types: [{ description: 'WoW SavedVariables (.lua)', accept: { 'text/plain': ['.lua'] } }],
				});
				state.tabs[tabId].handle = handle;
				state.tabs[tabId].lastModified = null;
				await idbSet(tabId, handle);
				await readHandle(tabId, true);
			} catch (e) {
				if (e.name !== 'AbortError') state.tabs[tabId].error = e.message;
			}
			render();
		} else {
			const input = document.getElementById('fallback-input');
			input.onchange = async () => {
				const file = input.files[0];
				if (file) ingest(tabId, await file.text(), file.name, file.lastModified);
				input.value = '';
				render();
			};
			input.click();
		}
	}

	// WHAT: Re-reads the active tab's file (button, or automatically when the window regains focus).
	// WHY:  After a /reload in game, coming back to the browser shows fresh numbers with no clicks.
	async function refresh(interactive) {
		// WHAT: In server mode, a refresh is just an immediate poll.
		if (state.server) return pollServer();
		try {
			if (await readHandle(state.active, interactive) || interactive) render();
		} catch (e) {
			state.tabs[state.active].error = e.message;
			render();
		}
	}

	// ------------------------------------------------------------------------------------------------
	// Rendering
	// ------------------------------------------------------------------------------------------------

	// WHAT: Hover text for an estimated cell (model.js `est`): "Estimated 12 / 40 — saved 10, +2 since (1 appearance,
	//       1 pet)"; '' for a scanned cell. Sums (collapsed races) carry no per-kind breakdown, so theirs omits it.
	// WHY:  PRD-001 story 3: the player hovers an estimated number to see the saved number, the gain and what it's made of.
	function estTip(c) {
		if (!c || !c.est) return '';
		const what = c.est.kinds ? AttEstimate.describeBreakdown(c.est.kinds) : '';
		return `Estimated ${c.progress} / ${c.total} — saved ${c.est.saved}, +${c.est.gain} since${what ? ` (${what})` : ''}` +
			`\ncollected on other characters since the last save; log in to get ATT's own number`;
	}
	// WHAT: The extra class for an estimated cell ('' for a scanned one). WHY: styles.css draws estimates in italics
	//       with a small "≈", so an estimate is never mistaken for ATT's own count (PRD-001 story 2).
	const estCls = c => (c && c.est ? ' est' : '');

	// WHAT: Why a character shows "—" while a type filter is on (issue #17's wording).
	const NO_TYPES = 'Log in once with GAH 0.6 to filter this character by type';
	// WHAT: The line a sum's hover text gets when some characters have no counts per type (model.js sumCells `skipped`).
	// WHY:  Otherwise "All characters" would look complete while it covers only those that have logged in since 0.6.
	const skippedTip = c => (c && c.skipped ? `\n${c.skipped} character${c.skipped === 1 ? '' : 's'} not counted: log in once with GAH 0.6 to filter by type` : '');

	// WHAT: Renders one percentage cell (heat-mapped), or "—" when nothing is collectible.
	// WHAT: `attrs` = extra attributes, e.g. missing-view.js's click target (data-miss...) on single-character boxes.
	function pctCell(c, extraClass, extraHtml, attrs) {
		const cls = (extraClass ? ' ' + extraClass : '') + (attrs ? ' miss-click' : '') + estCls(c);
		attrs = attrs || '';
		// WHAT: No counts per type in this character's save, under a type filter: a plain "—" with the reason, no heat colour.
		// WHY:  PRD-003 story 24: unknown must not look like the coloured "nothing to collect". Its missing list still opens.
		if (c && c.noTypes) return `<td class="pct na notypes${cls}" title="${esc(NO_TYPES)}${attrs ? ' — click for the list' : ''}"${attrs}>—${extraHtml || ''}</td>`;
		// WHAT: Nothing collectible for this character (0/0): green cell with "—" and a 0/0 tooltip.
		// WHY:  User preference: "nothing to collect" reads as done, not as missing data (e.g. Blackrock Mountain for a
		//       Mage/Warlock, Undercity for Alliance). Profession cells don't use this (empty there = no profession).
		if (!c || c.percent == null) return `<td class="pct none${(extraClass ? ' ' + extraClass : '')}" style="background:${heat(100)}" title="0 / 0 — nothing to collect">—</td>`;
		// WHAT: Estimated cells explain themselves in the hover text (estTip); scanned ones show "progress / total".
		const tip = (c.est ? estTip(c) : `${c.progress} / ${c.total}`) + skippedTip(c);
		return `<td class="pct${cls}" style="background:${heat(c.percent)}" title="${esc(tip)}${attrs ? ' — click for the list' : ''}"${attrs}>${fmtPct(c.percent)}${extraHtml || ''}</td>`;
	}

	// WHAT: Renders a profession cell: icon, name, rank, percentage.
	// WHY:  Primary rows differ per character, so each cell names its profession.
	function profCell(c, extraClass, attrs) {
		const cls = (extraClass ? ' ' + extraClass : '') + (c && attrs ? ' miss-click' : '') + estCls(c);
		attrs = attrs || '';
		// WHAT: Profession not known in this slot: green "—", like 0/0 zones.
		// WHY:  User wants it consistent: nothing to collect reads as done, whether it's a zone or a profession.
		if (!c) return `<td class="pct none${cls}" style="background:${heat(100)}" title="No profession here — nothing to collect">—</td>`;
		// WHAT: "current/max" as three fixed-width parts (level right-aligned, "/", cap left-aligned), so the slash lines up
		//       in a column across all profession cells. Unknown cap shows "?".
		// WHY:  User wants to see the current training cap, aligned. ATT's saved data has the level but not the cap; the
		//       addon fills the cap in after each character's next session.
		const rank = c.rank != null
			? `<span class="rank"><span class="cur">${esc(c.rank)}</span><span class="sep">/</span><span class="max">${esc(c.maxRank != null ? c.maxRank : '?')}</span></span>`
			: `<span class="rank"></span>`;
		const rankText = c.rank != null ? `${c.rank} / ${c.maxRank != null ? c.maxRank : '? (cap not recorded yet)'}` : null;
		// WHAT: Without counts per type under a type filter: "—" instead of the %; icon and skill level stay.
		const pct = c.noTypes ? '<span class="p">—</span>' : c.percent != null ? `<span class="p">${fmtPct(c.percent)}</span>` : '';
		const style = c.percent != null ? ` style="background:${heat(c.percent)};color:#101215"` : '';
		// WHAT: Hover text: skill level, then collected recipes/items out of total (what the colour and % show).
		// WHY:  User wants the recipe count on hover; the cell itself shows level + % to stay compact.
		const tip = `${c.name}` +
			(rankText ? `\nSkill: ${rankText}` : '') +
			(c.noTypes ? `\n${NO_TYPES}` : `\nCollected (recipes etc.): ${c.progress} / ${c.total}`) + (c.percent != null ? ` (${fmtPct(c.percent)})` : '') +
			// WHAT: The estimate's saved number and gain (estTip), when this cell is estimated.
			(c.est ? '\n' + estTip(c) : '') +
			(attrs ? '\nClick for the list' : '');
		// WHAT: Compact grid inside the cell: icon | level/cap | %. The profession name is in the hover text.
		// WHY:  Columns must stay narrow for many characters (user request); the icon identifies the profession, and
		//       fixed slots keep level/cap and % aligned across rows.
		return `<td class="prof${cls}"${style} title="${esc(tip)}"${attrs}><div class="prof-grid">` +
			(PROF_ICONS[c.skillID] ? `<img src="https://wow.zamimg.com/images/wow/icons/medium/${PROF_ICONS[c.skillID]}.jpg" alt="${esc(c.name)}" onerror="this.style.visibility='hidden'">` : '<img alt="" style="visibility:hidden">') +
			`${rank}${pct || '<span class="p"></span>'}</div></td>`;
	}

	// WHAT: Adds cells together for a collapsed race column: the model's own rule (model.js sumCells).
	// WHY:  Estimates and characters without counts per type must look the same in a race column as in "All characters".
	const sumCells = cells => AttModel.sumCells(cells);

	// WHAT: Small trend chart for the hover card: overall % over time (x = real save times), in the class colour,
	//       with axes: y labelled at its bottom and top (%), x labelled at its start and end (date, or time of day
	//       when the whole history is within one day). '' with fewer than 2 saves.
	// WHY:  User: the trend line belongs in the character's tooltip (and the History page), never drawn over the
	//       table's numbers, and it needs axis labels to be readable. The y-range is the character's own min..max
	//       (padded) so small gains are visible; the labels make that cropped range explicit.
	function sparkline(hist, color) {
		if (!hist || hist.length < 2) return '';
		const W = 280, H = 80, L = 48, R = 8, T = 6, B = 18;   // size and margins (left room for y labels, bottom for x)
		const pw = W - L - R, ph = H - T - B;
		const t0 = hist[0].t, t1 = hist[hist.length - 1].t, tspan = (t1 - t0) || 1;
		const ys = hist.map(s => s.percent);
		let lo = Math.min(...ys), hi = Math.max(...ys);
		// WHAT: Pad a flat or tiny range so the line isn't glued to an edge.
		if (hi - lo < 0.02) { lo = Math.max(0, lo - 0.01); hi = hi + 0.01; }
		const X = t => L + ((t - t0) / tspan) * pw;
		const Y = v => T + ph - ((v - lo) / (hi - lo)) * ph;
		const pts = hist.map(s => `${X(s.t).toFixed(1)},${Y(s.percent).toFixed(1)}`).join(' ');
		const last = hist[hist.length - 1];
		// WHAT: x labels: dates, or times of day when first and last save are on the same day.
		const sameDay = new Date(t0).toDateString() === new Date(t1).toDateString();
		const xl = t => sameDay
			? new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
			: new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t0).getFullYear() !== new Date(t1).getFullYear() ? '2-digit' : undefined });
		return `<div class="card-spark"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
			// Axes: gridline at top, baseline at bottom, y labels at both, x labels at both ends.
			`<line class="g" x1="${L}" x2="${W - R}" y1="${T}" y2="${T}"/>` +
			`<line class="ax" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/>` +
			`<text x="${L - 5}" y="${T + 4}" text-anchor="end">${esc(fmtPct(hi))}</text>` +
			`<text x="${L - 5}" y="${T + ph + 3}" text-anchor="end">${esc(fmtPct(lo))}</text>` +
			`<text x="${L}" y="${H - 4}" text-anchor="start">${esc(xl(t0))}</text>` +
			`<text x="${W - R}" y="${H - 4}" text-anchor="end">${esc(xl(t1))}</text>` +
			`<polyline points="${pts}" stroke="${esc(color)}"/>` +
			`<circle cx="${X(last.t).toFixed(1)}" cy="${Y(last.percent).toFixed(1)}" r="3" fill="${esc(color)}"/></svg></div>`;
	}

	// WHAT: Hover-card row ["Last 7 days", "+23 collected"].
	// WHY:  Gains are shown as item counts (see model.js trendOf for why not % points).
	function fmtGain(g, label) {
		return [label, `${g.gain > 0 ? '+' : ''}${g.gain.toLocaleString()} collected`];
	}

	// WHAT: The table's character-area columns: one per character, or one per collapsed race.
	// WHY:  Race groups can be collapsed into a single combined column (user request) to save space.
	function displayColumns(model, tabId) {
		const collapsedRaces = getCollapsedRaces(tabId);
		const cols = [];
		let idx = 0;
		for (const g of model.raceGroups) {
			const idxs = g.chars.map((_, k) => idx + k);
			if (collapsedRaces.has(raceKey(g))) cols.push({ kind: 'race', group: g, idxs, raceStart: true });
			else idxs.forEach((i, k) => cols.push({ kind: 'char', idx: i, raceStart: k === 0 }));
			idx += g.chars.length;
		}
		return cols;
	}

	// WHAT: Renders a full data row (label + one cell per display column + all-characters total).
	function dataRow(row, model, opts) {
		const cells = model.columns.map(col => {
			const cls = col.raceStart ? 'race-start' : '';
			if (col.kind === 'race') {
				// WHAT: Collapsed race: combined % of its characters (profession rows too, without icons).
				return pctCell(sumCells(col.idxs.map(i => row.cells[i])), cls);
			}
			const c = row.cells[col.idx];
			// WHAT: Click target for the missing-things panel (missing-view.js): single boxes only (zone, sub-zone,
			//       dungeon / raid, profession), not group headers (continent / expansion sums) or collapsed races. A
			//       header with no rows under it ('group leaf', see tableHtml) is a single box, so it is clickable.
			const miss = (kind, id, label) => (window.AttMissView && c ? AttMissView.cellAttrs(col.idx, kind, id, label) : '');
			if (row.profession) return profCell(c, cls, c && c.skillID != null ? miss('p', c.skillID, c.name) : '');
			// WHAT: Pin marker on the zone the character was in at the last scan.
			const here = row.mapID != null && model.chars[col.idx].currentZone === row.mapID ? '<span class="here" title="Here at last scan">◉</span>' : '';
			const single = opts.cls !== 'group';
			const attrs = !single ? '' : row.mapID != null ? miss('z', row.mapID, row.label) : row.instanceID != null ? miss('i', row.instanceID, row.label) : '';
			return pctCell(c, cls, here, attrs);
		}).join('');
		const tag = row.tag ? `<span class="tag">${esc(row.tag)}</span>` : '';
		// WHAT: Recommended level badge ("10–20", or "60" when min = max).
		// WHY:  User wants recommended level next to zones/dungeons/raids (and to sort by it).
		const lv = row.levelMin != null
			? `<span class="lvl" title="Recommended level">${esc(row.levelMin)}${row.levelMax != null && row.levelMax !== row.levelMin ? '–' + esc(row.levelMax) : ''}</span>`
			: '';
		const caret = opts.caret != null ? `<span class="caret">${opts.caret}</span>` : '';
		// WHAT: "🎯 N" when the zone still has looks to hunt (hunt-view.js); '' otherwise.
		const hunt = window.AttHuntView ? AttHuntView.markerHtml(row, model) : '';
		const indent = row.indent ? ' indent' + row.indent : '';
		// WHAT: No all-characters total in the Account view. WHY: It has one column; the total would repeat it.
		const total = model.account ? '' : row.noTotal ? '<td class="na all-col"></td>' : pctCell(row.total, 'all-col');
		// WHAT: The all-characters total sits right after the label (before the character columns).
		// WHY:  User wants it to stay pinned beside the zone names while scrolling sideways through characters.
		return `<tr class="${opts.cls || ''}" data-sec="${esc(opts.sec || '')}" data-grp="${esc(opts.grp || '')}" ${opts.toggle ? `data-toggle="${esc(opts.toggle)}"` : ''}>` +
			// WHAT: Level badge then hunting marker, both floated right: the badge sits at the edge, the marker just left
			//       of it. WHY: User request: line the markers up in a column next to the level instead of after the name.
			`<td class="label${indent}" title="${esc(row.label)}">${caret}${esc(row.label)}${tag}${lv}${hunt}</td>${total}${cells}</tr>`;
	}

	// WHAT: Builds the whole table HTML for a tab's model.
	function tableHtml(model, tabId) {
		const collapsed = getCollapsed(tabId);
		// WHAT: Work out the display columns (characters, or collapsed races) once; dataRow uses them too.
		model.columns = displayColumns(model, tabId);
		const collapsedRaces = getCollapsedRaces(tabId);

		// WHAT: Three header rows: merged race cells (click to collapse/expand), character names (class colours),
		//       per-character totals. A collapsed race is one column: "▶ Race (n)" / "n characters" / combined total.
		const races = model.raceGroups.map(g => {
			const isCollapsed = collapsedRaces.has(raceKey(g));
			const span = isCollapsed ? 1 : g.chars.length;
			const label = isCollapsed ? `▶ ${esc(g.raceName)} (${g.chars.length})` : `▼ ${esc(g.raceName)}`;
			return `<th class="race race-start ${esc(g.faction)}" colspan="${span}" data-race="${esc(raceKey(g))}" title="Click to ${isCollapsed ? 'expand' : 'collapse'}">${label}</th>`;
		}).join('');
		const names = model.columns.map(col => {
			const rs = col.raceStart ? ' race-start' : '';
			if (col.kind === 'race') {
				return `<th class="char racesum${rs}" title="${esc(col.group.chars.map(ch => ch.name).join(', '))}">${col.group.chars.length} character${col.group.chars.length === 1 ? '' : 's'}</th>`;
			}
			const ch = model.chars[col.idx];
			const warn = !ch.account && /account|debug/i.test(stripCodes(ch.mode)) ? '<span class="warn" title="ATT is in Account/Debug mode: numbers are not per-character">⚠</span>' : '';
			// WHAT: "↻" before the name when the column probably needs a login (details in the hover card).
			const stale = ch.stale ? '<span class="stale">↻</span>' : '';
			// WHAT: "≈" before the name when its numbers include an estimate (model.js applyEstimates; details in the card).
			// WHY:  The column header says at a glance that the column is estimated, not scanned (PRD-001 story 2).
			const estMark = !ch.stale && ch.estimate && ch.estimate.estimable && ch.estimate.overall > 0
				? '<span class="est-mark" title="Estimated: includes what other characters collected since its last save">≈</span>' : '';
			// WHAT: Dim "◦" before the name when it was scanned with an older ATT than the newest (model.js ch.olderAtt).
			// WHY:  PRD-002 story 5: spot older-ATT alts at a glance without them looking urgent like the amber "↻"; they
			//       are still estimated. A different glyph so it can sit next to "↻" on an alt that also needs a login.
			const olderMark = ch.olderAtt ? `<span class="older-mark" title="${esc(olderAttText(ch.olderAtt))}">◦</span>` : '';
			// WHAT: Thin rested-XP bar along the bottom of the name cell (full width = 1.5 levels, WoW's cap).
			// WHY:  Shows at a glance which levelling alt has the most rest banked; numbers are in the hover card.
			const r = ch.rested;
			const bar = r && !r.max ? `<span class="rbar"><i style="width:${r.capPct.toFixed(1)}%"></i></span>` : '';
			return `<th class="char${rs}" style="color:${esc(ch.color)}" data-char="${col.idx}">${stale}${olderMark}${estMark}${esc(ch.name)}${warn}${bar}</th>`;
		}).join('');
		// WHAT: One cell of the overall row: %, or "—" with why there is none: no counts per type, nothing ticked, no scan.
		// WHY:  Story 25: the header's "—" explains itself like the boxes below it.
		const totalCell = (c, cls) => (c && !c.noTypes
			? `<th class="pct${cls}${estCls(c)}" style="background:${heat(c.percent)};color:#101215" title="${esc((c.est ? estTip(c) : `${c.progress} / ${c.total}`) + skippedTip(c))}">${fmtPct(c.percent)}</th>`
			: `<th class="na${cls}" title="${esc(c ? NO_TYPES : fm.active ? 'Nothing to count with this filter' : 'Not scanned yet')}">—</th>`);
		const fm = model.filter || {};
		const totals = model.columns.map(col => {
			const cls = col.raceStart ? ' race-start' : '';
			const c = col.kind === 'race' ? sumCells(col.idxs.map(i => model.totalRow.cells[i])) : model.totalRow.cells[col.idx];
			return totalCell(c, cls);
		}).join('');
		const allTotal = model.totalRow.total;
		// WHAT: Gold across all shown characters, in the "All characters" header, as "1g 23s 45c" (leading zero units dropped).
		// WHY:  Whole gold only showed "0g" while the alts are low level and hold silver/copper; the full amount is useful.
		// WHAT: Ignored characters' gold is added too and listed in the tooltip. WHY: A hidden bank alt's money still counts.
		const golds = model.chars.map(ch => ch.stats && ch.stats.gold).filter(g => typeof g === 'number');
		// WHAT: Hidden characters split into those with a known amount and those with none saved yet.
		// WHY:  A hidden alt with no gold saved used to vanish from the tooltip; naming it tells the user to log it in once.
		const hidden = (model.hiddenGold || []).filter(h => typeof h.gold === 'number');
		const unknown = (model.hiddenGold || []).filter(h => typeof h.gold !== 'number');
		const goldSum = golds.reduce((a, b) => a + b, 0) + hidden.reduce((a, h) => a + h.gold, 0);
		const goldTip = `On ${golds.length} character${golds.length === 1 ? '' : 's'}` +
			hidden.map(h => `\nincl. hidden ${h.name}: ${fmtGold(h.gold)}`).join('') +
			(unknown.length ? `\nno gold saved yet (log in once): ${unknown.map(h => h.name).join(', ')}` : '');
		const goldTotal = golds.length || hidden.length
			? `<div class="gold-total" title="${esc(goldTip)}">${esc(fmtGold(goldSum))}</div>`
			: '';
		// WHAT: Clickable sort switch in the top-left corner, right above the row names.
		// WHY:  The toolbar dropdown was easy to miss; this puts the control where the rows are.
		const sortBy = getSort(tabId);
		const sortSwitch = `<div class="sortswitch">Sort rows: ` +
			['name', 'level'].map(s => `<a data-sort="${s}" class="${s === sortBy ? 'on' : ''}">${s === 'name' ? 'Name' : 'Level'}</a>`).join(' | ') + `</div>`;
		const head =
			`<thead>` +
			// WHAT: The Account view has one plain heading instead of races and the all-characters column.
			`<tr class="races"><th class="label" rowspan="2">${sortSwitch}</th>` + (model.account
				? `<th class="race race-start" title="ATT's Account Mode: everything any character can collect">Account Mode</th></tr>`
				: `<th class="all-col" rowspan="2">All characters${goldTotal}</th>${races}</tr>`) +
			`<tr class="names">${names}</tr>` +
			// WHAT: "Total of shown rows" while the Filter bar filters (filter.js). WHY: PRD-003 story 12: a filtered
			//       overall must never be taken for ATT's own number.
			(fm.active
				? `<tr class="totals"><th class="label" title="${esc(filterText(fm))}">${esc(AttFilter.overallLabel(fm))}</th>`
				: `<tr class="totals"><th class="label">Total (ATT overall)</th>`) +
			(model.account ? '' : totalCell(allTotal, ' all-col')) +
			`${totals}</tr></thead>`;

		// WHAT: Body: section header → (group header → rows)* or plain rows.
		const span = model.columns.length + (model.account ? 1 : 2);
		let body = '';
		for (const sec of model.sections) {
			const secOpen = !collapsed.has(sec.id);
			body += `<tr class="section" data-toggle="${esc(sec.id)}"><td class="label" colspan="${span}"><span class="sec-title"><span class="caret">${secOpen ? '▼' : '▶'}</span>${esc(sec.title)}</span></td></tr>`;
			if (sec.groups) {
				for (const g of sec.groups) {
					// WHAT: A top-level zone with no zones under it (Zephras Isle; Retail's Nazjatar): a header-styled row
					//       with an empty caret slot, no fold toggle, and clickable boxes.
					// WHY:  ATT files such a zone where continents go, so it became a group that unfolds to nothing and whose
					//       boxes didn't open the missing list, though the addon saves its full list under this very row.
					if (!g.rows.length) {
						body += dataRow(g.header, model, { cls: 'group leaf', sec: sec.id, caret: '' });
						continue;
					}
					const grpOpen = !collapsed.has(g.id);
					body += dataRow(g.header, model, { cls: 'group', sec: sec.id, toggle: g.id, caret: grpOpen ? '▼' : '▶' });
					for (const r of g.rows) body += dataRow(r, model, { sec: sec.id, grp: g.id });
				}
			} else {
				for (const r of sec.rows) body += dataRow(r, model, { sec: sec.id });
			}
		}
		return `<table class="matrix">${head}<tbody>${body}</tbody></table>`;
	}

	// WHAT: Sets the table's scroll box to end exactly at the bottom of the window, measured from where it starts.
	// WHY:  The box scrolls the table left/right, and its scrollbar sits at its bottom edge. A fixed height (window
	//       minus 58px) assumed a one-line toolbar; when the toolbar wraps (the "needs a login" chip makes it wider)
	//       or a banner shows under it, the box ran past the window and the scrollbar went off-screen.
	function fitMatrixWrap() {
		const wrap = document.querySelector('.matrix-wrap');
		if (!wrap) return;
		// WHAT: Distance from the top of the page (not the window), so a scrolled page doesn't shrink the box.
		const top = wrap.getBoundingClientRect().top + window.scrollY;
		wrap.style.maxHeight = Math.max(200, window.innerHeight - top) + 'px';
	}

	// WHAT: Shows/hides rows according to the collapsed set, without re-rendering.
	// WHY:  Keeps scroll position and is instant even on large Retail tables.
	function applyCollapse(tabId) {
		const collapsed = getCollapsed(tabId);
		document.querySelectorAll('.matrix tbody tr').forEach(tr => {
			const sec = tr.dataset.sec, grp = tr.dataset.grp;
			const hidden = (sec && collapsed.has(sec)) || (grp && collapsed.has(grp));
			tr.classList.toggle('hidden', !!hidden);
			const toggle = tr.dataset.toggle;
			const caret = tr.querySelector('.caret');
			if (toggle && caret) caret.textContent = collapsed.has(toggle) ? '▶' : '▼';
		});
	}

	// WHAT: "2d 4h" / "5h 10m" / "12m".
	const fmtDuration = sec => {
		const m = Math.round(sec / 60), d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24;
		return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
	};

	// WHAT: Hover-card XP and Rested lines (model.js restedOf).
	// WHY:  Rested is an estimate from the logout value; the card says where the character rests (inn/city = 4× faster)
	//       and when the 1.5-level cap is reached, which is what decides "play this alt next".
	function restedRows(r) {
		if (!r) return [['Rested XP', '<span style="color:var(--muted)">Not recorded yet — log in once</span>']];
		if (r.max) return [['XP', 'Max level']];
		const where = r.resting ? 'resting in an inn or city' : 'logged out outside an inn or city (rests 4× slower)';
		const full = r.fullInSec > 0 ? `full in ${fmtDuration(r.fullInSec)}` : 'full';
		return [
			['XP', `${r.xpPct.toFixed(0)}% into the level`],
			['Rested XP', `<span class="rested-val">${r.restedPct.toFixed(0)}% of a level</span> · ${full}` +
				`<br><span style="color:var(--muted)">${r.estimated ? 'Estimated now, ' : ''}${where}</span>`],
		];
	}

	// WHAT: "Scanned with ATT 5.5.8; ATT 5.5.9 is newer" from an Older ATT flag ({ scanned, newest }, model.js ch.olderAtt).
	// WHY:  One wording for the name marker's tooltip and the hover card (PRD-002 story 10).
	const olderAttText = o => `Scanned with ATT ${o.scanned}; ATT ${o.newest} is newer`;

	// WHAT: The hover card's "Data" value: the staleness reasons and block reason when it needs a login, "Estimated..."
	//       when its numbers include an estimate, else "Up to date"; plus a dim older-ATT line when ch.olderAtt is set.
	// WHY:  The older-ATT line replaces "Up to date" rather than following it, since its totals may be slightly off
	//       until its next login (glossary: Older ATT); it is dim, not amber, because no login is needed to estimate it.
	function dataRowHtml(ch) {
		const older = ch.olderAtt ? `<span class="older-text">◦ ${esc(olderAttText(ch.olderAtt))}, so its totals may be slightly off until its next login</span>` : '';
		if (ch.stale) {
			return ch.stale.reasons.map(r => `<span class="warn">↻ ${esc(r.text)}</span>`).join('<br>') +
				(ch.stale.blocked ? `<br><span class="warn">Can't estimate: ${esc(ch.stale.blocked.text)}</span>` : '') +
				(older ? '<br>' + older : '');
		}
		// WHAT: ATT's own overall when a filter replaced ch.global. WHY: Whether a login is needed doesn't depend on the filter.
		const overall = ch.filtered ? ch.attGlobal : ch.global;
		if (overall && overall.est) return 'Estimated from other characters\' collections (no login needed)' + (older ? '<br>' + older : '');
		return older || 'Up to date';
	}

	// WHAT: Hover card for a character header.
	function cardHtml(ch) {
		const s = ch.stats || {}, d = ch.derived || {};
		const mode = stripCodes(ch.mode);
		// WHAT: "83.11% (1,234 / 1,485)" for an overall cell, '—' without one.
		const fmtOverall = c => c ? `${fmtPct(c.percent)} (${c.progress.toLocaleString()} / ${c.total.toLocaleString()})` : '—';
		const rows = [
			// WHAT: Under a filter (filter.js ch.filtered = its label) the overall is the filtered one, or why there is none,
			//       followed by ATT's own.
			// WHY:  PRD-003 stories 4 / 12: the card shows the Table's filtered number under the Table's label.
			[esc(ch.filtered || 'Overall'), ch.noTypes ? `— <span class="warn">${esc(NO_TYPES)}</span>` : fmtOverall(ch.global)],
			...(ch.filtered ? [['ATT overall', `<span style="color:var(--muted)">${fmtOverall(ch.attGlobal)}</span>`]] : []),
			// WHAT: Saved → estimated and what the gain is made of, when the column is estimated (model.js applyEstimates).
			// WHY:  PRD-001 story 3: the player can tell why the numbers moved without a login.
			...(ch.global && ch.global.est ? [['Estimated', `<span class="est-text">${ch.savedGlobal.progress.toLocaleString()} saved → ` +
				`${ch.global.progress.toLocaleString()} estimated</span><br>+${ch.global.est.gain}: ${esc(AttEstimate.describeBreakdown(ch.global.est.kinds))}` +
				`<br><span style="color:var(--muted)">Collected on other characters since its last save; logging in gives ATT's own count</span>`]] : []),
			// WHAT: How past estimates of this character held up at its next scan (accuracy.js; issue #6, player's choice).
			...(window.AttAccuracy && !ch.account ? AttAccuracy.cardRows(state.active, ch) : []),
			['ATT mode', !ch.account && /account|debug/i.test(mode) ? `<span class="warn">${esc(mode)} — not per-character</span>` : esc(mode || '—')],
			['Last scan', esc(fmtDate(ch.lastUpdated) || '—')],
			// WHAT: What belongs to one character, left out for the account. WHY: Issue #19: it has no gold, guild or gear.
			...(ch.account ? [] : [
			// WHAT: Whether this column probably needs a login, and why (model.js markStale).
			// WHAT: For a stale character that can't be estimated, also why not (stale.blocked); an estimated one says so.
			// WHAT: Plus, for an older-ATT character, a dim line naming both ATT versions (dataRowHtml).
			['Data', dataRowHtml(ch)],
			['Location', esc([s.zone, s.subzone].filter(Boolean).join(' – ') || '—') + (s.lastSeen ? ` <span style="color:var(--muted)">(${esc(fmtDate(s.lastSeen))})</span>` : '')],
			['Gold', esc(fmtGold(s.gold) || '—')],
			...restedRows(ch.rested),
			['Guild', esc(s.guild || '—')],
			['Deaths', esc(s.deaths != null ? s.deaths : '—')],
			// WHAT: One number when equipped = overall (always the case on _forever_, computed from equipped gear).
			['Item level', esc(s.itemLevel != null ? (s.itemLevelEquipped != null && s.itemLevelEquipped !== s.itemLevel ? `${s.itemLevelEquipped} equipped (${s.itemLevel} overall)` : s.itemLevel) : '—')],
			]),
			// WHAT: "—" without counts per type (filter.js sets no stats then). WHY: "0 / 0" would read as a number.
			['Zones at 100%', ch.noTypes ? '—' : `${d.zonesComplete || 0} / ${d.zonesTotal || 0}`],
			['Instances at 100%', ch.noTypes ? '—' : `${d.instancesComplete || 0} / ${d.instancesTotal || 0}`],
			['Closest zone', d.closestZone ? `${esc(d.closestZone.name)} (${fmtPct(d.closestZone.pct)})` : '—'],
			['Furthest zone', d.furthestZone ? `${esc(d.furthestZone.name)} (${fmtPct(d.furthestZone.pct)})` : '—'],
		];
		// WHAT: Professions with skill levels.
		// WHAT: Professions with skill level, preferring ATT's saved level (same rule as the profession cells).
		const profs = Object.entries(ch.raw.professions || {}).map(([id, p]) => {
			const rank = ch.attRanks && ch.attRanks[id] != null ? ch.attRanks[id] : p.rank;
			// WHAT: "level/cap" like the cells; "?" when the cap isn't recorded yet.
			const max = p.maxRank != null && rank != null && p.maxRank >= rank ? p.maxRank : '?';
			return `${esc(p.name)}${rank != null ? ' ' + esc(rank + '/' + max) : ''}`;
		}).join('<br>');
		if (!ch.account) rows.push(['Professions', profs || '—']);
		// WHAT: Progress over time from the daily snapshots.
		// WHY:  Gains in collected items (see trendOf); "since tracking began" also shows the % then and now.
		const tr = ch.trend;
		// WHAT: Whether a type filter is on (filter.js set ch.typed or ch.noTypes).
		// WHY:  Saves without counts per type are left out then, so having none doesn't mean there is no history.
		const byTypes = !!(ch.typed || ch.noTypes);
		const day = t => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
		if (!tr) {
			rows.push(['Progress', `<span style="color:var(--muted)">${byTypes ? 'No save with counts per type yet' : 'No history yet'} — starts with the next save</span>`]);
		} else if (tr.points < 2) {
			rows.push(['Progress', `<span style="color:var(--muted)">Tracking since ${esc(fmtDate(tr.first.t / 1000))}</span>`]);
		} else {
			// WHAT: Gain since the previous save ("last session"), dated so it's clear how old it is.
			rows.push(['Last session', `${tr.session.gain > 0 ? '+' : ''}${tr.session.gain.toLocaleString()} collected <span style="color:var(--muted)">(${esc(fmtDate(tr.last.t / 1000))})</span>`]);
			// WHAT: Window lines only once the history covers them. WHY: Otherwise they repeat the "Since" line below.
			if (!tr.week.partial) rows.push(fmtGain(tr.week, 'Last 7 days'));
			if (!tr.month.partial) rows.push(fmtGain(tr.month, 'Last 30 days'));
			const all = tr.all;
			rows.push(['Since ' + esc(day(tr.first.t)), `${all.gain > 0 ? '+' : ''}${all.gain.toLocaleString()} (${fmtPct(tr.first.percent)} → ${fmtPct(tr.last.percent)})`]);
		}
		const sub = [ch.level != null ? `Level ${ch.level}` : null, ch.raceName, ch.className].filter(Boolean).map(esc).join(' ');
		return `<h3 style="color:${esc(ch.color)}">${esc(ch.name)}</h3>` +
			`<div class="sub">${ch.account ? "The whole WoW account, from the newest logout in ATT's Account Mode" : `${sub}${ch.realm ? ' · ' + esc(ch.realm) : ''} · ${esc(ch.faction)}`}</div>` +
			`<table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>` +
			// WHAT: Trend chart under the progress lines (see sparkline).
			// WHY:  tr.hist, not ch.history: saves made with other ATT settings are never drawn on one line (issue #18).
			(tr ? sparkline(tr.hist, ch.color) : '');
	}

	// WHAT: Small toolbar chip ("↻ 3 need a login") whose hover popover lists which characters need a login
	//       (log in → log out refreshes them).
	// WHY:  So the user only logs into the characters that matter instead of every alt. It used to be a full-width
	//       30px bar above the table; user request: that took too much room, so it now lives in the toolbar and the
	//       table gets the full height. Characters that need it because of account-wide collections come first,
	//       most-affected first; "not checked yet" ones are listed last.
	function staleChipHtml(model) {
		const list = model.chars.filter(ch => ch.stale);
		if (!list.length) return '';
		const weight = ch => {
			const r = ch.stale.reasons;
			return r.some(x => x.kind === 'unknown') ? -1 : r.reduce((n, x) => n + (x.gain || 0), 0);
		};
		list.sort((a, b) => weight(b) - weight(a));
		const items = list.map(ch => {
			const r = ch.stale.reasons;
			// WHAT: The reason it can't be estimated (model.js stale.blocked) first, then the staleness signals.
			// WHY:  The chip lists only alts the dashboard can't estimate (PRD-001 story 10/11); the reason says what a login
			//       fixes. An older ATT is never a reason here (PRD-002): those alts are in the older-ATT note instead.
			const blocked = ch.stale.blocked;
			const signals = r.map(x => x.kind === 'account' ? `+${x.gain}` : 'not checked yet');
			const short = [blocked && blocked.short].concat(signals).filter(Boolean).join(', ');
			// WHAT: One popover row per character: coloured name cell, then the short reason(s); full reasons on hover.
			// WHY:  Two sibling cells (no wrapper) so the popover's CSS grid lines every reason up in one column.
			return `<span class="who" style="color:${esc(ch.color)}" title="${esc(r.map(x => x.text).concat(blocked ? ["Can't estimate: " + blocked.text] : []).join('\n'))}">${esc(ch.name)}</span><span class="why">${esc(short)}</span>`;
		}).join('');
		// WHAT: The popover is a child of the chip and shown by CSS :hover / :focus-within (no JS needed).
		// WHY:  tabindex lets keyboard users open it too; the toolbar's 5-second redraws can't leave it stuck open.
		return `<span class="stale-chip" tabindex="0">↻ ${list.length} need${list.length === 1 ? 's' : ''} a login` +
			`<span class="stale-pop"><b>Can't be estimated; log in and out to refresh:</b>${items}</span></span>`;
	}

	// WHAT: Small dim toolbar note ("13 on older ATT") whose hover/focus popover lists the shown characters scanned with
	//       an older ATT than the newest (model.js model.olderAtt), each with the version it was scanned with, oldest
	//       version first. '' when there are none.
	// WHY:  PRD-002 stories 3/4: those alts are still estimated, so they are kept out of the "need a login" chip, but
	//       the player can still see which ones a login would rescan with the new ATT. Same CSS-only popover as the chip
	//       (stale-chip / stale-pop classes), in muted colours so it reads as a note, not a warning.
	function olderAttNoteHtml(model) {
		const list = (model.olderAtt || []).slice();
		if (!list.length) return '';
		const newest = list[0].olderAtt.newest;
		// WHAT: Oldest scanned version first, then name. WHY: The alts furthest behind are the most worth a login.
		list.sort((a, b) => AttModel.compareVersions(a.olderAtt.scanned, b.olderAtt.scanned) || a.name.localeCompare(b.name));
		const items = list.map(ch =>
			// WHAT: Two sibling grid cells per character: coloured name, then its scanned version (full text on hover).
			`<span class="who" style="color:${esc(ch.color)}" title="${esc(olderAttText(ch.olderAtt))}">${esc(ch.name)}</span>` +
			`<span class="why">ATT ${esc(ch.olderAtt.scanned)}</span>`).join('');
		// WHAT: The update's size after the count when it is known (model.attUpdate, att-update.js noteText); '' otherwise.
		// WHY:  Issue #13: tells the player how much the update moved a total, i.e. how far off the older-ATT totals may be.
		const size = window.AttUpdate ? AttUpdate.noteText(model.attUpdate) : '';
		// WHAT: " - " separator as in the glossary's example ("13 on older ATT - ATT 5.5.9 changed ...").
		const sizeHtml = size ? ` - ${esc(size)}` : '';
		return `<span class="stale-chip older-chip" tabindex="0">${list.length} on older ATT${sizeHtml}` +
			`<span class="stale-pop older-pop"><b>Scanned with an older ATT than ${esc(newest)}; totals may be slightly off until a login:</b>${items}</span></span>`;
	}

	// WHAT: What the numbers mean under this filter (model.filter), for the bar's note and the overall row's hover text.
	const filterText = fm => (fm.byRows
		? `Filter on: each overall is the total of the shown rows${fm.byTypes ? ', ticked types only' : ''}, not ATT's own number`
		: `Filter on: only the ticked types are counted, not ATT's own number`);

	// WHAT: The Filter bar (filter.js) for a tab's model: one box per expansion in its rows, All / None, Outside any
	//       expansion, Professions, and while a filter is on a "Filter on" note with Clear filters. '' without a model.
	// WHY:  PRD-003 stories 1, 5-7, 10, 11: one bar per game tab that the Table, hover cards, missing panel and History
	//       all follow. Boxes are inputs inside labels, so the whole name is clickable; app.js's change handler saves
	//       the choice and redraws.
	//       `scope` = the tab's Solo | Account choice; without rows to filter (no Account Mode save, or no characters)
	//       the bar holds only that switch, so there is always a way back.
	function filterBarHtml(model, scope) {
		const scopeSwitch = `<span class="seg fb-scope">` + [['solo', 'Solo', 'One column per character'],
			['account', 'Account', "One column for the whole WoW account, from logouts in ATT's Account Mode"]].map(([v, label, title]) =>
			`<a data-scope="${v}" class="${v === scope ? 'on' : ''}" title="${esc(title)}">${label}</a>`).join('') + `</span>`;
		const fm = model && model.chars.length ? model.filter : null;
		if (!fm) return `<div class="filterbar">${scopeSwitch}</div>`;
		const f = fm.filter;
		const box = (attr, on, label, title) => `<label class="fb-box"${title ? ` title="${esc(title)}"` : ''}>` +
			`<input type="checkbox" ${attr}${on ? ' checked' : ''}>${esc(label)}</label>`;
		const keys = esc(JSON.stringify(fm.expansions.map(e => e.key)));
		const typesOn = fm.byTypes;
		return `<div class="filterbar${fm.active ? ' on' : ''}">${scopeSwitch}<span class="fb-sep"></span><span class="fb-title">Count</span>` +
			fm.expansions.map(e => box(`data-filter-exp="${esc(e.key)}"`, !f.offExp.includes(e.key), e.name)).join('') +
			// WHAT: All / None for the expansion boxes. WHY: Picking one expansion out of twelve shouldn't take eleven clicks.
			`<span class="seg fb-all"><a data-filter-all="${keys}" title="Tick every expansion">All</a><a data-filter-none="${keys}" title="Untick every expansion">None</a></span>` +
			`<span class="fb-sep"></span>` +
			box('data-filter-extra="outside"', f.outside, 'Outside any expansion', 'Things ATT counts in no zone, dungeon / raid or profession row: world drops, continent-wide things, ...') +
			box('data-filter-extra="prof"', f.prof, 'Professions', 'Profession rows (they have no expansion)') +
			typeToggleHtml(fm, typesOn) +
			(fm.active
				? `<span class="fb-on">${esc(filterText(fm))}</span><button data-filter-clear>Clear filters</button>`
				: `<span class="fb-hint">Everything ticked: ATT's own numbers</span>`) +
			`</div>` + typeBarHtml(fm, box, typesOn);
	}

	// WHAT: Whether the Filter bar's Thing-type row is unfolded, remembered across visits (one choice for both tabs).
	// WHY:  Retail has 20 types; always showing them made the bar crowded (user, 2026-12-29), so they start folded.
	const typesOpen = () => localStorage.getItem('attsum.filterTypesOpen') === '1';

	// WHAT: The button that unfolds the Thing types: "Types: all 20 ▾", or "19 of 20" in amber while some are unticked.
	//       '' when no character has lists or counts.
	// WHY:  Folded away, a type filter must still be visible.
	function typeToggleHtml(fm, on) {
		const types = fm.types || [];
		if (!types.length) return '';
		const ticked = types.filter(t => !fm.filter.offTypes.includes(t)).length;
		return `<span class="fb-sep"></span><button class="fb-toggle${on ? ' on' : ''}" data-filter-types-open aria-expanded="${typesOpen()}" ` +
			`title="Choose the Thing types to count and to show on the missing lists">` +
			`Types: ${on ? `${ticked} of ${types.length}` : `all ${types.length}`} ${typesOpen() ? '▴' : '▾'}</button>`;
	}

	// WHAT: The unfolded row: one box per Thing type in the tab's data (thing-types.js), All / None; '' while folded.
	//       `box` = filterBarHtml's.
	// WHY:  PRD-003 stories 15-18, 22: the same boxes filter the Table, the hover cards and the missing lists.
	function typeBarHtml(fm, box, on) {
		const types = fm.types || [];
		if (!types.length || !typesOpen()) return '';
		const keys = esc(JSON.stringify(types));
		return `<div class="filterbar fb-types${on ? ' on' : ''}">` +
			types.map(t => box(`data-filter-type="${esc(t)}"`, !fm.filter.offTypes.includes(t), t)).join('') +
			`<span class="seg fb-all"><a data-filter-types-all="${keys}" title="Tick every type">All</a><a data-filter-types-none="${keys}" title="Untick every type">None</a></span></div>`;
	}

	// WHAT: Whether a tab's saved filter leaves anything out of its loaded data (false without data).
	// WHY:  PRD-003 story 5: the tab button shows the filter on every view, including the tab not being looked at.
	function tabFiltered(tabId) {
		const d = state.tabs[tabId].data;
		if (!d || !window.AttFilter) return false;
		// WHAT: The records the tab shows: the account's under Account (none before the first Account Mode logout).
		const acc = getScope(tabId) === 'account' ? AttModel.accountData(d) : null;
		const f = getFilter(tabId), chars = getScope(tabId) === 'solo' ? Object.values(d.characters || {}) : acc ? [acc.accountView] : [];
		if (AttFilter.isActive(f, AttFilter.expansionsOf(AttFilter.rowIndex(chars, tabId)))) return true;
		// WHAT: Look for the tab's types only when one is unticked. WHY: Reading every Retail list takes a moment the first time.
		return f.offTypes.length > 0 && AttFilter.typesActive(f, AttThingTypes.typesIn(chars));
	}

	// WHAT: The data without this tab's deleted History saves (deleted-saves.js); unchanged without that module.
	// WHY:  PRD-003 issue #20: applied to the merged data the page builds from, so the chart, the hover card's trend
	//       line and the ATT update size all skip a deleted save; the Table's records are never touched.
	const deletedSaves = (data, tabId) => window.AttDeletedSaves ? AttDeletedSaves.filter(data, tabId) : data;

	// WHAT: Top-level render of toolbar + content for the active tab.
	function render() {
		const tabId = state.active;
		const t = state.tabs[tabId];
		const tabDef = TABS.find(x => x.id === tabId);
		const grouping = getGrouping(tabId);
		const sortBy = getSort(tabId);
		// WHAT: Characters forgotten on the dashboard (forget.js) are removed before anything is built from the data.
		const base = t.data ? (window.AttForget ? AttForget.filter(t.data) : t.data) : null;
		// WHAT: Table | History view switch (per tab, remembered).
		// WHY:  The history chart is a different view of the same characters, not another tab of data.
		// WHAT: Talents view only exists for Forever (its trees/builds are Forever's; Retail's talent system differs).
		// WHAT: Crafting view wherever the addon has saved recipes (it also works on Retail's profession window).
		const hasCrafters = !!(base && Object.keys(base.crafters || {}).length);
		// WHAT: Sets view wherever the addon has saved an item database (built by /gah scanitems), and always on
		//       Forever so the page can explain how to make one.
		const hasItems = !!(base && base.itemDB);
		const views = [['table', 'Table'], ['history', 'History']].concat(tabId === 'forever' ? [['talents', 'Talents']] : [])
			.concat(tabId === 'forever' || hasCrafters ? [['crafting', 'Crafting'], ['storage', 'Storage']] : [])
			.concat(tabId === 'forever' || hasItems ? [['sets', 'Sets'], ['weapons', 'Weapons']] : []);
		const savedView = localStorage.getItem('attsum.view.' + tabId);
		const view = views.some(([v]) => v === savedView) ? savedView : 'table';
		// WHAT: Solo or Account (Filter bar), for the Table and History only. `noAccount` = Account chosen before any Account
		//       Mode logout: the page then says what to do instead of showing numbers.
		// WHY:  Issue #19. Talents, Crafting, Sets... are about characters or items, so they always read the solo model.
		const numbers = view === 'table' || view === 'history';
		const scope = numbers ? getScope(tabId) : 'solo';
		const accData = base && scope === 'account' ? AttModel.accountData(base) : null;
		const noAccount = !!base && scope === 'account' && !accData;
		const model = base ? AttModel.buildModel(deletedSaves(accData || base, tabId), grouping, sortBy) : null;
		// WHAT: Collected counting (per item like ATT's Completionist, or per look) for every page. See sets.js useMode.
		if (model && window.AttSets) AttSets.useMode(model.itemDB);
		// WHAT: Checks estimates against new scans and records the current ones (accuracy.js, PRD-001 issue #6).
		// WHY:  After every build, so an alt's new save is checked the moment it arrives; no extra step for the player.
		if (model && !model.account && window.AttAccuracy) AttAccuracy.update(tabId, model.chars);
		// WHAT: The tab's Filter bar choices (filter.js), applied after the accuracy check.
		// WHY:  Every page of the tab then reads the same filtered numbers (PRD-003 story 4); the accuracy record keeps
		//       comparing ATT's own numbers, which a view filter must not change.
		if (model && window.AttFilter) AttFilter.apply(model, getFilter(tabId), tabId);

		// WHAT: Toolbar: tabs, file info + controls, view switches.
		// WHAT: A small "filtered" mark on a tab whose Filter bar leaves something out (PRD-003 story 5).
		const tabs = TABS.map(x => {
			// WHAT: The open tab reads its built model. WHY: That one leaves out forgotten characters, as the page does.
			const mf = x.id === tabId && model && !noAccount ? model.filter : null;
			const filtered = mf ? mf.active : tabFiltered(x.id);
			const mark = filtered ? `<span class="tab-filtered" title="A filter is on: the numbers are not ATT's own">filtered</span>` : '';
			return `<button class="tab${x.id === tabId ? ' active' : ''}" data-tab="${x.id}">${esc(x.label)}${mark}</button>`;
		}).join('');
		const fileInfo = t.fileName ? `${esc(t.fileName)} · saved ${esc(new Date(t.lastModified).toLocaleString())}` : 'No file loaded';
		const grpSwitch = model && model.canGroupByExpansion
			? `<select id="grouping"><option value="continent"${grouping === 'continent' ? ' selected' : ''}>Zones by continent</option><option value="expansion"${grouping === 'expansion' ? ' selected' : ''}>Zones by expansion</option></select>`
			: '';
		const viewSwitch = model ? `<span class="seg view">` + views.map(([v, l]) =>
			`<a data-view="${v}" class="${v === view ? 'on' : ''}">${l}</a>`).join('') + `</span>` : '';
		document.getElementById('toolbar').innerHTML =
			`<h1>Global Alt Helper</h1>${tabs}${viewSwitch}<span class="spacer"></span>` +
			// WHAT: The Characters dialog (forget.js), on every view once a file is loaded.
			(t.data && window.AttForget ? `<button id="fg-open" title="Forget deleted characters">Characters…</button>` : '') +
			(model && view === 'table' && !noAccount ? `<button id="collapse-all">Collapse all</button><button id="expand-all">Expand all</button>${grpSwitch}` +
				// WHAT: Row sort switch (within each group).
				`<select id="sort"><option value="name"${sortBy === 'name' ? ' selected' : ''}>Sort: Name</option><option value="level"${sortBy === 'level' ? ' selected' : ''}>Sort: Level</option></select>` +
				// WHAT: "Needs a login" chip (staleChipHtml), on the Table view where the ↻ column markers are.
				(model.chars.length ? staleChipHtml(model) : '') +
				// WHAT: "N on older ATT" note right after it (olderAttNoteHtml). WHY: Its own count, never mixed into the chip's.
				olderAttNoteHtml(model) : '') +
			// WHAT: GearQuest spec clashes (talents-view.js), on the Talents view. WHY: Same spot as the Table view's chip.
			(model && view === 'talents' ? AttTalentView.mismatchChipHtml(model) : '') +
			linkLightHtml() +
			`<span class="fileinfo">${fileInfo}${state.link === 'live' && t.fileName ? ' · updates automatically' : ''}</span>` +
			// WHAT: File controls only when the page was opened directly from disk (no serve.py).
			(state.server ? '' :
				(t.needsPermission ? `<button id="reconnect">Reconnect file</button>` : '') +
				(t.handle && !t.needsPermission ? `<button id="refresh">Refresh</button>` : '') +
				`<button id="pick">${t.fileName ? 'Change file…' : 'Choose file…'}</button>`);

		// WHAT: The Characters dialog (forget.js); '' when closed.
		const dlg = document.getElementById('chardialog');
		if (dlg && window.AttForget) dlg.innerHTML = AttForget.dialogHtml(t.data);
		// WHAT: "Not in ATT's sources" dialog (reported.js), opened from the Sets page's line.
		const rdlg = document.getElementById('reportdialog');
		if (rdlg && window.AttReported) rdlg.innerHTML = AttReported.dialogHtml(model && model.itemDB ? model.itemDB.items : null);

		// WHAT: Connection banner (server stopped / page opened without it), on every view.
		const linkbar = document.getElementById('linkbar');
		if (linkbar) linkbar.innerHTML = linkBannerHtml() + updateBannerHtml();
		// WHAT: The Filter bar on the Table and History views, the pages its numbers apply to; empty elsewhere.
		const filterbar = document.getElementById('filterbar');
		// WHAT: Also without characters when there is an account to switch to, or Account is chosen (the way back).
		if (filterbar) filterbar.innerHTML = model && numbers && (model.chars.length || base.account || scope === 'account') ? filterBarHtml(noAccount ? null : model, scope) : '';

		// WHAT: Content: table, or instructions / error.
		const content = document.getElementById('content');
		// WHAT: The 3D preview panel belongs to the Sets and Weapons views; close it on any other view or tab without data.
		if (window.AttViewer && !(model && (view === 'sets' || view === 'weapons'))) AttViewer.close();
		// WHAT: The hunting panel belongs to the Table view; it follows new data there and closes elsewhere.
		if (window.AttHuntView) AttHuntView.sync(model, !!(model && model.chars.length && view === 'table' && !noAccount));
		// WHAT: Same for the missing-things panel (missing-view.js).
		if (window.AttMissView) AttMissView.sync(model, !!(model && model.chars.length && view === 'table' && !noAccount));
		if (noAccount) {
			// WHAT: PRD-003 story 36: how to get the first account numbers.
			content.model = null;
			content.innerHTML = `<div class="empty"><h2>No account numbers yet</h2>` +
				`<p>Log out once with ATT in <b>Account Mode</b> (in game: tick it on the Start page of ATT's settings). Any character will do; ` +
				`its own numbers stay as they are. Then switch ATT back.</p>` +
				`<p>This needs the current version of the Global Alt Helper addon.</p></div>`;
		} else if (model && view === 'storage' && window.AttStorageView) {
			// WHAT: Storage view (storage-view.js): storage roles and rules, the organizing mail, "Copy for game".
			content.innerHTML = AttStorageView.html(model, tabId);
			content.model = null;
			// WHAT: Kept for the "Copy for game" click, which builds the text from the current data.
			content.storageModel = model;
		} else if (model && view === 'crafting') {
			// WHAT: Crafting view (crafting-view.js): ticked crafts → mail list. Shown even with no dashboard characters,
			//       since a crafter or bank alt may be all that's saved.
			content.innerHTML = AttCraftView.html(model, tabId);
			AttCraftView.afterRender(content);
			content.model = null;
		} else if (model && view === 'sets') {
			// WHAT: Sets view (sets-view.js): item sets and collected looks.
			content.innerHTML = AttSetsView.html(model, tabId);
			AttSetsView.afterRender(content);
			content.model = null;
		} else if (model && view === 'weapons') {
			// WHAT: Weapons view (weapons-view.js): weapon / shield / off-hand looks with the 3D preview.
			content.innerHTML = AttWeaponsView.html(model, tabId);
			AttWeaponsView.afterRender(content);
			content.model = null;
		} else if (model && model.chars.length && view === 'talents') {
			// WHAT: Talents view (talents-view.js): build per character + next talent + build editor.
			content.innerHTML = AttTalentView.html(model, tabId);
			AttTalentView.afterRender(content);
			content.model = null;
		} else if (model && model.chars.length && view === 'history') {
			// WHAT: History chart, as wide as the window (SVG is drawn at its real pixel width for crisp lines).
			content.innerHTML = AttHistory.html(model, tabId, content.clientWidth - 40);
			AttHistory.bind(content, model, tabId);
			content.model = null;
		} else if (model && model.chars.length) {
			// WHAT: The table alone fills the content area (the "needs a login" list is a toolbar chip now).
			content.innerHTML = `<div class="matrix-wrap">${tableHtml(model, tabId)}</div>`;
			// WHAT: Tell CSS how wide the label column rendered, so the sticky "All characters" column sits flush beside it.
			// WHY:  The label width depends on the longest zone name (230–320px), so a fixed offset would gap or overlap.
			const tbl = content.querySelector('.matrix'), lab = tbl && tbl.querySelector('thead .label');
			if (lab) tbl.style.setProperty('--label-w', lab.getBoundingClientRect().width + 'px');
			fitMatrixWrap();
			applyCollapse(tabId);
			content.model = model;
		} else {
			content.model = null;
			// WHAT: Server mode: nothing to pick — just explain how the file gets created.
			if (state.server) {
				content.innerHTML =
					`<div class="empty"><h2>${esc(tabDef.label)}</h2>` +
					(t.error ? `<p class="error">${esc(t.error)}</p>` : '') +
					`<p>No characters exported for ${esc(tabDef.label)} yet. Log into a character in game; the addon scans automatically ` +
					`(or type <code>/gah</code>), then <code>/reload</code>. This page picks it up within a few seconds.</p></div>`;
				return;
			}
			content.innerHTML =
				`<div class="empty"><h2>${esc(tabDef.label)}</h2>` +
				(t.error ? `<p class="error">${esc(t.error)}</p>` : '') +
				`<p><b>Tip:</b> double-click <code>Start Dashboard.cmd</code> in the project folder instead. It loads the files automatically; ` +
				`browsers won't let you pick files under Program Files here.</p>` +
				(t.needsPermission ? `<p>The browser needs permission again to read the file. Click <b>Reconnect file</b>.</p>` : '') +
				(model && !model.chars.length ? `<p>The file has no characters yet. Log into a character in game; the addon scans automatically (or type <code>/gah</code>), then <code>/reload</code>.</p>` : '') +
				`<p>Click <b>Choose file…</b> and open <code>${esc(FILE_NAME)}</code> from:</p>` +
				`<p><code>${esc(tabDef.folder)}</code></p>` +
				`<p>Replace <code>&lt;ACCOUNT&gt;</code> with your account folder. The dashboard remembers the file and re-reads it whenever you come back to this window.</p></div>`;
		}
	}

	// ------------------------------------------------------------------------------------------------
	// Events
	// ------------------------------------------------------------------------------------------------

	// WHAT: One delegated click handler for toolbar buttons and collapsible rows.
	// WHY:  The toolbar and table are re-rendered as HTML strings; delegation avoids re-binding listeners.
	document.addEventListener('click', async ev => {
		// WHAT: Hunting marker / panel first. WHY: A marker sits inside a zone label, and clicking a group's label
		//       folds the group; the marker's click must open the list without folding.
		// WHAT: Characters dialog (forget.js): open, close, forget, undo. It reads the unfiltered data so forgotten
		//       characters still appear in its list (with Undo).
		if (window.AttForget && AttForget.handleClick(ev.target, state.tabs[state.active].data)) { render(); return; }
		// WHAT: "Not in ATT's sources" dialog: open, mark reported, undo, copy (reported.js).
		{
			const d = state.tabs[state.active].data;
			if (window.AttReported && AttReported.handleClick(ev.target, d && d.itemDB ? d.itemDB.items : null)) { render(); return; }
		}
		if (window.AttHuntView && AttHuntView.handleClick(ev.target, document.getElementById('content').model)) return;
		// WHAT: A single box on the Table page opens what's missing there (missing-view.js); its panel's close button too.
		if (window.AttMissView && AttMissView.handleClick(ev.target, document.getElementById('content').model)) return;
		// WHAT: Filter bar buttons: All / None for the expansions, Clear filters (filter.js); the boxes use 'change'.
		const fAll = ev.target.closest('[data-filter-all],[data-filter-none]');
		if (fAll) {
			const on = 'filterAll' in fAll.dataset;
			setFilter(state.active, AttFilter.setAllExp(getFilter(state.active), JSON.parse(on ? fAll.dataset.filterAll : fAll.dataset.filterNone), on));
			render();
			return;
		}
		// WHAT: Fold or unfold the Thing types.
		if (ev.target.closest('[data-filter-types-open]')) { localStorage.setItem('attsum.filterTypesOpen', typesOpen() ? '0' : '1'); render(); return; }
		// WHAT: The same All / None for the Thing types.
		const fTypes = ev.target.closest('[data-filter-types-all],[data-filter-types-none]');
		if (fTypes) {
			const on = 'filterTypesAll' in fTypes.dataset;
			setFilter(state.active, AttFilter.setAllTypes(getFilter(state.active), JSON.parse(on ? fTypes.dataset.filterTypesAll : fTypes.dataset.filterTypesNone), on));
			render();
			return;
		}
		if (ev.target.closest('[data-filter-clear]')) { setFilter(state.active, AttFilter.cleared()); render(); return; }
		// WHAT: Toolbar "Stop": asks, then tells the server to stop (serve.py /api/shutdown); the page shows the
		//       "server stopped" banner and reconnects by itself if it's started again.
		// WHAT: "Hide" on the update banner: remember the version so the banner stays hidden until a newer one.
		const hide = ev.target.closest('[data-update-dismiss]');
		if (hide) { localStorage.setItem('gah.updateDismissed', hide.dataset.updateDismiss); render(); return; }
		if (ev.target.closest('#srv-stop')) {
			if (!confirm('Stop the dashboard server? Start it again with Start Dashboard.cmd.')) return;
			fetch('/api/shutdown', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: '{}' })
				.catch(() => {}).finally(() => { state.link = 'down'; render(); });
			return;
		}
		// WHAT: Solo | Account. The missing panel closes first. WHY: It follows a column by its place in the table, and the
		//       other view's first column is something else.
		const scopeLink = ev.target.closest('[data-scope]');
		if (scopeLink) {
			if (window.AttMissView) AttMissView.close();
			setScope(state.active, scopeLink.dataset.scope);
			render();
			return;
		}
		const tabBtn = ev.target.closest('[data-tab]');
		if (tabBtn) {
			state.active = tabBtn.dataset.tab;
			localStorage.setItem('attsum.tab', state.active);
			render();
			refresh(false);
			return;
		}
		// WHAT: Race header click: collapse/expand that race's columns.
		const raceTh = ev.target.closest('th[data-race]');
		if (raceTh) {
			const set = getCollapsedRaces(state.active);
			const key = raceTh.dataset.race;
			if (set.has(key)) set.delete(key); else set.add(key);
			setCollapsedRaces(state.active, set);
			render();
			return;
		}
		// WHAT: Table | History switch, and the History view's own controls.
		const viewLink = ev.target.closest('[data-view]');
		if (viewLink) {
			localStorage.setItem('attsum.view.' + state.active, viewLink.dataset.view);
			render();
			return;
		}
		if (AttHistory.handleClick(ev.target, state.active)) { render(); return; }
		// WHAT: History save card's Delete this save, and the deleted-saves line's Show / Undo (deleted-saves.js).
		if (window.AttDeletedSaves && AttDeletedSaves.handleClick(ev.target, state.active)) { render(); return; }
		if (AttTalentView.handleClick(ev.target, ev)) { render(); return; }
		if (AttCraftView.handleClick(ev.target)) { render(); return; }
		if (window.AttStorageView && AttStorageView.handleClick(ev.target, document.getElementById('content').storageModel)) { render(); return; }
		if (AttSetsView.handleClick(ev.target, state.active)) { render(); return; }
		if (AttWeaponsView.handleClick(ev.target, state.active)) { render(); return; }
		// WHAT: Corner sort switch (Name | Level).
		const sortLink = ev.target.closest('[data-sort]');
		if (sortLink) {
			localStorage.setItem('attsum.sort.' + state.active, sortLink.dataset.sort);
			render();
			return;
		}
		const id = ev.target.id;
		if (id === 'pick') return pickFile(state.active);
		if (id === 'refresh') return refresh(true);
		if (id === 'reconnect') return refresh(true);
		if (id === 'collapse-all' || id === 'expand-all') {
			const model = document.getElementById('content').model;
			const set = new Set();
			// WHAT: Collapse all = every group (sections stay open so group summaries remain visible).
			if (id === 'collapse-all' && model) model.sections.forEach(s => (s.groups || []).forEach(g => set.add(g.id)));
			setCollapsed(state.active, set);
			return applyCollapse(state.active);
		}
		const toggleRow = ev.target.closest('tr[data-toggle]');
		// WHAT: Only the label cell toggles a group row (so clicking numbers doesn't collapse things by accident).
		if (toggleRow && (toggleRow.classList.contains('section') || ev.target.closest('td.label'))) {
			const set = getCollapsed(state.active);
			const key = toggleRow.dataset.toggle;
			if (set.has(key)) set.delete(key); else set.add(key);
			setCollapsed(state.active, set);
			applyCollapse(state.active);
		}
	});

	// WHAT: Zone grouping switch (continent / expansion).
	document.addEventListener('change', ev => {
		// WHAT: A Filter bar box: an expansion, Outside any expansion or Professions (filter.js), saved for this tab.
		const ds = ev.target.dataset || {};
		// WHAT: A Thing type box (thing-types.js).
		if (ds.filterType != null) { setFilter(state.active, AttFilter.toggleType(getFilter(state.active), ds.filterType)); render(); return; }
		if (ds.filterExp != null || ds.filterExtra != null) {
			const f = getFilter(state.active);
			setFilter(state.active, ds.filterExp != null ? AttFilter.toggleExp(f, ds.filterExp) : AttFilter.toggleExtra(f, ds.filterExtra));
			render();
			return;
		}
		if (AttTalentView.handleChange(ev.target)) { render(); return; }
		if (AttCraftView.handleChange(ev.target)) { render(); return; }
		if (window.AttStorageView && AttStorageView.handleChange(ev.target)) { render(); return; }
		if (AttSetsView.handleChange(ev.target, state.active)) { render(); return; }
		if (AttWeaponsView.handleChange(ev.target, state.active)) { render(); return; }
		if (ev.target.id === 'grouping') {
			localStorage.setItem('attsum.grouping.' + state.active, ev.target.value);
			render();
		}
		if (ev.target.id === 'sort') {
			localStorage.setItem('attsum.sort.' + state.active, ev.target.value);
			render();
		}
	});

	// WHAT: Talents editor: typing a build name, and right-click to remove a talent's last point.
	document.addEventListener('input', ev => {
		AttTalentView.handleInput(ev.target); AttCraftView.handleInput(ev.target); AttSetsView.handleInput(ev.target, state.active);
		// WHAT: Search box in the missing-things panel (missing-view.js).
		if (window.AttMissView) AttMissView.handleInput(ev.target);
		// WHAT: The Weapons search's first keystroke re-renders (the page shows one batch until a search needs them all);
		//       focus and caret go back into the box so typing carries on.
		if (AttWeaponsView.handleInput(ev.target, state.active) === 'render') {
			const caret = ev.target.selectionStart;
			render();
			const box = document.getElementById('weapons-find');
			if (box) { box.focus(); box.setSelectionRange(caret, caret); }
		}
	});
	document.addEventListener('contextmenu', ev => {
		if (AttTalentView.handleContextMenu(ev.target)) { ev.preventDefault(); render(); }
	});
	// WHAT: A heading folded or unfolded in the missing-things panel. WHY: 'toggle' doesn't bubble, so it's caught on the
	//       way down; the panel remembers it so a data refresh doesn't reopen it.
	document.addEventListener('toggle', ev => { if (window.AttMissView) AttMissView.handleToggle(ev.target); }, true);

	// WHAT: Escape closes the Characters dialog.
	document.addEventListener('keydown', ev => {
		if (window.AttForget && AttForget.handleKey(ev)) render();
		// WHAT: Escape closes the "Not in ATT's sources" dialog too.
		if (window.AttReported && AttReported.handleKey(ev)) render();
	});

	// WHAT: Redraw the History chart after the window is resized (debounced).
	// WHY:  The SVG is drawn at the window's pixel width. The table only needs its scroll box re-fitted, because a
	//       narrower window can wrap the toolbar onto another line.
	let resizeTimer = null;
	window.addEventListener('resize', () => {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => {
			if (document.querySelector('.hist-plot')) render();
			else fitMatrixWrap();
		}, 200);
	});

	// WHAT: Hover card that follows the mouse over character name headers.
	const card = document.getElementById('card');
	document.addEventListener('mousemove', ev => {
		// WHAT: Only real character headers (collapsed race headers have no data-char).
		const th = ev.target.closest && ev.target.closest('th.char[data-char]');
		const model = document.getElementById('content').model;
		if (!th || !model) { card.style.display = 'none'; return; }
		const ch = model.chars[Number(th.dataset.char)];
		// WHAT: Rebuild the card for another character, or after a re-render built a new model.
		// WHY:  Same column, new data (a new save, a deleted or restored History save): the old card would show the old
		//       trend line until the mouse visited another character.
		if (card.dataset.char !== th.dataset.char || card.model !== model) { card.innerHTML = cardHtml(ch); card.dataset.char = th.dataset.char; card.model = model; }
		card.style.display = 'block';
		// WHAT: Keep the card on screen.
		const x = Math.min(ev.clientX + 16, window.innerWidth - card.offsetWidth - 8);
		const y = Math.min(ev.clientY + 16, window.innerHeight - card.offsetHeight - 8);
		card.style.left = x + 'px';
		card.style.top = y + 'px';
	});

	// WHAT: Auto-refresh when the window regains focus or becomes visible.
	// WHY:  "Percentages update automatically": /reload in game, alt-tab back, the grid is current.
	window.addEventListener('focus', () => refresh(false));
	document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });

	// ------------------------------------------------------------------------------------------------
	// Startup
	// ------------------------------------------------------------------------------------------------

	// WHAT: Restore remembered file handles, read whatever we're still allowed to read, then render.
	(async function init() {
		if (!TABS.some(t => t.id === state.active)) state.active = TABS[0].id;
		// WHAT: Optional preloaded file text per tab ({ forever: "<lua text>" }), set by a test page before app.js loads.
		// WHY:  Lets the layout be tested (e.g. headless screenshots) without the interactive file picker.
		if (window.ATTSUM_PRELOAD) {
			state.link = 'preview';
			for (const [tabId, text] of Object.entries(window.ATTSUM_PRELOAD)) {
				if (state.tabs[tabId]) ingest(tabId, text, FILE_NAME + ' (preloaded)', Date.now());
			}
			await AttTalentView.init(render, false);
			await AttCraftView.init(render, false);
				if (window.AttStorageView) await AttStorageView.init(render, false);
				if (window.AttForget) await AttForget.init(render, false);
				// WHAT: Deleted History saves (deleted-saves.js): data/deleted-saves.json when served, else browser storage.
				if (window.AttDeletedSaves) await AttDeletedSaves.init(render, false);
				if (window.AttReported) await AttReported.init(render, false);
				// WHAT: Estimate accuracy record (accuracy.js), browser storage only without the server.
				if (window.AttAccuracy) await AttAccuracy.init(null, false);
			render();
			return;
		}
		// WHAT: Served by serve.py → automatic loading + polling every 5 seconds.
		// WHY:  No file picking, no permissions; the grid follows in-game /reloads by itself.
		if (location.protocol.startsWith('http')) {
			try {
				const probe = await fetch('/api/files', { cache: 'no-store' });
				if (probe.ok) {
					state.server = true;
					state.link = 'live';
					state.checkedAt = Date.now();
					// WHAT: Talent plans live in the project folder via serve.py (see talents-view.js).
					await AttTalentView.init(render, true);
					// WHAT: Crafting ticks live in the project folder too (data/craft-picks.json).
					await AttCraftView.init(render, true);
				if (window.AttStorageView) await AttStorageView.init(render, true);
				if (window.AttForget) await AttForget.init(render, true);
				// WHAT: Deleted History saves (deleted-saves.js): data/deleted-saves.json when served, else browser storage.
				if (window.AttDeletedSaves) await AttDeletedSaves.init(render, true);
				if (window.AttReported) await AttReported.init(render, true);
				// WHAT: Estimate accuracy record in the project folder (data/estimate-accuracy.json, accuracy.js).
				if (window.AttAccuracy) await AttAccuracy.init(null, true);
					await pollServer();
					render();
					setInterval(pollServer, 5000);
					// WHAT: Release check now and every hour (the server itself asks GitHub at most every 6 hours).
					checkRelease();
					setInterval(checkRelease, 3600 * 1000);
					return;
				}
			} catch (e) { /* not serve.py — fall through to file picking */ }
		}
		for (const tab of TABS) {
			try {
				const handle = window.indexedDB ? await idbGet(tab.id) : null;
				if (handle) {
					state.tabs[tab.id].handle = handle;
					await readHandle(tab.id, false);
				}
			} catch (e) {
				state.tabs[tab.id].error = e.message;
			}
		}
		await AttTalentView.init(render, false);
		await AttCraftView.init(render, false);
				if (window.AttStorageView) await AttStorageView.init(render, false);
				if (window.AttForget) await AttForget.init(render, false);
				// WHAT: Deleted History saves (deleted-saves.js): data/deleted-saves.json when served, else browser storage.
				if (window.AttDeletedSaves) await AttDeletedSaves.init(render, false);
				if (window.AttReported) await AttReported.init(render, false);
				// WHAT: Estimate accuracy record (accuracy.js), browser storage only without the server.
				if (window.AttAccuracy) await AttAccuracy.init(null, false);
		render();
	})();
})();
