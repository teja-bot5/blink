@echo off
rem Double-click to get the latest Blink. The extension notices the new files and reloads itself within a minute.
cd /d "%~dp0"
schtasks /query /tn "Blink autopull" >nul 2>&1 && schtasks /delete /tn "Blink autopull" /f >nul && echo Turned off the old 5-minute auto-update.
git pull --ff-only || (echo. & echo Update failed. Check your internet, or run "git status" in G:\blink. & pause & exit /b 1)
echo.
echo Blink is up to date. The Chrome extension reloads itself within a minute.
echo The phone app updates on its own: close and reopen it.
timeout /t 6 >nul
