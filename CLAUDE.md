# GlobalAltHelper — project rules

Project-level rules for Claude, layered on the global `~/.claude/CLAUDE.md` (this file wins where they conflict).
Each rule came from incident reports in `docs/incidents/archive/` (numbers in brackets).

## Working rules (from incidents)

1. **Game-facing code is untested until seen in game.** Tests stub the game, so anything that touches the client is
   unverified until seen in game: frames and focus, events, protected or Blizzard UI calls, pasted text, and other
   addons' APIs (ATT, GearQuest). Report such work as "untested in game" with a concrete in-game check, such as a
   `/dump` or the exact click to try, and never report it as done from stub tests.
   Before building on a game call this addon hasn't used yet, have the user run a one-line `/run` or `/dump` of it in
   game, including a case where the answer should be empty or "no", and write the stubs from the real answers.
   When the check has more than one step, or the user and Claude take turns, give the whole sequence in order the first
   time: numbered parts, each marked "you" or "me", with what must be true before it starts (such as WoW fully closed),
   what to send back, and which part to do now. Before giving an expected number, check in the code that the line shown
   counts the same thing as the number's source; if that isn't certain, say what the number should roughly be and why it
   may differ. If the number comes from an older save, first work out from that save's own totals per expansion and
   ATT mode which ATT settings it was made with; a PRD's or note's description of the save isn't enough.
   [004, 017, 019, 021, 023, 032, 039, 041, 042, 044]
2. **New saved fields: check the dashboard's merge.** The served dashboard merges each saved file field by field
   (`web/merge.js`), so a new top-level field or record field can be dropped there. For any new saved field, check that
   merge and test through the served page, not only `buildModel` on a parsed file. [011, 026]
3. **Check against real data and the user's own reference.** Verify features on the user's real saved files, not only
   synthetic fixtures (gold for level-1 characters, every class and race). Match the number the user actually compares
   in game (ATT's Mini List, their reference addon) and the wording of the request. Look things up (Forever's race
   list, Wowhead's Forever data, ATT's source) instead of assuming, and count from the local data before recommending
   something.
   Before recommending an outside source or service (prices, data, an API), search for exactly what is needed, not
   only the general topic, compare every fitting result, and name any that weren't checked.
   A saved number that looks wrong may be ATT counting with other settings: before calling it bad data or
   building on it, look for the same total in other characters' and later saves, and ask the user whether ATT's
   settings changed. When rows are sorted into named groups or filters, list the real rows in each group, on both
   game tabs, and check that they are what a player would expect from the name; matching totals don't show this. If
   most rows land in an "Unknown" group, find out why before building on the split.
   [001, 002, 005, 006, 007, 008, 012, 013, 014, 018, 022, 029, 031, 036, 037, 043]
4. **Search before naming or re-implementing.** Before registering a slash command or global, grep ATT's source and
   the other installed addons for the name. Before writing a helper, check whether the addon already has one (for
   example `BagContainers()` in Inventory.lua). [003, 020]
5. **This machine is live.**
   - Both WoW AddOns folders (`_retail_` and `_forever_`) are links to this folder's `addon/GlobalAltHelper`, so
     changing this folder changes what the game loads. Do addon work in a worktree, and merge into this folder only
     after the in-game check (or the issue's in-game acceptance criteria) has passed.
   - Any run of `web/serve.py` without `--port` takes over port 8765 and stops the user's dashboard; that includes
     `--help`. Use `--port <other> --no-browser` for checks.
   - A check that guards a destructive step must stop it (fail the command), not just print, and closing the browser
     tab doesn't stop the dashboard. [033, 034, 035]
6. **Diagnosis.** Call a cause a candidate until it explains every symptom and the result has been repeated; one
   before/after sample proves nothing for an intermittent fault. An error inside a check is never "harmless"; it means
   the check is incomplete. Test with the real load pattern: parallel requests, a cold cache. Only report steps as done
   if a tool call actually ran them. [015, 016, 024, 025, 028]
7. **Releases and either/or questions.** Before any push or release, list the open pre-release items in `docs/todo.md`
   and ask which to finish first. Phrase either/or questions by action ("ship as 0.3.0" / "ship as 0.3.1"), never
   yes/no, and ask again when the reply fits both. [027, 030]
8. **GitHub posts.** Before anything that writes to GitHub (issue, comment, close, label, release), including from a
   skill such as `/quick-issue`, `/to-issues` or `/close-issue`: read the GitHub notes in `.claude/memory/decisions.md`,
   ask the user to approve that use of the Grinamdord login, and check that `gh api user` answers `Grinamdord` for the
   token in use. If it doesn't, post nothing. Never use plain `gh` for writing here; reading is fine. [040]
9. **A page must answer the player's question, not only show the data.** Before calling a new or changed page, dialog
   or message done, go through it in a browser (or have the user do so in game) as a player who hasn't read the PRD,
   including its first-use state (nothing chosen, prices or lookups not loaded yet). At each point where the player
   picks something, the text on screen must say what it is, why it matters and what to do next, naming the actual
   item, place and amount instead of "the item below". When the user reported the gap, answer each part of their
   question using only the text on screen; any part that can't be answered isn't done. A test that the text appears
   doesn't check this. Changes that don't alter what the player sees don't need it. [045, 046]
