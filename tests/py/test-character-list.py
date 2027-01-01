"""WHAT: Tests the character list web/serve.py writes for the game (CharacterList): its text, where it is written, and
      when it is left alone.
WHY:  It is the only file the dashboard writes into the game's folders, so it must touch nothing else. Temp folders only.

Run:  python tests/py/test-character-list.py    (also run by node tests/run-all.js)
"""

import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web"))
import serve  # noqa: E402  (the path has to be set first)

passed = failed = 0


def check(name, got, want=True):
    """WHAT: Counts one result. WHY: run-all.js reads "FAIL" lines and the final "N passed, M failed"."""
    global passed, failed
    if got == want:
        passed += 1
    else:
        failed += 1
        print(f"FAIL {name}\n  got  {got!r}\n  want {want!r}")


def write(path, text):
    """WHAT: Puts text in a file, making its folder."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def read(path):
    """WHAT: The file's text."""
    with open(path, encoding="utf-8") as f:
        return f.read()


with tempfile.TemporaryDirectory() as tmp:
    # WHAT: Every path serve.py would use points into the temp folder. WHY: The real game folder must stay untouched.
    serve.wow_roots = lambda: [os.path.join(tmp, "wow")]
    serve.FORGOTTEN_PATH = os.path.join(tmp, "data", "forgotten.json")
    serve.STORAGE_PATH = os.path.join(tmp, "data", "storage.json")
    forever, retail = (os.path.join(tmp, "wow", f, "Interface", "AddOns", "GlobalAltHelper") for f in ("_forever_", "_retail_"))
    lst = serve.CharacterList()
    write(os.path.join(forever, "GlobalAltHelper.toc"), "## Title: x\nMailTasks.lua\nCharacterList.lua\n")
    target = os.path.join(forever, "CharacterList.lua")
    check("off by default (test ports): nothing written", (lst.sync(), os.path.exists(target)), ({"state": "off"}, False))
    lst.on = True
    write(serve.FORGOTTEN_PATH, json.dumps({"keys": {'Old "Bank"\\\n': {"name": "x", "at": 200}, "Zoë-Realm": {"at": 7.9}, "Bad": 3}}))
    write(serve.STORAGE_PATH, json.dumps({"roles": {"Alliance": {"general": "New-Bank", "cloth": ""}}}))
    os.utime(serve.STORAGE_PATH, (1234, 1234))
    check("written", lst.sync(), {"state": "ok"})
    text = read(target)
    check("quotes, backslash and newline can't end the string", '["Old \\034Bank\\034\\092\\010"] = 200,' in text)
    check("accents kept, time as a whole number, damaged entry = 0", '["Zoë-Realm"] = 7,' in text and '["Bad"] = 0,' in text)
    check("roles with their time, empty role left out", "rolesAt = 1234," in text and '["Alliance"] = { ["general"] = "New-Bank", },' in text)
    os.utime(target, (5, 5))
    lst.sync()
    check("unchanged: not written again", os.path.getmtime(target), 5.0)
    write(target, "-- emptied by an addon update")
    lst.sync()
    check("an addon update's empty file is replaced", read(target), text)
    write(os.path.join(retail, "GlobalAltHelper.toc"), "MailTasks.lua\n")
    check("an older addon: reported, its folder left alone", (lst.sync(), os.listdir(retail)), ({"state": "old-addon"}, ["GlobalAltHelper.toc"]))
    check("only the list was added, no temp files", sorted(os.listdir(forever)), ["CharacterList.lua", "GlobalAltHelper.toc"])
    serve.wow_roots = lambda: [os.path.join(tmp, "nowhere")]
    check("no addon found", lst.sync(), {"state": "no-addon"})

print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
