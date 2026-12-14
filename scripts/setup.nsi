Unicode true
RequestExecutionLevel user
Name "SpotRead Preview"
OutFile "SpotRead-0.3.0-Windows-${ARCH}.exe"
InstallDir "$LOCALAPPDATA\Programs\SpotRead Preview"
Icon "SpotRead.ico"
UninstallIcon "SpotRead.ico"
SetCompressor /SOLID zlib
BrandingText "SpotRead Preview 0.3.0"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SpotReadPreview"
Section "Install"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "payload\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\SpotRead Preview.lnk" "$INSTDIR\SpotRead.exe" "" "$INSTDIR\SpotRead.ico"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "SpotRead Preview"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "0.3.0"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\SpotRead.ico"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\SpotRead Preview.lnk"
  DeleteRegKey HKCU "${REGKEY}"
  !include "remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
