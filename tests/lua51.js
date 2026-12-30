// WHAT: A real Lua 5.1 (wasmoon-lua5.1) for tests that need the game's own file limits.
// WHY:  Fengari, which runs the other Lua tests, is Lua 5.3 and accepts files the game refuses: Lua 5.1 allows at most
//       262,144 different numbers and strings in one file (issue #22: a bigger saved file lost every character).
'use strict';
const { Lua } = require('wasmoon-lua5.1');

// WHAT: A fresh Lua 5.1 state.
async function newLua() {
	return Lua.create();
}

// WHAT: Tries to load `text` as a Lua file without running it. RETURNS null when it loads, else Lua's error message.
// WHY:  The limit is checked while compiling, so running the file isn't needed to see it.
async function loadError(text) {
	const L = await newLua();
	try {
		L.ctx.SRC = text;
		return (await L.doString('local f, e = loadstring(SRC, "=saved") if f then return "" end return e')) || null;
	} finally { L.global.close(); }
}

module.exports = { newLua, loadError };
