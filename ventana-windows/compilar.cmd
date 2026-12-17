@echo off
rem =====================================================================
rem  Compila el programa de Windows (osu-mod.exe) y el importador de replays.
rem
rem  Van a una carpeta de ESTA computadora: %LOCALAPPDATA%\GhostBoard\compilado
rem  Windows no deja ejecutar programas desde una carpeta de red, y asi no se
rem  toca lo compilado en Linux (herramientas\importador\bin). El codigo y tus
rem  partidas siguen en la carpeta del proyecto.
rem
rem  Hace falta el SDK de .NET 10:  winget install Microsoft.DotNet.SDK.10
rem  Volver a ejecutarlo cada vez que cambie el codigo (el programa avisa).
rem =====================================================================
setlocal
set "SALIDA=%LOCALAPPDATA%\GhostBoard\compilado"
cd /d "%~dp0.."

where dotnet >nul 2>nul
if errorlevel 1 if exist "%ProgramFiles%\dotnet\dotnet.exe" set "PATH=%ProgramFiles%\dotnet;%PATH%"
where dotnet >nul 2>nul
if errorlevel 1 (
  echo Falta el SDK de .NET 10. Instalalo con:  winget install Microsoft.DotNet.SDK.10
  pause
  exit /b 1
)

echo Compilando el importador...
dotnet build herramientas\importador -c Release --artifacts-path "%SALIDA%" -nologo -v q -clp:ErrorsOnly
if errorlevel 1 goto fallo

echo Compilando el programa...
dotnet build ventana-windows -c Release --artifacts-path "%SALIDA%" -nologo -v q -clp:ErrorsOnly
if errorlevel 1 goto fallo

rem Accesos directos (escritorio y menu Inicio): desde la carpeta de red no se puede abrir
rem nada con doble clic.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0accesos-directos.ps1"

echo.
echo Listo: "%SALIDA%\bin\OsuMod\release\osu-mod.exe"
echo Abrelo con el acceso directo "GhostBoard" del escritorio o del menu Inicio.
exit /b 0

:fallo
echo.
echo La compilacion fallo: mira los mensajes de arriba.
pause
exit /b 1
