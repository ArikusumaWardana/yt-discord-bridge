Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
bridgeDir = fso.GetAbsolutePathName(scriptDir & "\..\..\bridge")

shell.CurrentDirectory = bridgeDir
shell.Run "node bridge.js", 0, False
