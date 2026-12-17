from datetime import datetime
import json
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.auth.security import (
    AuthContext,
    create_access_token,
    get_current_auth,
    hash_password,
    require_roles,
    verify_password,
)
from app.backups.backup_manager import (
    browse_server_directories,
    create_database_backup,
    create_independent_photos_backup,
    list_backup_history,
    load_effective_backup_config,
    open_native_folder_dialog,
    save_backup_config,
    verify_latest_backup_set,
)
from app.core.config import get_settings
from app.core.database import get_db, utc_now
from app.core.exceptions import ApiError
from app.core.security_middleware import login_rate_limiter
from app.models import (
    AuditLog,
    Category,
    Device,
    JewelryItem,
    JewelryPhoto,
    Material,
    MaterialFinish,
    Purity,
    StoneType,
    User,
    new_uuid,
)
from app.schemas.dto import (
    AdminResetPasswordIn,
    ArchiveIn,
    AuditLogOut,
    BackupConfigUpdateIn,
    BackupPickFolderIn,
    CatalogBundleOut,
    CategoryOut,
    ChangePasswordIn,
    DeviceOut,
    InventoryListOut,
    JewelryItemCreateIn,
    JewelryItemOut,
    JewelryItemPatchIn,
    JewelryPhotoOut,
    LoginRequest,
    LoginResponse,
    MaterialFinishOut,
    MaterialOut,
    PhotoUploadResponse,
    PurityOut,
    StoneTypeOut,
    SyncPullResponse,
    SyncPushRequest,
    SyncPushResponse,
    UserCreateIn,
    UserOut,
    UserPatchIn,
)
from app.services.import_service import commit_mass_import, preview_mass_import
from app.services.inventory_service import (
    archive_inventory_item,
    create_inventory_item,
    load_item_with_relations,
    patch_inventory_item,
    record_audit,
    serialize_jewelry_item,
)
from app.services.reports_service import build_inventory_report, export_inventory_report_xlsx
from app.storage.photo_storage import (
    compute_sha256_hex,
    detect_allowed_image_mime,
    get_photo_storage,
)
from app.sync.sync_service import process_push_operations, pull_incremental_changes

api_router = APIRouter(prefix="/api")


def _build_catalog_bundle(db: Session) -> CatalogBundleOut:
    return CatalogBundleOut(
        categories=[CategoryOut.model_validate(c) for c in db.scalars(select(Category).order_by(Category.name))],
        materials=[MaterialOut.model_validate(m) for m in db.scalars(select(Material).order_by(Material.name))],
        purities=[PurityOut.model_validate(p) for p in db.scalars(select(Purity))],
        finishes=[MaterialFinishOut.model_validate(f) for f in db.scalars(select(MaterialFinish))],
        stone_types=[StoneTypeOut.model_validate(s) for s in db.scalars(select(StoneType).order_by(StoneType.name))],
        server_time=utc_now(),
    )


@api_router.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "jewelry-inventory-api"}


# ------------------------- AUTH & DEVICES -------------------------


@api_router.post("/auth/login", response_model=LoginResponse)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)) -> LoginResponse:
    username = body.username.strip().lower()
    client_ip = request.client.host if request.client else "unknown"
    rate_key = f"{client_ip}:{username}"
    if login_rate_limiter.is_blocked(rate_key):
        raise ApiError(
            429,
            "RATE_LIMITED",
            "Demasiados intentos fallidos de inicio de sesión. Espera unos minutos antes de reintentar.",
        )

    user = db.scalar(select(User).where(User.username == username))
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        login_rate_limiter.record_failure(rate_key)
        raise ApiError(401, "INVALID_CREDENTIALS", "Usuario o contraseña incorrectos.")

    login_rate_limiter.reset(rate_key)

    device_id = body.device_id or new_uuid()
    device = db.get(Device, device_id)
    if device is not None:
        if device.user_id != user.id:
            # New device identity if another user logs in on same browser
            device = Device(
                id=new_uuid(),
                user_id=user.id,
                device_name=body.device_name,
                platform=body.platform,
                app_version=body.app_version,
                auth_status="AUTHORIZED",
            )
            db.add(device)
        elif device.auth_status == "REVOKED":
            raise ApiError(
                403,
                "DEVICE_REVOKED",
                "Este dispositivo fue revocado por un administrador. Solicita reautorización.",
            )
        else:
            device.device_name = body.device_name
            device.platform = body.platform
            device.app_version = body.app_version
    else:
        device = Device(
            id=device_id,
            user_id=user.id,
            device_name=body.device_name,
            platform=body.platform,
            app_version=body.app_version,
            auth_status="AUTHORIZED",
        )
        db.add(device)

    db.commit()
    db.refresh(device)
    token, expires_at, offline_expires_at = create_access_token(user, device)
    return LoginResponse(
        access_token=token,
        expires_at=expires_at,
        offline_session_expires_at=offline_expires_at,
        user=UserOut.model_validate(user),
        device=DeviceOut.model_validate(device),
    )


