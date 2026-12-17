import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from app.core.security_middleware import login_rate_limiter
from app.models import JewelryItem, JewelryMaterial, JewelryPhoto, new_uuid
from app.services.seed_service import SEED_IDS


def _login(client, username: str, password: str, device_name: str):
    resp = client.post(
        "/api/auth/login",
        json={
            "username": username,
            "password": password,
            "device_name": device_name,
            "platform": "ANDROID",
            "app_version": "0.4.0",
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data, {
        "Authorization": f"Bearer {data['access_token']}",
        "X-Device-Id": data["device"]["id"],
    }


def test_security_headers_and_login_rate_limit(test_env):
    client = test_env["client"]
    login_rate_limiter.reset()

    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.headers.get("x-content-type-options") == "nosniff"
    assert r_health.headers.get("x-frame-options") == "DENY"
    assert r_health.headers.get("cache-control") == "no-store"

    # Trigger brute-force rate limit (10 failures -> 11th returns 429)
    for _ in range(10):
        r_fail = client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "wrong-password", "device_name": "Attacker"},
        )
        assert r_fail.status_code == 401

    r_limited = client.post(
        "/api/auth/login",
        json={"username": "admin", "password": "wrong-password", "device_name": "Attacker"},
    )
    assert r_limited.status_code == 429
    assert r_limited.json()["error"]["code"] == "RATE_LIMITED"
    login_rate_limiter.reset()


def test_multi_device_concurrency_and_zero_data_loss(test_env):
    client = test_env["client"]
    login_rate_limiter.reset()

    _, d1 = _login(client, "admin", "AdminPass123!", "Device-1")
    _, d2 = _login(client, "vendedor", "EmpPass123!", "Device-2")
    _, d3 = _login(client, "vendedor", "EmpPass123!", "Device-3")
    _, d4 = _login(client, "admin", "AdminPass123!", "Device-4")

    # Seed shared item v1
    r_shared = client.post(
        "/api/inventory",
        headers=d1,
        json={
            "code": "CONC-001",
            "category_id": SEED_IDS["CAT_ANILLO"],
            "gross_weight_g": 4.0,
            "ring_size": 7,
            "ring_size_system": "US",
            "materials": [
                {
                    "material_id": SEED_IDS["MAT_ORO"],
                    "purity_id": SEED_IDS["PUR_ORO_18K"],
                    "finish_id": SEED_IDS["FIN_ORO_AMARILLO"],
                    "net_metal_weight_g": 4.0,
                }
            ],
        },
    )
    assert r_shared.status_code == 201
    shared_id = r_shared.json()["id"]
    now_iso = datetime.now(timezone.utc).isoformat()

    # 4 devices push concurrent status updates based on v1 + unique creates
    statuses = ["RESERVED", "SOLD", "AVAILABLE", "RESERVED"]
    devices = [d1, d2, d3, d4]
    accepted = 0
    conflicts = 0

    for idx, (hdrs, target_status) in enumerate(zip(devices, statuses)):
        new_id = str(uuid.uuid4())
        resp = client.post(
            "/api/sync/push",
            headers=hdrs,
            json={
                "operations": [
                    {
                        "operation_id": str(uuid.uuid4()),
                        "entity_id": shared_id,
                        "entity_type": "jewelry_item",
                        "operation_type": "UPDATE",
                        "base_version": 1,
                        "payload": {"changed_fields": ["status"], "item": {"status": target_status}},
                        "created_at": now_iso,
                    },
                    {
                        "operation_id": str(uuid.uuid4()),
                        "entity_id": new_id,
                        "entity_type": "jewelry_item",
                        "operation_type": "CREATE",
                        "base_version": None,
                        "payload": {
                            "item": {
                                "id": new_id,
                                "code": f"CONC-NEW-{idx+1}",
                                "category_id": SEED_IDS["CAT_CADENA"],
                                "gross_weight_g": 8.0,
                                "length_cm": 45,
                                "status": "AVAILABLE",
                            },
                            "materials": [
                                {
                                    "material_id": SEED_IDS["MAT_PLATA"],
                                    "purity_id": SEED_IDS["PUR_PLATA_925"],
                                    "finish_id": SEED_IDS["FIN_PLATA_NATURAL"],
                                    "net_metal_weight_g": 8.0,
                                }
                            ],
                            "stones": [],
                        },
                        "created_at": now_iso,
                    },
                ]
            },
        )
        assert resp.status_code == 200
        results = resp.json()["results"]
        if results[0]["sync_status"] == "ACCEPTED":
            accepted += 1
        elif results[0]["sync_status"] == "CONFLICT":
            conflicts += 1
        assert results[1]["sync_status"] == "ACCEPTED"

    # Exactly 1 of the 4 competing v1 status updates wins; the other 3 become explicit CONFLICTs
    assert accepted == 1
    assert conflicts == 3
    # All 4 independent items + 1 shared item = 5 total items, zero loss
    assert client.get("/api/inventory", headers=d1).json()["total"] == 5


def test_scale_3000_items_and_9000_photos(test_env):
    client = test_env["client"]
    session_factory = test_env["session_factory"]
    login_rate_limiter.reset()

    admin_data, admin_headers = _login(client, "admin", "AdminPass123!", "Scale-Device")
    user_id = admin_data["user"]["id"]
    device_id = admin_data["device"]["id"]

    # Bulk insert 3,000 jewelry items + 3,000 metal compositions + 9,000 photo metadata rows (3 per item)
    items_bulk = []
    mats_bulk = []
    photos_bulk = []
    for i in range(1, 3001):
        item_id = new_uuid()
        items_bulk.append(
            JewelryItem(
                id=item_id,
                code=f"SCL-{i:05d}",
                category_id=SEED_IDS["CAT_ANILLO"] if i % 2 == 0 else SEED_IDS["CAT_CADENA"],
                gross_weight_g=Decimal("4.500"),
                status="AVAILABLE",
                version=1,
                created_by=user_id,
                device_id=device_id,
            )
        )
        mats_bulk.append(
            JewelryMaterial(
                id=new_uuid(),
                jewelry_item_id=item_id,
                material_id=SEED_IDS["MAT_ORO"],
                purity_id=SEED_IDS["PUR_ORO_18K"],
                finish_id=SEED_IDS["FIN_ORO_AMARILLO"],
                net_metal_weight_g=Decimal("4.400"),
            )
        )
        for order in range(3):
            pid = new_uuid()
            photos_bulk.append(
                JewelryPhoto(
                    id=pid,
                    jewelry_item_id=item_id,
                    storage_key=f"items/{item_id}/{pid}_full.webp",
                    thumbnail_key=f"items/{item_id}/{pid}_thumb.webp",
                    file_hash="a" * 64,
                    file_size=185_000,
                    display_order=order,
                    sync_status="SYNCED",
                )
            )

    with session_factory() as db:
        db.bulk_save_objects(items_bulk)
        db.bulk_save_objects(mats_bulk)
        db.bulk_save_objects(photos_bulk)
        db.commit()

    t0 = time.perf_counter()
    r_inv = client.get("/api/inventory?search=SCL-02500&page=1&page_size=20", headers=admin_headers)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert r_inv.status_code == 200
    data = r_inv.json()
    assert data["total"] == 1
    assert len(data["items"][0]["photos"]) == 3
    assert elapsed_ms < 500

    # Paginated pull works cleanly on 3,000 items + 9,000 photos
    r_pull = client.get("/api/sync/pull?limit=100", headers=admin_headers)
    assert r_pull.status_code == 200
    pull = r_pull.json()
    assert len(pull["items"]) == 100
    assert pull["has_more"] is True
