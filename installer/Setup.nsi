Unicode true
Name "AvatarScheduler Setup"
OutFile "${OUTPUT_EXE}"
RequestExecutionLevel user
InstallDir "$DOCUMENTS\Vencord"
Page directory
Page instfiles

Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "Install.ps1"
  SetOutPath "$PLUGINSDIR\avatarScheduler"
  File "..\avatarScheduler\Calendar.tsx"
  File "..\avatarScheduler\index.tsx"
  File "..\avatarScheduler\queue.ts"
  File "..\avatarScheduler\style.css"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\Install.ps1" -Checkout "$INSTDIR" -PluginFiles "$PLUGINSDIR\avatarScheduler"'
  Pop $0
  StrCmp $0 "0" done
  MessageBox MB_OK|MB_ICONSTOP "Setup could not finish. Open Show details and check the error. Your existing plugin settings were preserved." /SD IDOK
  SetErrorLevel 1
  Abort
done:
  SetErrorLevel 0
SectionEnd

