# ADR-004: Pack a big item database into strings at logout

## Status

Accepted

## Context

The game loads the addon's saved file as one Lua 5.1 file, which may hold at most 262,144 different numbers and
strings. A full Retail item scan (110,561 items) with 26 characters made 414,343. The game refused the file, the addon
started empty, and the next logout replaced the saved characters with almost nothing (issue #22). Without the item
database the same data has 119,632 different values, and Forever's whole file has about 72,000.

Item numbers and names alone are about 180,000 values, so saving fewer fields per item can't solve it.

## Decision

- At logout, after the character save and the item refresh are both done, `SaveGuard.lua` counts the different values.
  From 180,000 on, it packs the item database into strings of 200 items each. It unpacks them when the addon loads, so
  the rest of the addon only sees plain items.
- If 235,000 or more are left after packing, it leaves out data the addon can collect again: first the item database,
  then the shared names of the missing lists. Characters, history and recipes are never left out. The player is told
  in chat at the next login.
- An item with a field the packed form doesn't know stays a plain table, and a packed database that can't be read back
  in full is kept, not overwritten.
- `web/item-pack.js` reads the same form for the dashboard, the catalog builder and the tests.
- Tests load the written file in a real Lua 5.1 (`wasmoon-lua5.1`, a test-only dependency), because Fengari, which
  runs the other Lua tests, is Lua 5.3 and accepts files the game refuses.

## Alternatives Considered

- **Saving fewer fields per item.** Rejected, because the item numbers and names alone nearly fill the limit once the
  characters are added.
- **Always packing.** Rejected, because Forever's file is far below the limit, and its plain form stays readable by
  older dashboards.
- **Only leaving the item database out when the file is too big.** Rejected as the main fix, because a full Retail scan
  would then never survive a logout. It remains the fallback.

## Consequences

- On the real Retail data the file went from about 414,000 different values to 169,444 by the guard's own count (which errs
  high), and from about 52 MB to 36.3 MB. It loads in Lua 5.1 with every item, character and history row.
- A logout, character switch or `/reload` with a full Retail database takes longer: the guard took 3.8 to 4.2 s in five
  in-game measurements (2026-12-29). That comes on top of the "Last logout save" time in `/gah timings` (6.4 to 8.7 s),
  as does the item refresh (0.8 to 0.9 s), so the whole wait is about 11 to 14 s.
- A dashboard older than this change can't read a packed item database, so the addon and dashboard need to be released
  together.
- The packed form is written down in two places, `SaveGuard.lua` and `web/item-pack.js`. A new item field must be added
  to both; until then, items that have it stay plain and count toward the limit.
- **Not yet seen in game:** leaving data out and the chat message about it. The real save is too small after packing to
  trigger them, so only tests cover them.
