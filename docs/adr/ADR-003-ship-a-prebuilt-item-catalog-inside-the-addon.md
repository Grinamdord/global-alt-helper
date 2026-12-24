# ADR-003: Ship a prebuilt item catalog inside the addon, seeded in game

## Status

Accepted

## Context

The Sets, hunting and crafting pages read the addon's item database: every wearable item ATT knows, with its name,
slot, levels, look and where it comes from. Until now each player built it themselves with the item scan, which asks
the game server about every item (about 11,000 on Forever). A new player's first scan took minutes, and a friend's sat
at 99% long enough that they killed the game (2026-12-23). Retrying unanswered items in the background (the
`item-scan-background-retry` branch) stops the tail from blocking, but a new player still downloads everything.

Most of that data is the same for every Forever player. Only the collected state (`k`) is per account, and the game
answers that from its own data without a server request, which is how the logout refresh already works.

## Decision

- `node tools/build-catalog.js` writes `addon/GlobalAltHelper/ItemCatalog.lua` from the maintainer's scanned saved file.
  It holds only static fields per item (name, quality, slot, class, subclass, item level, required level, set, icon,
  look, source), as positional lists in the order the file's own `fields` table gives. Per-account and per-ATT data
  (`k`, `from`, `hunt`), the dead list and the scan's metadata stay out. The file is committed, and the release build
  only packs it.
- The catalog's table is built only inside `ItemCatalog.load()`, so a session that doesn't need it never builds ~11,000
  tables.
- `ItemScan.lua` seeds the database from the catalog when Update is pressed (not on a full scan) and at logout. It only
  adds items that ATT lists and the database doesn't hold yet. ATT source paths and hunt spots come from the player's
  own ATT, and `k` is filled by the normal refresh. Saved items are never touched, so ADR-002's "never lower k" holds.
- Seeding runs once per catalog, recorded in `itemDB.catalog` (addon version and item count). It doesn't stamp when
  ATT's item list is empty, so a logout before ATT is ready doesn't turn the catalog off.
- The catalog is used only on a client whose language matches it (an enUS catalog also serves enGB). Other languages
  keep the normal scan.

## Alternatives Considered

- **A catalog shipped with the dashboard, with the addon saving only `k`.** That gives smaller saved files and a
  cheaper logout, but it changes both halves and the dashboard's data model. Rejected for now, because seeding in the
  addon leaves the saved file in exactly the shape the dashboard already reads.
- **Rebuilding the catalog in `build-release.ps1` on every release.** Rejected, because a release would then depend on
  whatever saved file happens to be on the build machine. A separate command produces a reviewable diff.
- **Seeding on every client language.** Rejected, because it would show English item names on the Sets page for, say,
  German players.
- **Speeding up the server fetch only (shorter timeouts, background retry).** That's done separately, but it can't
  remove the download for a new player.

## Consequences

- A new English-language player gets the whole item database with no server requests, and Update fetches only what the
  catalog lacks.
- The addon zip grows from about 103 KB to about 340 KB (an 807 KB file, about 39,000 Lua constants, well under Lua
  5.1's per-function limit). The catalog's code stays in memory for the session.
- The catalog goes stale as ATT adds items, until the maintainer reruns `node tools/build-catalog.js` and commits the
  result. Update covers the gap by fetching what's missing.
- The catalog reflects whatever the maintainer's scan saw. An item the maintainer's server never answered is absent,
  and players fetch it themselves.
