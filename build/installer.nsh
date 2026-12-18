; A real, editable directory page follows the normal install-mode page.
; Applying defaults here avoids electron-builder resetting $INSTDIR afterwards.
; Upgrades and an explicit /D=... preserve their standard precedence.
!macro customPageAfterChangeDir
  !ifndef BUILD_UNINSTALLER
    Var RicochetDirectoryVisited
    !define MUI_PAGE_CUSTOMFUNCTION_PRE RicochetDirectoryPre
    !insertmacro MUI_PAGE_DIRECTORY

    Function RicochetDirectoryPre
      ${If} $RicochetDirectoryVisited != "1"
        StrCpy $RicochetDirectoryVisited "1"
        ${If} $hasPerUserInstallation != "1"
        ${AndIf} $hasPerMachineInstallation != "1"
          !insertmacro GetDParameter $R0
          ${If} $R0 == ""
            ${If} ${FileExists} "D:\*.*"
              StrCpy $INSTDIR "D:\software\Ricochet"
            ${Else}
              StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Ricochet"
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${EndIf}
    FunctionEnd
  !endif
!macroend
