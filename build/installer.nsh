; Anciennes inscriptions des fichiers .m3d laissees par d'autres copies du logiciel
; (installees dans un autre dossier, versions de test...) : Windows les montrait toutes dans "Ouvrir avec"
!macro cleanM3dAssociations
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.m3d"
  DeleteRegKey HKCU "Software\Classes\.m3d"
  DeleteRegKey HKCU "Software\Classes\Projet Modeleur 3D"
  DeleteRegKey HKCU "Software\Classes\Applications\Modeleur 3D.exe"
  DeleteRegKey HKCU "Software\Classes\Applications\modeleur3d.exe"
  DeleteRegKey HKCU "Software\Classes\Applications\Modeleur.exe"
!macroend

!macro customInstall
  !insertmacro cleanM3dAssociations
  ; Windows recharge les associations de fichiers, et le cache des icones pour le nouveau logo
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
!macroend

!macro customUnInstall
  !insertmacro cleanM3dAssociations
!macroend
