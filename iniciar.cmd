@echo off
rem Abre el marcador fantasma en Windows (como iniciar.sh en Linux).
rem Si todavia no esta compilado, primero lo compila (ventana-windows\compilar.cmd).
rem Opciones: --demo, --alternar, --salir (ver ventana-windows\LEEME.md).
set "PROGRAMA=%LOCALAPPDATA%\osu_mod\compilado\bin\OsuMod\release\osu-mod.exe"
if not exist "%PROGRAMA%" (
  call "%~dp0ventana-windows\compilar.cmd"
  if errorlevel 1 exit /b 1
)
start "" "%PROGRAMA%" %*
