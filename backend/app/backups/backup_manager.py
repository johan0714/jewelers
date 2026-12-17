import base64
import hashlib
import io
import json
import os
import shutil
import sqlite3
import string
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid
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


def _detect_suggested_backup_dirs(default_dir: str) -> list[dict[str, str]]:
    """Detects common local/cloud-synced folders on the host machine for 1-click admin selection."""
    suggestions: list[dict[str, str]] = []
    seen: set[str] = set()

    def _add(label: str, path: Path, kind: str) -> None:
        resolved = str(path.resolve())
        norm = resolved.lower()
        if norm in seen:
            return
        seen.add(norm)
        suggestions.append({"label": label, "path": resolved, "kind": kind})

    home = Path.home()
    cloud_candidates = [
        ("OneDrive (nube automática)", home / "OneDrive", "cloud"),
        ("Google Drive (nube automática)", home / "Google Drive", "cloud"),
        ("Google Drive — Mi unidad", Path("G:/Mi unidad"), "cloud"),
        ("Google Drive — My Drive", Path("G:/My Drive"), "cloud"),
        ("Dropbox (nube automática)", home / "Dropbox", "cloud"),
    ]
    for label, parent, kind in cloud_candidates:
        if parent.is_dir():
            _add(label, parent / "Respaldos_Joyeria_Central", kind)

    docs_dir = home / "Documents"
    if docs_dir.is_dir():
        _add("Documentos del equipo", docs_dir / "Respaldos_Joyeria_Central", "local")

    desktop_dir = home / "Desktop"
    if desktop_dir.is_dir():
        _add("Escritorio", desktop_dir / "Respaldos_Joyeria_Central", "local")

    _add("Carpeta por defecto del programa", Path(default_dir), "default")
    return suggestions


def _probe_directory_health(target_dir: Path) -> dict[str, Any]:
    exists = target_dir.exists()
    writable = False
    error_message: str | None = None
    disk_free_bytes: int | None = None
    disk_total_bytes: int | None = None

    try:
        probe_parent = target_dir if exists else target_dir.parent
        while not probe_parent.exists() and probe_parent != probe_parent.parent:
            probe_parent = probe_parent.parent
        if probe_parent.exists():
            usage = shutil.disk_usage(probe_parent)
            disk_free_bytes = usage.free
            disk_total_bytes = usage.total
    except Exception:
        pass

    if exists and target_dir.is_dir():
        probe_file = target_dir / f".joyeria_write_probe_{uuid.uuid4().hex}"
        try:
            probe_file.write_text("ok", encoding="utf-8")
            probe_file.unlink(missing_ok=True)
            writable = True
        except Exception as exc:
            error_message = f"Sin permisos de escritura en la carpeta: {exc}"
    elif exists and not target_dir.is_dir():
        error_message = "La ruta indicada corresponde a un archivo, no a una carpeta."
    else:
        # Check if parent exists so creating it is likely possible
        writable = False
        error_message = "La carpeta aún no existe; se creará automáticamente al guardar o ejecutar un respaldo."

    return {
        "exists": exists,
        "writable": writable,
        "error": error_message,
        "disk_free_bytes": disk_free_bytes,
        "disk_total_bytes": disk_total_bytes,
    }