@api_router.get("/auth/me")
def get_me(auth: AuthContext = Depends(get_current_auth)) -> dict[str, object]:
    return {
        "user": UserOut.model_validate(auth.user),
        "device": DeviceOut.model_validate(auth.device),
        "server_time": utc_now(),
    }


@api_router.post("/auth/change-password")
def change_own_password(
    body: ChangePasswordIn,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if not verify_password(body.current_password, auth.user.password_hash):
        raise ApiError(401, "INVALID_CURRENT_PASSWORD", "La contraseña actual es incorrecta.")
    if body.new_password == body.current_password:
        raise ApiError(422, "SAME_PASSWORD", "La nueva contraseña debe ser distinta a la actual.")

    auth.user.password_hash = hash_password(body.new_password)
    auth.user.updated_at = utc_now()
    record_audit(
        db,
        entity_type="user",
        entity_id=auth.user.id,
        action="CHANGE_PASSWORD",
        field_name="password_hash",
        old_value="***",
        new_value="***",
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()
    return {"status": "ok", "message": "Contraseña actualizada correctamente."}


@api_router.get("/devices", response_model=list[DeviceOut])
def list_devices(
    _auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> list[DeviceOut]:
    rows = db.scalars(select(Device).order_by(Device.created_at.desc()))
    return [DeviceOut.model_validate(d) for d in rows]


@api_router.post("/devices/{device_id}/revoke", response_model=DeviceOut)
def revoke_device(
    device_id: str,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> DeviceOut:
    device = db.get(Device, device_id)
    if device is None:
        raise ApiError(404, "DEVICE_NOT_FOUND", "Dispositivo no encontrado.")
    device.auth_status = "REVOKED"
    device.revoked_at = utc_now()
    record_audit(
        db,
        entity_type="device",
        entity_id=device.id,
        action="REVOKE_DEVICE",
        field_name="auth_status",
        old_value="AUTHORIZED",
        new_value="REVOKED",
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()
    db.refresh(device)
    return DeviceOut.model_validate(device)


@api_router.post("/devices/{device_id}/authorize", response_model=DeviceOut)
def authorize_device(
    device_id: str,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> DeviceOut:
    device = db.get(Device, device_id)
    if device is None:
        raise ApiError(404, "DEVICE_NOT_FOUND", "Dispositivo no encontrado.")
    device.auth_status = "AUTHORIZED"
    device.revoked_at = None
    record_audit(
        db,
        entity_type="device",
        entity_id=device.id,
        action="AUTHORIZE_DEVICE",
        field_name="auth_status",
        old_value="REVOKED",
        new_value="AUTHORIZED",
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()
    db.refresh(device)
    return DeviceOut.model_validate(device)


@api_router.get("/users", response_model=list[UserOut])
def list_users(
    _auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    return [UserOut.model_validate(u) for u in db.scalars(select(User).order_by(User.username))]


@api_router.post("/users", response_model=UserOut, status_code=201)
def create_user(
    body: UserCreateIn,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> UserOut:
    uname = body.username.strip().lower()
    if db.scalar(select(User).where(User.username == uname)) is not None:
        raise ApiError(409, "USERNAME_EXISTS", f"El usuario '{uname}' ya existe.")
    user = User(
        id=new_uuid(),
        username=uname,
        email=body.email,
        full_name=body.full_name.strip(),
        password_hash=hash_password(body.password),
        role=body.role,
        is_active=True,
    )
    db.add(user)
    db.flush()
    record_audit(
        db,
        entity_type="user",
        entity_id=user.id,
        action="CREATE",
        field_name="role",
        old_value=None,
        new_value=user.role,
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@api_router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    body: UserPatchIn,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> UserOut:
    user = db.get(User, user_id)
    if user is None:
        raise ApiError(404, "USER_NOT_FOUND", "Usuario no encontrado.")

    # Protect against locking out the last active ADMIN
    will_lose_admin = (
        user.role == "ADMIN"
        and user.is_active
        and ((body.role is not None and body.role != "ADMIN") or (body.is_active is False))
    )
    if will_lose_admin:
        active_admins = int(
            db.scalar(select(func.count(User.id)).where(User.role == "ADMIN", User.is_active.is_(True))) or 0
        )
        if active_admins <= 1:
            raise ApiError(409, "LAST_ADMIN_PROTECTED", "No se puede desactivar o degradar al último administrador activo.")

    changes = body.model_dump(exclude_unset=True)
    for field, new_val in changes.items():
        old_val = getattr(user, field)
        if old_val != new_val:
            setattr(user, field, new_val)
            record_audit(
                db,
                entity_type="user",
                entity_id=user.id,
                action="UPDATE",
                field_name=field,
                old_value=old_val,
                new_value=new_val,
                user_id=auth.user.id,
                device_id=auth.device.id,
                operation_id=None,
                sync_result="DIRECT",
            )
    user.updated_at = utc_now()
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@api_router.post("/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: str,
    body: AdminResetPasswordIn,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    user = db.get(User, user_id)
    if user is None:
        raise ApiError(404, "USER_NOT_FOUND", "Usuario no encontrado.")

    user.password_hash = hash_password(body.new_password)
    user.updated_at = utc_now()
    record_audit(
        db,
        entity_type="user",
        entity_id=user.id,
        action="RESET_PASSWORD",
        field_name="password_hash",
        old_value="***",
        new_value="***",
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()
    return {"status": "ok", "message": f"Contraseña de '{user.username}' restablecida correctamente."}


# ------------------------- CATALOGS -------------------------


@api_router.get("/catalogs", response_model=CatalogBundleOut)
def get_catalogs(
    _auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> CatalogBundleOut:
    return _build_catalog_bundle(db)


# ------------------------- INVENTORY CRUD -------------------------


@api_router.get("/inventory", response_model=InventoryListOut)
def list_inventory(
    search: str | None = None,
    category_id: str | None = None,
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    _auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> InventoryListOut:
    stmt = (
        select(JewelryItem)
        .options(
            selectinload(JewelryItem.materials),
            selectinload(JewelryItem.stones),
            selectinload(JewelryItem.photos),
        )
        .order_by(JewelryItem.updated_at.desc())
    )
    count_stmt = select(func.count(JewelryItem.id))

    if search:
        q = f"%{search.strip().upper()}%"
        stmt = stmt.where(func.upper(JewelryItem.code).like(q))
        count_stmt = count_stmt.where(func.upper(JewelryItem.code).like(q))
    if category_id:
        stmt = stmt.where(JewelryItem.category_id == category_id)
        count_stmt = count_stmt.where(JewelryItem.category_id == category_id)
    if status:
        stmt = stmt.where(JewelryItem.status == status)
        count_stmt = count_stmt.where(JewelryItem.status == status)

    total = int(db.scalar(count_stmt) or 0)
    rows = list(db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)))
    return InventoryListOut(
        items=[serialize_jewelry_item(r) for r in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@api_router.get("/inventory/{item_id}", response_model=JewelryItemOut)
def get_inventory_item(
    item_id: str,
    _auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> JewelryItemOut:
    item = load_item_with_relations(db, item_id)
    if item is None:
        raise ApiError(404, "ITEM_NOT_FOUND", "Prenda no encontrada.")
    return serialize_jewelry_item(item)


@api_router.post("/inventory", response_model=JewelryItemOut, status_code=201)
def create_item_endpoint(
    body: JewelryItemCreateIn,
    auth: AuthContext = Depends(require_roles("ADMIN", "EMPLOYEE")),
    db: Session = Depends(get_db),
) -> JewelryItemOut:
    item = create_inventory_item(db, body, user_id=auth.user.id, device_id=auth.device.id)
    db.commit()
    loaded = load_item_with_relations(db, item.id)
    return serialize_jewelry_item(loaded)  # type: ignore[arg-type]


@api_router.patch("/inventory/{item_id}", response_model=JewelryItemOut)
def patch_item_endpoint(
    item_id: str,
    body: JewelryItemPatchIn,
    auth: AuthContext = Depends(require_roles("ADMIN", "EMPLOYEE")),
    db: Session = Depends(get_db),
) -> JewelryItemOut:
    updated = patch_inventory_item(db, item_id, body, user_id=auth.user.id, device_id=auth.device.id)
    db.commit()
    return serialize_jewelry_item(updated)


@api_router.post("/inventory/{item_id}/archive", response_model=JewelryItemOut)
def archive_item_endpoint(
    item_id: str,
    body: ArchiveIn,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> JewelryItemOut:
    archived = archive_inventory_item(
        db,
        item_id,
        base_version=body.base_version,
        reason=body.reason,
        user_id=auth.user.id,
        device_id=auth.device.id,
    )
    db.commit()
    loaded = load_item_with_relations(db, archived.id)
    return serialize_jewelry_item(loaded)  # type: ignore[arg-type]


# ------------------------- SYNC ENGINE -------------------------


@api_router.post("/sync/push", response_model=SyncPushResponse)
def sync_push(
    body: SyncPushRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> SyncPushResponse:
    results = process_push_operations(db, auth, body.operations)
    return SyncPushResponse(results=results, server_time=utc_now())


@api_router.get("/sync/pull", response_model=SyncPullResponse)
def sync_pull(
    since: datetime | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> SyncPullResponse:
    rows, next_cursor, has_more = pull_incremental_changes(db, since=since, limit=limit)
    auth.device.last_sync_at = utc_now()
    db.commit()
    return SyncPullResponse(
        items=[serialize_jewelry_item(r) for r in rows],
        catalogs=_build_catalog_bundle(db),
        next_cursor=next_cursor,
        has_more=has_more,
    )


# ------------------------- PHOTOS (INDEPENDENT PIPELINE) -------------------------


@api_router.post("/photos/upload", response_model=PhotoUploadResponse)
async def upload_photo(
    photo_id: str = Form(...),
    jewelry_item_id: str = Form(...),
    variant: Literal["thumb", "full"] = Form(...),
    file_hash: str = Form(...),
    display_order: int = Form(default=0),
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_roles("ADMIN", "EMPLOYEE")),
    db: Session = Depends(get_db),
) -> PhotoUploadResponse:
    settings = get_settings()
    item = db.get(JewelryItem, jewelry_item_id)
    if item is None:
        raise ApiError(404, "ITEM_NOT_FOUND", "La prenda asociada debe sincronizarse antes de subir fotografías.")

    data = await file.read()
    if len(data) == 0:
        raise ApiError(400, "EMPTY_FILE", "El archivo de fotografía está vacío.")
    if len(data) > settings.max_photo_size_bytes:
        raise ApiError(413, "FILE_TOO_LARGE", "La fotografía supera el tamaño máximo permitido.")

    mime = detect_allowed_image_mime(data)
    actual_hash = compute_sha256_hex(data)
    declared_hash = file_hash.strip().lower()

    if variant == "full" and actual_hash != declared_hash:
        raise ApiError(
            422,
            "HASH_MISMATCH",
            "El hash SHA-256 de la fotografía no coincide con el declarado por el dispositivo (archivo corrupto o incompleto).",
            {"expected": declared_hash, "actual": actual_hash},
        )

    active_count = int(
        db.scalar(
            select(func.count(JewelryPhoto.id)).where(
                JewelryPhoto.jewelry_item_id == jewelry_item_id,
                JewelryPhoto.deleted_at.is_(None),
            )
        )
        or 0
    )

    photo = db.get(JewelryPhoto, photo_id)
    if photo is None and active_count >= settings.max_photos_per_item:
        raise ApiError(422, "MAX_PHOTOS_EXCEEDED", f"Máximo {settings.max_photos_per_item} fotografías por prenda.")

    ext = "webp" if mime == "image/webp" else ("jpg" if mime == "image/jpeg" else "png")
    storage_key = f"items/{jewelry_item_id}/{photo_id}_{variant}.{ext}"
    storage = get_photo_storage()

    # Idempotent upload: if exact variant key already uploaded & hash matches, do not duplicate
    if photo is not None:
        if variant == "full" and photo.storage_key == storage_key and photo.sync_status == "SYNCED":
            return PhotoUploadResponse(
                photo=JewelryPhotoOut.model_validate(photo, from_attributes=True),
                idempotent_replay=True,
            )
        if variant == "thumb" and photo.thumbnail_key == storage_key and photo.sync_status in {"THUMB_UPLOADED", "SYNCED"}:
            return PhotoUploadResponse(
                photo=JewelryPhotoOut.model_validate(photo, from_attributes=True),
                idempotent_replay=True,
            )

    storage.put_object(storage_key, data, mime)

    if photo is None:
        photo = JewelryPhoto(
            id=photo_id,
            jewelry_item_id=jewelry_item_id,
            storage_key=storage_key if variant == "full" else None,
            thumbnail_key=storage_key if variant == "thumb" else None,
            file_hash=declared_hash,
            file_size=len(data),
            display_order=display_order,
            sync_status="SYNCED" if variant == "full" else "THUMB_UPLOADED",
        )
        db.add(photo)
    else:
        if variant == "thumb":
            photo.thumbnail_key = storage_key
            if photo.sync_status == "PENDING":
                photo.sync_status = "THUMB_UPLOADED"
        else:
            photo.storage_key = storage_key
            photo.file_hash = actual_hash
            photo.file_size = len(data)
            photo.sync_status = "SYNCED"

    record_audit(
        db,
        entity_type="jewelry_photo",
        entity_id=photo.id,
        action="PHOTO_UPLOAD",
        field_name=variant,
        old_value=None,
        new_value={"storage_key": storage_key, "sha256": actual_hash, "bytes": len(data)},
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="ACCEPTED",
    )
    db.commit()
    db.refresh(photo)
    return PhotoUploadResponse(
        photo=JewelryPhotoOut.model_validate(photo, from_attributes=True),
        idempotent_replay=False,
    )


@api_router.get("/photos/{photo_id}/file")
def download_photo_file(
    photo_id: str,
    variant: Literal["thumb", "full"] = Query(default="thumb"),
    _auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> Response:
    photo = db.get(JewelryPhoto, photo_id)
    if photo is None or photo.deleted_at is not None:
        raise ApiError(404, "PHOTO_NOT_FOUND", "Fotografía no encontrada.")

    key = photo.thumbnail_key if variant == "thumb" else photo.storage_key
    if not key:
        raise ApiError(404, "PHOTO_VARIANT_NOT_READY", "La variante solicitada aún no ha sido cargada.")

    storage = get_photo_storage()
    data = storage.get_object(key)
    if data is None:
        raise ApiError(404, "PHOTO_OBJECT_MISSING", "El objeto binario no fue encontrado en almacenamiento privado.")

    media_type = "image/webp" if key.endswith(".webp") else ("image/jpeg" if key.endswith(".jpg") else "image/png")
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "private, max-age=86400"})


# ------------------------- AUDIT -------------------------


@api_router.get("/audit", response_model=list[AuditLogOut])
def query_audit(
    entity_id: str | None = None,
    entity_type: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    _auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    stmt = select(AuditLog).order_by(AuditLog.server_timestamp.desc()).limit(limit)
    if entity_id:
        stmt = stmt.where(AuditLog.entity_id == entity_id)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    return [AuditLogOut.model_validate(row) for row in db.scalars(stmt)]


# ------------------------- MASS IMPORT (EXCEL / CSV) -------------------------


@api_router.post("/import/preview")
async def import_preview_endpoint(
    file: UploadFile = File(...),
    column_mapping: str | None = Form(default=None),
    _auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    data = await file.read()
    mapping = json.loads(column_mapping) if column_mapping else None
    return preview_mass_import(
        db,
        filename=file.filename or "import.csv",
        file_bytes=data,
        column_mapping=mapping,
    )


@api_router.post("/import/commit")
async def import_commit_endpoint(
    file: UploadFile = File(...),
    column_mapping: str | None = Form(default=None),
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    data = await file.read()
    mapping = json.loads(column_mapping) if column_mapping else None
    return commit_mass_import(
        db,
        auth,
        filename=file.filename or "import.csv",
        file_bytes=data,
        column_mapping=mapping,
    )


# ------------------------- OPERATIONAL REPORTS (NO ECONOMIC VALUATION) -------------------------


@api_router.get("/reports/summary")
def report_summary_endpoint(
    _auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return build_inventory_report(db)


@api_router.get("/reports/export.xlsx")
def report_export_xlsx_endpoint(
    _auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> Response:
    xlsx_bytes = export_inventory_report_xlsx(db)
    filename = f"reporte_inventario_{utc_now().strftime('%Y%m%d_%H%M')}.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ------------------------- BACKUPS CONFIGURATION & EXECUTION (ADMIN ONLY) -------------------------

BACKUP_SYSTEM_ENTITY_ID = "00000000-0000-0000-0000-000000000001"


@api_router.get("/backups/status")
def backup_status_endpoint(
    _auth: AuthContext = Depends(require_roles("ADMIN")),
) -> dict[str, Any]:
    settings = get_settings()
    config = load_effective_backup_config(settings)
    history = list_backup_history(Path(config["target_dir"]))
    return {
        "config": config,
        "history": history,
    }


@api_router.post("/backups/pick-folder")
def backup_pick_folder_endpoint(
    request: Request,
    payload: BackupPickFolderIn | None = None,
    _auth: AuthContext = Depends(require_roles("ADMIN")),
) -> dict[str, Any]:
    client_host = request.client.host if request.client else ""
    if client_host not in ("127.0.0.1", "::1", "localhost", "testclient"):
        return {
            "supported": False,
            "selected_path": None,
            "cancelled": False,
            "reason": "Acceso desde otro dispositivo: usando explorador integrado.",
        }
    return open_native_folder_dialog(initial_dir=payload.initial_dir if payload else None)


@api_router.get("/backups/browse")
def backup_browse_folders_endpoint(
    path: str | None = Query(default=None),
    _auth: AuthContext = Depends(require_roles("ADMIN")),
) -> dict[str, Any]:
    try:
        return browse_server_directories(path)
    except ValueError as exc:
        raise ApiError(400, "INVALID_BROWSE_PATH", str(exc)) from exc


@api_router.put("/backups/config")
def backup_update_config_endpoint(
    payload: BackupConfigUpdateIn,
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    previous = load_effective_backup_config(settings)
    try:
        updated = save_backup_config(
            settings,
            target_dir=payload.target_dir,
            retention_days=payload.retention_days,
        )
    except ValueError as exc:
        raise ApiError(400, "INVALID_BACKUP_DIR", str(exc)) from exc

    record_audit(
        db,
        entity_type="backup_config",
        entity_id=BACKUP_SYSTEM_ENTITY_ID,
        action="UPDATE_BACKUP_CONFIG",
        field_name="target_dir",
        old_value={
            "target_dir": previous["target_dir"],
            "retention_days": previous["retention_days"],
        },
        new_value={
            "target_dir": updated["target_dir"],
            "retention_days": updated["retention_days"],
        },
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()
    history = list_backup_history(Path(updated["target_dir"]))
    return {
        "config": updated,
        "history": history,
    }


@api_router.post("/backups/run")
def backup_run_now_endpoint(
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    if not settings.backup_encryption_key or settings.backup_encryption_key.startswith("CHANGE_ME"):
        raise ApiError(
            400,
            "BACKUP_KEY_MISSING",
            "BACKUP_ENCRYPTION_KEY no está configurada en el servidor (.env). Configúrala antes de ejecutar respaldos.",
        )

    config = load_effective_backup_config(settings)
    target_dir = Path(config["target_dir"])
    retention_days = int(config["retention_days"])

    try:
        db_res = create_database_backup(
            database_url=settings.database_url,
            target_dir=target_dir,
            encryption_key_b64=settings.backup_encryption_key,
            retention_days=retention_days,
            alert_webhook_url=settings.backup_alert_webhook_url,
        )
        photos_res = create_independent_photos_backup(
            db=db,
            photo_storage=get_photo_storage(),
            target_dir=target_dir,
            encryption_key_b64=settings.backup_encryption_key,
            retention_days=retention_days,
            alert_webhook_url=settings.backup_alert_webhook_url,
        )
    except Exception as exc:
        raise ApiError(500, "BACKUP_EXECUTION_FAILED", f"Error al generar respaldo: {exc}") from exc

    record_audit(
        db,
        entity_type="backup_execution",
        entity_id=BACKUP_SYSTEM_ENTITY_ID,
        action="RUN_BACKUP",
        field_name="backup_files",
        old_value=None,
        new_value={
            "target_dir": str(target_dir),
            "db_file": db_res["encrypted_filename"],
            "photos_file": photos_res["encrypted_filename"],
            "photo_records": photos_res["photo_records"],
        },
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()

    refreshed_config = load_effective_backup_config(settings)
    history = list_backup_history(target_dir)
    return {
        "database": db_res,
        "photos": photos_res,
        "config": refreshed_config,
        "history": history,
    }


@api_router.post("/backups/verify-latest")
def backup_verify_latest_endpoint(
    auth: AuthContext = Depends(require_roles("ADMIN")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    if not settings.backup_encryption_key or settings.backup_encryption_key.startswith("CHANGE_ME"):
        raise ApiError(
            400,
            "BACKUP_KEY_MISSING",
            "BACKUP_ENCRYPTION_KEY no está configurada en el servidor (.env).",
        )

    config = load_effective_backup_config(settings)
    target_dir = Path(config["target_dir"])
    if config["database_dialect"] == "postgresql":
        raise ApiError(
            400,
            "POSTGRES_RESTORE_REQUIRES_CLI",
            "En modo PostgreSQL, ejecuta la prueba de restauración sobre una base temporal dedicada con infrastructure/backups/run_verify_restore.py para no afectar producción.",
        )

    try:
        verification = verify_latest_backup_set(
            target_dir=target_dir,
            encryption_key_b64=settings.backup_encryption_key,
        )
    except ValueError as exc:
        raise ApiError(400, "NO_BACKUPS_TO_VERIFY", str(exc)) from exc
    except Exception as exc:
        raise ApiError(500, "BACKUP_VERIFY_FAILED", f"Falló la verificación de restauración: {exc}") from exc

    record_audit(
        db,
        entity_type="backup_verification",
        entity_id=BACKUP_SYSTEM_ENTITY_ID,
        action="VERIFY_BACKUP_RESTORE",
        field_name="restore_result",
        old_value=None,
        new_value={
            "verified": verification["verified"],
            "restored_items_count": verification["restored_items_count"],
            "restored_photos_count": verification["restored_photos_count"],
            "verified_photo_hashes": verification["verified_photo_hashes"],
        },
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()

    return {
        "verification": verification,
        "history": list_backup_history(target_dir),
    }
