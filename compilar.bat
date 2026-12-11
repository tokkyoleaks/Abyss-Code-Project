@echo off
rem Recompila AbyssCode y deja el instalador en la carpeta release.
rem Doble clic para ejecutarlo.

chcp 65001 >nul
title Compilar AbyssCode
cd /d "%~dp0"

where pnpm >nul 2>nul
if errorlevel 1 (
  echo.
  echo  No se encontro pnpm. Instalalo con:  npm install -g pnpm
  echo.
  pause
  exit /b 1
)

rem An open AbyssCode locks the release folder and the build fails.
tasklist /FI "IMAGENAME eq AbyssCode.exe" 2>nul | find /I "AbyssCode.exe" >nul
if not errorlevel 1 (
  echo.
  echo  AbyssCode esta abierto. Cierralo y vuelve a ejecutar compilar.bat.
  echo.
  pause
  exit /b 1
)

echo.
echo  [1/2] Instalando dependencias...
echo.
call pnpm install
if errorlevel 1 goto :error

echo.
echo  [2/2] Compilando la app y el instalador (tarda unos minutos)...
echo.
call pnpm dist
if errorlevel 1 goto :error

echo.
echo  Listo. El instalador esta en la carpeta release.
echo.
start "" "%~dp0release"
pause
exit /b 0

:error
echo.
echo  Algo fallo. Lee el mensaje de arriba para ver que paso.
echo.
pause
exit /b 1
