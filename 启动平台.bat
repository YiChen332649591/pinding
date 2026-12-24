@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 游戏插拔平台服务  http://127.0.0.1:8765

rem 已有服务在跑就直接开浏览器，不重复起进程
netstat -ano | findstr ":8765 " | findstr LISTENING >nul
if not errorlevel 1 (
  echo 平台服务已在运行，直接打开浏览器...
  start "" http://127.0.0.1:8765
  timeout /t 2 >nul
  exit /b
)

set GAMEPLUG_OPEN=1
set "SERVER_PY=server.py"
if not exist "server.py" if exist "服务端.py" set "SERVER_PY=服务端.py"
echo ============================================
echo   游戏插拔平台启动中...
echo   地址: http://127.0.0.1:8765
echo   关闭本窗口即停止服务
echo ============================================

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 "%SERVER_PY%"
  goto end
)
where python >nul 2>nul
if %errorlevel%==0 (
  python "%SERVER_PY%"
  goto end
)
echo [错误] 未找到 Python，请先安装 Python 3.10+（安装时勾选 Add to PATH）。

:end
echo.
echo 服务已停止，按任意键关闭窗口。
pause >nul
