// WHAT: The player's real saved file (GlobalAltHelper.lua), parsed, when the GAH_SAVED environment variable names it;
//       null otherwise. tests/run-all.js --real sets it.
// WHY:  Some tests add a pass over real data (counts, every item typed...). That file is private and exists only on the
//       player's own computer, so those passes must be optional: without it the fixture tests still run everywhere.
const fs = require('fs');
const path = require('path');
const P = require(path.join(__dirname, '..', '..', 'web', 'lua-parse.js'));
const { unpackItemDB } = require(path.join(__dirname, '..', '..', 'web', 'item-pack.js'));

let cached;
module.exports = function realSaved() {
	if (cached !== undefined) return cached;
	const file = process.env.GAH_SAVED;
	cached = file && fs.existsSync(file) ? (P.parseSavedVariables(fs.readFileSync(file, 'utf8')).GlobalAltHelper || null) : null;
	// WHAT: Item database unpacked, as app.js does. WHY: A big (Retail) one is saved as packed strings (issue #22).
	if (cached) unpackItemDB(cached.itemDB);
	return cached;
};
