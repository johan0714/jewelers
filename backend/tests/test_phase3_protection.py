import hashlib
import io
import uuid
from datetime import timedelta
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidTag
from openpyxl import Workbook, load_workbook

from app.backups.backup_manager import (
    create_database_backup,
    create_independent_photos_backup,
    decrypt_bytes,
    generate_backup_key_b64,
    verify_full_restore,
)
from app.core.database import utc_now
from app.services.seed_service import SEED_IDS


def _login(client, username: str, password: str, device_name: str):
    resp = client.post(
        "/api/auth/login",
        json={
            "username": username,
            "password": password,
            "device_name": device_name,
            "platform": "WINDOWS",
            "app_version": "0.3.0",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data, {
        "Authorization": f"Bearer {data['access_token']}",
        "X-Device-Id": data["device"]["id"],
    }


def _make_xlsx_bytes() -> bytes:
    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.append(
        [
            "Codigo",
            "Categoria",
            "Material",
            "Pureza",
            "Acabado",
            "Peso_Bruto",
            "Peso_Neto",
            "Estado",
            "Talla",
            "Piedra",
            "Cantidad_Piedras",
            "Modo_Piedra",
            "Quilates",
        ]
    )
    # 1. Valid ring with stones (PER_STONE: 4 * 0.10 = 0.40 ct = 0.08 g)
    ws.append(["IMP-001", "Anillo", "Oro", "18K", "Amarillo", 4.10, 4.00, "Disponible", 7, "Diamante", 4, "PER_STONE", 0.10])
    # 2. Valid silver gold-plated chain
    ws.append(["IMP-002", "Cadena / Collar", "Plata", "925", "Baño dorado", 12.50, 12.50, "Reservada", None, None, None, None, None])
    # 3. Duplicate inside file
    ws.append(["IMP-001", "Anillo", "Oro", "18K", "Amarillo", 4.10, 4.00, "Disponible", 7, None, None, None, None])
    # 4. Invalid row (negative weight)
    ws.append(["IMP-BAD", "Anillo", "Oro", "18K", "Amarillo", -2.0, 2.0, "Disponible", 7, None, None, None, None])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_mass_import_excel_idempotency_and_reports_xlsx(test_env):
    client = test_env["client"]
    _, admin_headers = _login(client, "admin", "AdminPass123!", "Windows-Admin")
    _, emp_headers = _login(client, "vendedor", "EmpPass123!", "Android-Emp")

    xlsx_bytes = _make_xlsx_bytes()

    # EMPLOYEE cannot import
    r_forbid = client.post(
        "/api/import/preview",
        headers=emp_headers,
        files={"file": ("lote.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_forbid.status_code == 403

    # Preview detects 2 valid, 1 duplicate, 1 error
    r_prev = client.post(
        "/api/import/preview",
        headers=admin_headers,
        files={"file": ("lote.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_prev.status_code == 200, r_prev.text
    prev = r_prev.json()
    assert prev["total_rows"] == 4
    assert prev["valid_rows"] == 2
    assert prev["duplicate_rows"] == 1
    assert prev["error_rows"] == 1
    assert prev["already_imported"] is False

    # First commit imports 2 items
    r_commit1 = client.post(
        "/api/import/commit",
        headers=admin_headers,
        files={"file": ("lote.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_commit1.status_code == 200, r_commit1.text
    c1 = r_commit1.json()
    assert c1["imported_rows"] == 2
    assert c1["idempotent_replay"] is False

    # Re-running the exact same file is strictly idempotent -> 0 duplicates created!
    r_commit2 = client.post(
        "/api/import/commit",
        headers=admin_headers,
        files={"file": ("lote.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r_commit2.status_code == 200
    assert r_commit2.json()["idempotent_replay"] is True

    inv = client.get("/api/inventory", headers=admin_headers).json()
    assert inv["total"] == 2

    # Operational report summary (no economic valuation)
    r_rep = client.get("/api/reports/summary", headers=admin_headers)
    assert r_rep.status_code == 200
    rep = r_rep.json()
    assert rep["total_items"] == 2
    assert rep["total_net_metal_g"] == 16.5
    assert rep["total_stones_ct"] == 0.4
    assert rep["total_stones_g"] == 0.08
    assert "valuation" not in rep and "total_price" not in rep

    # Download real Excel .xlsx report and verify workbook integrity
    r_xlsx = client.get("/api/reports/export.xlsx", headers=admin_headers)
    assert r_xlsx.status_code == 200
    assert "spreadsheetml" in r_xlsx.headers["content-type"]
    wb = load_workbook(io.BytesIO(r_xlsx.content))
    assert "Resumen" in wb.sheetnames
    assert "Detalle Prendas" in wb.sheetnames
    assert wb["Detalle Prendas"].max_row == 3  # 1 header + 2 items


def test_user_role_management_and_last_admin_protection(test_env):
    client = test_env["client"]
    admin_data, admin_headers = _login(client, "admin", "AdminPass123!", "Windows-Admin")

    # Cannot deactivate last active ADMIN
    r_lockout = client.patch(
        f"/api/users/{admin_data['user']['id']}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert r_lockout.status_code == 409
    assert r_lockout.json()["error"]["code"] == "LAST_ADMIN_PROTECTED"

    # Create new EMPLOYEE and upgrade to READ_ONLY
    r_new = client.post(
        "/api/users",
        headers=admin_headers,
        json={
            "username": "auxiliar1",
            "full_name": "Auxiliar Inventario",
            "password": "StrongPassword123!",
            "role": "EMPLOYEE",
        },
    )
    assert r_new.status_code == 201
    uid = r_new.json()["id"]

    r_patch = client.patch(
        f"/api/users/{uid}",
        headers=admin_headers,
        json={"role": "READ_ONLY", "is_active": False},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["role"] == "READ_ONLY"
    assert r_patch.json()["is_active"] is False

    # Own password change: reject wrong current password, accept valid change
    r_bad_pw = client.post(
        "/api/auth/change-password",
        headers=admin_headers,
        json={"current_password": "WrongPassword!", "new_password": "NewAdminPassword99!"},
    )
    assert r_bad_pw.status_code == 401

    r_ok_pw = client.post(
        "/api/auth/change-password",
        headers=admin_headers,
        json={"current_password": "AdminPass123!", "new_password": "NewAdminPassword99!"},
    )
    assert r_ok_pw.status_code == 200

    # Login with new password works; old password fails
    _, new_admin_headers = _login(client, "admin", "NewAdminPassword99!", "Windows-Admin-2")
    r_old_fail = client.post(
        "/api/auth/login",
        json={"username": "admin", "password": "AdminPass123!", "device_name": "OldLogin"},
    )
    assert r_old_fail.status_code == 401

    # Admin resets employee password; employee cannot reset passwords
    _, emp_headers = _login(client, "vendedor", "EmpPass123!", "Android-Emp")
    assert (
        client.post(
            f"/api/users/{admin_data['user']['id']}/reset-password",
            headers=emp_headers,
            json={"new_password": "HackedPass123!"},
        ).status_code
        == 403
    )

    r_reset = client.post(
        f"/api/users/{uid}/reset-password",
        headers=new_admin_headers,
        json={"new_password": "ResetPass2026!"},
    )
    assert r_reset.status_code == 200


def test_encrypted_backups_30_day_retention_and_proven_restore(test_env, tmp_path: Path):
    client = test_env["client"]
    session_factory = test_env["session_factory"]
    db_url = test_env["db_url"]
    storage = test_env["storage"]

    _, admin_headers = _login(client, "admin", "AdminPass123!", "Windows-Admin")

    # Create item + upload real photo thumb & full
    r_item = client.post(
        "/api/inventory",
        headers=admin_headers,
        json={
            "code": "BK-TEST-001",
            "category_id": SEED_IDS["CAT_ANILLO"],
            "gross_weight_g": 5.5,
            "ring_size": 8,
            "ring_size_system": "US",
            "materials": [
                {
                    "material_id": SEED_IDS["MAT_ORO"],
                    "purity_id": SEED_IDS["PUR_ORO_18K"],
                    "finish_id": SEED_IDS["FIN_ORO_ROSA"],
                    "net_metal_weight_g": 5.5,
                }
            ],
        },
    )
    assert r_item.status_code == 201
    item_id = r_item.json()["id"]
    photo_id = str(uuid.uuid4())

    thumb_bytes = b"RIFF\x18\x00\x00\x00WEBPVP8 backup-thumb-content"
    full_bytes = b"RIFF\x24\x00\x00\x00WEBPVP8 backup-full-photo-integrity"
    full_hash = hashlib.sha256(full_bytes).hexdigest()

    assert (
        client.post(
            "/api/photos/upload",
            headers=admin_headers,
            data={"photo_id": photo_id, "jewelry_item_id": item_id, "variant": "thumb", "file_hash": full_hash, "display_order": "0"},
            files={"file": ("t.webp", thumb_bytes, "image/webp")},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/photos/upload",
            headers=admin_headers,
            data={"photo_id": photo_id, "jewelry_item_id": item_id, "variant": "full", "file_hash": full_hash, "display_order": "0"},
            files={"file": ("f.webp", full_bytes, "image/webp")},
        ).status_code
        == 200
    )

    backup_root = tmp_path / "external_backups"
    enc_key = generate_backup_key_b64()
    wrong_key = generate_backup_key_b64()

    # 1. Create an expired backup (35 days old) to test 30-day retention cleanup
    old_ts = utc_now() - timedelta(days=35)
    create_database_backup(
        database_url=db_url,
        target_dir=backup_root,
        encryption_key_b64=enc_key,
        retention_days=30,
        timestamp_override=old_ts,
    )

    # 2. Create fresh DB backup -> must purge the 35-day-old backup while retaining today's
    db_meta = create_database_backup(
        database_url=db_url,
        target_dir=backup_root,
        encryption_key_b64=enc_key,
        retention_days=30,
    )
    assert db_meta["status"] == "SUCCESS"
    assert len(db_meta["purged_expired_files"]) == 2  # .dump.enc + .meta.json purged
    assert len(list((backup_root / "database").glob("*.dump.enc"))) == 1

    # Verify wrong key cannot decrypt backup (proves AES-256-GCM authenticated encryption)
    enc_file = backup_root / "database" / db_meta["encrypted_filename"]
    with pytest.raises(InvalidTag):
        decrypt_bytes(enc_file.read_bytes(), wrong_key)

    # 3. Create independent encrypted photos backup
    with session_factory() as db:
        photos_meta = create_independent_photos_backup(
            db=db,
            photo_storage=storage,
            target_dir=backup_root,
            encryption_key_b64=enc_key,
            retention_days=30,
        )
    assert photos_meta["status"] == "SUCCESS"
    assert photos_meta["photo_records"] == 1
    assert photos_meta["objects_archived"] == 2  # full + thumb

    # 4. Prove full restoration into clean isolated directory with 100% SHA-256 verification
    db_meta_path = next((backup_root / "database").glob("*.meta.json"))
    photos_meta_path = next((backup_root / "photos").glob("*.meta.json"))
    restore_result = verify_full_restore(
        db_meta_path=db_meta_path,
        photos_meta_path=photos_meta_path,
        encryption_key_b64=enc_key,
        restore_work_dir=tmp_path / "restore_sandbox",
    )
    assert restore_result["verified"] is True
    assert restore_result["restored_items_count"] == 1
    assert restore_result["restored_photos_count"] == 1
    assert restore_result["verified_photo_hashes"] == 1
    assert restore_result["restored_audit_count"] >= 3


def test_backup_api_config_run_and_restore_verification(test_env, tmp_path: Path):
    """Verifies ADMIN-only backup folder configuration, immediate encrypted execution, restore proof, and audit."""
    client = test_env["client"]
    _, admin_headers = _login(client, "admin", "AdminPass123!", "Windows-Admin")
    _, emp_headers = _login(client, "vendedor", "EmpPass123!", "Android-Emp")

    # EMPLOYEE must be forbidden from viewing or changing backup settings
    assert client.get("/api/backups/status", headers=emp_headers).status_code == 403
    assert client.get("/api/backups/browse", headers=emp_headers).status_code == 403
    assert client.post("/api/backups/pick-folder", headers=emp_headers).status_code == 403
    assert (
        client.put(
            "/api/backups/config",
            headers=emp_headers,
            json={"target_dir": str(tmp_path / "emp_try"), "retention_days": 30},
        ).status_code
        == 403
    )

    # Create a sample jewelry item so restore verification checks real records
    r_item = client.post(
        "/api/inventory",
        headers=admin_headers,
        json={
            "code": "BK-API-001",
            "category_id": SEED_IDS["CAT_ANILLO"],
            "gross_weight_g": 4.2,
            "ring_size": 7,
            "ring_size_system": "US",
            "materials": [
                {
                    "material_id": SEED_IDS["MAT_ORO"],
                    "purity_id": SEED_IDS["PUR_ORO_18K"],
                    "finish_id": SEED_IDS["FIN_ORO_AMARILLO"],
                    "net_metal_weight_g": 4.2,
                }
            ],
        },
    )
    assert r_item.status_code == 201

    # 1. Status endpoint returns effective config and suggested dirs without exposing encryption key
    r_status = client.get("/api/backups/status", headers=admin_headers)
    assert r_status.status_code == 200
    status_body = r_status.json()
    assert status_body["config"]["encryption_configured"] is True
    assert "backup_encryption_key" not in status_body["config"]

    # 2. Configure custom backup folder (e.g., simulated OneDrive/USB directory)
    custom_dir = tmp_path / "OneDrive_Simulado" / "Respaldos_Joyeria"
    r_cfg = client.put(
        "/api/backups/config",
        headers=admin_headers,
        json={"target_dir": str(custom_dir), "retention_days": 45},
    )
    assert r_cfg.status_code == 200
    cfg_body = r_cfg.json()["config"]
    assert Path(cfg_body["target_dir"]).resolve() == custom_dir.resolve()
    assert cfg_body["retention_days"] == 45
    assert cfg_body["directory_health"]["writable"] is True
    assert custom_dir.is_dir()

    # Browse endpoint navigates directories safely for ADMIN and discovers created folders
    r_browse = client.get(f"/api/backups/browse?path={tmp_path / 'OneDrive_Simulado'}", headers=admin_headers)
    assert r_browse.status_code == 200
    browse_body = r_browse.json()
    assert any(f["name"] == "Respaldos_Joyeria" for f in browse_body["folders"])
    assert len(browse_body["quick_roots"]) >= 1

    # Reject a path pointing to an existing regular file
    not_a_dir = tmp_path / "archivo_plano.txt"
    not_a_dir.write_text("bloqueo", encoding="utf-8")
    r_bad_cfg = client.put(
        "/api/backups/config",
        headers=admin_headers,
        json={"target_dir": str(not_a_dir), "retention_days": 30},
    )
    assert r_bad_cfg.status_code == 400

    # 3. Trigger immediate encrypted DB + independent photos backup via API
    r_run = client.post("/api/backups/run", headers=admin_headers)
    assert r_run.status_code == 200
    run_body = r_run.json()
    assert run_body["database"]["status"] == "SUCCESS"
    assert run_body["photos"]["status"] == "SUCCESS"
    assert len(run_body["history"]["database_backups"]) == 1
    assert len(run_body["history"]["photos_backups"]) == 1
    assert (custom_dir / "database" / run_body["database"]["encrypted_filename"]).is_file()
    assert (custom_dir / "photos" / run_body["photos"]["encrypted_filename"]).is_file()

    # 4. Verify restore of latest encrypted backup pair via API
    r_verify = client.post("/api/backups/verify-latest", headers=admin_headers)
    assert r_verify.status_code == 200
    ver = r_verify.json()["verification"]
    assert ver["verified"] is True
    assert ver["restored_items_count"] == 1

    # 5. Confirm append-only audit trail recorded config, run, and restore verification
    audit_entries = client.get("/api/audit?limit=50", headers=admin_headers).json()
    actions = {entry["action"] for entry in audit_entries}
    assert "UPDATE_BACKUP_CONFIG" in actions
    assert "RUN_BACKUP" in actions
    assert "VERIFY_BACKUP_RESTORE" in actions
