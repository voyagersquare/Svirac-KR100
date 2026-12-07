; Registracija Svirac KR-100 kao glazbenog playera u Windowsu 10/11.
; Nakon instalacije program se nudi u "Otvori pomoću", u prozoru
; "Odaberi zadanu aplikaciju za .mp3" i u Postavke > Aplikacije > Zadane aplikacije.
; Windows ne dopušta programu da se sam postavi kao zadani: korisnik ga bira jednim klikom.

!define SVIRAC_PROGID "SviracKR100.Audio"
!define SVIRAC_CAPS "Software\SviracKR100\Capabilities"
!define SVIRAC_EXE "$INSTDIR\${APP_EXECUTABLE_FILENAME}"

!macro SviracAssoc EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${SVIRAC_PROGID}" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${EXT}" ""
  WriteRegStr SHCTX "${SVIRAC_CAPS}\FileAssociations" ".${EXT}" "${SVIRAC_PROGID}"
!macroend

!macro SviracUnassoc EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${SVIRAC_PROGID}"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}\OpenWithProgids"
!macroend

!macro SviracAllTypes MACRO
  !insertmacro ${MACRO} mp3
  !insertmacro ${MACRO} wav
  !insertmacro ${MACRO} flac
  !insertmacro ${MACRO} ogg
  !insertmacro ${MACRO} oga
  !insertmacro ${MACRO} m4a
  !insertmacro ${MACRO} aac
  !insertmacro ${MACRO} opus
!macroend

!macro customInstall
  ; vrsta datoteke (ProgID)
  WriteRegStr SHCTX "Software\Classes\${SVIRAC_PROGID}" "" "Glazba (Svirac KR-100)"
  WriteRegStr SHCTX "Software\Classes\${SVIRAC_PROGID}" "FriendlyTypeName" "Glazba (Svirac KR-100)"
  WriteRegStr SHCTX "Software\Classes\${SVIRAC_PROGID}\DefaultIcon" "" "${SVIRAC_EXE},0"
  WriteRegStr SHCTX "Software\Classes\${SVIRAC_PROGID}\shell" "" "open"
  WriteRegStr SHCTX "Software\Classes\${SVIRAC_PROGID}\shell\open" "FriendlyAppName" "Svirac KR-100"
  WriteRegStr SHCTX "Software\Classes\${SVIRAC_PROGID}\shell\open\command" "" '"${SVIRAC_EXE}" "%1"'

  ; aplikacija za "Otvori pomoću"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "Svirac KR-100"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "${SVIRAC_EXE},0"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"${SVIRAC_EXE}" "%1"'

  ; mogućnosti za Postavke > Zadane aplikacije
  WriteRegStr SHCTX "${SVIRAC_CAPS}" "ApplicationName" "Svirac KR-100"
  WriteRegStr SHCTX "${SVIRAC_CAPS}" "ApplicationDescription" "Glazbeni player u obliku DJ gramofona"
  WriteRegStr SHCTX "${SVIRAC_CAPS}" "ApplicationIcon" "${SVIRAC_EXE},0"

  !insertmacro SviracAllTypes SviracAssoc

  WriteRegStr SHCTX "Software\RegisteredApplications" "Svirac KR-100" "${SVIRAC_CAPS}"

  ; javi Exploreru da su se pridruživanja promijenila (SHCNE_ASSOCCHANGED)
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  !insertmacro SviracAllTypes SviracUnassoc
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Svirac KR-100"
  DeleteRegKey SHCTX "Software\SviracKR100"
  DeleteRegKey SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegKey SHCTX "Software\Classes\${SVIRAC_PROGID}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
