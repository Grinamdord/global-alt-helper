@echo off
rem WHAT: Starts the local dashboard server WITHOUT a console window and opens the dashboard in the default browser.
rem WHY:  One double-click instead of typing commands, and no black window left on screen (user request). "-I" runs
rem       Python in isolated mode (ignores the current folder and user site-packages), so nothing but serve.py and the
rem       standard library is loaded. Stop the dashboard with the Stop button on its toolbar; messages and errors go to
rem       data\dashboard.log.

rem WHAT: Find a working Python 3: "python" first, then the "py" launcher that the python.org installer adds.
rem WHY:  Public release: many Windows players have only one of the two, and "python" may be the Microsoft Store stub,
rem       which exists on PATH but doesn't run anything. Test-running a no-op tells real from stub before starting.
set "PY="
python -c "import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)" >nul 2>&1 && set "PY=python"
if not defined PY py -3 -c "import sys" >nul 2>&1 && set "PY=py -3"
if not defined PY (
	echo Python 3 was not found.
	echo Install it from https://www.python.org/downloads/ ^(tick "Add python.exe to PATH"^), then run this again.
	pause
	exit /b 1
)

rem WHAT: The windowless Python (pythonw.exe) next to the one found above.
rem WHY:  pythonw runs the server with no console window; "start" launches it and this window closes right away.
set "PYW="
for /f "delims=" %%P in ('%PY% -c "import sys, os; p = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe'); print(p if os.path.exists(p) else '')"') do set "PYW=%%P"

if defined PYW (
	start "" "%PYW%" -I "%~dp0web\serve.py"
	exit /b 0
)

rem WHAT: No pythonw (unusual installs): run in this window as before, so the dashboard still works.
%PY% -I "%~dp0web\serve.py"
if errorlevel 1 pause
