// WHAT: Runs every test: the dashboard's JS tests (tests/js/test-*.js), its server's Python tests (tests/py/test-*.py),
//       the addon's Lua tests (tests/lua/test-*.lua, each against its addon file), and the accidental-globals check on every file the addon's .toc loads.
//       Prints one line per test and a summary; exits 1 if anything failed.
// Usage: node tests/run-all.js            fixtures only (works anywhere)
//        node tests/run-all.js --real     also the real-data passes, on this computer's saved GlobalAltHelper.lua
// WHY:  One command before a release instead of remembering ~30 separate ones and each Lua test's addon file.
//       --real finds the saved file the same way the dashboard does (serve.py), so no account folder name is written
//       anywhere in the repo (it's public).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ADDON = path.join(ROOT, 'addon', 'GlobalAltHelper');

// WHAT: The addon file each Lua test loads (run.js sets it as ADDON_FILE).
// WHY:  Several files are tested from more than one test file; the test files don't all name theirs.
const LUA_TESTS = {
	'test-crafting.lua': 'Crafting.lua', 'test-hunt.lua': 'ItemScan.lua', 'test-inventory.lua': 'Inventory.lua',
	'test-itemscan.lua': 'ItemScan.lua', 'test-kills.lua': 'Kills.lua', 'test-mailbuys.lua': 'MailTasks.lua', 'test-characterlist.lua': 'MailTasks.lua',
	'test-mailpicker.lua': 'MailTasks.lua', 'test-mailtasks.lua': 'MailTasks.lua', 'test-mailui.lua': 'MailTasks.lua',
	'test-missinglist.lua': 'MissingList.lua', 'test-typecounts.lua': 'MissingList.lua', 'test-money.lua': 'Inventory.lua', 'test-upgrades.lua': 'Upgrades.lua',
	'test-versioncheck.lua': 'VersionCheck.lua', 'test-whatsnew.lua': 'GlobalAltHelper.lua', 'test-altmap.lua': 'AltMap.lua', 'test-visited.lua': 'Visited.lua', 'test-timings.lua': 'GlobalAltHelper.lua',
};
// WHAT: Globals each addon file is meant to create (slash commands, the AddOns-list compartment hooks, named frames).
// WHY:  check-globals reports every global a file writes; anything not listed here is an accidental global, which
//       taints Blizzard's UI ("blocked from an action").
const ALLOWED_GLOBALS = {
	// WHAT: The AddOns-list (addon compartment) hooks the .toc names in its AddonCompartmentFunc* lines.
	'GlobalAltHelper.lua': ['GlobalAltHelper_OnCompartmentClick', 'GlobalAltHelper_OnCompartmentEnter', 'GlobalAltHelper_OnCompartmentLeave'],
};

// WHAT: The real saved file for --real: the first GlobalAltHelper.lua under a WoW install's account folders.
function findSaved() {
	const roots = ['C:\\Program Files (x86)\\World of Warcraft', 'C:\\Program Files\\World of Warcraft'];
	for (const root of roots) {
		const acc = path.join(root, '_forever_', 'WTF', 'Account');
		if (!fs.existsSync(acc)) continue;
		for (const a of fs.readdirSync(acc)) {
			const f = path.join(acc, a, 'SavedVariables', 'GlobalAltHelper.lua');
			if (fs.existsSync(f)) return f;
		}
	}
	return null;
}

const env = { ...process.env };
if (process.argv.includes('--real')) {
	const saved = findSaved();
	if (!saved) { console.log('--real: no saved GlobalAltHelper.lua found; real-data passes skipped'); }
	else { env.GAH_SAVED = saved; console.log('--real: using this computer\'s saved file'); }
}

const results = [];
// WHAT: Runs one test and judges it: a non-zero exit, a "FAIL" line, an ERROR line, or "N failed" with N > 0 fails it.
// WHY:  The older test files print their summary without setting the exit code.
function run(label, args, program = process.execPath) {
	const r = spawnSync(program, args, { cwd: ROOT, env, encoding: 'utf8' });
	// WHAT: r.error is set when the program couldn't start. WHY: Without it, a missing Python shows no reason.
	const out = (r.stdout || '') + (r.stderr || '') + (r.error ? String(r.error) : '');
	const m = out.match(/(\d+) passed, (\d+) failed/);
	const failed = r.status !== 0 || /^FAIL/m.test(out) || /^ERROR/m.test(out) || (m && Number(m[2]) > 0) || !m;
	results.push({ label, failed, summary: m ? m[0] : 'no summary', out });
}

for (const f of fs.readdirSync(path.join(__dirname, 'js')).filter(f => /^test-.*\.js$/.test(f)).sort()) {
	run('js/' + f, [path.join(__dirname, 'js', f)]);
}
// WHAT: The dashboard server's tests, run with Python (-B: no bytecode cache files).
// WHY:  web/serve.py is Python, which the dashboard needs anyway. Only Windows is sure to call it "python".
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
for (const f of fs.readdirSync(path.join(__dirname, 'py')).filter(f => /^test-.*\.py$/.test(f)).sort()) {
	run('py/' + f, ['-B', path.join(__dirname, 'py', f)], PYTHON);
}
const runner = path.join(__dirname, 'lua', 'run.js');
for (const f of fs.readdirSync(path.join(__dirname, 'lua')).filter(f => /^test-.*\.lua$/.test(f)).sort()) {
	const target = LUA_TESTS[f];
	if (!target) { results.push({ label: 'lua/' + f, failed: true, summary: 'no addon file mapped in run-all.js', out: '' }); continue; }
	run('lua/' + f, [runner, f, path.join(ADDON, target)]);
}

// WHAT: Accidental-globals check on every Lua file the .toc loads.
const toc = fs.readFileSync(path.join(ADDON, 'GlobalAltHelper.toc'), 'utf8');
for (const file of toc.split(/\r?\n/).map(l => l.trim()).filter(l => /^[^#].*\.lua$/.test(l))) {
	// WHAT: The character list is checked as releases ship it. WHY: The addon folder's copy is the player's own, and absent in a fresh checkout.
	const target = file === 'CharacterList.lua' ? path.join(ROOT, 'tools', 'CharacterList.empty.lua') : path.join(ADDON, file);
	const r = spawnSync(process.execPath, [runner, 'check-globals.lua', target], { cwd: ROOT, encoding: 'utf8' });
	const out = (r.stdout || '') + (r.stderr || '');
	const load = (out.match(/^load: (.*)$/m) || [])[1];
	const written = ((out.match(/^globals written: (.*)$/m) || [])[1] || '').trim();
	const extra = written === 'none' ? [] : written.split(', ').filter(g => !(ALLOWED_GLOBALS[file] || []).includes(g));
	const failed = load !== 'ok' || extra.length > 0;
	results.push({ label: 'globals ' + file, failed, summary: load !== 'ok' ? 'load: ' + load : extra.length ? 'unexpected: ' + extra.join(', ') : 'none', out });
}

for (const r of results) console.log((r.failed ? 'FAIL ' : 'ok   ') + r.label.padEnd(34) + r.summary);
const bad = results.filter(r => r.failed);
for (const r of bad) console.log('\n---- ' + r.label + '\n' + r.out.trim());
console.log(`\n${results.length - bad.length} of ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
