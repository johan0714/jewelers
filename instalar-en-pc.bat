@echo off
setlocal EnableDelayedExpansion
title Joyeria Central - Instalacion Inicial en PC
cd /d "%~dp0"

echo ============================================================
echo   JOYERIA CENTRAL - Instalador inicial para Windows
echo ============================================================
echo.

REM 1. Verificar Python
where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python no esta instalado o no esta en el PATH.
    echo Descarga Python 3.12 desde https://www.python.org/downloads/
    echo IMPORTANTE: Marca la casilla "Add python.exe to PATH" al instalar.
    echo.
    pause
    exit /b 1
)

REM 2. Verificar Node.js
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js no esta instalado.
    echo Descarga Node.js 22 LTS desde https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo [1/4] Preparando entorno del servidor (Python)...
cd /d "%~dp0backend"
if not exist ".venv\Scripts\python.exe" (
    python -m venv .venv
    if errorlevel 1 (
        echo [ERROR] No se pudo crear el entorno virtual de Python.
        pause
        exit /b 1
    )
)

".venv\Scripts\python.exe" -m pip install --upgrade pip --quiet
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Fallo la instalacion de dependencias de Python.
    pause
    exit /b 1
)

echo.
echo [2/4] Configurando claves locales y base de datos...
if not exist ".env" (
    set "ADMIN_PASS="
    set /p "ADMIN_PASS=Escribe la contrasena para el usuario 'admin' (Enter para usar Joyeria2026!): "
    if "!ADMIN_PASS!"=="" set "ADMIN_PASS=Joyeria2026!"

    ".venv\Scripts\python.exe" -c "import os, base64, secrets; from pathlib import Path; pw = os.environ['ADMIN_PASS']; env_text = f'''APP_ENV=development\nAPP_NAME=Jewelry Inventory API\nDATABASE_URL=sqlite:///./local_dev.db\nJWT_SECRET_KEY={secrets.token_urlsafe(48)}\nJWT_ALGORITHM=HS256\nACCESS_TOKEN_EXPIRE_MINUTES=60\nOFFLINE_SESSION_EXPIRE_DAYS=7\nCORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173\nSTORAGE_BACKEND=local\nLOCAL_STORAGE_PATH=./local_storage/photos\nBOOTSTRAP_ADMIN_USERNAME=admin\nBOOTSTRAP_ADMIN_EMAIL=admin@joyeria.local\nBOOTSTRAP_ADMIN_FULL_NAME=Administrador Principal\nBOOTSTRAP_ADMIN_PASSWORD={pw}\nBACKUP_ENCRYPTION_KEY={base64.urlsafe_b64encode(os.urandom(32)).decode()}\nBACKUP_RETENTION_DAYS=30\nBACKUP_LOCAL_TARGET_DIR=./external_backups\n'''; Path('.env').write_text(env_text, encoding='utf-8')"
    echo [OK] Archivo backend\.env generado con claves unicas de seguridad.
) else (
    echo [OK] Se conserva el archivo backend\.env existente.
)

".venv\Scripts\python.exe" -m alembic upgrade head
if errorlevel 1 (
    echo [ERROR] No se pudieron aplicar las migraciones de base de datos.
    pause
    exit /b 1
)

echo.
echo [3/4] Instalando interfaz web (Frontend PWA)...
cd /d "%~dp0frontend"
if exist "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" (
    node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" install --no-audit --no-fund
) else (
    call npm.cmd install --no-audit --no-fund
)
if errorlevel 1 (
    echo [ERROR] Fallo la instalacion de dependencias del Frontend.
    pause
    exit /b 1
)

echo.
echo [4/4] Verificando compilacion del aplicativo...
node ./node_modules/vite/bin/vite.js build
if errorlevel 1 (
    echo [ERROR] Fallo la verificacion de compilacion del Frontend.
    pause
    exit /b 1
)

cd /d "%~dp0"
echo.
echo ============================================================
echo   INSTALACION COMPLETADA CON EXITO
echo ============================================================
echo.
echo Para abrir el programa todos los dias, haz doble clic en:
echo   iniciar-joyeria.bat
echo.
echo IMPORTANTE: Guarda una copia segura del archivo backend\.env
echo (contiene la llave de cifrado de respaldos).
echo.
pause
