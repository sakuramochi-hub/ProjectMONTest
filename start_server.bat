@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
rem Keep this port the same as the previous version to retain browser storage.
set "PORT=8765"
echo ActionEditor R7 を起動しています...
where py >nul 2>nul
if errorlevel 1 (
    python serve.py --port %PORT%
) else (
    py -3 serve.py --port %PORT%
)
if errorlevel 1 (
    echo.
    echo 起動できませんでした。旧サーバーを終了し、PORTの設定を確認してください。
    pause
)
endlocal
