Unicode true
!define APPNAME "Hadrontech BMS"
!define VERSION "1.0.0"
!define EXE "Hadrontech BMS.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HadrontechBMS"
!include MUI2.nsh
!include FileFunc.nsh
Name "${APPNAME}"
OutFile "Hadrontech-BMS-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Hadrontech BMS"
InstallDirRegKey HKCU "Software\Hadrontech BMS" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "Hadrontech Industrial Solutions"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open Hadrontech BMS now"
!define MUI_FINISHPAGE_TEXT "Hadrontech BMS is installed.$\r$\n$\r$\nYour data is kept on this computer, separate from the program, so updating or uninstalling does not delete it."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "CompanyName" "Hadrontech Industrial Solutions"
VIAddVersionKey "FileDescription" "${APPNAME} installer"
VIAddVersionKey "FileVersion" "${VERSION}"

Function .onInit
  ; close the app if it is running so files can be replaced
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Pop $0
FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "..\desktop\dist\win-unpacked\*.*"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Hadrontech BMS.exe"
  CreateShortCut "$DESKTOP\Hadrontech BMS.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateDirectory "$SMPROGRAMS\Hadrontech BMS"
  CreateShortCut "$SMPROGRAMS\Hadrontech BMS\Hadrontech BMS.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateShortCut "$SMPROGRAMS\Hadrontech BMS\Uninstall Hadrontech BMS.lnk" "$INSTDIR\Uninstall Hadrontech BMS.exe"
  WriteRegStr HKCU "Software\Hadrontech BMS" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Hadrontech Industrial Solutions"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall Hadrontech BMS.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Pop $0
  Delete "$DESKTOP\Hadrontech BMS.lnk"
  RMDir /r "$SMPROGRAMS\Hadrontech BMS"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "Software\Hadrontech BMS"
  ; user data (%APPDATA%\Hadrontech BMS) is intentionally kept
SectionEnd
