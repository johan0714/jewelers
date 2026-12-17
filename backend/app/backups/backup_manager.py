import base64
import hashlib
import io
import json
import os
import sqlite3
import subprocess
import tarfile
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib import request as urllib_request

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.database import build_engine, utc_now
from app.models import AuditLog, Category, JewelryItem, JewelryPhoto
from app.storage.photo_storage import PhotoStorageBackend, compute_sha256_hex


def generate_backup_key_b64() -> str:
    return base64.urlsafe_b64encode(os.urandom(32)).decode("ascii")


def _decode_key(key_b64: str) -> bytes:
    if not key_b64 or key_b64.startswith("CHANGE_ME"):
        raise ValueError("BACKUP_ENCRYPTION_KEY no configurada. Defínela en variables de entorno.")
    raw = base64.urlsafe_b64decode(key_b64.encode("ascii"))
    if len(raw) != 32:
        raise ValueError("BACKUP_ENCRYPTION_KEY debe ser exactamente de 32 bytes (AES-256) codificados en base64.")
    return raw


def encrypt_bytes(plaintext: bytes, key_b64: str) -> bytes:
    key = _decode_key(key_b64)
    nonce = os.urandom(12)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, None)
    return b"JIBK1" + nonce + ciphertext


def decrypt_bytes(payload: bytes, key_b64: str) -> bytes:
    if not payload.startswith(b"JIBK1") or len(payload) < 18:
        raise ValueError("Formato de respaldo cifrado inválido o corrupto.")
    key = _decode_key(key_b64)
    nonce = payload[5:17]
    ciphertext = payload[17:]
    return AESGCM(key).decrypt(nonce, ciphertext, None)


def append_backup_log(target_dir: Path, event: dict[str, Any]) -> None:
    target_dir.mkdir(parents=True, exist_ok=True)
    log_path = target_dir / "backup_results.jsonl"
    with log_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(event, ensure_ascii=False) + "\n")