def load_effective_backup_config(settings: Any) -> dict[str, Any]:
    """Loads persisted admin backup folder & retention settings, falling back to environment defaults."""
    target_dir_str = settings.backup_local_target_dir
    retention_days = int(settings.backup_retention_days)
    updated_at: str | None = None
    source = "env"

    cfg_path = Path(settings.backup_config_file)
    if cfg_path.is_file():
        try:
            raw = json.loads(cfg_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                if isinstance(raw.get("target_dir"), str) and raw["target_dir"].strip():
                    target_dir_str = raw["target_dir"].strip()
                    source = "ui_config"
                if isinstance(raw.get("retention_days"), int) and 1 <= raw["retention_days"] <= 3650:
                    retention_days = raw["retention_days"]
                if isinstance(raw.get("updated_at"), str):
                    updated_at = raw["updated_at"]
        except Exception:
            pass

    resolved_path = Path(target_dir_str).expanduser().resolve()
    health = _probe_directory_health(resolved_path)
    encryption_configured = bool(
        settings.backup_encryption_key and not str(settings.backup_encryption_key).startswith("CHANGE_ME")
    )

    return {
        "target_dir": str(resolved_path),
        "retention_days": retention_days,
        "source": source,
        "updated_at": updated_at,
        "encryption_configured": encryption_configured,
        "database_dialect": "postgresql" if str(settings.database_url).startswith("postgresql") else "sqlite",
        "directory_health": health,
        "suggested_dirs": _detect_suggested_backup_dirs(settings.backup_local_target_dir),
    }


def save_backup_config(settings: Any, *, target_dir: str, retention_days: int) -> dict[str, Any]:
    """Validates write access to target_dir and persists backup settings for both UI and daily scheduled task."""
    cleaned = target_dir.strip()
    if not cleaned:
        raise ValueError("La ruta de la carpeta de respaldo no puede estar vacía.")
    if retention_days < 1 or retention_days > 3650:
        raise ValueError("Los días de retención deben estar entre 1 y 3650.")

    resolved = Path(cleaned).expanduser().resolve()
    if resolved.exists() and not resolved.is_dir():
        raise ValueError("La ruta seleccionada es un archivo, no una carpeta.")

    try:
        resolved.mkdir(parents=True, exist_ok=True)
        probe_file = resolved / f".joyeria_write_probe_{uuid.uuid4().hex}"
        probe_file.write_text("ok", encoding="utf-8")
        probe_file.unlink(missing_ok=True)
    except Exception as exc:
        raise ValueError(f"No se puede crear o escribir en la carpeta '{resolved}': {exc}") from exc

    cfg_path = Path(settings.backup_config_file)
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "target_dir": str(resolved),
        "retention_days": int(retention_days),
        "updated_at": utc_now().isoformat(),
    }
    tmp_path = cfg_path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp_path.replace(cfg_path)

    return load_effective_backup_config(settings)


