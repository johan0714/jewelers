@echo off
title Joyeria Central - Iniciando aplicativo
cd /d "%~dp0"

echo ========================================================
echo   JOYERIA CENTRAL - Sistema de Inventario PWA
echo ========================================================
echo.

if not exist "backend\.venv\Scripts\python.exe" (
    echo [ERROR] No se encontro el entorno virtual en backend\.venv
    pause
    exit /b 1
)

if not exist "frontend\node_modules\vite\bin\vite.js" (
    echo [ERROR] No se encontraron las dependencias en frontend\node_modules
    pause
    exit /b 1
)

echo [1/3] Iniciando Backend API (http://127.0.0.1:8000)...
start "Joyeria Central - Backend API" /D "%~dp0backend" cmd /k ".\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

echo [2/3] Iniciando Frontend PWA (http://127.0.0.1:5173)...
start "Joyeria Central - Frontend PWA" /D "%~dp0frontend" cmd /k "node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173"

echo [3/3] Abriendo navegador en http://127.0.0.1:5173/ ...
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:5173/"

echo.
echo Aplicativo iniciado. Puedes cerrar esta ventana (deja abiertas las ventanas de Backend y Frontend mientras uses la app).
timeout /t 4 >nul