def send_backup_alert(webhook_url: str, subject: str, details: dict[str, Any]) -> bool:
    if not webhook_url:
        return False
    body = json.dumps({"subject": subject, "timestamp": utc_now().isoformat(), "details": details}).encode("utf-8")
    req = urllib_request.Request(webhook_url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib_request.urlopen(req, timeout=10) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def enforce_retention(
    directory: Path,
    retention_days: int = 30,
    now_utc: datetime | None = None,
) -> list[str]:
    """Removes encrypted backup sets older than retention_days while keeping valid sets within window."""
    if not directory.exists():
        return []
    now = now_utc or utc_now()
    cutoff = now - timedelta(days=retention_days)
    removed: list[str] = []

    for meta_file in directory.glob("*.meta.json"):
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
            created = datetime.fromisoformat(meta["created_at"].replace("Z", "+00:00"))
        except Exception:
            continue
        if created < cutoff:
            enc_file = directory / meta.get("encrypted_filename", "")
            if enc_file.is_file():
                enc_file.unlink()
                removed.append(enc_file.name)
            meta_file.unlink()
            removed.append(meta_file.name)
    return removed


def create_database_backup(
    *,
    database_url: str,
    target_dir: Path,
    encryption_key_b64: str,
    retention_days: int = 30,
    alert_webhook_url: str = "",
    timestamp_override: datetime | None = None,
) -> dict[str, Any]:
    start = time.perf_counter()
    now = timestamp_override or utc_now()
    db_dir = target_dir / "database"
    db_dir.mkdir(parents=True, exist_ok=True)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")

    try:
        with tempfile.TemporaryDirectory() as tmp:
            raw_dump_path = Path(tmp) / f"db_{stamp}.dump"
            if database_url.startswith("postgresql"):
                # Strip SQLAlchemy driver suffix (+psycopg) for native pg_dump URI
                pg_uri = database_url.replace("postgresql+psycopg://", "postgresql://", 1)
                cmd = ["pg_dump", "--format=custom", "--no-owner", f"--file={raw_dump_path}", pg_uri]
                proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
                if proc.returncode != 0:
                    raise RuntimeError(f"pg_dump falló (exit {proc.returncode}): {proc.stderr.strip()}")
                dialect = "postgresql"
            elif database_url.startswith("sqlite:///"):
                src_file = database_url.replace("sqlite:///", "", 1)
                src_conn = sqlite3.connect(src_file)
                dst_conn = sqlite3.connect(str(raw_dump_path))
                try:
                    src_conn.backup(dst_conn)
                finally:
                    dst_conn.close()
                    src_conn.close()
                dialect = "sqlite"
            else:
                raise ValueError(f"Dialecto de base de datos no soportado para respaldo: {database_url}")

            plaintext = raw_dump_path.read_bytes()

        sha_plain = hashlib.sha256(plaintext).hexdigest()
        encrypted = encrypt_bytes(plaintext, encryption_key_b64)
        sha_enc = hashlib.sha256(encrypted).hexdigest()

        enc_name = f"db_backup_{stamp}.dump.enc"
        meta_name = f"db_backup_{stamp}.meta.json"
        (db_dir / enc_name).write_bytes(encrypted)

        meta = {
            "type": "database_backup",
            "dialect": dialect,
            "created_at": now.isoformat(),
            "encrypted_filename": enc_name,
            "plaintext_bytes": len(plaintext),
            "encrypted_bytes": len(encrypted),
            "sha256_plaintext": sha_plain,
            "sha256_encrypted": sha_enc,
            "cipher": "AES-256-GCM",
            "retention_days": retention_days,
            "duration_ms": round((time.perf_counter() - start) * 1000, 1),
            "status": "SUCCESS",
        }
        (db_dir / meta_name).write_text(json.dumps(meta, indent=2), encoding="utf-8")

        purged = enforce_retention(db_dir, retention_days=retention_days, now_utc=now)
        meta["purged_expired_files"] = purged
        append_backup_log(target_dir, meta)
        return meta
    except Exception as exc:
        err_event = {
            "type": "database_backup",
            "created_at": now.isoformat(),
            "status": "FAILED",
            "error": str(exc),
        }
        append_backup_log(target_dir, err_event)
        send_backup_alert(alert_webhook_url, "FALLO en respaldo diario de base de datos", err_event)
        raise


def create_independent_photos_backup(
    *,
    db: Session,
    photo_storage: PhotoStorageBackend,
    target_dir: Path,
    encryption_key_b64: str,
    retention_days: int = 30,
    alert_webhook_url: str = "",
    timestamp_override: datetime | None = None,
) -> dict[str, Any]:
    """
    Independent encrypted backup of all active photos preserving binaries, IDs, SHA-256 hashes,
    item relationships, and metadata with 30-day retention.
    """
    start = time.perf_counter()
    now = timestamp_override or utc_now()
    photos_dir = target_dir / "photos"
    photos_dir.mkdir(parents=True, exist_ok=True)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")

    try:
        photos = list(
            db.scalars(select(JewelryPhoto).where(JewelryPhoto.deleted_at.is_(None)).order_by(JewelryPhoto.created_at))
        )
        manifest_entries: list[dict[str, Any]] = []
        tar_buf = io.BytesIO()
        objects_archived = 0

        with tarfile.open(fileobj=tar_buf, mode="w:gz") as tar:
            for p in photos:
                entry = {
                    "photo_id": p.id,
                    "jewelry_item_id": p.jewelry_item_id,
                    "storage_key": p.storage_key,
                    "thumbnail_key": p.thumbnail_key,
                    "file_hash": p.file_hash,
                    "file_size": p.file_size,
                    "display_order": p.display_order,
                    "sync_status": p.sync_status,
                    "created_at": p.created_at.isoformat(),
                }
                manifest_entries.append(entry)

                for key in (p.storage_key, p.thumbnail_key):
                    if not key:
                        continue
                    blob = photo_storage.get_object(key)
                    if blob is None:
                        raise RuntimeError(f"Objeto de fotografía faltante en almacenamiento principal: {key}")
                    info = tarfile.TarInfo(name=f"objects/{key.lstrip('/')}")
                    info.size = len(blob)
                    tar.addfile(info, io.BytesIO(blob))
                    objects_archived += 1

            manifest_bytes = json.dumps(
                {
                    "created_at": now.isoformat(),
                    "photo_count": len(manifest_entries),
                    "entries": manifest_entries,
                },
                indent=2,
            ).encode("utf-8")
            m_info = tarfile.TarInfo(name="manifest.json")
            m_info.size = len(manifest_bytes)
            tar.addfile(m_info, io.BytesIO(manifest_bytes))

        plaintext = tar_buf.getvalue()
        sha_plain = hashlib.sha256(plaintext).hexdigest()
        encrypted = encrypt_bytes(plaintext, encryption_key_b64)

        enc_name = f"photos_backup_{stamp}.tar.gz.enc"
        meta_name = f"photos_backup_{stamp}.meta.json"
        (photos_dir / enc_name).write_bytes(encrypted)

        meta = {
            "type": "photos_backup",
            "created_at": now.isoformat(),
            "encrypted_filename": enc_name,
            "photo_records": len(manifest_entries),
            "objects_archived": objects_archived,
            "plaintext_bytes": len(plaintext),
            "encrypted_bytes": len(encrypted),
            "sha256_plaintext": sha_plain,
            "cipher": "AES-256-GCM",
            "retention_days": retention_days,
            "duration_ms": round((time.perf_counter() - start) * 1000, 1),
            "status": "SUCCESS",
        }
        (photos_dir / meta_name).write_text(json.dumps(meta, indent=2), encoding="utf-8")

        purged = enforce_retention(photos_dir, retention_days=retention_days, now_utc=now)
        meta["purged_expired_files"] = purged
        append_backup_log(target_dir, meta)
        return meta
    except Exception as exc:
        err_event = {
            "type": "photos_backup",
            "created_at": now.isoformat(),
            "status": "FAILED",
            "error": str(exc),
        }
        append_backup_log(target_dir, err_event)
        send_backup_alert(alert_webhook_url, "FALLO en respaldo independiente de fotografías", err_event)
        raise


def verify_full_restore(
    *,
    db_meta_path: Path,
    photos_meta_path: Path,
    encryption_key_b64: str,
    restore_work_dir: Path,
    postgres_restore_url: str | None = None,
) -> dict[str, Any]:
    """
    Proves that both the encrypted DB backup and independent encrypted photos backup
    actually decrypt, restore cleanly, rebuild relationships, and pass 100% SHA-256 verification.
    """
    start = time.perf_counter()
    restore_work_dir.mkdir(parents=True, exist_ok=True)

    db_meta = json.loads(db_meta_path.read_text(encoding="utf-8"))
    db_enc_path = db_meta_path.parent / db_meta["encrypted_filename"]
    db_plain = decrypt_bytes(db_enc_path.read_bytes(), encryption_key_b64)
    if hashlib.sha256(db_plain).hexdigest() != db_meta["sha256_plaintext"]:
        raise RuntimeError("Checksum SHA-256 del respaldo de base de datos no coincide.")

    # Restore DB into isolated target
    restored_dump = restore_work_dir / "restored_db.dump"
    restored_dump.write_bytes(db_plain)

    if db_meta["dialect"] == "postgresql":
        if not postgres_restore_url:
            raise ValueError("Se requiere postgres_restore_url para probar restauración PostgreSQL.")
        pg_uri = postgres_restore_url.replace("postgresql+psycopg://", "postgresql://", 1)
        cmd = ["pg_restore", "--clean", "--if-exists", "--no-owner", "-d", pg_uri, str(restored_dump)]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            raise RuntimeError(f"pg_restore falló: {proc.stderr.strip()}")
        restored_db_url = postgres_restore_url
    else:
        restored_db_url = f"sqlite:///{restored_dump.as_posix()}"

    # Decrypt and extract independent photo archive
    photos_meta = json.loads(photos_meta_path.read_text(encoding="utf-8"))
    photos_enc_path = photos_meta_path.parent / photos_meta["encrypted_filename"]
    photos_plain = decrypt_bytes(photos_enc_path.read_bytes(), encryption_key_b64)
    if hashlib.sha256(photos_plain).hexdigest() != photos_meta["sha256_plaintext"]:
        raise RuntimeError("Checksum SHA-256 del respaldo de fotografías no coincide.")

    extracted_photos_dir = restore_work_dir / "restored_photos"
    extracted_photos_dir.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(photos_plain), mode="r:gz") as tar:
        tar.extractall(path=extracted_photos_dir, filter="data")

    # Open restored DB and cross-verify counts and photo hashes
    eng = build_engine(restored_db_url)
    RestoredSession = sessionmaker(bind=eng)
    try:
        with RestoredSession() as rdb:
            items_count = int(rdb.scalar(select(func.count(JewelryItem.id))) or 0)
            categories_count = int(rdb.scalar(select(func.count(Category.id))) or 0)
            audit_count = int(rdb.scalar(select(func.count(AuditLog.id))) or 0)
            active_photos = list(
                rdb.scalars(select(JewelryPhoto).where(JewelryPhoto.deleted_at.is_(None)))
            )

            verified_hashes = 0
            for p in active_photos:
                if p.storage_key:
                    f_path = extracted_photos_dir / "objects" / p.storage_key.lstrip("/")
                    if not f_path.is_file():
                        raise RuntimeError(f"Fotografía principal ausente tras restauración: {p.storage_key}")
                    actual_sha = compute_sha256_hex(f_path.read_bytes())
                    if actual_sha != p.file_hash:
                        raise RuntimeError(
                            f"Hash SHA-256 corrupto tras restauración para foto {p.id}: esperado {p.file_hash}, real {actual_sha}"
                        )
                    verified_hashes += 1
                if p.thumbnail_key:
                    t_path = extracted_photos_dir / "objects" / p.thumbnail_key.lstrip("/")
                    if not t_path.is_file():
                        raise RuntimeError(f"Miniatura ausente tras restauración: {p.thumbnail_key}")
    finally:
        eng.dispose()

    return {
        "verified": True,
        "verified_at": utc_now().isoformat(),
        "restored_items_count": items_count,
        "restored_categories_count": categories_count,
        "restored_audit_count": audit_count,
        "restored_photos_count": len(active_photos),
        "verified_photo_hashes": verified_hashes,
        "duration_ms": round((time.perf_counter() - start) * 1000, 1),
    }
