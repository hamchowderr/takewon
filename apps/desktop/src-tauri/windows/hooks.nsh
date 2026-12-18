; Installer hooks for the Windows (NSIS) build, wired in tauri.conf.json (bundle.windows.nsis.installerHooks).

; Builds before the rename to Takewon installed the program as ncat-dash-desktop.exe in the same
; folder. Installing over one of them leaves that 18 MB file behind, so remove it.
!macro NSIS_HOOK_POSTINSTALL
  Delete "$INSTDIR\ncat-dash-desktop.exe"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\ncat-dash-desktop.exe"
!macroend
