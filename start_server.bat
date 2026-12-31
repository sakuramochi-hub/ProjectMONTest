@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
set "PORT=8765"
set "SERVER_EXIT=1"
echo Starting ActionEditor R8.7...

where py >nul 2>nul
if not errorlevel 1 goto :try_py
goto :try_python

:try_py
py -3 --version >nul 2>nul
if errorlevel 1 goto :try_python
py -3 -X utf8 serve.py --port %PORT%
set "SERVER_EXIT=%ERRORLEVEL%"
goto :finish

:try_python
where python >nul 2>nul
if errorlevel 1 goto :python_missing
python --version >nul 2>nul
if errorlevel 1 goto :python_missing
python -X utf8 serve.py --port %PORT%
set "SERVER_EXIT=%ERRORLEVEL%"
goto :finish

:python_missing
echo Python 3 was not found. Install Python 3 and try again.
set "SERVER_EXIT=1"

:finish
if not "%SERVER_EXIT%"=="0" (
    echo.
    echo ActionEditor could not start.
    echo - If port 8765 is in use, stop the previous server with Ctrl+C.
    echo - Make sure Python 3 is installed and available.
    echo - Launch this file again after checking the items above.
    echo.
    pause
)
endlocal
