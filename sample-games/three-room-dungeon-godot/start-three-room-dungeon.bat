@echo off
setlocal
set "GODOT=%GODOT_BIN%"
if not defined GODOT for %%I in (godot.exe) do set "GODOT=%%~$PATH:I"
if not defined GODOT if exist "%ProgramFiles%\Godot\godot.exe" set "GODOT=%ProgramFiles%\Godot\godot.exe"
if not defined GODOT if exist "%LocalAppData%\Programs\Godot\godot.exe" set "GODOT=%LocalAppData%\Programs\Godot\godot.exe"
if not defined GODOT (
  echo Godot 4.6+ not found. Set GODOT_BIN or add godot.exe to PATH.
  pause
  exit /b 1
)
start "" "%GODOT%" --path "%~dp0"