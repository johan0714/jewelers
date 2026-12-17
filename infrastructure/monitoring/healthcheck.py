#!/usr/bin/env python3
"""Monitors API health and verifies that daily encrypted backups succeeded within the last 26 hours."""

import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib import request as urllib_request

BACKEND_DIR = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.backups.backup_manager import send_backup_alert  # noqa: E402


def check_api(api_url: str) -> tuple[bool, str]:
    try:
        with urllib_request.urlopen(f"{api_url.rstrip('/')}/api/health", timeout=10) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            if resp.status == 200 and body.get("status") == "ok":
                return True, "API saludable"
            return False, f"Respuesta inesperada de /api/health: {body}"
    except Exception as exc:
        return False, f"No se pudo contactar /api/health: {exc}"


def check_backup_freshness(backup_dir: Path, max_age_hours: int = 26) -> tuple[bool, str]:
    log_path = backup_dir / "backup_results.jsonl"
    if not log_path.is_file():
        return False, f"No existe registro de respaldos en {log_path}"

    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=max_age_hours)
    latest_ok: dict[str, datetime] = {}

    for line in log_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        ev = json.loads(line)
        if ev.get("status") == "SUCCESS" and ev.get("type") in {"database_backup", "photos_backup"}:
            ts = datetime.fromisoformat(ev["created_at"].replace("Z", "+00:00"))
            prev = latest_ok.get(ev["type"])
            if prev is None or ts > prev:
                latest_ok[ev["type"]] = ts

    missing = []
    for kind in ("database_backup", "photos_backup"):
        ts = latest_ok.get(kind)
        if ts is None or ts < cutoff:
            missing.append(f"{kind} (último éxito: {ts.isoformat() if ts else 'nunca'})")

    if missing:
        return False, "Respaldos atrasados o faltantes: " + ", ".join(missing)
    return True, "Respaldos diarios de BD y fotografías al día"


def main() -> int:
    api_url = os.environ.get("MONITOR_API_URL", "http://localhost:8000")
    backup_dir = Path(os.environ.get("BACKUP_LOCAL_TARGET_DIR", "./external_backups")).resolve()
    webhook = os.environ.get("BACKUP_ALERT_WEBHOOK_URL", "")

    api_ok, api_msg = check_api(api_url)
    bk_ok, bk_msg = check_backup_freshness(backup_dir)

    report = {"api_ok": api_ok, "api_msg": api_msg, "backups_ok": bk_ok, "backups_msg": bk_msg}
    print(json.dumps(report, indent=2, ensure_ascii=False))

    if not (api_ok and bk_ok):
        send_backup_alert(webhook, "ALERTA de monitoreo — Inventario de Joyería", report)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
