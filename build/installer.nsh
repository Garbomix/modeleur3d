!macro customInstall
  ; Vide le cache des icones de Windows pour que le raccourci affiche le nouveau logo
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
!macroend
