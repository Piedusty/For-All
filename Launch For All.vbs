Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = appDir & "\node_modules\electron\dist\electron.exe"
If fso.FileExists(exePath) And fso.FileExists(appDir & "\out\electron\electron\main\index.js") Then
  shell.CurrentDirectory = appDir
  shell.Run """" & exePath & """ .", 1, False
Else
  shell.Run """" & appDir & "\Launch For All.bat""", 1, False
End If
