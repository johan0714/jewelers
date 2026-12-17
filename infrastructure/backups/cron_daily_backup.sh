#!/usr/bin/env bash
# Ejemplo de tarea cron diaria (02:00 UTC) en servidor Linux:
# 0 2 * * * /opt/jewelry-inventory/infrastructure/backups/cron_daily_backup.sh >> /var/log/jewelry_backup.log 2>&1
set -euo pipefail

APP_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$APP_ROOT/backend"
source .venv/bin/activate
python "$APP_ROOT/infrastructure/backups/run_daily_backup.py"
