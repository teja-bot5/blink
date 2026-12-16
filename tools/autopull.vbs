' Runs `git pull` in the Blink folder without opening a window. Used by the scheduled task.
Set fso = CreateObject("Scripting.FileSystemObject")
repo = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
CreateObject("WScript.Shell").Run "git -C """ & repo & """ pull --ff-only -q", 0, False
