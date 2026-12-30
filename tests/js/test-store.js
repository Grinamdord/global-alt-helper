// Tests: keeping the dashboard's choices (web/store.js): server file first, browser copy as fallback, and a choice whose
// save failed coming back (and being sent again) on the next load. The server is faked; the last part runs every module
// that uses the store through a failed save and a reload.
// Usage: node tests/js/test-store.js
const mem = {};
globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
let pass = 0, fail = 0;
// WHAT: Deep-equality check printing got/want on failure. WHY: Same style as the other tests in tests/js.
const eq = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	ok ? pass++ : fail++;
	if (!ok) console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want));
};
// WHAT: A stand-in server: files by address; `status` answers every save; `down` refuses every request.
const server = { files: {}, status: 200, down: false, puts: 0 };
globalThis.fetch = async (url, o) => {
	if (server.down) throw new Error('refused');
	if (o && o.method === 'PUT') {
		server.puts++;
		if (server.gate) await server.gate;
		if (server.status !== 200) return { ok: false, status: server.status };
		server.files[url] = JSON.parse(o.body);
		return { ok: true, status: 200 };
	}
	return { ok: true, status: 200, json: async () => server.files[url] || {} };
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const { create } = require('../../web/store.js');
const fresh = opts => create(Object.assign({ api: '/api/x', key: 'k' }, opts));
const reset = () => { for (const k in mem) delete mem[k]; Object.assign(server, { files: {}, status: 200, down: false, puts: 0, gate: null }); };
const saved = (s, body) => new Promise(r => s.save(body, r));

(async () => {
	// --- Loading ---
	server.files['/api/x'] = { a: 'file' };
	mem.k = '{"a":"browser"}';
	eq('served: the file wins over an ordinary browser copy', await fresh().load(true), { a: 'file' });
	eq('not served: the browser copy', await fresh().load(false), { a: 'browser' });
	server.down = true;
	eq('server unreachable: the browser copy', await fresh().load(true), { a: 'browser' });
	server.down = false;
	server.files['/api/x'] = { error: 'could not read' };
	eq('unreadable file: the browser copy', await fresh().load(true), { a: 'browser' });
	mem.k = 'broken';
	eq('broken browser copy: nothing', await fresh().load(false), null);
	eq('loading alone saves nothing', server.puts, 0);

	// --- Saving ---
	reset();
	let s = fresh();
	await s.load(true);
	await saved(s, { a: 1 });
	eq('saved to both', [server.files['/api/x'], mem.k, s.error], [{ a: 1 }, '{"a":1}', null]);
	server.files['/api/x'] = { a: 'other browser' };
	eq('after a good save the file counts again', await fresh().load(true), { a: 'other browser' });

	// --- A failed save (the bug: the choice was gone after the next load) ---
	for (const [name, how, words] of [['old server', { status: 404 }, /older than this page/], ['refused', { status: 500 }, /failed \(500\); kept in this browser/], ['stopped', { down: true }, /failed; kept in this browser/]]) {
		reset();
		server.files['/api/x'] = { a: 'old' };
		s = fresh();
		await s.load(true);
		Object.assign(server, how);
		await saved(s, { a: 'mine' });
		eq(name + ': says so', words.test(s.error), true);
		const again = fresh();
		eq(name + ': still there after a reload', await again.load(true), { a: 'mine' });
		eq(name + ': still says so', words.test(again.error), true);
		Object.assign(server, { status: 200, down: false });
		const works = fresh();
		eq(name + ': there once the server works', [await works.load(true), works.error, server.files['/api/x']], [{ a: 'mine' }, null, { a: 'mine' }]);
		server.files['/api/x'] = { a: 'later' };
		eq(name + ': then the file counts again', await fresh().load(true), { a: 'later' });
	}

	// --- Two saves at once: the older one's success must not hide the newer one's failure ---
	reset();
	s = fresh();
	await s.load(true);
	let release;
	server.gate = new Promise(r => { release = r; });
	const first = saved(s, { a: 1 });
	await wait(0);
	server.gate = null;
	server.down = true;
	const second = saved(s, { a: 2 });
	await second;
	server.down = false;
	release();
	await first;
	eq('newest save decides', [/kept in this browser/.test(s.error), await fresh().load(true)], [true, { a: 2 }]);

	// --- Waiting before a save (quick clicks) ---
	reset();
	s = fresh({ delay: 20 });
	await s.load(true);
	s.save({ a: 1 });
	await saved(s, { a: 2 });
	eq('quick clicks: one save, the last', [server.puts, server.files['/api/x']], [1, { a: 2 }]);
	s.save({ a: 3 });
	eq('page closed before the save: kept', await fresh().load(true), { a: 3 });
	await wait(30);

	// --- Not served, and browser storage refused ---
	reset();
	s = fresh();
	await s.load(false);
	s.save({ a: 1 });
	eq('not served: browser only', [mem.k, server.puts], ['{"a":1}', 0]);
	server.files['/api/x'] = { a: 'file' };
	eq('not served: does not replace the file later', await fresh().load(true), { a: 'file' });
	const setItem = localStorage.setItem;
	localStorage.setItem = () => { throw new Error('full'); };
	s = fresh();
	await s.load(true);
	await saved(s, { a: 5 });
	eq('browser storage full: the file is still saved', [server.files['/api/x'], s.error], [{ a: 5 }, null]);
	server.down = true;
	await saved(s, { a: 6 });
	eq('neither worked: not called kept', [/failed/.test(s.error), /kept/.test(s.error)], [true, false]);
	localStorage.setItem = setItem;
	eq('own wording', await (async () => { const w = fresh({ what: 'Saving the record' }); await w.load(true); await saved(w, {}); return w.error; })(), 'Saving the record failed; kept in this browser.');

	// --- Every module that keeps choices, through a failed save and a reload ---
	const click = (sel, dataset, extra) => Object.assign({ dataset, closest: q => (q === sel || q === (extra || {}).id ? { dataset } : null) }, extra);
	globalThis.AttTalents = require('../../web/talents.js');
	require('../../web/storage.js');
	require('../../web/storage-view.js');
	require('../../web/talents-view.js');
	const D = require('../../web/deleted-saves.js'), F = require('../../web/forget.js'), R = require('../../web/reported.js'), C = require('../../web/crafting-view.js'), A = require('../../web/accuracy.js'), P = require('../../web/camping-view.js');
	const T = globalThis.AttTalentView, G = globalThis.AttStorageView;
	const estimated = [{ key: 'A-R', raw: { lastUpdated: 5, missing: { z: { 1: '0,q:7' } }, global: { progress: 1, total: 2 } }, estimate: { estimable: true, overall: 1, collectedKeys: ['q:7'], breakdown: { Quests: 1 }, rows: {}, rowKinds: {} } }];
	// WHAT: [name, module, address, a change by the player]. The change must reach the file after server trouble.
	const modules = [
		['deleted saves', D, '/api/deleted-saves', () => D.handleClick(click('[data-ds-del]', { dsDel: '{"key":"A-R","id":"5","name":"A","p":1,"total":2,"t":5000}' }), 'retail')],
		['reported items', R, '/api/reported', () => { R.handleClick(click('#rp-open', {}), {}); R.handleClick(click('[data-rp-mark]', { rpMark: '77' }), {}); }],
		['forgotten characters', F, '/api/forgotten', () => { F.handleClick(click('#fg-open', {}), {}); F.handleClick(click('[data-fg-yes]', { fgYes: 'A-R' }), { characters: {} }); }],
		['crafting picks', C, '/api/crafts', () => C.handleChange(click('', {}, { id: 'cr-gather', checked: true, matches: () => false }))],
		['storage rules', G, '/api/storage', null],
		['talent plans', T, '/api/plans', null],
		['camping characters', P, '/api/camping', () => P.handleChange({ id: 'cp-add', value: 'A-R' })],
		['accuracy record', A, '/api/accuracy', () => A.update('retail', estimated)],
	];
	reset();
	for (const [, mod] of modules) await mod.init(() => {}, true);
	server.down = true;
	for (const [, , , change] of modules) if (change) change();
	// WHAT: Past the 400 ms some modules wait before saving.
	await wait(450);
	server.down = false;
	for (const [name, mod, api, change] of modules) {
		await mod.init(() => {}, true);
		// WHAT: The two without a change made here only have to load. WHY: Their edits need a whole page; the store is the same.
		eq(name + (change ? ': the choice reaches the file on the next load' : ': loads'), change ? !!server.files[api] : true, true);
	}
	eq('contents reached the file', [server.files['/api/crafts'].mode, Object.keys(server.files['/api/deleted-saves'].tabs.retail), Object.keys(server.files['/api/reported'].items), Object.keys(server.files['/api/forgotten'].keys), server.files['/api/camping']], ['gather', ['A-R'], ['77'], ['A-R'], { chars: { 'A-R': { spot: null } } }]);
	console.log(`${pass} passed, ${fail} failed`);
	process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
