// WHAT: Runs a Lua test file in Fengari with ADDON_FILE set to the addon file under test.
// Usage: node run.js <test.lua> <addon file.lua>
const path = require('path');
const { lua, lauxlib, lualib, to_luastring } = require('fengari');
const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);
lua.lua_pushstring(L, to_luastring(path.resolve(process.argv[3]).replace(/\\/g, '/')));
lua.lua_setglobal(L, to_luastring('ADDON_FILE'));
lua.lua_pushstring(L, to_luastring(path.dirname(path.resolve(process.argv[3])).replace(/\\/g, '/') + '/'));
lua.lua_setglobal(L, to_luastring('ADDON_DIR'));
const st = lauxlib.luaL_dofile(L, to_luastring(path.resolve(__dirname, process.argv[2]).replace(/\\/g, '/')));
if (st !== lua.LUA_OK) { console.log('ERROR', lua.lua_tojsstring(L, -1)); process.exit(1); }
