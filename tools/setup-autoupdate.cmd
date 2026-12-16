@echo off
rem One-time setup: pulls the Blink repo every 5 minutes and at sign-in, silently.
rem The extension then notices the new files and reloads itself. Run once; to undo:
rem   schtasks /delete /tn "Blink autopull" /f
set VBS=%~dp0autopull.vbs
schtasks /create /tn "Blink autopull" /sc minute /mo 5 /tr "wscript.exe \"%VBS%\"" /f >nul && (
  echo Blink auto-update is on: the repo is pulled every 5 minutes.
  echo Press reload on Blink in chrome://extensions once now; after that it updates by itself.
) || echo Could not create the scheduled task.
wscript.exe "%VBS%"
pause
