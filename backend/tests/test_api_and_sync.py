import hashlib
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.services.seed_service import SEED_IDS


def _login(client, username: str, password: str, device_name: str, device_id: str | None = None):
    resp = client.post(
        "/api/auth/login",
        json={
            "username": username,
            "password": password,
            "device_id": device_id,
            "device_name": device_name,
            "platform": "ANDROID" if "Android" in device_name else "WINDOWS",
            "app_version": "0.2.0",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    headers = {
        "Authorization": f"Bearer {data['access_token']}",
        "X-Device-Id": data["device"]["id"],
    }
    return data, headers


def _sample_item_payload(code: str, item_id: str | None = None):
    item_id = item_id or str(uuid.uuid4())
    return item_id, {
        "item": {
            "id": item_id,
            "code": code,
            "category_id": SEED_IDS["CAT_ANILLO"],
            "gross_weight_g": 4.2,
            "width_mm": 2.4,
            "ring_size": 7,
            "ring_size_system": "US",
            "observations": "Inicial",
            "status": "AVAILABLE",
        },
        "materials": [
            {
                "material_id": SEED_IDS["MAT_ORO"],
                "purity_id": SEED_IDS["PUR_ORO_18K"],
                "finish_id": SEED_IDS["FIN_ORO_AMARILLO"],
                "net_metal_weight_g": 4.05,
            }
        ],
        "stones": [
            {
                "stone_type_id": SEED_IDS["STONE_DIAMANTE"],
                "quantity": 10,
                "weight_entry_mode": "PER_STONE",
                "weight_ct_value": 0.075,
            }
        ],
    }


def test_rbac_devices_revocation_and_append_only_audit(test_env):
    client = test_env["client"]
    session_factory = test_env["session_factory"]

    admin_data, admin_headers = _login(client, "admin", "AdminPass123!", "Windows-Admin")
    emp_data, emp_headers = _login(client, "vendedor", "EmpPass123!", "Android-Vitrina-1")
    _, read_headers = _login(client, "lector", "ReadPass123!", "Tablet-Consulta")

    # READ_ONLY cannot create
    r_ro = client.post(
        "/api/inventory",
        headers=read_headers,
        json={
            "code": "ANI-RO-01",
            "category_id": SEED_IDS["CAT_ANILLO"],
            "gross_weight_g": 3.0,
            "materials": [
                {
                    "material_id": SEED_IDS["MAT_ORO"],
                    "purity_id": SEED_IDS["PUR_ORO_18K"],
                    "finish_id": SEED_IDS["FIN_ORO_AMARILLO"],
                    "net_metal_weight_g": 3.0,
                }
            ],
        },
    )
    assert r_ro.status_code == 403

    # EMPLOYEE creates item successfully with calculated weights
    r_create = client.post(
        "/api/inventory",
        headers=emp_headers,
        json={
            "code": "ani-00100",
            "category_id": SEED_IDS["CAT_ANILLO"],
            "gross_weight_g": 4.2,
            "ring_size": 7,
            "ring_size_system": "US",
            "materials": [
                {
                    "material_id": SEED_IDS["MAT_ORO"],
                    "purity_id": SEED_IDS["PUR_ORO_18K"],
                    "finish_id": SEED_IDS["FIN_ORO_AMARILLO"],
                    "net_metal_weight_g": 4.05,
                }
            ],
            "stones": [
                {
                    "stone_type_id": SEED_IDS["STONE_DIAMANTE"],
                    "quantity": 10,
                    "weight_entry_mode": "GROUP_TOTAL",
                    "weight_ct_value": 0.75,
                }
            ],
        },
    )
    assert r_create.status_code == 201, r_create.text
    created = r_create.json()
    assert created["code"] == "ANI-00100"
    assert created["total_net_metal_g"] == 4.05
    assert created["total_stones_ct"] == 0.75  # GROUP_TOTAL must NOT double-multiply
    assert created["total_stones_g"] == 0.15

    # EMPLOYEE cannot archive (ADMIN only)
    r_emp_arch = client.post(
        f"/api/inventory/{created['id']}/archive",
        headers=emp_headers,
        json={"base_version": 1, "reason": "Intento empleado"},
    )
    assert r_emp_arch.status_code == 403

    # PATCH with stale version -> 409 Conflict
    r_patch_ok = client.patch(
        f"/api/inventory/{created['id']}",
        headers=emp_headers,
        json={"base_version": 1, "observations": "Revisado"},
    )
    assert r_patch_ok.status_code == 200
    assert r_patch_ok.json()["version"] == 2

    r_patch_stale = client.patch(
        f"/api/inventory/{created['id']}",
        headers=emp_headers,
        json={"base_version": 1, "observations": "Sobrescritura vieja"},
    )
    assert r_patch_stale.status_code == 409
    assert r_patch_stale.json()["error"]["code"] == "VERSION_CONFLICT"

    # ADMIN revokes employee device
    emp_device_id = emp_data["device"]["id"]
    r_rev = client.post(f"/api/devices/{emp_device_id}/revoke", headers=admin_headers)
    assert r_rev.status_code == 200
    assert r_rev.json()["auth_status"] == "REVOKED"

    # Revoked device is immediately blocked from pushing operations
    r_blocked = client.post("/api/sync/push", headers=emp_headers, json={"operations": []})
    assert r_blocked.status_code == 403
    assert r_blocked.json()["error"]["code"] == "DEVICE_REVOKED"

    # Verify audit_log is strictly append-only at DB level (trigger blocks UPDATE/DELETE)
    with session_factory() as db:
        with pytest.raises(IntegrityError):
            db.execute(text("DELETE FROM audit_log"))
            db.commit()
        db.rollback()
        with pytest.raises(IntegrityError):
            db.execute(text("UPDATE audit_log SET action = 'TAMPERED'"))
            db.commit()
        db.rollback()

    # Admin can query audit log
    r_audit = client.get("/api/audit", headers=admin_headers)
    assert r_audit.status_code == 200
    assert len(r_audit.json()) >= 2


def test_two_device_sync_idempotency_merge_conflict_and_resolution(test_env):
    client = test_env["client"]
    _, dev_a_headers = _login(client, "admin", "AdminPass123!", "Android-Device-A")
    _, dev_b_headers = _login(client, "vendedor", "EmpPass123!", "Windows-Device-B")

    now_iso = datetime.now(timezone.utc).isoformat()
    item_id, payload = _sample_item_payload("ANI-SYNC-001")
    create_op_id = str(uuid.uuid4())

    # 1. Idempotency: send the same CREATE operation 3 times -> 0 duplicates
    op_body = {
        "operations": [
            {
                "operation_id": create_op_id,
                "entity_id": item_id,
                "entity_type": "jewelry_item",
                "operation_type": "CREATE",
                "base_version": None,
                "payload": payload,
                "created_at": now_iso,
            }
        ]
    }
    res1 = client.post("/api/sync/push", headers=dev_a_headers, json=op_body)
    assert res1.status_code == 200
    assert res1.json()["results"][0]["sync_status"] == "ACCEPTED"
    assert res1.json()["results"][0]["idempotent_replay"] is False

    res2 = client.post("/api/sync/push", headers=dev_a_headers, json=op_body)
    res3 = client.post("/api/sync/push", headers=dev_a_headers, json=op_body)
    assert res2.json()["results"][0]["idempotent_replay"] is True
    assert res3.json()["results"][0]["idempotent_replay"] is True

    inv = client.get("/api/inventory", headers=dev_a_headers).json()
    assert inv["total"] == 1

    # 2. Safe auto-merge of disjoint fields from 2 devices on base_version=1
    # Device A updates `observations` -> v2
    r_dev_a_edit = client.post(
        "/api/sync/push",
        headers=dev_a_headers,
        json={
            "operations": [
                {
                    "operation_id": str(uuid.uuid4()),
                    "entity_id": item_id,
                    "entity_type": "jewelry_item",
                    "operation_type": "UPDATE",
                    "base_version": 1,
                    "payload": {
                        "changed_fields": ["observations"],
                        "item": {"observations": "Nota desde Android A"},
                    },
                    "created_at": now_iso,
                }
            ]
        },
    )
    assert r_dev_a_edit.json()["results"][0]["sync_status"] == "ACCEPTED"
    assert r_dev_a_edit.json()["results"][0]["resulting_version"] == 2

    # Device B offline updates `width_mm` from base_version=1 -> safe MERGED v3
    r_dev_b_merge = client.post(
        "/api/sync/push",
        headers=dev_b_headers,
        json={
            "operations": [
                {
                    "operation_id": str(uuid.uuid4()),
                    "entity_id": item_id,
                    "entity_type": "jewelry_item",
                    "operation_type": "UPDATE",
                    "base_version": 1,
                    "payload": {
                        "changed_fields": ["width_mm"],
                        "item": {"width_mm": 3.1},
                    },
                    "created_at": now_iso,
                }
            ]
        },
    )
    merged_res = r_dev_b_merge.json()["results"][0]
    assert merged_res["sync_status"] == "MERGED"
    assert merged_res["resulting_version"] == 3
    assert merged_res["server_item"]["observations"] == "Nota desde Android A"
    assert merged_res["server_item"]["width_mm"] == 3.1

    # 3. Conflict detection (same field `status` modified by 2 devices from v3) — NO silent overwrite!
    # Device A sets RESERVED -> v4
    r_res = client.post(
        "/api/sync/push",
        headers=dev_a_headers,
        json={
            "operations": [
                {
                    "operation_id": str(uuid.uuid4()),
                    "entity_id": item_id,
                    "entity_type": "jewelry_item",
                    "operation_type": "UPDATE",
                    "base_version": 3,
                    "payload": {
                        "changed_fields": ["status"],
                        "item": {"status": "RESERVED"},
                    },
                    "created_at": now_iso,
                }
            ]
        },
    )
    assert r_res.json()["results"][0]["resulting_version"] == 4

    # Device B offline sets SOLD from v3 -> CONFLICT!
    r_conf = client.post(
        "/api/sync/push",
        headers=dev_b_headers,
        json={
            "operations": [
                {
                    "operation_id": str(uuid.uuid4()),
                    "entity_id": item_id,
                    "entity_type": "jewelry_item",
                    "operation_type": "UPDATE",
                    "base_version": 3,
                    "payload": {
                        "changed_fields": ["status"],
                        "item": {"status": "SOLD"},
                    },
                    "created_at": now_iso,
                }
            ]
        },
    )
    conf_res = r_conf.json()["results"][0]
    assert conf_res["sync_status"] == "CONFLICT"
    assert "status" in conf_res["conflict_details"]["conflicting_fields"]
    # Server still holds RESERVED (no silent overwrite)
    current = client.get(f"/api/inventory/{item_id}", headers=dev_a_headers).json()
    assert current["status"] == "RESERVED"
    assert current["version"] == 4

    # 4. Explicit conflict resolution by ADMIN -> v5
    r_resolve = client.post(
        "/api/sync/push",
        headers=dev_a_headers,
        json={
            "operations": [
                {
                    "operation_id": str(uuid.uuid4()),
                    "entity_id": item_id,
                    "entity_type": "jewelry_item",
                    "operation_type": "RESOLVE_CONFLICT",
                    "base_version": 4,
                    "payload": {
                        "changes": {"status": "SOLD", "observations": "Confirmada venta tras conflicto"},
                    },
                    "created_at": now_iso,
                }
            ]
        },
    )
    assert r_resolve.json()["results"][0]["sync_status"] == "ACCEPTED"
    assert r_resolve.json()["results"][0]["resulting_version"] == 5

    # 5. Offline duplicate code collision -> CONFLICT (CODE_DUPLICATE)
    dup_id, dup_payload = _sample_item_payload("ANI-SYNC-001")
    r_dup = client.post(
        "/api/sync/push",
        headers=dev_b_headers,
        json={
            "operations": [
                {
                    "operation_id": str(uuid.uuid4()),
                    "entity_id": dup_id,
                    "entity_type": "jewelry_item",
                    "operation_type": "CREATE",
                    "base_version": None,
                    "payload": dup_payload,
                    "created_at": now_iso,
                }
            ]
        },
    )
    assert r_dup.json()["results"][0]["sync_status"] == "CONFLICT"
    assert r_dup.json()["results"][0]["conflict_details"]["conflict_type"] == "CODE_DUPLICATE"

    # 6. Pull incremental changes from Device B
    r_pull = client.get("/api/sync/pull", headers=dev_b_headers)
    assert r_pull.status_code == 200
    pull_data = r_pull.json()
    assert len(pull_data["items"]) == 1
    assert pull_data["items"][0]["version"] == 5
    assert pull_data["items"][0]["status"] == "SOLD"


def test_independent_photo_upload_hash_verification_and_idempotency(test_env):
    client = test_env["client"]
    _, headers = _login(client, "admin", "AdminPass123!", "Android-Foto")

    # Create jewelry item first
    r_item = client.post(
        "/api/inventory",
        headers=headers,
        json={
            "code": "CAD-FOTO-01",
            "category_id": SEED_IDS["CAT_CADENA"],
            "gross_weight_g": 9.5,
            "length_cm": 45,
            "materials": [
                {
                    "material_id": SEED_IDS["MAT_PLATA"],
                    "purity_id": SEED_IDS["PUR_PLATA_925"],
                    "finish_id": SEED_IDS["FIN_PLATA_BANO_DORADO"],
                    "net_metal_weight_g": 9.5,
                }
            ],
        },
    )
    assert r_item.status_code == 201
    item_id = r_item.json()["id"]
    photo_id = str(uuid.uuid4())

    # Valid minimal RIFF/WEBP bytes
    thumb_bytes = b"RIFF\x18\x00\x00\x00WEBPVP8 thumb-payload-bytes"
    full_bytes = b"RIFF\x20\x00\x00\x00WEBPVP8 full-resolution-photo-bytes"
    full_hash = hashlib.sha256(full_bytes).hexdigest()

    # 1. Reject invalid non-image bytes
    r_bad_mime = client.post(
        "/api/photos/upload",
        headers=headers,
        data={
            "photo_id": photo_id,
            "jewelry_item_id": item_id,
            "variant": "full",
            "file_hash": full_hash,
            "display_order": "0",
        },
        files={"file": ("evil.txt", b"not-an-image", "text/plain")},
    )
    assert r_bad_mime.status_code == 400
    assert r_bad_mime.json()["error"]["code"] == "INVALID_IMAGE_FORMAT"

    # 2. Reject hash mismatch on full upload
    r_bad_hash = client.post(
        "/api/photos/upload",
        headers=headers,
        data={
            "photo_id": photo_id,
            "jewelry_item_id": item_id,
            "variant": "full",
            "file_hash": "0" * 64,
            "display_order": "0",
        },
        files={"file": ("photo.webp", full_bytes, "image/webp")},
    )
    assert r_bad_hash.status_code == 422
    assert r_bad_hash.json()["error"]["code"] == "HASH_MISMATCH"

    # 3. Upload thumbnail -> THUMB_UPLOADED
    r_thumb = client.post(
        "/api/photos/upload",
        headers=headers,
        data={
            "photo_id": photo_id,
            "jewelry_item_id": item_id,
            "variant": "thumb",
            "file_hash": full_hash,
            "display_order": "0",
        },
        files={"file": ("thumb.webp", thumb_bytes, "image/webp")},
    )
    assert r_thumb.status_code == 200, r_thumb.text
    assert r_thumb.json()["photo"]["sync_status"] == "THUMB_UPLOADED"

    # 4. Upload full resolution -> SYNCED
    r_full = client.post(
        "/api/photos/upload",
        headers=headers,
        data={
            "photo_id": photo_id,
            "jewelry_item_id": item_id,
            "variant": "full",
            "file_hash": full_hash,
            "display_order": "0",
        },
        files={"file": ("full.webp", full_bytes, "image/webp")},
    )
    assert r_full.status_code == 200, r_full.text
    assert r_full.json()["photo"]["sync_status"] == "SYNCED"
    assert r_full.json()["idempotent_replay"] is False

    # 5. Retry full upload -> idempotent replay (zero duplicate)
    r_retry = client.post(
        "/api/photos/upload",
        headers=headers,
        data={
            "photo_id": photo_id,
            "jewelry_item_id": item_id,
            "variant": "full",
            "file_hash": full_hash,
            "display_order": "0",
        },
        files={"file": ("full.webp", full_bytes, "image/webp")},
    )
    assert r_retry.status_code == 200
    assert r_retry.json()["idempotent_replay"] is True

    # 6. Download progressive variants authenticated
    dl_thumb = client.get(f"/api/photos/{photo_id}/file?variant=thumb", headers=headers)
    dl_full = client.get(f"/api/photos/{photo_id}/file?variant=full", headers=headers)
    assert dl_thumb.status_code == 200 and dl_thumb.content == thumb_bytes
    assert dl_full.status_code == 200 and dl_full.content == full_bytes
