// history.js — "History" view: progress over time, one line per character, for one ATT setting at a time.
//
// WHAT: Builds an SVG line chart from each character's snapshots (model.js historyOf: one point per save where
//       something changed), with a range switch (24 hours / 7 days / 30 days / 90 days / all), a measure switch
//       (overall % / items collected), a picker for the ATT setting the saves were made with, a clickable legend that hides and shows characters, and a hover crosshair that
//       snaps to the nearest save and lists every character's value at that moment.
// WHY:  User request ("I'm a sucker for graphs"; "make the scale grow according to the history, minutes -> days ->
//       months -> years, it's just a list of points"). The x axis is continuous time; its tick spacing is picked from
//       the visible span. Plain SVG, no chart library, so the dashboard stays zero-build. Identity is never colour
//       alone: class colours repeat (two Rogues share yellow), so a repeated class gets a dash pattern, and the legend
//       and tooltip always name the character.

(function (root) {
	'use strict';

	// WHAT: model.js (whenText: a save's date and time): required in node, the page's global in the browser.
	const Model = (typeof module !== 'undefined' && module.exports) ? require('./model.js') : root.AttModel;
	const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
	// WHAT: Dash patterns for the 1st, 2nd, 3rd... race shown (in the table's faction → race order).
	// WHY:  User request: every character of a race shares one line style, so a race reads as a family of lines;
	//       class colour still tells the characters inside a race apart. Eight patterns cover every race on Forever.
	const DASHES = ['', '7 4', '2 3', '10 3 2 3', '14 4', '4 4 1 4', '1 5', '10 2 2 2 2 2'];
	const H = 380;                                       // chart height in px (the SVG is as wide as the page)
	const M = { top: 16, right: 24, bottom: 30, left: 56 }; // margins for axis labels
	const RANGES = [['1', '24 hours'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All']];
	// WHAT: What the legend's rows can be grouped by: [saved value, button label].
	// WHY:  User request: rows per faction or per class as well as per race. The first one is the default.
	const GROUPS = [['race', 'Race'], ['faction', 'Faction'], ['class', 'Class']];

	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

	// WHAT: Saved view options per tab (range, measure, legend grouping, ATT setting, hidden characters), in localStorage.
	// WHY:  Same pattern as the table's collapse state: the chart reopens the way it was left.
	function getOpts(tabId) {
		let o = {};
		try { o = JSON.parse(localStorage.getItem('attsum.hist.' + tabId) || '{}'); } catch (e) { /* defaults */ }
		const range = RANGES.some(r => r[0] === o.range) ? o.range : 'all';
		// WHAT: Unknown or missing grouping falls back to race. WHY: Options saved before this switch have no group.
		const group = GROUPS.some(g => g[0] === o.group) ? o.group : 'race';
		return { range, measure: o.measure || 'pct', group, setting: o.setting, hidden: new Set(o.hidden || []) };
	}
	function setOpts(tabId, o) {
		localStorage.setItem('attsum.hist.' + tabId, JSON.stringify({ range: o.range, measure: o.measure, group: o.group, setting: o.setting, hidden: [...o.hidden] }));
	}

	// WHAT: "Nice" value ticks (1/2/5 × 10^n steps) covering lo..hi.
	// WHY:  Round gridline values (4.5%, 5.0%...) read far better than evenly split odd numbers.
	function niceTicks(lo, hi, count) {
		if (hi <= lo) { hi = lo + 1; }
		const raw = (hi - lo) / count;
		const mag = Math.pow(10, Math.floor(Math.log10(raw)));
		const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
		const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
		const ticks = [];
		for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
		return { ticks, lo: start, hi: end, step };
	}

	// WHAT: Candidate time-tick steps, smallest first: [unit, amount]. Minutes → hours → days → weeks → months → years.
	const TIME_STEPS = [
		['min', 1], ['min', 5], ['min', 15], ['min', 30],
		['hour', 1], ['hour', 3], ['hour', 6], ['hour', 12],
		['day', 1], ['day', 2], ['day', 7], ['day', 14],
		['month', 1], ['month', 3], ['month', 6],
		['year', 1], ['year', 2], ['year', 5], ['year', 10],
	];
	const APPROX = { min: MIN, hour: HOUR, day: DAY, month: 30.4 * DAY, year: 365.25 * DAY };

	// WHAT: Time ticks for x0..x1 (ms), aligned to local calendar boundaries (whole hours, midnights, 1st of month,
	//       1 January), with a label format suited to the step.
	// WHY:  The axis must read naturally whether the history spans an evening of play or several years.
	function timeTicks(x0, x1, maxTicks) {
		const span = x1 - x0;
		const [unit, n] = TIME_STEPS.find(([u, k]) => span / (APPROX[u] * k) <= maxTicks) || TIME_STEPS[TIME_STEPS.length - 1];
		// WHAT: First boundary at or after x0.
		const d = new Date(x0);
		if (unit === 'min') { d.setSeconds(0, 0); d.setMinutes(Math.ceil(d.getMinutes() / n) * n); }
		else if (unit === 'hour') { d.setMinutes(0, 0, 0); d.setHours(Math.ceil(d.getHours() / n) * n); }
		else if (unit === 'day') { d.setHours(0, 0, 0, 0); if (d.getTime() < x0) d.setDate(d.getDate() + 1); if (n === 7 || n === 14) { while (d.getDay() !== 1) d.setDate(d.getDate() + 1); } }
		else if (unit === 'month') { d.setHours(0, 0, 0, 0); d.setDate(1); if (d.getTime() < x0) d.setMonth(d.getMonth() + 1); while (d.getMonth() % n) d.setMonth(d.getMonth() + 1); }
		else { d.setHours(0, 0, 0, 0); d.setMonth(0, 1); if (d.getTime() < x0) d.setFullYear(d.getFullYear() + 1); while (d.getFullYear() % n) d.setFullYear(d.getFullYear() + 1); }
		const ticks = [];
		for (let guard = 0; d.getTime() <= x1 && guard < 200; guard++) {
			ticks.push(d.getTime());
			if (unit === 'min') d.setMinutes(d.getMinutes() + n);
			else if (unit === 'hour') d.setHours(d.getHours() + n);
			else if (unit === 'day') d.setDate(d.getDate() + n);
			else if (unit === 'month') d.setMonth(d.getMonth() + n);
			else d.setFullYear(d.getFullYear() + n);
		}
		// WHAT: Label: time of day for sub-day steps (with the date at midnight), "Nov 25" for days, "Nov 2026" for
		//       months, "2026" for years.
		const label = t => {
			const x = new Date(t);
			if (unit === 'min' || unit === 'hour') {
				return x.getHours() === 0 && x.getMinutes() === 0
					? x.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
					: x.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
			}
			if (unit === 'day') return x.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
			if (unit === 'month') return x.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
			return String(x.getFullYear());
		};
		// WHAT: Drop a boundary that rounding left just before x0 (e.g. 14:00 when the range starts at 14:30).
		return ticks.filter(t => t >= x0).map(t => ({ t, label: label(t) }));
	}

	// WHAT: The ATT settings the saves were made with, for the picker: [{ id, key, label, chars }], the default first: the
	//       one most characters have, then all expansions, then the newest. Saves with unknown settings come last. The mode
	//       is named only where the expansions don't tell two settings apart.
	// WHY:  User, 2026-12-31: choose the setting once and every character shows that data, instead of extra lines named
	//       after a setting. Numbers counted with other settings are still never joined (PRD-003 story 37).
	function settingsList(model) {
		const found = new Map();
		for (const ch of model.chars) {
			for (const p of ch.history || []) {
				const key = root.AttModel.settingsKey(p);
				if (!found.has(key)) found.set(key, { key, settings: p.settings, who: new Set(), last: 0 });
				const f = found.get(key);
				f.who.add(ch.key);
				f.last = Math.max(f.last, p.t);
			}
		}
		const list = [...found.values()];
		const full = f => (f.settings && f.settings.exp === 'all expansions' ? 1 : 0);
		list.sort((a, b) => (a.key === null) - (b.key === null) || b.who.size - a.who.size || full(b) - full(a) || b.last - a.last);
		return list.map(f => {
			const set = f.settings;
			const alone = set && list.filter(o => o.settings && o.settings.exp === set.exp).length === 1;
			const exp = set && set.exp[0].toUpperCase() + set.exp.slice(1);
			return { id: f.key === null ? 'unknown' : f.key, key: f.key, chars: f.who.size,
				label: !set ? 'Unknown' : alone || !set.mode ? exp : `${set.mode}, ${set.exp}` };
		});
	}

	// WHAT: The setting shown: the one picked, or the default when nothing was picked or no save has it (any more).
	const shownSetting = (list, opts) => list.find(s => s.id === opts.setting) || list[0];

	// WHAT: The chart's series: one per character with saves made with the shown setting, with colour, dash and the points
	//       inside the range.
	function buildSeries(model, opts) {
		const setting = shownSetting(settingsList(model), opts);
		const all = model.chars.filter(ch => ch.history && ch.history.length)
			.map(ch => ({ ch, points: ch.history.filter(p => root.AttModel.settingsKey(p) === setting.key) }));
		const lastT = Math.max(...all.flatMap(({ points }) => points.slice(-1).map(p => p.t)));
		const fromT = opts.range === 'all' ? -Infinity : lastT - Number(opts.range) * DAY;
		// WHAT: Race id → index of that race in display order (model.chars is already sorted faction → race).
		// WHY:  The index picks the race's dash pattern, so it stays the same for every character of the race, and on
		//       every setting: characters without a save on this one still count here.
		const raceIdx = {};
		for (const { ch } of all) if (!(raceId(ch) in raceIdx)) raceIdx[raceId(ch)] = Object.keys(raceIdx).length;
		const series = all.filter(({ points }) => points.length).map(({ ch, points }) => {
			const allPts = points.map(s => ({ t: s.t, v: opts.measure === 'pct' ? s.percent : s.progress, s }));
			const pts = allPts.filter(p => p.t >= fromT);
			// WHAT: Carry the last value from before the range in at the range's left edge (marked `carried`).
			// WHY:  Otherwise a character who last saved before the range starts mid-chart, or vanishes entirely,
			//       though its value at the left edge is known.
			const before = allPts.filter(p => p.t < fromT).pop();
			if (before) pts.unshift({ t: fromT, v: before.v, s: before.s, carried: true });
			return { ch, key: ch.key, name: ch.name, points, race: raceId(ch), color: ch.color,
				dash: DASHES[raceIdx[raceId(ch)] % DASHES.length], pts, hidden: opts.hidden.has(ch.key) };
		});
		return { series, lastT, fromT };
	}

	// WHAT: A character's race group id (faction + race token), and its display name.
	// WHY:  Faction is part of the id so a race on both sides (none on Forever, some on Retail) isn't merged.
	const raceId = ch => (ch.faction || '') + ':' + (ch.race || 'Unknown');
	const raceLabel = ch => ch.raceName || ch.race || 'Unknown';

	// WHAT: The legend's rows for the chosen grouping: [{ id, label, swatch, series }]. `swatch` is the line sample
	//       beside the row's name: the race's dash, or the class's colour. A faction has neither, so it gets none.
	// WHY:  Only the rows change, never the lines: dash = race and colour = class in every grouping. Giving a class
	//       its own dash would make all its characters look identical on the chart, since they share a colour too.
	function legendGroups(series, by) {
		const describe = {
			race: s => ({ id: s.race, label: raceLabel(s.ch), swatch: { color: 'currentColor', dash: s.dash } }),
			faction: s => ({ id: s.ch.faction || 'Neutral', label: s.ch.faction || 'Neutral', swatch: null }),
			class: s => ({ id: s.ch.classFile || s.ch.className, label: s.ch.className, swatch: { color: s.color, dash: '' } }),
		}[by];
		// WHAT: Collect by id. WHY: A class's characters are spread over the race-sorted list, not next to each other.
		const groups = new Map();
		for (const s of series) {
			const g = describe(s);
			if (!groups.has(g.id)) groups.set(g.id, { ...g, series: [] });
			groups.get(g.id).series.push(s);
		}
		const list = [...groups.values()];
		// WHAT: Classes alphabetically; races and factions keep the table's order (Alliance first).
		// WHY:  First-seen order would list classes by whichever race happens to come first, which reads as random.
		return by === 'class' ? list.sort((a, b) => a.label.localeCompare(b.label)) : list;
	}

	// WHAT: Short line sample in the series' colour and dash, for the legend and tooltip.
	const swatch = s => `<svg class="sw" width="22" height="8"><line x1="1" x2="21" y1="4" y2="4" stroke="${esc(s.color)}" stroke-width="2.5"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/></svg>`;

	// WHAT: Formats a value for the axis / tooltip in the chosen measure.
	const fmtVal = (v, measure) => measure === 'pct' ? v.toFixed(2) + '%' : Math.round(v).toLocaleString();

	// WHAT: The line under the chart listing deleted saves with Undo (deleted-saves.js), or '' without that module.
	// WHY:  PRD-003 issue #20. Looked up when drawn, so the chart still works on a page without the module.
	const deletedLine = tabId => root.AttDeletedSaves ? root.AttDeletedSaves.lineHtml(tabId) : '';

	// WHAT: Full HTML of the History view (controls, legend, SVG); geometry is stored for the hover handler.
	function html(model, tabId, width) {
		const opts = getOpts(tabId);
		const chars = model.chars.filter(ch => ch.history && ch.history.length);
		const nPoints = chars.reduce((n, ch) => n + ch.history.length, 0);

		const seg = (name, cur, items) => `<span class="seg">` + items.map(([v, label]) =>
			`<a data-hist-${name}="${v}" class="${v === cur ? 'on' : ''}">${label}</a>`).join('') + `</span>`;
		// WHAT: The setting picker; nothing when every save was made with the same setting.
		// WHY:  Most players never change ATT's settings, and a switch with one choice is only noise.
		const settings = settingsList(model), shown = shownSetting(settings, opts);
		const many = n => `${n} character${n === 1 ? '' : 's'}`;
		const picker = settings.length < 2 ? '' : `<div class="hist-setting"><span class="by">ATT setting</span><span class="seg">` +
			settings.map(s => `<a data-hist-setting="${esc(s.id)}" class="${s === shown ? 'on' : ''}" title="${esc((s.key === null
				? "Old saves whose total matches no known ATT setting" : 'Saves made with this ATT setting') + (model.account ? '' : ': ' + many(s.chars)))}">${esc(s.label)}</a>`).join('') +
			`</span></div>`;
		const controls =
			`<div class="hist-controls">` +
			seg('range', opts.range, RANGES) +
			seg('measure', opts.measure, [['pct', 'Overall %'], ['count', 'Items collected']]) +
			`<span class="hint">${model.account ? '' : `Click a ${opts.group} or a name to hide or show it. `}Hover the chart for exact values; click a dot to see or delete that save.</span></div>` + picker;

		// WHAT: Empty state until there are at least two points to draw a line between; with a type filter on it says that
		//       only saves with counts per type can be shown.
		const byTypes = !!(model.filter && model.filter.byTypes);
		if (nPoints < 2) {
			return `<div class="empty"><h2>Progress over time</h2><p>${byTypes
				? `A type filter is on, and ${nPoints ? 'only one save has' : 'no save has'} counts per type yet. The graph appears after two saves with this version of the addon (logout, <b>Save now</b>, or <code>/reload</code>).`
				: chars.length
				? `Tracking started ${esc(Model.whenText(chars[0].history[0].t))}. The graph appears after the next save (logout, <b>Save now</b>, or <code>/reload</code>).`
				: `No history yet. It starts with the next save in game (logout, or <b>Save now</b> from the minimap button).`}</p>${deletedLine(tabId)}</div>`;
		}

		const { series, lastT, fromT } = buildSeries(model, opts);
		const visible = series.filter(s => !s.hidden && s.pts.length);
		const W = Math.max(600, width);
		const pw = W - M.left - M.right, ph = H - M.top - M.bottom;

		// WHAT: x domain = range start (or the first visible point for "All") .. latest save; at least one hour wide.
		//       y domain = visible values, padded and rounded.
		// WHY:  y does not start at 0: progress moves a fraction of a percent per session, which would be a flat line on
		//       a 0-100 axis. The axis labels make the cropped range explicit.
		const ts = visible.flatMap(s => s.pts.map(p => p.t));
		let x0 = isFinite(fromT) ? fromT : (ts.length ? Math.min(...ts) : lastT - HOUR);
		let x1 = lastT;
		if (x1 - x0 < HOUR) { const mid = (x0 + x1) / 2; x0 = mid - HOUR / 2; x1 = mid + HOUR / 2; }
		// WHAT: A little room on the right so the latest dot isn't cut by the plot edge.
		x1 += (x1 - x0) * 0.01;
		const vs = visible.flatMap(s => s.pts.map(p => p.v));
		const vlo = vs.length ? Math.min(...vs) : 0, vhi = vs.length ? Math.max(...vs) : 1;
		const pad = (vhi - vlo) * 0.08 || (opts.measure === 'pct' ? 0.5 : 10);
		const yt = niceTicks(Math.max(0, vlo - pad), vhi + pad, 5);
		const X = t => M.left + ((t - x0) / (x1 - x0)) * pw;
		const Y = v => M.top + ph - ((v - yt.lo) / (yt.hi - yt.lo)) * ph;

		// WHAT: Recessive grid + y labels; adaptive time labels on x (about one per 110px).
		let grid = '';
		for (const v of yt.ticks) {
			grid += `<line class="grid" x1="${M.left}" x2="${W - M.right}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>` +
				`<text class="axis" x="${M.left - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(opts.measure === 'pct' ? (yt.step < 1 ? v.toFixed(yt.step < 0.1 ? 2 : 1) : v) + '%' : v.toLocaleString())}</text>`;
		}
		for (const tk of timeTicks(x0, x1, Math.max(3, Math.floor(pw / 110)))) {
			const x = X(tk.t).toFixed(1);
			grid += `<line class="tick" x1="${x}" x2="${x}" y1="${M.top + ph}" y2="${M.top + ph + 4}"/>` +
				`<text class="axis" x="${x}" y="${H - 8}" text-anchor="middle">${esc(tk.label)}</text>`;
		}
		grid += `<line class="baseline" x1="${M.left}" x2="${W - M.right}" y1="${M.top + ph}" y2="${M.top + ph}"/>`;

		// WHAT: Lines (2px, class colour, dash for repeated classes) and an end dot ringed in the background colour.
		// WHY:  A series with a single point in range has no line, so it shows as a dot only.
		let lines = '';
		for (const s of visible) {
			const pts = s.pts.map(p => `${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
			if (s.pts.length > 1) lines += `<polyline class="ln" points="${pts}" stroke="${esc(s.color)}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
			// WHAT: A small dot for every recorded save (not the carried-in left-edge point, which isn't a real save).
			// WHY:  User wants to see each data point, including saves where nothing changed (flat stretches).
			lines += s.pts.slice(0, -1).filter(p => !p.carried)
				.map(p => `<circle class="pt" cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.5" fill="${esc(s.color)}"/>`).join('');
			const e = s.pts[s.pts.length - 1];
			lines += `<circle class="end" cx="${X(e.t).toFixed(1)}" cy="${Y(e.v).toFixed(1)}" r="4" fill="${esc(s.color)}"/>`;
		}

		// WHAT: Legend: Select all / Select none, the Group by switch, then one row per race, faction or class. The row's
		//       name toggles the whole group; each character chip (line sample + name + latest value) toggles
		//       that character.
		// WHY:  User request: groups and individual characters both selectable, plus a select-all. A group click
		//       shows the group if any of it is hidden, else hides it, so one click always does the visible thing.
		const keysAttr = list => esc(JSON.stringify(list.map(s => s.key)));
		const chip = s => {
			const last = s.points[s.points.length - 1];
			const val = opts.measure === 'pct' ? last.percent : last.progress;
			return `<a class="chip${s.hidden ? ' off' : ''}" data-hist-toggle="${esc(s.key)}"` +
				` title="${s.hidden ? 'Show' : 'Hide'} ${esc(s.name)}">` +
				swatch(s) + `${esc(s.name)} <span class="v">${esc(fmtVal(val, opts.measure))}</span></a>`;
		};
		// WHAT: The Account view's legend is its line only. WHY: Issue #19: one account has nothing to group or select.
		const legend = model.account ? `<div class="hist-legend"><div class="hist-race"><span class="chips">${series.map(chip).join('')}</span></div></div>` : `<div class="hist-legend">` +
			`<div class="hist-all"><span class="seg"><a data-hist-show="${keysAttr(series)}">Select all</a>` +
			`<a data-hist-hide="${keysAttr(series)}">Select none</a></span>` +
			`<span class="by">Group by</span>${seg('group', opts.group, GROUPS)}</div>` +
			legendGroups(series, opts.group).map(g => {
				const allOff = g.series.every(s => s.hidden), anyOff = g.series.some(s => s.hidden);
				return `<div class="hist-race">` +
					`<a class="race${allOff ? ' off' : anyOff ? ' part' : ''}" ${anyOff ? 'data-hist-show' : 'data-hist-hide'}="${keysAttr(g.series)}" ` +
					`title="${anyOff ? 'Show' : 'Hide'} every ${esc(g.label)}">` +
					(g.swatch ? swatch(g.swatch) : '') + `${esc(g.label)}</a>` +
					`<span class="chips">${g.series.map(chip).join('')}</span></div>`;
			}).join('') + `</div>`;

		// WHAT: Geometry for the hover handler (bind) as JSON on the wrapper.
		const geo = { x0, x1, W, left: M.left, right: M.right, top: M.top, ph, measure: opts.measure, ylo: yt.lo, yhi: yt.hi };
		// WHAT: Under a Filter bar filter (filter.js model.filter) the lines are totals of the shown rows or the ticked types,
		//       and say so. WHY: PRD-003 story 12: a filtered line must never be taken for ATT's own overall.
		const total = model.filter && model.filter.byRows ? 'total of shown rows' : byTypes ? 'total of ticked types' : null;
		const title = opts.measure === 'pct'
			? (total ? `T${total.slice(1)} (%)` : 'Overall completion (ATT %)')
			: `Items collected (${total || 'ATT overall'})`;
		return `<div class="hist">` + controls +
			`<h2 class="hist-title">${title}</h2>` + legend +
			`<div class="hist-plot" data-geo="${esc(JSON.stringify(geo))}">` +
			`<svg class="hist-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)} over time${model.account ? '' : ' per character'}">` +
			grid + lines +
			`<line class="xhair" x1="0" x2="0" y1="${M.top}" y2="${M.top + ph}" style="display:none"/>` +
			`<g class="hover-dots"></g>` +
			`<rect class="hit" x="${M.left}" y="${M.top}" width="${pw}" height="${ph}"/></svg>` +
			// WHAT: The tooltip, the clicked save's card (filled by bind) and the deleted-saves line under the plot.
			`<div class="hist-tip"></div><div class="hist-card" style="display:none"></div></div>` + deletedLine(tabId) +
			`<p class="hist-note">One point per save (logout, <b>Save now</b>, <code>/reload</code>). ` +
			(opts.measure === 'pct'
				? `The % can dip when ATT adds new things to collect — switch to <b>Items collected</b> to see pure progress.`
				: `Counts only go up as you collect; ATT adding content doesn't lower them.`) + `</p></div>`;
	}

	// WHAT: Value of a series at time t: its latest snapshot at or before t (null before its first snapshot).
	// WHY:  Snapshots exist only at saves; between two saves the value didn't change as far as we know.
	function valueAt(s, t) {
		let found = null;
		for (const p of s.pts) { if (p.t <= t) found = p; else break; }
		return found;
	}

	// WHAT: Hover crosshair + tooltip: snaps to the nearest save (of any visible character) and lists every visible
	//       character's value at that moment.
	// WHY:  Snapping to real points means the tooltip always shows an actual save, with that save's gain.
	function bind(container, model, tabId) {
		// WHAT: Size the legend's chip columns to the widest chip (its natural one-line width), via --chip-w.
		// WHY:  Every race row then uses the same column width, so characters line up down the legend. Measured here
		//       rather than guessed from text length because names, values (% vs counts) and fonts vary. bind runs
		//       after every History render, so toggling a measure or character re-measures.
		const legend = container.querySelector('.hist-legend');
		if (legend) {
			const widest = Math.max(0, ...[...legend.querySelectorAll('.chip')].map(c => c.getBoundingClientRect().width));
			if (widest) legend.style.setProperty('--chip-w', Math.ceil(widest) + 'px');
		}
		const plot = container.querySelector('.hist-plot');
		if (!plot) return;
		const geo = JSON.parse(plot.dataset.geo);
		const { series } = buildSeries(model, getOpts(tabId));
		const visible = series.filter(s => !s.hidden && s.pts.length);
		// WHAT: Real save times only (not the carried-in left-edge points) are hover targets.
		const times = [...new Set(visible.flatMap(s => s.pts.filter(p => !p.carried).map(p => p.t)))].sort((a, b) => a - b);
		const svg = plot.querySelector('svg'), xhair = svg.querySelector('.xhair'), dots = svg.querySelector('.hover-dots');
		const tip = plot.querySelector('.hist-tip');
		const pw = geo.W - geo.left - geo.right;
		const X = t => geo.left + ((t - geo.x0) / (geo.x1 - geo.x0)) * pw;
		const Y = v => geo.top + geo.ph - ((v - geo.ylo) / (geo.yhi - geo.ylo)) * geo.ph;

		const card = plot.querySelector('.hist-card');

		svg.addEventListener('mousemove', ev => {
			// WHAT: No hover tooltip while a save's card is open. WHY: It would cover the card and its button.
			if (card && card.style.display !== 'none') return;
			const r = svg.getBoundingClientRect();
			const mx = ev.clientX - r.left;
			if (mx < geo.left || mx > geo.W - geo.right || !times.length) { hide(); return; }
			// WHAT: Nearest save time to the mouse, in screen distance.
			let t = times[0];
			for (const c of times) if (Math.abs(X(c) - mx) < Math.abs(X(t) - mx)) t = c;
			const rows = visible.map(s => ({ s, p: valueAt(s, t) })).filter(r => r.p)
				.sort((a, b) => b.p.v - a.p.v);
			if (!rows.length) { hide(); return; }
			const x = X(t);
			xhair.setAttribute('x1', x); xhair.setAttribute('x2', x); xhair.style.display = '';
			dots.innerHTML = rows.map(({ s, p }) => `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="4.5" fill="${esc(s.color)}"/>`).join('');
			// WHAT: "+N" = items gained in that save, shown only for characters that saved at exactly this moment.
			tip.innerHTML = `<div class="d">${esc(Model.whenText(t))}</div>` + rows.map(({ s, p }) => {
				const i = s.pts.indexOf(p);
				const prev = i > 0 ? s.pts[i - 1] : null;
				const gain = p.t === t && prev ? p.s.progress - prev.s.progress : null;
				// WHAT: Same line sample as the legend (colour + dash). WHY: Same-class characters share a colour.
				return `<div class="r">${swatch(s)}<span class="n">${esc(s.name)}</span>` +
					`<span class="v">${esc(fmtVal(p.v, geo.measure))}</span>` +
					`<span class="g">${gain ? (gain > 0 ? '+' : '') + gain : ''}</span></div>`;
			}).join('');
			tip.style.display = 'block';
			// WHAT: Tooltip beside the crosshair, flipped to the left near the right edge.
			const left = x + 14 + tip.offsetWidth > geo.W ? x - 14 - tip.offsetWidth : x + 14;
			tip.style.left = left + 'px';
			tip.style.top = Math.max(0, ev.clientY - r.top - tip.offsetHeight / 2) + 'px';
		});
		svg.addEventListener('mouseleave', () => { if (!card || card.style.display === 'none') hide(); });
		function hide() { xhair.style.display = 'none'; dots.innerHTML = ''; tip.style.display = 'none'; }

		// WHAT: Click on a dot: a card with that save's date and numbers, its change from the character's previous save,
		//       and Delete this save (handled by deleted-saves.js through the page's click handler). A click away from
		//       every dot, or on ×, closes it.
		// WHY:  PRD-003 stories 38-39: the player checks a save's numbers, then can remove it from the dashboard.
		//       The nearest real save within a few pixels is picked in both directions, since many lines' dots sit at
		//       the same moment; carried-in left-edge points are not saves, so they can't be picked.
		if (!card) return;
		const PICK_PX = 10;
		function closeCard() { card.style.display = 'none'; card.innerHTML = ''; hide(); }
		card.addEventListener('click', ev => { if (ev.target.closest('.hc-close')) closeCard(); });
		svg.addEventListener('click', ev => {
			const r = svg.getBoundingClientRect();
			const mx = ev.clientX - r.left, my = ev.clientY - r.top;
			let best = null;
			for (const s of visible) {
				for (const p of s.pts) {
					if (p.carried) continue;
					const d = Math.hypot(X(p.t) - mx, Y(p.v) - my);
					if (d <= PICK_PX && (!best || d < best.d)) best = { s, p, d };
				}
			}
			if (!best) { closeCard(); return; }
			const { s, p } = best;
			// WHAT: The previous save with the same setting (not only in the range), for the change shown.
			const hist = s.points, i = hist.indexOf(p.s), prev = i > 0 ? hist[i - 1] : null;
			const signed = n => (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n).toLocaleString();
			// WHAT: What the Delete button hands to deleted-saves.js: the save's id plus its name and numbers for the list.
			// WHAT: Under a Filter bar filter (filter.js) a point's numbers are filtered; `att` holds the save's own.
			// WHY:  The deleted-saves list names a save by ATT's numbers, which don't change with the filter.
			const own = p.s.att || p.s;
			const entry = { key: s.ch.key, id: String(p.s.id), name: s.ch.name, p: own.progress, total: own.total, t: p.s.t };
			card.innerHTML =
				`<div class="hc-head">${swatch(s)}<span class="n">${esc(s.name)}</span><button class="hc-close" title="Close">×</button></div>` +
				`<div class="d">${esc(Model.whenText(p.s.t))}</div>` +
				`<div class="r"><span>Items collected</span><span class="v">${esc(p.s.progress.toLocaleString())} / ${esc(p.s.total.toLocaleString())}</span></div>` +
				`<div class="r"><span>Overall</span><span class="v">${esc(p.s.percent.toFixed(2))}%</span></div>` +
				// WHAT: The save's own ATT numbers when the lines above are filtered (filter.js `att`).
				(p.s.att ? `<div class="r"><span>ATT overall</span><span class="v">${esc(p.s.att.progress.toLocaleString())} / ${esc(p.s.att.total.toLocaleString())}</span></div>` : '') +
				(prev ? `<div class="r"><span>Since the save before</span><span class="v">${esc(signed(p.s.progress - prev.progress))} collected, ` +
					`${esc(signed(p.s.total - prev.total))} total</span></div>` : `<div class="r"><span>First save</span><span></span></div>`) +
				// WHAT: The ATT settings the save recorded, or those its total matches (model.js guessSettings), and which it is.
				// WHY:  Issue #18; a guess can be wrong, so it must not look like something the save says itself.
				(p.s.settings ? `<div class="r"><span>ATT settings</span><span class="v">${esc([p.s.settings.mode, p.s.settings.exp].filter(Boolean).join(', ') + (p.s.settings.guessed ? ' (going by its total)' : ''))}</span></div>` : '') +
				(p.s.attVersion ? `<div class="r"><span>ATT version</span><span class="v">${esc(p.s.attVersion)}</span></div>` : '') +
				`<button class="hc-del" data-ds-del="${esc(JSON.stringify(entry))}">Delete this save</button>` +
				`<p class="hc-note">Hides it on this dashboard only; the game's saved file keeps every save. Undo under the chart.</p>`;
			// WHAT: Ring the picked dot and hide the hover tooltip; place the card beside the dot, flipped near the edge.
			hide();
			dots.innerHTML = `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="5.5" fill="${esc(s.color)}"/>`;
			card.style.display = 'block';
			const x = X(p.t), y = Y(p.v);
			card.style.left = (x + 14 + card.offsetWidth > geo.W ? x - 14 - card.offsetWidth : x + 14) + 'px';
			card.style.top = Math.max(0, Math.min(y - card.offsetHeight / 2, geo.top + geo.ph - card.offsetHeight)) + 'px';
		});
	}

	// WHAT: Handles a click inside the History view (range/measure/group/setting switches, legend toggles).
	// RETURNS true if the click was handled (the caller then re-renders).
	function handleClick(target, tabId) {
		const a = target.closest('[data-hist-range],[data-hist-measure],[data-hist-group],[data-hist-setting],[data-hist-toggle],[data-hist-show],[data-hist-hide]');
		if (!a) return false;
		const o = getOpts(tabId);
		if (a.dataset.histRange) o.range = a.dataset.histRange;
		if (a.dataset.histMeasure) o.measure = a.dataset.histMeasure;
		if (a.dataset.histGroup) o.group = a.dataset.histGroup;
		if (a.dataset.histSetting) o.setting = a.dataset.histSetting;
		if (a.dataset.histToggle) {
			const k = a.dataset.histToggle;
			if (o.hidden.has(k)) o.hidden.delete(k); else o.hidden.add(k);
		}
		// WHAT: Show or hide a list of characters at once (a legend row, or everyone for Select all / Select none).
		if (a.dataset.histShow) for (const k of JSON.parse(a.dataset.histShow)) o.hidden.delete(k);
		if (a.dataset.histHide) for (const k of JSON.parse(a.dataset.histHide)) o.hidden.add(k);
		setOpts(tabId, o);
		return true;
	}

	// WHAT: model.js (settingsKey) is the page's global; in node it is loaded here. WHY: Tests load only this file.
	if (typeof module !== 'undefined' && module.exports && !root.AttModel) root.AttModel = require('./model.js');
	root.AttHistory = { html, bind, handleClick, _t: { settingsList, buildSeries, valueAt } };
})(typeof window !== 'undefined' ? window : globalThis);
