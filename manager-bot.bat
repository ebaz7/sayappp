@echo off
cd /d "%~dp0"
title Sayan Gateway Manager

:MENU
cls
echo =====================================================================
echo                 SAYAN GATEWAY MANAGER v2.0 (EN)
echo =====================================================================
echo Working Directory: %CD%
echo.
echo   [1] Install, Build, Start ^& Auto-Start (Custom Port + PM2)
echo   [2] GitHub Update (Auto-Backup + Pull + Rebuild)
echo   [3] Uninstall Service (Auto-Backup + Stop PM2)
echo   [4] Manual Backup (Configs ^& Storage)
echo   [5] Restore Backup (Latest Safe Backup)
echo   [6] Restart Service ^& Fix Ping / DNS
echo   [7] Setup Windows Auto-Start
echo   [8] Exit
echo.
echo =====================================================================

set choice=
set /p choice=Select an option (1-8): 

if "%choice%"=="1" goto INST
if "%choice%"=="2" goto UPD
if "%choice%"=="3" goto UNINST
if "%choice%"=="4" goto BK
if "%choice%"=="5" goto REST
if "%choice%"=="6" goto RESTAR
if "%choice%"=="7" goto AUTO
if "%choice%"=="8" goto FIN

echo Invalid option. Please try again.
timeout /t 2 >nul
goto MENU

:INST
cls
echo === INSTALLING SAYAN GATEWAY ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
(node scripts/manager_cli.cjs install & if errorlevel 1 echo [FAILED] Installation stopped due to errors above. & echo. & pause & goto MENU)

:UPD
cls
echo === UPDATING FROM GITHUB ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
set "repourl="
set /p "repourl=Enter Git URL (leave blank for default: https://github.com/ebaz7/amfer.git): "
if "%repourl%"=="" goto UPD_DEFAULT
(node scripts/manager_cli.cjs update "%repourl%" & if errorlevel 1 echo [FAILED] Update stopped due to errors above. & echo. & pause & goto MENU)

:UPD_DEFAULT
(node scripts/manager_cli.cjs update & if errorlevel 1 echo [FAILED] Update stopped due to errors above. & echo. & pause & goto MENU)

:UNINST
cls
echo === UNINSTALLING SERVICE ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
node scripts/manager_cli.cjs uninstall
echo.
pause
goto MENU

:BK
cls
echo === CREATING BACKUP ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
node scripts/manager_cli.cjs backup
echo.
pause
goto MENU

:REST
cls
echo === RESTORING BACKUP ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
node scripts/manager_cli.cjs restore
echo.
pause
goto MENU

:RESTAR
cls
echo === RESTARTING ^& OPTIMIZING PING ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
node scripts/manager_cli.cjs restart
echo.
pause
goto MENU

:AUTO
cls
echo === SETTING UP AUTO-START ===
call :ENSURE_NODE
if %errorlevel% neq 0 goto ERR_PAUSE
node scripts/manager_cli.cjs autostart
echo.
pause
goto MENU

:ERR_PAUSE
echo.
pause
goto MENU

:ENSURE_NODE
set "NODE_EXE="
for /f "delims=" %%I in ('where node 2^>nul') do (
  if not defined NODE_EXE set "NODE_EXE=%%I"
)
if defined NODE_EXE exit /b 0

call :CHECK_NODE_DIR "%ProgramFiles%\nodejs"
call :CHECK_NODE_DIR "%LOCALAPPDATA%\Programs\nodejs"
call :CHECK_NODE_DIR "%ProgramFiles(x86)%\nodejs"
call :CHECK_NODE_DIR "C:\Program Files\nodejs"
call :CHECK_NODE_DIR "C:\nodejs"
if defined NVM_SYMLINK call :CHECK_NODE_DIR "%NVM_SYMLINK%"
call :CHECK_NODE_DIR "%APPDATA%\nvm\current"
call :CHECK_NODE_DIR "%USERPROFILE%\scoop\apps\nodejs\current"
if defined NODE_EXE goto NODE_FOUND_LOG

echo.
echo [ERROR] Node.js is NOT installed or not in system PATH on this computer.
echo         Sayan Gateway requires Node.js LTS (v20 or v22).
echo.
where winget >nul 2>&1
if %errorlevel% neq 0 goto NODE_MANUAL_INSTALL

set "instnode="
set /p "instnode=Install Node.js LTS automatically right now via winget? (Y/n): "
if /i "%instnode%"=="n" goto NODE_MANUAL_INSTALL

echo [INFO] Installing OpenJS.NodeJS.LTS... Please wait.
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
call :CHECK_NODE_DIR "%ProgramFiles%\nodejs"
call :CHECK_NODE_DIR "%LOCALAPPDATA%\Programs\nodejs"
call :CHECK_NODE_DIR "%ProgramFiles(x86)%\nodejs"
call :CHECK_NODE_DIR "C:\Program Files\nodejs"
if defined NODE_EXE goto NODE_INSTALLED_OK

echo [WARN] Node.js finished installing, please close this window and re-run manager-bot.bat.
exit /b 1

:NODE_FOUND_LOG
echo [INFO] Found Node.js at: "%NODE_EXE%"
exit /b 0

:NODE_INSTALLED_OK
echo [OK] Node.js installed successfully! Continuing...
echo.
exit /b 0

:NODE_MANUAL_INSTALL
echo Please download and install Node.js LTS from: https://nodejs.org/
echo After installing Node.js, close this window and run manager-bot.bat again.
exit /b 1

:CHECK_NODE_DIR
if defined NODE_EXE exit /b 0
if not exist "%~1\node.exe" exit /b 0
set "NODE_EXE=%~1\node.exe"
set "PATH=%~1;%PATH%"
exit /b 0

:FIN
echo Exiting Manager.
exit /b 0
