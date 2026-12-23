# Documentation Zones

Project-specific tagged-zone configuration for `update-docs` (see `~/.claude/skills/update-docs/SKILL.md`). Each zone key corresponds to an HTML comment marker pair (`<!-- KEY:START -->` / `<!-- KEY:END -->`) in the named file. `update-docs` reads this file to know which zones exist and what each one covers.

Created 2026-12-22 by `/update-docs --first-run`.

## docs/architecture.md

| Zone key | Section | What changes trigger it |
|----------|---------|--------------------------|
| `ARCH:data-flow` | Data flow diagram: game → addon → saved file → `serve.py` → dashboard, plus the dashboard's own stored files | A new data source, helper route or file passed between the parts |
| `ARCH:saved-data` | What the addon's saved file holds (characters, missing lists, account-wide log, item database, history) | A saved field added, removed or changed in meaning |
| `ARCH:addon-logout` | What the addon does at logout and on `/gah save` (the ATT pass, missing lists, item refresh, log, snapshot, timings) | A change to a logout step or to the in-game scans |
| `ARCH:dashboard-modules` | The `web/` modules and what each one does | A new dashboard module, or a change in what a module does |
| `ARCH:estimates` | How a stale alt is estimated: matching, passing gains up to parent rows, Unique-mode shared looks, block reasons, accuracy check | A change to how estimates are calculated or when they're blocked |
| `ARCH:helper-storage` | `serve.py`'s routes and stored files, and the browser-storage fallback | A new or changed `/api/` route or `data/` file |
| `ARCH:testing` | The test setup: JS tests, Lua tests through Fengari, the `--real` pass | A new kind of test, or a change to how tests run |
| `ARCH:feature-inventory` | Feature → module → ADR table | A new or changed feature; a new ADR |
| `ARCH:adr-index` | ADR index with one-line descriptions | A new ADR |

**Human-authored, never touched:** `## System Overview`.

## docs/summary.md

| Zone key | Section | What changes trigger it |
|----------|---------|--------------------------|
| `SUMMARY:current-state` | Current capabilities in plain English | A new or changed user-facing capability |
| `SUMMARY:in-progress` | Active PRDs and what they are adding | A PRD's status changes |

**Human-authored, never touched:** `## Overview`.

## README.md

| Zone key | Section | What changes trigger it |
|----------|---------|--------------------------|
| `README:current-capabilities` | Short list of shipped user-facing features | A new or changed user-facing capability |

The README has no `README:current-capabilities` markers yet, so `update-docs` skips this zone until they are added. Everything else in `README.md` is written by hand and is never modified by `update-docs`.
