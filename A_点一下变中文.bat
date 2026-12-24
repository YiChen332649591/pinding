@echo off
chcp 65001 >nul
cd /d "%~dp0"
title A_点一下变中文
echo 正在把工程里的文件和文件夹切换为中文名...

set "RENAME_PY="
for %%P in (
  "工具\结构改名.py"
  "工具\structure_rename.py"
  "tools\structure_rename.py"
  "tools\结构改名.py"
) do (
  if not defined RENAME_PY if exist "%%~P" set "RENAME_PY=%%~P"
)

if not defined RENAME_PY goto noscript

where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%RENAME_PY%" --to zh
  goto done
)

where python >nul 2>nul
if not errorlevel 1 (
  python "%RENAME_PY%" --to zh
  goto done
)

echo 未找到 Python 3，请先安装 Python 并确保已加入 PATH。
goto done

:noscript
echo 未找到改名脚本：工具\结构改名.py 或 tools\structure_rename.py
echo 请确认发布包完整解压后再运行。

:done
echo.
pause
