// Tests: the SavedVariables reader (web/lua-parse.js), especially lists with nil gaps.
// Usage: node tests/js/test-lua-parse.js
const { parseSavedVariables } = require('../../web/lua-parse.js');
const M = require('../../web/model.js');
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ': ' + JSON.stringify(detail) : '')); } };

// WHAT: Plain lists and keyed tables, as before.
// WHY:  The nil-gap fix below must not change how ordinary tables read.
const plain = parseSavedVariables('X = {\n{ ["a"] = 1, },\n{ ["a"] = 2, },\n}\nY = {\n["k"] = "v",\n[5] = true,\n}\n');
check('plain list stays an array', Array.isArray(plain.X) && plain.X.length === 2 && plain.X[1].a === 2, plain.X);
check('keyed table stays an object', plain.Y.k === 'v' && plain.Y[5] === true, plain.Y);

// WHAT: A list WoW wrote with nil gaps (Retail zones keyed by map ID: 1 = Durotar, 7 = Mulgore).
// WHY:  In Lua a nil entry means "no entry": the reader must skip it but keep counting, so Mulgore stays at 7
//       and nothing reads as null (a null zone crashed the dashboard's Retail tab, 2026-12-24).
const gaps = parseSavedVariables('Z = {\n{ ["name"] = "Durotar", },\nnil,\nnil,\nnil,\nnil,\nnil,\n{ ["name"] = "Mulgore", },\n}\n');
check('nil gaps: entries keep their Lua index', gaps.Z[1] && gaps.Z[1].name === 'Durotar' && gaps.Z[7] && gaps.Z[7].name === 'Mulgore', gaps.Z);
check('nil gaps: no null entries', Object.values(gaps.Z).every(v => v !== null), gaps.Z);
check('nil gaps: only the two real entries', Object.keys(gaps.Z).length === 2, Object.keys(gaps.Z));

// WHAT: Nil gaps mixed with keyed entries (the Retail zones table ends with [263] = {...} style keys).
const mixed = parseSavedVariables('Z = {\n{ ["name"] = "A", },\nnil,\n{ ["name"] = "C", },\n[10] = { ["name"] = "J", },\n}\n');
check('mixed: positional and keyed entries both kept', mixed.Z[1].name === 'A' && mixed.Z[3].name === 'C' && mixed.Z[10].name === 'J', mixed.Z);
check('mixed: the nil is skipped', !(2 in mixed.Z), Object.keys(mixed.Z));

// WHAT: The dashboard model builds from a character whose zones have nil gaps.
// WHY:  The real failure: derivedStats read `.level` of a null zone and the whole render stopped.
const sv = 'GlobalAltHelper = {\n["characters"] = {\n["Grin-Bloodhoof"] = {\n["name"] = "Grin",\n["realm"] = "Bloodhoof",\n' +
	'["zones"] = {\n{ ["name"] = "Durotar", ["level"] = "zone", ["total"] = 10, ["progress"] = 4, },\nnil,\nnil,\n' +
	'{ ["name"] = "Mulgore", ["level"] = "zone", ["total"] = 5, ["progress"] = 5, },\n},\n},\n},\n}\n';
let model = null, err = null;
try { model = M.buildModel(parseSavedVariables(sv).GlobalAltHelper, 'continent', 'name'); } catch (e) { err = e.message; }
check('model builds from zones with nil gaps', model && !err, err);
const ch = model && model.chars && model.chars[0];
check('both real zones are counted', ch && ch.derived && ch.derived.zonesTotal === 2 && ch.derived.zonesComplete === 1, ch && ch.derived);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
