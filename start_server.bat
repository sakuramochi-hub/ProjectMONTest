@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
echo ActionEditor R6 を起動しています...
where py >nul 2>nul
if errorlevel 1 (
    python serve.py --port 8765
) else (
    py -3 serve.py --port 8765
)
if errorlevel 1 (
    echo.
    echo 起動できませんでした。Python 3 がインストールされているか確認してください。
    pause
)
endlocal
