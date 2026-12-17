import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.auth.security import hash_password
from app.core.database import build_engine, get_db
from app.main import create_app
from app.models import User, new_uuid
from app.services.seed_service import seed_initial_catalogs
from app.storage.photo_storage import LocalPrivateStorage, set_storage_override


@pytest.fixture()
def test_env(tmp_path: Path):
    db_file = tmp_path / "test_jewelry.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    storage_dir = tmp_path / "private_photos"

    # Run real Alembic migration 0001_initial_schema
    backend_root = Path(__file__).resolve().parents[1]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))
    os.environ["DATABASE_URL"] = db_url
    os.environ["BOOTSTRAP_ADMIN_USERNAME"] = ""
    os.environ["BOOTSTRAP_ADMIN_PASSWORD"] = ""
    os.environ["BACKUP_LOCAL_TARGET_DIR"] = str(tmp_path / "external_backups")
    os.environ["BACKUP_CONFIG_FILE"] = str(tmp_path / "backup_config.json")
    from app.backups.backup_manager import generate_backup_key_b64
    os.environ["BACKUP_ENCRYPTION_KEY"] = generate_backup_key_b64()
    from app.core.config import get_settings
    get_settings.cache_clear()

    command.upgrade(alembic_cfg, "head")

    engine = build_engine(db_url)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    # Seed confirmed catalogs + test users (ADMIN, EMPLOYEE, READ_ONLY)
    with TestingSessionLocal() as db:
        seed_initial_catalogs(db)
        db.add_all(
            [
                User(
                    id=new_uuid(),
                    username="admin",
                    email="admin@test.local",
                    full_name="Admin Test",
                    password_hash=hash_password("AdminPass123!"),
                    role="ADMIN",
                ),
                User(
                    id=new_uuid(),
                    username="vendedor",
                    email="vendedor@test.local",
                    full_name="Vendedor Test",
                    password_hash=hash_password("EmpPass123!"),
                    role="EMPLOYEE",
                ),
                User(
                    id=new_uuid(),
                    username="lector",
                    email="lector@test.local",
                    full_name="Lector Test",
                    password_hash=hash_password("ReadPass123!"),
                    role="READ_ONLY",
                ),
            ]
        )
        db.commit()

    storage = LocalPrivateStorage(str(storage_dir))
    set_storage_override(storage)
    app = create_app(run_startup_seed=False)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db

    with TestClient(app) as client:
        yield {
            "client": client,
            "session_factory": TestingSessionLocal,
            "engine": engine,
            "db_url": db_url,
            "storage": storage,
        }

    set_storage_override(None)
    engine.dispose()
    get_settings.cache_clear()
