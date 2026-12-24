@echo off
chcp 65001 >nul
cd /d "%~dp0"
title A Click to English
echo Switching project files and folders to English names...

set "RENAME_PY="
for %%P in (
  "tools\structure_rename.py"
  "tools\结构改名.py"
  "工具\structure_rename.py"
  "工具\结构改名.py"
) do (
  if not defined RENAME_PY if exist "%%~P" set "RENAME_PY=%%~P"
)

if not defined RENAME_PY goto noscript

where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%RENAME_PY%" --to en
  goto done
)

where python >nul 2>nul
if not errorlevel 1 (
  python "%RENAME_PY%" --to en
  goto done
)

echo Python 3 was not found. Please install Python 3 and add it to PATH.
goto done

:noscript
echo Rename script not found: tools\structure_rename.py or 工具\结构改名.py
echo Please make sure the release package was fully extracted.

:done
echo.
pause
