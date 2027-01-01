-- CharacterList.lua: the dashboard's character list for the game. This is the empty one a release ships.
-- WHAT: The dashboard (web/serve.py, CharacterList) replaces this file with your storage characters and the characters
--       you forgot there; MailTasks.lua reads it at every login and /reload.
-- WHY:  The game only notices a new addon file after a full restart, so the file must exist from the start.
local _, ns = ...
ns.loadedFiles = ns.loadedFiles or {}
ns.loadedFiles["CharacterList.lua"] = true