def list_backup_history(target_dir: Path) -> dict[str, Any]:
    """Lists recent encrypted database and photo backup manifests plus the latest log events."""
    def _load_metas(subdir: Path) -> list[dict[str, Any]]:
        if not subdir.is_dir():
            return []
        entries: list[dict[str, Any]] = []
        for meta_path in subdir.glob("*.meta.json"):
            try:
                data = json.loads(meta_path.read_text(encoding="utf-8"))
                enc_file = subdir / str(data.get("encrypted_filename", ""))
                data["file_present"] = enc_file.is_file()
                data["meta_filename"] = meta_path.name
                entries.append(data)
            except Exception:
                continue
        entries.sort(key=lambda item: str(item.get("created_at", "")), reverse=True)
        return entries[:30]

    recent_events: list[dict[str, Any]] = []
    log_path = target_dir / "backup_results.jsonl"
    if log_path.is_file():
        try:
            lines = [ln.strip() for ln in log_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
            for ln in reversed(lines[-25:]):
                try:
                    recent_events.append(json.loads(ln))
                except Exception:
                    continue
        except Exception:
            pass

    return {
        "database_backups": _load_metas(target_dir / "database"),
        "photos_backups": _load_metas(target_dir / "photos"),
        "recent_events": recent_events,
    }


def verify_latest_backup_set(
    *,
    target_dir: Path,
    encryption_key_b64: str,
    postgres_restore_url: str | None = None,
) -> dict[str, Any]:
    """Finds the latest encrypted DB + photos backup pair in target_dir and verifies full restoration."""
    db_metas = sorted((target_dir / "database").glob("*.meta.json"), reverse=True) if (target_dir / "database").is_dir() else []
    photo_metas = sorted((target_dir / "photos").glob("*.meta.json"), reverse=True) if (target_dir / "photos").is_dir() else []

    if not db_metas or not photo_metas:
        raise ValueError("Aún no existen respaldos completos (base de datos y fotografías) en la carpeta configurada.")

    latest_db_meta = db_metas[0]
    latest_photos_meta = photo_metas[0]
    with tempfile.TemporaryDirectory(prefix="joyeria_restore_verify_") as tmp_dir:
        result = verify_full_restore(
            db_meta_path=latest_db_meta,
            photos_meta_path=latest_photos_meta,
            encryption_key_b64=encryption_key_b64,
            restore_work_dir=Path(tmp_dir),
            postgres_restore_url=postgres_restore_url,
        )

    event = {
        "type": "restore_verification",
        "created_at": result["verified_at"],
        "status": "SUCCESS",
        "db_backup": latest_db_meta.name,
        "photos_backup": latest_photos_meta.name,
        **result,
    }
    append_backup_log(target_dir, event)
    return event


def _default_documents_dir() -> Path:
    docs = Path.home() / "Documents"
    if docs.is_dir():
        return docs
    return Path.home()


def open_native_folder_dialog(initial_dir: str | None = None) -> dict[str, Any]:
    """
    Opens the OS native Explorer folder picker (tkinter.filedialog.askdirectory) in an isolated
    subprocess so it always runs safely on a main GUI thread without blocking Uvicorn.
    Starts in Documents by default when initial_dir is omitted or does not exist yet.
    """
    start_path = _default_documents_dir()
    if initial_dir and initial_dir.strip():
        candidate = Path(initial_dir.strip()).expanduser()
        if candidate.is_dir():
            start_path = candidate.resolve()
        elif candidate.parent.is_dir():
            start_path = candidate.parent.resolve()

    if os.name != "nt" and not os.environ.get("DISPLAY"):
        return {
            "supported": False,
            "selected_path": None,
            "cancelled": False,
            "reason": "El servidor no tiene entorno gráfico local; utiliza el explorador integrado.",
        }

    helper_code = (
        "import json, sys, tkinter as tk\n"
        "from tkinter import filedialog\n"
        "initial = sys.argv[1] if len(sys.argv) > 1 else ''\n"
        "root = tk.Tk()\n"
        "root.withdraw()\n"
        "try:\n"
        "    root.attributes('-topmost', True)\n"
        "except Exception:\n"
        "    pass\n"
        "root.update()\n"
        "chosen = filedialog.askdirectory(\n"
        "    parent=root,\n"
        "    initialdir=initial or None,\n"
        "    title='Seleccionar carpeta para respaldos — Joyería Central',\n"
        "    mustexist=False,\n"
        ")\n"
        "root.destroy()\n"
        "print(json.dumps({'selected_path': chosen or None, 'cancelled': not bool(chosen)}, ensure_ascii=False))\n"
    )

    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    try:
        proc = subprocess.run(
            [sys.executable, "-c", helper_code, str(start_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=180,
            env=env,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {
            "supported": True,
            "selected_path": None,
            "cancelled": True,
            "reason": "Tiempo de espera agotado al seleccionar carpeta.",
        }
    except Exception as exc:
        return {
            "supported": False,
            "selected_path": None,
            "cancelled": False,
            "reason": f"No se pudo abrir el selector nativo: {exc}",
        }

    if proc.returncode != 0:
        return {
            "supported": False,
            "selected_path": None,
            "cancelled": False,
            "reason": proc.stderr.strip() or "El entorno actual no soporta selector nativo.",
        }

    try:
        parsed = json.loads(proc.stdout.strip().splitlines()[-1])
        selected = parsed.get("selected_path")
        if isinstance(selected, str) and selected.strip():
            selected = str(Path(selected.strip()).resolve())
        return {
            "supported": True,
            "selected_path": selected,
            "cancelled": bool(parsed.get("cancelled", not bool(selected))),
        }
    except Exception:
        return {
            "supported": False,
            "selected_path": None,
            "cancelled": False,
            "reason": "Respuesta inesperada del selector de carpetas.",
        }


def browse_server_directories(path_str: str | None = None) -> dict[str, Any]:
    """
    Safe server-side directory browser for ADMIN fallback (remote access, headless servers, or tablets).
    Lists quick roots (Documents, OneDrive, drives) and immediate readable subdirectories.
    """
    target = _default_documents_dir()
    if path_str and path_str.strip():
        candidate = Path(path_str.strip()).expanduser()
        if candidate.is_dir():
            target = candidate.resolve()
        elif candidate.parent.is_dir():
            target = candidate.parent.resolve()
        else:
            raise ValueError(f"La carpeta '{path_str}' no existe o no es accesible.")

    parent_path = str(target.parent) if target.parent != target else None

    folders: list[dict[str, str]] = []
    try:
        for entry in sorted(target.iterdir(), key=lambda p: p.name.lower()):
            if entry.name.startswith(".") or entry.name.startswith("$"):
                continue
            try:
                if entry.is_dir():
                    folders.append({"name": entry.name, "path": str(entry.resolve())})
            except PermissionError:
                continue
    except PermissionError as exc:
        raise ValueError(f"Sin permiso para listar el contenido de '{target}'.") from exc

    quick_roots: list[dict[str, str]] = []
    home = Path.home()
    for label, p in [
        ("Documentos", home / "Documents"),
        ("Escritorio", home / "Desktop"),
        ("OneDrive", home / "OneDrive"),
        ("Google Drive", home / "Google Drive"),
        ("Inicio de usuario", home),
    ]:
        if p.is_dir():
            quick_roots.append({"label": label, "path": str(p.resolve())})

    if os.name == "nt":
        for letter in string.ascii_uppercase:
            drive = Path(f"{letter}:\\")
            if drive.exists():
                quick_roots.append({"label": f"Disco ({letter}:)", "path": str(drive)})
    else:
        quick_roots.append({"label": "Raíz (/)", "path": "/"})

    return {
        "current_path": str(target),
        "parent_path": parent_path,
        "folders": folders[:200],
        "quick_roots": quick_roots,
    }
