Unicode true
!define APPNAME "Hadrontech BMS"
!define VERSION "1.0.30"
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
VIProductVersion "1.0.30.0"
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
  ; remove the previous version's program files first (data and backups are stored elsewhere and are not touched)
  IfFileExists "$INSTDIR\Uninstall Hadrontech BMS.exe" 0 +3
    IfFileExists "$INSTDIR\${EXE}" 0 +2
      ExecWait '"$INSTDIR\Uninstall Hadrontech BMS.exe" /S _?=$INSTDIR'
  SetOutPath "$INSTDIR"
  File /r "..\desktop\dist\win-unpacked\*.*"
  ; the icon file gets a new name each version, so Windows cannot keep showing an old saved copy
  Delete "$INSTDIR\icon.ico"
  File "/oname=Hadrontech-${VERSION}.ico" "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Hadrontech BMS.exe"
  CreateShortCut "$DESKTOP\Hadrontech BMS.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\Hadrontech-${VERSION}.ico" 0
  CreateDirectory "$SMPROGRAMS\Hadrontech BMS"
  CreateShortCut "$SMPROGRAMS\Hadrontech BMS\Hadrontech BMS.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\Hadrontech-${VERSION}.ico" 0
  CreateShortCut "$SMPROGRAMS\Hadrontech BMS\Uninstall Hadrontech BMS.lnk" "$INSTDIR\Uninstall Hadrontech BMS.exe"
  WriteRegStr HKCU "Software\Hadrontech BMS" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Hadrontech Industrial Solutions"
  ; tell Windows the icons changed so the desktop and Start menu refresh now
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Hadrontech-${VERSION}.ico"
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
  ; remove the program but keep a "Data" folder if the BMS stored the records beside the program
  FindFirst $0 $1 "$INSTDIR\*.*"
  rmloop:
    StrCmp $1 "" rmdone
    StrCmp $1 "." rmnext
    StrCmp $1 ".." rmnext
    StrCmp $1 "Data" rmnext
    IfFileExists "$INSTDIR\$1\*.*" 0 rmfile
      RMDir /r "$INSTDIR\$1"
      Goto rmnext
    rmfile:
      Delete "$INSTDIR\$1"
    rmnext:
    FindNext $0 $1
    Goto rmloop
  rmdone:
  FindClose $0
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "Software\Hadrontech BMS"
  ; user data (%APPDATA%\Hadrontech BMS) is intentionally kept
SectionEnd
