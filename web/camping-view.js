// camping-view.js — the Camping page (Forever tab): which characters camp, at which rare, with its drops and spawn map.
//
// WHAT: One card per Camping character (level, class, last logout zone, spot, "parked" / "on the way"), a box to add
//       a character, up to five recommended rares, and a searchable list to give one a rare by hand. Choices are kept in data/camping.json through
//       serve.py (the browser's storage as fallback). The rules live in camping.js; the spawn map, /way line and Copy
//       button are the hunting panel's (hunt-view.js).
// WHY:  PRD-004, issue #26: unused alts can wait where a rare spawns that drops something worth selling, and the player
//       wants to see at a glance who is parked where. No timers or reminders, on purpose.

(function (root) {
	'use strict';

	const inNode = typeof module !== 'undefined' && module.exports;
	const Store = inNode ? require('./store.js') : root.AttStore;
	const C = inNode ? require('./camping.js') : root.AttCamping;
	const H = inNode ? require('./hunting.js') : root.AttHunting;
	const disk = Store.create({ api: '/api/camping', key: 'attsum.camping' });

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	// WHAT: hunt-view.js, looked up when used. WHY: Node tests of this file can stand in for it.
	const HV = () => root.AttHuntView;

	let data = C.clean(null);
	let rerender = () => {};
	// WHAT: Page state, not saved: unfolded cards, the character a rare is being picked for, whether from the recommended
	//       ones or from all, whether those still need looking up, the search text and the rare looked at. WHY: Kept here because every new game save redraws the whole page.
	const ui = { unfolded: new Set(), picking: null, recommend: false, fetch: false, find: '', look: null, market: null };
	let last = null;   // what the newest html() was built from: camping.js's ctx { data, chars, rares, zones } and the kills

	let served = false;   // serve.py answers this page; without it nothing can be looked up
	// WHAT: Loads the choices (project folder when served, else the browser's copy).
	async function init(renderFn, server) {
		rerender = renderFn || rerender;
		served = !!server;
		data = C.clean(await disk.load(server));
	}
	// WHAT: Keeps a changed set of choices, then redraws. WHY: The page shows whether saving failed.
	function keep(next) {
		data = next;
		disk.save(data, () => rerender());
	}

	// ---------------------------------------------------------------------------------------------
	// Wowhead details (level, spawn points) of the rares on screen
	// ---------------------------------------------------------------------------------------------

	const asked = new Set();   // NPC numbers asked for since the page opened
	let busy = 0, lookupError = null;

	// WHAT: Looks up rares not known yet, each once, then redraws.
	// WHY:  Only the rares on screen: the rest comes from fetchDetails below. Each once, because every redraw comes through here
	//       and an unreachable site must not be asked again and again; "Try again" clears the list.
	async function lookUp(npcs) {
		const todo = [...new Set(npcs)].filter(n => n && !asked.has(n) && !HV().npcInfo(n));
		if (!todo.length) return;
		todo.forEach(n => asked.add(n));
		busy++;
		try {
			await HV().lookupNpcs(todo);
			// WHAT: serve.py answers without an entry when Wowhead can't be reached.
			lookupError = todo.some(n => !HV().npcInfo(n)) ? 'Wowhead didn\'t answer' : null;
		} catch (e) { lookupError = e.message; }
		busy--;
		rerender();
	}
	// WHAT: Whether to offer "Try again": a rare asked for above is still unknown, and Wowhead may be asked now.
	// WHY:  The background lookup often finds it later, and during a pause the progress line already says when it goes on.
	const failedStill = () => !!lookupError && !back.retry && (!asked.size || [...asked].some(n => !HV().npcInfo(n)));
	// WHAT: Wowhead's level line for a rare, '' while unknown. WHY: camping.js takes the text and does no lookups itself.
	const infoOf = npc => { const m = npc && HV().npcInfo(npc); return (m && m.info) || ''; };

	// WHAT: The background lookup: the helper's last answer ({ at, retry }), or why there is none.
	//       `sent` = the numbers in the last answered list.
	const back = { at: 0, retry: 0, old: false, asking: false, sent: new Set() };

	// WHAT: Tells serve.py which rare details and drop chances to fetch, most wanted first, and takes over the new ones.
	//       app.js calls it every 15 seconds on every page; `shown` = the Camping page is on screen.
	// WHY:  Issue #28. serve.py does the asking, slowly, and stops when these calls stop. Only with a Camping character:
	//       a player who doesn't use the page shouldn't send Wowhead hundreds of questions.
	async function fetchDetails(model, shown) {
		if (!served || back.asking || !model) return;
		const ctx = context(model);
		if (!ctx.chars.some(c => data.chars[c.key]) || !ctx.rares.length) return;
		const order = C.lookupOrder(ctx, infoOf).flatMap(r => (r.npc ? ['n' + r.npc] : []).concat(r.drops.map(d => 'i' + d.id)));
		// WHAT: A number that wasn't in the last list: ask for everything saved, not only what is new since then.
		// WHY:  Its details may have been saved long ago; the page would wait for them until reloaded.
		const since = order.every(k => back.sent.has(k)) ? back.at : 0;
		back.asking = true;
		try {
			const res = await fetch('/api/rare-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body: JSON.stringify({ order, since }) });
			// WHAT: 404 = the running server predates this page. Another failure: nothing changes, the next call tries again.
			back.old = res.status === 404;
			if (res.ok) {
				const got = await res.json();
				back.at = got.at; back.retry = got.retry; back.sent = new Set(order);
				HV().remember(got);
			}
		} catch (e) { /* WHY: The server stopped; the toolbar's light and banner already say so. */ }
		back.asking = false;
		if (shown) showNews(model);
	}

	// WHAT: Auction prices: `by` = { Alliance: { day, asOf, items, error }, Horde: ... } as camping.js reads them, `key` = the
	//       request they answer, `at` = when they were asked for; `guess` = region and realm type the game files suggest.
	const market = { by: null, key: '', at: 0, asking: false, error: null, guess: null };
	const PRICES_AGAIN = 10 * 60 * 1000;

	// WHAT: Gets the prices of every rare drop for the factions that camp, once the player has confirmed the auction house.
	//       app.js calls it with fetchDetails; it asks again when the choice, the drops or the date changes or the last
	//       request failed, else every 10 min.
	// WHY:  Issue #29. serve.py decides whether to download (once a day per house); asking it now and then is how a new day,
	//       or a retry after a failure, reaches a page that stays open.
	async function fetchPrices(model, shown) {
		if (!served || market.asking || !model) return;
		if (!data.market) return suggestMarket(shown);
		const ctx = context(model), items = [...new Set(ctx.rares.flatMap(r => r.drops.map(d => d.id)))];
		const factions = ['Alliance', 'Horde'].filter(f => ctx.chars.some(c => data.chars[c.key] && c.faction === f));
		if (!factions.length || !items.length) return;
		const body = JSON.stringify(Object.assign({}, data.market, { factions: factions.map(f => f.toLowerCase()), items }));
		const key = new Date().toDateString() + body;
		if (key === market.key && Date.now() - market.at < PRICES_AGAIN) return;
		// WHAT: Whether the player still wants the auction house this request is for.
		const house = data.market, current = () => data.market && data.market.region === house.region && data.market.type === house.type;
		let by = null, error = null;
		market.asking = true;
		try {
			const res = await fetch('/api/auction-prices', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AttSum': '1' }, body });
			error = res.ok ? null : res.status === 404 ? 'the dashboard server is older than this page; stop it and start it again' : `the dashboard server answered ${res.status}`;
			if (res.ok) {
				const got = await res.json();
				by = Object.fromEntries(factions.map(f => [f, got[f.toLowerCase()]]));
			}
		} catch (e) { error = 'the dashboard server didn\'t answer'; }
		market.asking = false;
		// WHAT: Another house was chosen meanwhile: drop this answer and ask for that one.
		// WHY:  These prices would be shown as the new house's, and its own request was skipped while this one ran.
		if (!current()) return fetchPrices(model, shown);
		market.error = error;
		// WHAT: Only an answer starts the 10 minutes. WHY: After an error the player restarts the helper and expects the
		//       page to notice; asking the helper again costs nothing (it limits the downloads itself).
		if (by) { market.by = by; market.key = key; market.at = Date.now(); }
		if (shown) showNews(model);
	}
	// WHAT: Asks what the game files say about the region and realm type, until the helper has answered once.
	// WHY:  Suggested, never assumed (PRD-004). Without an answer the player picks both.
	async function suggestMarket(shown) {
		if (market.guess) return;
		market.guess = {};
		try {
			const res = await fetch('/api/market-guess');
			market.guess = res.ok ? await res.json() : null;
		} catch (e) { market.guess = null; }
		// WHY: Without an answer nothing changed, and a redraw every 15 seconds would get in the player's way.
		if (shown && market.guess) rerender();
	}

	// WHAT: Redraws the page only when something on it changed; otherwise just the progress line.
	// WHY:  Details come in every few seconds for half an hour. Redrawing each time would zoom an opened map back in and
	//       undo a text selection, mostly for rares that aren't on screen. While the player is typing a limit or has a
	//       list open, a redraw would throw that away, so it waits for the next call.
	function showNews(model) {
		html(model);
		const line = document.getElementById('cp-progress'), on = document.activeElement;
		const choosing = !!on && (['cp-add', 'cp-region', 'cp-type'].includes(on.id) || isLimitBox(on));
		if (!line || (drawn !== onScreen && !choosing)) rerender();
		else line.textContent = progressText();
	}

	// WHAT: Whether an element is one of the page's number boxes.
	const isLimitBox = el => !!(el.dataset && (el.dataset.cpMargin || el.dataset.cpLimit));

	// WHAT: "Looking up 214 of 331 rares…", when Wowhead is asked again after a pause, or '' when all is known.
	function progressText() {
		if (!served || !last || !last.chars.some(c => last.data.chars[c.key])) return '';
		if (back.old) return 'The dashboard server is older than this page and can\'t look up the remaining rares: press Stop on the toolbar and start Start Dashboard.cmd again.';
		// WHAT: Before the helper's first answer. WHY: What it already has saved would be counted as missing.
		if (!back.at) return last.rares.length ? 'Checking which rares still need looking up…' : '';
		const todo = last.rares.filter(r => (r.npc && !HV().npcInfo(r.npc)) || r.drops.some(d => (HV().itemSource(d.id) || {}).vendor === undefined)).length;
		if (!todo) return '';
		const n = `${todo} of ${last.rares.length} rares`;
		if (back.retry > 0) return `Wowhead isn't answering, so looking up ${n} is paused until about ${new Date(Date.now() + back.retry * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
		return `Still looking up ${n} (level, spawn points, drop chances, vendor prices), a few seconds apart. New details appear here by themselves while the dashboard is open.`;
	}

	// ---------------------------------------------------------------------------------------------
	// HTML
	// ---------------------------------------------------------------------------------------------

	// WHAT: "level 12" or "level 50 elite" from { level, elite }. WHY: The search list, the recommendations and the cards
	//       must word it the same way.
	const levelWords = l => `level ${l.level}${l.elite ? ' elite' : ''}`;
	// WHAT: A spot's name: its rare's, or what was saved with it when the rare isn't in the item database any more.
	const spotName = (spot, rare) => (rare ? C.rareName(rare) : spot.name || 'NPC ' + spot.npc);

	// WHAT: "level 12", "level 50 elite", "level unknown" or "looking up…" for a rare.
	function levelText(npc) {
		const l = C.levelOf(infoOf(npc));
		if (l) return levelWords(l);
		return busy && npc && !HV().npcInfo(npc) ? 'looking up the level…' : 'level unknown';
	}

	// WHAT: One amber line per warning. WHY: The picker and the card must show the same warnings the same way.
	const warningsHtml = list => list.map(w => `<p class="cp-warn">⚠ ${esc(w)}</p>`).join('');

	// WHAT: A drop's chance as the page words it: Wowhead's expected kills, the player's own rate, or "chance unknown".
	// WHY:  Issue #28's rule (camping.js dropChance); the reader sees which of the two it is.
	function chanceText(rare, d, stats) {
		const c = C.dropChance(rare, d.id, HV().itemSource(d.id), stats);
		if (!c) return 'chance unknown';
		if (!c.own) return H.oddsText(c.pct, stats ? stats.k : 0, stats && stats.d[d.id]);
		return `chance from your own kills: ${c.pct >= 10 ? Math.round(c.pct) : Number(c.pct.toFixed(1))}%`;
	}

	// WHAT: "10g 90s per kill" for a value from camping.js spotValue; "at least" when a drop's chance or vendor price is missing.
	// WHY:  "0c per kill" would read as worthless when the vendor prices just haven't been looked up yet.
	function perKill(v) {
		if (v.copper == null) return 'value unknown';
		if (!v.copper && v.pending) return 'value not looked up yet';
		return `${v.unknown || v.pending ? 'at least ' : ''}${C.moneyText(v.copper)} per kill`;
	}
	// WHAT: The same for a rare and a character, '' while there are no prices for its auction house.
	const worthText = (ch, rare) => (rare && C.hasPrices(last, ch) ? perKill(C.spotValue(last, ch, rare, HV().itemSource)) : '');

	// WHAT: "today", "yesterday" or "4 days ago" for a date like 2026-12-26.
	function daysAgo(day) {
		const now = new Date(), n = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.parse(day)) / 86400000);
		return n < 1 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
	}
	// WHAT: Where an auction price comes from. WHY: Issue #30: the page names the source, and a scan can be weeks old.
	function sourceText(l, newest) {
		if (l.from === 'scan') return `your Auctionator scan${l.day ? ', ' + daysAgo(l.day) : ''}`;
		return `${l.from === 'median' ? '14-day median' : '7-day average'}, AzerothAuctions${l.day < newest ? `, last listed ${daysAgo(l.day)}` : ''}`;
	}

	// WHAT: What a drop is worth and where that comes from. `newest` = the newest day with prices.
	// WHY:  PRD-004 story 25: the player can check the number. A listed drop that misses a limit shows its price too, so it's
	//       clear why it counts for so little.
	function valueText(v, newest) {
		const l = v.listed, sold = !l || l.sales == null ? 'sales unknown' : `${l.sales >= 10 ? Math.round(l.sales) : Number(l.sales.toFixed(1))} sold a day`;
		if (v.from === 'auction') return `Auction house: ${C.moneyText(l.price)}, ${sold} (${sourceText(l, newest)})`;
		const vendor = v.from ? `vendor price ${C.moneyText(v.copper)} (Wowhead)` : v.pending ? 'vendor price not looked up yet' : 'no vendor price known';
		if (!l) return `Not on the auction house: ${vendor}`;
		return `Counts at ${v.from ? vendor : `0 (${vendor})`}: listed at ${C.moneyText(l.price)}, ${sold}, ${l.sales == null ? 'so not counted' : 'below your limits'} (${sourceText(l, newest)})`;
	}

	// WHAT: The credit the price site asks for. WHY: Its terms: readable, with a link, wherever the prices are shown.
	const CREDIT = 'Data: <a href="https://azerothauctions.com" target="_blank" rel="noopener">AzerothAuctions</a>';

	// WHAT: A rare's drops with their chance, value and the player's own counts, then its spawn map and /way line.
	function rareHtml(rare, ch) {
		const stats = H.killStats(last.kills, { npc: rare.npc, mob: rare.name || '' }, null);
		const slots = root.AttSets && root.AttSets.SLOT_LABEL;
		const priced = C.hasPrices(last, ch), worth = C.spotValue(last, ch, rare, HV().itemSource);
		const drops = worth.drops.map(({ drop: d, value }) => {
			const rate = H.rateText(stats, d.id);
			return `<li><span style="color:${HV().qColor(d.q)}">${esc(d.n || 'Item ' + d.id)}</span>` +
				`<span class="hp-slot">${esc((slots && slots[d.e]) || d.e || '')}${d.rl ? ` · needs ${esc(d.rl)}` : ''}</span>` +
				(rate ? `<span class="hp-rate">${esc(rate)}</span>` : '') + `<span class="hp-rate hp-odds">${esc(chanceText(rare, d, stats))}</span>` +
				(priced ? `<span class="hp-rate">${esc(valueText(value, last.prices[ch.faction].day))}</span>` : '') + `</li>`;
		}).join('');
		const since = last.kills && last.kills.since ? ' since ' + new Date(last.kills.since * 1000).toLocaleDateString() : '';
		return `<div class="hp-group cp-rare"><div><p class="hp-info">${stats ? `Killed ${stats.k}×, counted by the addon${esc(since)}` : 'No kills counted by the addon yet'}</p>` +
			`<ul>${drops}</ul>` + (priced ? `<p class="cp-worth"><b>Average: ${esc(perKill(worth))}</b>${worth.unknown ? ` · ${worth.unknown} drop${worth.unknown === 1 ? '' : 's'} with an unknown chance not counted` : ''}${worth.pending ? ` · ${worth.pending} vendor price${worth.pending === 1 ? '' : 's'} still to look up` : ''} · ${CREDIT}</p>` : '') +
			`</div><div>${HV().mapHtml({ npc: rare.npc, mob: C.rareName(rare) }, busy > 0) || '<p class="hp-hint">No spawn map: this rare\'s NPC number isn\'t known.</p>'}</div></div>`;
	}

	// WHAT: Where to sell one drop and for how much, as one sentence part. `priced` = there are auction prices for the character.
	// WHY:  User report (2026-12-31): the summary must name what to sell and what to expect for it. An item that misses the
	//       limits goes to a vendor, but its auction price stays visible so the player can decide otherwise.
	function sellText(value, priced) {
		const l = value.listed;
		if (value.from === 'auction') return `sell it on the auction house for about <b class="cp-gold">${esc(C.moneyText(l.price))}</b>`;
		const vendor = value.from ? `sell it to a vendor for <b class="cp-gold">${esc(C.moneyText(value.copper))}</b>`
			: value.pending ? 'its vendor price isn\'t looked up yet' : 'no vendor price is known';
		if (l) return `${vendor}; on the auction house it is listed at ${esc(C.moneyText(l.price))}, ${l.sales == null ? 'but how often it sells there isn\'t known' : `with about ${esc(l.sales >= 10 ? Math.round(l.sales) : Number(l.sales.toFixed(1)))} sold a day`}`;
		return vendor + (priced ? '; no auction house price is known' : '');
	}

	// WHAT: In plain words: what the rare is, why to wait for it, and what to do next. `state` = camping.js status() of an
	//       assigned rare, null while it is only being looked at.
	// WHY:  User report (2026-12-31): the drops, map and /way line alone didn't say what camping is or what to do with them.
	function guideHtml(ch, rare, state) {
		const name = esc(C.rareName(rare)), zone = esc(C.rareZone(rare, last.zones)), who = esc(ch.name);
		const map = rare.npc && HV().npcInfo(rare.npc);
		// WHAT: Whether mapHtml shows dots and a /way line. WHY: The steps must not point at something that isn't there.
		const dots = !!(map && map.zone && map.coords && map.coords.length);
		const priced = C.hasPrices(last, ch), worth = C.spotValue(last, ch, rare, HV().itemSource);
		// WHAT: The most valuable drop first. WHY: It is the reason to wait here.
		const sell = worth.drops.slice().sort((a, b) => b.value.copper - a.value.copper).map(({ drop: d, value }) =>
			`<li><b style="color:${HV().qColor(d.q)}">${esc(d.n || 'Item ' + d.id)}</b>: ${sellText(value, priced)}</li>`).join('');
		// WHAT: The average counts how rarely things drop; left out when it would be 0 or unknown. WHY: A price alone reads as
		//       what every kill brings.
		const average = worth.copper ? `<p>Not every kill drops something to sell. On average, expect <b class="cp-gold">${esc(perKill(worth))}</b>${priced ? '' : ' at vendor prices'}.</p>` : '';
		const load = priced || !served ? '' : data.market ? '<p>Auction house prices aren\'t loaded yet.</p>'
			: '<p>The auction house may pay more: press <b>Load prices</b> at the top of the page to see.</p>';
		const steps = [];
		if (!state) steps.push(`Press <b>Assign</b> to give ${who} this rare.`);
		if (state !== 'parked') {
			steps.push(`Take ${who} to ${zone}${dots ? ' and stop near one of the dots on the map: the rare can appear at any of them. The <b>/way</b> line sets a waypoint there (needs the TomTom addon)' : ''}.`);
			steps.push(`Log out there. This page then shows ${who} as <b>parked</b>.`);
		} else if (dots) {
			// WHY: "Parked" only means the zone, and a city counts as the zone around it: Ironforge is parked for Dun Morogh.
			steps.push(`If ${who} isn't near the dots on the map yet, go there first. The <b>/way</b> line sets a waypoint there (needs the TomTom addon).`);
		}
		steps.push(`Whenever you like, log in and look for ${name}${dots ? ' around the dots' : ''}. If it is there, kill it, loot it and sell what it dropped as listed above. If not, try again another time.`);
		steps.push(`Log ${who} out in the same place again.`);
		return `<div class="cp-guide"><p><b>${name}</b> is a rare enemy in ${zone}: it isn't always there, so ${who} waits near it.</p>` +
			`<b>What it can drop, and where to sell it</b><ul>${sell}</ul>${average}${load}` +
			`<b>${state === 'parked' ? `${who} is parked in the zone. What to do now` : 'What to do'}</b><ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol></div>`;
	}

	const RESULTS_MAX = 50;
	// WHAT: The search results: up to 50 rares, each a button that shows the rare before it is assigned.
	function resultsHtml() {
		const hits = C.search(last.rares, ui.find, last.zones);
		if (!hits.length) return `<p class="cp-hint">No rare matches "${esc(ui.find.trim())}".</p>`;
		return hits.slice(0, RESULTS_MAX).map(r => {
			const l = C.levelOf(infoOf(r.npc));
			return `<button class="cp-hit${ui.look === r.key ? ' on' : ''}" data-cp-look="${esc(r.key)}"><b>${esc(C.rareName(r))}</b>` +
				`<span>${esc(C.rareZone(r, last.zones))}${l ? ' · ' + levelWords(l) : ''}</span></button>`;
		}).join('') + (hits.length > RESULTS_MAX ? `<p class="cp-hint">${hits.length - RESULTS_MAX} more; type to narrow the list.</p>` : '');
	}

	// WHAT: The recommended rares, each with its own Assign button, and why there are fewer than five.
	// WHY:  PRD-004: a short list and one click. While levels are being looked up the list can still grow, so it says so
	//       and leaves the reasons for when it is complete.
	function recommendedHtml(ch) {
		const { picks, reasons, guessed } = C.suggest(last, ch, infoOf, HV().itemSource);
		return picks.map(p => `<div class="cp-pickrow"><button class="cp-hit${ui.look === p.rare.key ? ' on' : ''}" data-cp-look="${esc(p.rare.key)}"><b>${esc(C.rareName(p.rare))}</b>` +
			`<span>${p.value ? `<b class="cp-gold">${esc(perKill(p.value))}</b> · ` : ''}${levelWords(p)} · ${esc(C.rareZone(p.rare, last.zones))}${p.distance ? ' · ' + p.distance : ''}</span></button>` +
			`<button data-cp-assign="${esc(p.rare.key)}" title="Assign to ${esc(ch.name)}">Assign</button></div>`).join('') +
			(!picks.length && !busy ? '<p class="cp-hint"><b>No rare to recommend right now.</b></p>' : '') +
			(busy ? '<p class="cp-hint">Looking up the levels of the rares there…</p>' : reasons.map(r => `<p class="cp-hint">${esc(r)}</p>`).join('')) +
			// WHAT: Shown whatever the list's length. WHY: The visited zones are only worked out so far (issue #31).
			(guessed ? '<p class="cp-hint" title="The current addon saves every zone a character has been to when it logs out">Log in once for more suggestions.</p>' : '');
	}

	// WHAT: The picker inside a character's card: the recommended rares or the search on the left, the rare looked at (with warnings) on the right.
	function pickerHtml(ch) {
		const rare = last.rares.find(r => r.key === ui.look);
		let side = '<p class="cp-hint">Pick a rare to see its drops, spawn map and any warnings.</p>';
		if (rare) {
			const warn = C.warnings(last, ch, { npc: rare.npc, name: rare.name }, infoOf(rare.npc));
			side = `<div class="cp-line"><b>${esc(C.rareName(rare))}</b> <span class="cp-dim">${esc(levelText(rare.npc))} · ${esc(C.rareZone(rare, last.zones))}</span>` +
				`<button class="cp-go" data-cp-assign="${esc(rare.key)}">${warn.length ? 'Assign anyway' : 'Assign'} to ${esc(ch.name)}</button></div>` + warningsHtml(warn) + guideHtml(ch, rare, null) + rareHtml(rare, ch);
		}
		const key = esc(ch.key);
		return `<div class="cp-pick"><div><div class="cp-line cp-modes"><button class="${ui.recommend ? 'on' : ''}" data-cp-recommend="${key}">Recommended</button>` +
			`<button class="${ui.recommend ? '' : 'on'}" data-cp-pick="${key}">All rares</button><button class="cp-go" data-cp-cancel>Close</button></div>` +
			(ui.recommend ? `<div class="cp-hits">${recommendedHtml(ch)}</div>`
				: `<div class="cp-line"><input type="search" id="cp-find" placeholder="Find a rare by name or zone…" value="${esc(ui.find)}"></div><div class="cp-hits" id="cp-hits">${resultsHtml()}</div>`) +
			`</div><div>${side}</div></div>`;
	}

	// WHAT: One Camping character: folded to a single line, or in full with its warnings, drops and map (or the picker).
	// WHY:  The list should show at a glance whom to log in; the details are one click away.
	function cardHtml(ch) {
		const spot = data.chars[ch.key].spot, rare = C.findRare(last.rares, spot);
		const picking = ui.picking === ch.key;
		const state = C.status(last, ch, spot);
		const key = esc(ch.key);
		const gold = worthText(ch, rare), worth = gold ? `<span class="cp-gold">${esc(gold)}</span>` : '';
		const pill = state ? `<span class="cp-state ${state === 'parked' ? 'parked' : ''}">${state}</span>` : '';
		// WHAT: A folded card is one line: character → rare, its status, and a ⚠ that names any warnings on hover.
		// WHY:  User request (2026-12-30): with many alts the page should read as a list of character-rare pairs. A card
		//       whose rare is being picked always shows in full.
		if (!picking && !ui.unfolded.has(ch.key)) {
			const list = spot ? C.warnings(last, ch, spot, infoOf(rare ? rare.npc : spot.npc)) : [];
			return `<section class="cp-card folded"><button class="cp-fold" data-cp-fold="${key}" aria-expanded="false" title="Show the whole card">` +
				`<span class="cp-caret">▸</span><span class="cp-name" style="color:${esc(ch.color)}">${esc(ch.name)}</span><span class="cp-dim">→</span>` +
				(spot ? `<b>${esc(spotName(spot, rare))}</b>` : '<span class="cp-dim">no spot yet</span>') + worth + pill +
				(list.length ? `<span class="cp-mark" title="${esc(list.join('\n'))}">⚠</span>` : '') + `</button></section>`;
		}
		let line = '<span class="cp-dim">No spot yet.</span>', warn = '';
		if (spot) {
			const npc = rare ? rare.npc : spot.npc;
			const zone = rare ? C.rareZone(rare, last.zones) : (last.zones.byId[spot.map] || {}).name || 'zone unknown';
			line = `<b>${esc(spotName(spot, rare))}</b> <span class="cp-dim">${esc(levelText(npc))} · ${esc(zone)}</span>${worth}`;
			warn = warningsHtml(C.warnings(last, ch, spot, infoOf(npc)));
			if (!rare && last.rares.length) warn += warningsHtml(['This rare isn\'t in the item database any more.']);
		}
		return `<section class="cp-card"><div class="cp-line"><button class="cp-fold" data-cp-fold="${key}" aria-expanded="true" title="Fold to one line">` +
			`<span class="cp-caret">▾</span><span class="cp-name" style="color:${esc(ch.color)}">${esc(ch.name)}</span></button>` +
			`<span class="cp-dim">Level ${esc(ch.level == null ? '?' : ch.level)} ${esc(ch.raw && ch.raw.class)} · last logout: ${esc(C.logoutText(ch, last.zones))}</span>` +
			pill +
			`<button class="cp-stop" data-cp-stop="${key}" title="Takes ${esc(ch.name)} off this page${spot ? ' and frees the spot' : ''}">Stop camping</button></div>` +
			`<div class="cp-line">${line}<span class="cp-acts">` +
			(last.rares.length && !picking ? `<button class="cp-rec" data-cp-recommend="${key}">Recommend</button><button data-cp-pick="${key}">${spot ? 'Change' : 'Choose a rare'}</button>` : '') +
			(spot ? `<button data-cp-clear="${key}">Clear</button>` : '') + `</span></div>` +
			warn + (picking ? pickerHtml(ch) : rare ? guideHtml(ch, rare, state) + rareHtml(rare, ch) : '') + `</section>`;
	}

	// WHAT: What camping.js works on, from a model: { data, chars, rares, zones }, the kills, and rares without a name yet.
	//       `model` holds only shown characters: app.js took out forgotten ones and buildModel ignored ones.
	function context(model) {
		const chars = model.chars, zones = C.zoneIndex(chars.map(c => c.raw));
		const items = model.itemDB && model.itemDB.items;
		// WHAT: Names of rares the item database only has numbers for. WHY: They join rares known by name, and can be found.
		const names = {};
		const nameless = [];
		for (const r of C.rareList(items, zones)) if (!r.name) { const m = HV().npcInfo(r.npc); if (m && m.name) names[r.npc] = m.name; else nameless.push(r.npc); }
		return { data, chars, zones, prices: market.by, kills: model.kills, rares: C.rareList(items, zones, names), nameless };
	}

	// WHAT: The page's HTML without the progress line: as built last, and as put on screen last (showNews compares them).
	let drawn = '', onScreen = '';
	// WHAT: The page, with the progress line on top.
	function html(model) {
		drawn = bodyHtml(model);
		return `<div class="cp"><p class="cp-hint" id="cp-progress">${progressText()}</p>${drawn}</div>`;
	}
	function bodyHtml(model) {
		noteFocus();
		last = context(model);
		const { chars, zones, nameless } = last;
		const camping = chars.filter(c => data.chars[c.key]).sort((a, b) => a.name.localeCompare(b.name));
		const free = chars.filter(c => !data.chars[c.key]).sort((a, b) => a.name.localeCompare(b.name));
		if (ui.picking && !(camping.some(c => c.key === ui.picking) && last.rares.length)) ui.picking = null;

		const looked = ui.picking && last.rares.find(r => r.key === ui.look);
		lookUp(nameless.concat(camping.map(c => data.chars[c.key].spot).filter(Boolean).map(s => (C.findRare(last.rares, s) || s).npc), looked ? looked.npc : [], unknownNearby(camping)));

		const noRares = last.rares.length ? '' : `<div class="empty"><h2>No rares yet</h2><p>Rares appear here after an item scan: in game, open the ` +
			`addon's window (minimap button) and press <b>Scan items</b>, or type <code>/gah scanitems</code>. When it finishes, log out or ` +
			`<code>/reload</code> so the game saves it.</p></div>`;
		const parked = camping.filter(c => C.status(last, c, data.chars[c.key].spot) === 'parked').length;
		return `<div class="cp-line cp-top"><select id="cp-add"><option value="">Add a Camping character…</option>` +
			free.map(c => `<option value="${esc(c.key)}">${esc(c.name)} (level ${esc(c.level == null ? '?' : c.level)} ${esc(c.raw && c.raw.class)}, ${esc(c.faction)})</option>`).join('') + `</select>` +
			`<span class="cp-dim">${camping.length ? `${camping.length} camping, ${parked} parked. ` : ''}Log a character out in its rare's zone and it shows as parked.</span>` +
			(camping.length > 1 ? `<span class="cp-acts"><button data-cp-all="fold">Collapse all</button><button data-cp-all="unfold">Expand all</button></span>` : '') + `</div>` +
			(camping.length ? marginsHtml() + (served ? marketHtml() : '') : '') +
			(disk.error ? `<p class="error">${esc(disk.error)}</p>` : '') +
			(failedStill() ? `<p class="cp-hint">Couldn't look up every rare's level and map (${esc(lookupError)}). <button data-cp-retry>Try again</button></p>` : '') +
			(HV().scanHintHtml ? HV().scanHintHtml(model) : '') + noRares +
			(camping.length ? camping.map(cardHtml).join('') : last.rares.length ? `<p class="cp-hint">No Camping characters yet. Add an alt you aren't levelling, then choose the rare it should wait for.</p>` : '');
	}

	// WHAT: The rares to look up for an opened Recommended list: up to 40 without a level, once per opening.
	// WHY:  Without a level a rare can't be recommended. 40 is one request to serve.py; the rest waits for
	//       the slow lookup (fetchDetails), so one click never sends hundreds of questions to Wowhead.
	function unknownNearby(camping) {
		const ch = ui.fetch && ui.recommend && camping.find(c => c.key === ui.picking);
		if (!ch) return [];
		ui.fetch = false;
		return C.reachable(last, ch).rares.map(r => r.npc).filter(n => n && !HV().npcInfo(n)).slice(0, 40);
	}

	// WHAT: The two level limits behind "easy to kill". WHY: PRD-004: the player can loosen or tighten them.
	function marginsHtml() {
		const box = kind => `<input type="number" min="0" max="60" id="cp-margin-${kind}" data-cp-margin="${kind}" value="${data.margins[kind]}">`;
		return `<div class="cp-line cp-margins cp-dim">Easy to kill means at least ${box('normal')} levels below the character for a rare, ${box('elite')} for an elite.</div>`;
	}

	// WHAT: The auction house to take prices from, the two price limits, and how old the prices are.
	// WHY:  PRD-004 stories 20, 26, 27 and 29. Until the player confirms the auction house nothing is downloaded, so its
	//       button says what it does.
	function marketHtml() {
		const chosen = data.market, pre = chosen || ui.market || market.guess || {};
		const list = (id, names, on, title) => `<select id="${id}" title="${title}"><option value="">${title}…</option>` +
			Object.entries(names).map(([k, n]) => `<option value="${k}"${k === on ? ' selected' : ''}>${n}</option>`).join('') + `</select>`;
		const box = (kind, step) => `<input type="number" min="0" step="${step}" id="cp-limit-${kind}" data-cp-limit="${kind}" value="${data.limits[kind]}">`;
		const where = `<div class="cp-line cp-margins cp-dim">${chosen ? 'Prices from' : 'To rank by gold per kill, confirm where you play:'} ${list('cp-region', C.REGIONS, pre.region, 'Region')} ` +
			`${list('cp-type', C.REALM_TYPES, pre.type, 'Realm type')}` + (chosen ? ` ${pricesText()}` :
			` <button data-cp-market>Load prices</button> Your computer then downloads them once a day from AzerothAuctions; nothing about you is sent.` +
			(market.guess && (market.guess.region || market.guess.type) && !ui.market ? ' Suggested from your game files.' : '')) + `</div>`;
		return where + (chosen ? `<div class="cp-line cp-margins cp-dim">A drop counts at its auction price from ${box('sales', 1)} sales a day and an average of ${box('gold', 'any')} gold; below that at its vendor price.</div>` : '');
	}
	// WHAT: "Asking prices of 12/30/2026, before the auction house's cut", with the credit, or what went wrong.
	function pricesText() {
		const houses = Object.entries(market.by || {}), day = houses.map(([, h]) => h.asOf).filter(Boolean).sort()[0];
		const errors = market.error ? [market.error] : houses.filter(([, h]) => h.error).map(([f, h]) => `${f}: ${h.error}`);
		const date = day && new Date(day).toLocaleDateString();
		return (day ? `<span>Asking prices of ${esc(date)}, smoothed over several days, before the auction house's cut. ${CREDIT}</span>` : errors.length ? '' : '<span>Loading prices…</span>') +
			(errors.length ? `<span class="cp-warn">⚠ Couldn't update the prices (${esc(errors.join('; '))}). ${day ? `The ones of ${esc(date)} stay in use.` : 'Spots are ordered by level until it works.'}</span>` : '');
	}

	// WHAT: Remembers the caret and the list's scroll position before the page is replaced; afterRender puts them back.
	// WHY:  A new save or a finished lookup redraws the page, which must not interrupt typing.
	let focus = null, marginFocus = null;
	function noteFocus() {
		// WHAT: Also a level limit box. WHY: Each step with the arrow keys redraws the page.
		const on = document.activeElement;
		marginFocus = on && isLimitBox(on) ? on.id : null;
		const box = document.getElementById('cp-find'), hits = document.getElementById('cp-hits');
		focus = box ? { typing: document.activeElement === box, caret: box.selectionStart, scroll: hits ? hits.scrollTop : 0 } : null;
	}
	function afterRender() {
		onScreen = drawn;
		if (marginFocus && document.getElementById(marginFocus)) document.getElementById(marginFocus).focus();
		const box = document.getElementById('cp-find'), hits = document.getElementById('cp-hits');
		if (!box) return;
		if (focus && hits) hits.scrollTop = focus.scroll;
		// WHAT: Also focused when the picker has just opened, so the player can type straight away.
		if (!focus || focus.typing) { box.focus(); if (focus) box.setSelectionRange(focus.caret, focus.caret); }
	}

	// ---------------------------------------------------------------------------------------------
	// Events (delegated from app.js); return true when the page must be redrawn
	// ---------------------------------------------------------------------------------------------

	// WHAT: Opens the rare list for a character (null closes it). Its card stays unfolded afterwards.
	// WHY:  Right after assigning, the player wants the map and /way line.
	function pick(key, recommend) {
		if (key) ui.unfolded.add(key);
		Object.assign(ui, { picking: key, recommend: !!recommend, fetch: !!recommend, find: '', look: null });
	}

	// WHAT: Every button on the page. WHY: The page's HTML is replaced on each redraw, so app.js passes all clicks here.
	function handleClick(target) {
		const at = name => target.closest && target.closest(`[data-cp-${name}]`);
		let b;
		if ((b = at('fold'))) {
			const k = b.dataset.cpFold;
			// WHAT: Folding the card whose rare is being picked also closes its picker. WHY: It would stay unfolded otherwise.
			if (ui.picking === k) { pick(null); ui.unfolded.delete(k); } else if (!ui.unfolded.delete(k)) ui.unfolded.add(k);
			return true;
		}
		if ((b = at('all'))) {
			pick(null);
			ui.unfolded = new Set(b.dataset.cpAll === 'unfold' ? Object.keys(data.chars) : []);
			return true;
		}
		if ((b = at('stop'))) { ui.unfolded.delete(b.dataset.cpStop); keep(C.unflag(data, b.dataset.cpStop)); return true; }
		if ((b = at('clear'))) { keep(C.clearSpot(data, b.dataset.cpClear)); return true; }
		if ((b = at('pick'))) { pick(b.dataset.cpPick); return true; }
		if ((b = at('recommend'))) { pick(b.dataset.cpRecommend, true); return true; }
		if (at('cancel')) { pick(null); return true; }
		if ((b = at('look'))) { ui.look = b.dataset.cpLook; return true; }
		if (at('market')) {
			const pick2 = Object.assign({}, market.guess, ui.market);
			if (pick2.region && pick2.type) keep(C.setMarket(data, pick2.region, pick2.type));
			return true;
		}
		if (at('retry')) { asked.clear(); lookupError = null; ui.fetch = ui.recommend; return true; }
		if ((b = at('assign'))) {
			const rare = last && last.rares.find(r => r.key === b.dataset.cpAssign);
			if (rare && ui.picking) { keep(C.assign(data, ui.picking, rare)); pick(null); }
			return true;
		}
		return false;
	}
	// WHAT: Another region or realm type: kept for the button before the first confirmation, used at once after it. The old
	//       house's prices go away. WHY: They would be wrong for the new one while its own are loading. The key goes too,
	//       or going back to the house asked last would count as just asked and stay on "Loading".
	function chooseMarket(part, value) {
		if (!data.market) { ui.market = Object.assign({}, market.guess, ui.market, { [part]: value || null }); return; }
		const next = Object.assign({}, data.market, { [part]: value });
		if (value) { market.by = null; market.error = null; market.key = ''; keep(C.setMarket(data, next.region, next.type)); }
	}
	// WHAT: "Add a Camping character": flags it and opens its recommended rares, the next thing to do. Also a changed
	//       level limit; a value that makes no sense is put back by the redraw.
	function handleChange(target) {
		if (target.dataset && target.dataset.cpMargin) { keep(C.setMargin(data, target.dataset.cpMargin, target.value === '' ? NaN : Number(target.value))); return true; }
		if (target.dataset && target.dataset.cpLimit) { keep(C.setLimit(data, target.dataset.cpLimit, target.value === '' ? NaN : Number(target.value))); return true; }
		if (target.id === 'cp-region' || target.id === 'cp-type') { chooseMarket(target.id === 'cp-region' ? 'region' : 'type', target.value); return true; }
		if (target.id !== 'cp-add' || !target.value) return false;
		keep(C.flag(data, target.value));
		pick(target.value, true);
		return true;
	}
	// WHAT: Typing in the search redraws only the results. WHY: The box keeps its focus and caret.
	function handleInput(target) {
		if (target.id !== 'cp-find') return false;
		ui.find = target.value;
		const hits = document.getElementById('cp-hits');
		if (hits && last) { hits.innerHTML = resultsHtml(); hits.scrollTop = 0; }
		return true;
	}

	const api = { init, html, fetchDetails, fetchPrices, afterRender, handleClick, handleChange, handleInput };
	root.AttCampingView = api;
	if (inNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
