#!/usr/bin/env python3
"""Verifies latest encrypted DB + Independent Photos backups by performing a real restore check."""

import json
import os
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.backups.backup_manager import verify_full_restore  # noqa: E402
from app.core.config import get_settings  # noqa: E402


def main() -> int:
    settings = get_settings()
    target_dir = Path(settings.backup_local_target_dir).resolve()
    db_metas = sorted((target_dir / "database").glob("*.meta.json"))
    photo_metas = sorted((target_dir / "photos").glob("*.meta.json"))
    if not db_metas or not photo_metas:
        print("ERROR: No se encontraron respaldos previos de BD y fotografías para verificar.", file=sys.stderr)
        return 1

    with tempfile.TemporaryDirectory() as tmp:
        result = verify_full_restore(
            db_meta_path=db_metas[-1],
            photos_meta_path=photo_metas[-1],
            encryption_key_b64=settings.backup_encryption_key,
            restore_work_dir=Path(tmp),
            postgres_restore_url=os.environ.get("RESTORE_TEST_DATABASE_URL"),
        )
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
