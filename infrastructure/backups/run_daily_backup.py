#!/usr/bin/env python3
"""Daily encrypted backup runner: PostgreSQL (30-day retention) + Independent Photos Backup."""

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.backups.backup_manager import (  # noqa: E402
    create_database_backup,
    create_independent_photos_backup,
    load_effective_backup_config,
)
from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.storage.photo_storage import get_photo_storage  # noqa: E402


def main() -> int:
    settings = get_settings()
    effective = load_effective_backup_config(settings)
    target_dir = Path(effective["target_dir"]).resolve()
    retention_days = int(effective["retention_days"])

    db_res = create_database_backup(
        database_url=settings.database_url,
        target_dir=target_dir,
        encryption_key_b64=settings.backup_encryption_key,
        retention_days=retention_days,
        alert_webhook_url=settings.backup_alert_webhook_url,
    )

    with SessionLocal() as db:
        photos_res = create_independent_photos_backup(
            db=db,
            photo_storage=get_photo_storage(),
            target_dir=target_dir,
            encryption_key_b64=settings.backup_encryption_key,
            retention_days=retention_days,
            alert_webhook_url=settings.backup_alert_webhook_url,
        )

    print(json.dumps({"database": db_res, "photos": photos_res}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
