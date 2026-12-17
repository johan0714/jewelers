from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.auth.security import AuthContext
from app.core.database import utc_now
from app.core.exceptions import ApiError
from app.models import (
    AuditLog,
    Category,
    InventoryMovement,
    JewelryItem,
    JewelryPhoto,
    Material,
    MaterialFinish,
    Purity,
    StoneType,
    SyncOperation,
    new_uuid,
)
from app.schemas.dto import (
    JewelryItemCreateIn,
    JewelryMaterialIn,
    JewelryStoneIn,
    SyncOperationIn,
    SyncOperationResultOut,
)
from app.services.inventory_service import (
    archive_inventory_item,
    create_inventory_item,
    load_item_with_relations,
    record_audit,
    replace_child_materials_and_stones,
    serialize_jewelry_item,
    validate_catalog_references,
)

SCALAR_TRACKED_FIELDS = {
    "code",
    "category_id",
    "gross_weight_g",
    "length_cm",
    "width_mm",
    "height_mm",
    "diameter_mm",
    "ring_size",
    "ring_size_system",
    "observations",
    "status",
}

DECIMAL_FIELDS = {"gross_weight_g", "length_cm", "width_mm", "height_mm", "diameter_mm", "ring_size"}


def _get_field_value(item: JewelryItem, field: str) -> Any:
    val = getattr(item, field)
    if isinstance(val, Decimal):
        return float(val)
    return val


def _set_field_value(item: JewelryItem, field: str, value: Any) -> None:
    if field == "code" and isinstance(value, str):
        value = value.strip().upper()
    if field in DECIMAL_FIELDS and value is not None:
        setattr(item, field, Decimal(str(value)))
    else:
        setattr(item, field, value)


def _get_server_modified_fields_since_version(
    db: Session,
    entity_id: str,
    base_version: int,
) -> set[str]:
    """
    Inspects sync_operations & audit_log after base_version to determine which fields
    were modified on the server while the client was offline.
    """
    recent_ops = list(
        db.scalars(
            select(SyncOperation).where(
                SyncOperation.entity_id == entity_id,
                SyncOperation.sync_status.in_(["ACCEPTED", "MERGED"]),
                SyncOperation.resulting_version.is_not(None),
                SyncOperation.resulting_version > base_version,
            )
        )
    )
    op_ids = {op.operation_id for op in recent_ops}
    audits = list(
        db.scalars(
            select(AuditLog).where(
                AuditLog.entity_type == "jewelry_item",
                AuditLog.entity_id == entity_id,
                AuditLog.action.in_(["UPDATE", "AUTO_MERGED", "ARCHIVE", "CONFLICT_RESOLVED"]),
            )
        )
    )

    touched: set[str] = set()
    for a in audits:
        if a.field_name and (a.operation_id in op_ids or a.operation_id is None):
            touched.add(a.field_name)
    for op in recent_ops:
        for cf in op.payload.get("changed_fields", []):
            touched.add(str(cf))
    return touched


def _extract_client_changes(op: SyncOperationIn, server_item: JewelryItem) -> tuple[dict[str, Any], set[str]]:
    """
    Extracts candidate field updates from a sync UPDATE payload.
    Supports either explicit `changed_fields` + `item`, or `changes` dict.
    """
    payload = op.payload
    raw_item = payload.get("item") if isinstance(payload.get("item"), dict) else {}
    explicit_changes = payload.get("changes") if isinstance(payload.get("changes"), dict) else None
    explicit_fields = payload.get("changed_fields") if isinstance(payload.get("changed_fields"), list) else None

    updates: dict[str, Any] = {}
    if explicit_changes is not None:
        for k, v in explicit_changes.items():
            if k in SCALAR_TRACKED_FIELDS:
                updates[k] = v
        return updates, set(updates.keys())

    if explicit_fields is not None:
        for k in explicit_fields:
            if k in SCALAR_TRACKED_FIELDS and k in raw_item:
                updates[k] = raw_item[k]
        if "materials" in explicit_fields:
            return updates, set(updates.keys()) | {"materials"}
        if "stones" in explicit_fields:
            return updates, set(updates.keys()) | {"stones"}
        return updates, set(updates.keys())

    # Fallback when client sends full item without changed_fields: diff against current server item
    for k in SCALAR_TRACKED_FIELDS:
        if k in raw_item:
            proposed = raw_item[k]
            if k == "code" and isinstance(proposed, str):
                proposed = proposed.strip().upper()
            if _get_field_value(server_item, k) != proposed:
                updates[k] = proposed
    return updates, set(updates.keys())


def _save_sync_operation(
    db: Session,
    op: SyncOperationIn,
    auth: AuthContext,
    *,
    sync_status: str,
    resulting_version: int | None = None,
    conflict_details: dict[str, Any] | None = None,
    error_message: str | None = None,
) -> SyncOperation:
    record = SyncOperation(
        operation_id=op.operation_id,
        entity_type=op.entity_type,
        entity_id=op.entity_id,
        operation_type=op.operation_type,
        user_id=auth.user.id,
        device_id=auth.device.id,
        base_version=op.base_version,
        resulting_version=resulting_version,
        payload=op.payload,
        sync_status=sync_status,
        conflict_details=conflict_details,
        error_message=error_message,
        client_created_at=op.created_at,
        processed_at=utc_now(),
    )
    db.add(record)
    db.flush()
    return record


def _process_single_jewelry_op(
    db: Session,
    op: SyncOperationIn,
    auth: AuthContext,
) -> SyncOperationResultOut:
    # RBAC check on server
    if auth.user.role == "READ_ONLY":
        _save_sync_operation(
            db,
            op,
            auth,
            sync_status="REJECTED",
            error_message="El rol READ_ONLY no puede modificar el inventario.",
        )
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="REJECTED",
            error_message="El rol READ_ONLY no puede modificar el inventario.",
        )

    if op.operation_type == "ARCHIVE" and auth.user.role != "ADMIN":
        _save_sync_operation(
            db,
            op,
            auth,
            sync_status="REJECTED",
            error_message="Solo un administrador (ADMIN) puede archivar prendas.",
        )
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="REJECTED",
            error_message="Solo un administrador (ADMIN) puede archivar prendas.",
        )

    # 1. CREATE
    if op.operation_type == "CREATE":
        item_data = op.payload.get("item", op.payload)
        code = str(item_data.get("code", "")).strip().upper()
        existing_by_id = load_item_with_relations(db, op.entity_id)
        if existing_by_id is not None:
            _save_sync_operation(db, op, auth, sync_status="ACCEPTED", resulting_version=existing_by_id.version)
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="ACCEPTED",
                resulting_version=existing_by_id.version,
                server_item=serialize_jewelry_item(existing_by_id),
            )

        dup = db.scalar(select(JewelryItem).where(func.upper(JewelryItem.code) == code))
        if dup is not None:
            dup_loaded = load_item_with_relations(db, dup.id)
            conflict = {
                "conflict_type": "CODE_DUPLICATE",
                "conflicting_fields": ["code"],
                "message": f"El código '{code}' ya existe en el servidor (prenda {dup.id}). Reasigna el código sin perder los datos locales.",
                "server_version": dup.version,
                "server_item": serialize_jewelry_item(dup_loaded).model_dump(mode="json") if dup_loaded else None,
            }
            _save_sync_operation(db, op, auth, sync_status="CONFLICT", conflict_details=conflict)
            record_audit(
                db,
                entity_type="jewelry_item",
                entity_id=op.entity_id,
                action="CONFLICT",
                field_name="code",
                old_value=None,
                new_value=code,
                user_id=auth.user.id,
                device_id=auth.device.id,
                operation_id=op.operation_id,
                sync_result="CONFLICT",
                client_timestamp=op.created_at,
            )
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="CONFLICT",
                conflict_details=conflict,
            )

        try:
            dto = JewelryItemCreateIn(
                id=op.entity_id,
                code=code,
                category_id=item_data["category_id"],
                gross_weight_g=float(item_data["gross_weight_g"]),
                length_cm=item_data.get("length_cm"),
                width_mm=item_data.get("width_mm"),
                height_mm=item_data.get("height_mm"),
                diameter_mm=item_data.get("diameter_mm"),
                ring_size=item_data.get("ring_size"),
                ring_size_system=item_data.get("ring_size_system"),
                observations=item_data.get("observations"),
                status=item_data.get("status", "AVAILABLE"),
                materials=[JewelryMaterialIn(**m) for m in op.payload.get("materials", [])],
                stones=[JewelryStoneIn(**s) for s in op.payload.get("stones", [])],
            )
            created = create_inventory_item(
                db,
                dto,
                user_id=auth.user.id,
                device_id=auth.device.id,
                operation_id=op.operation_id,
                client_timestamp=op.created_at,
            )
            loaded = load_item_with_relations(db, created.id)
            _save_sync_operation(db, op, auth, sync_status="ACCEPTED", resulting_version=created.version)
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="ACCEPTED",
                resulting_version=created.version,
                server_item=serialize_jewelry_item(loaded) if loaded else None,
            )
        except Exception as exc:
            msg = exc.error_message if isinstance(exc, ApiError) else str(exc)
            _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message=msg)
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="REJECTED",
                error_message=msg,
            )

    # 2. ARCHIVE
    if op.operation_type == "ARCHIVE":
        server_item = load_item_with_relations(db, op.entity_id)
        if server_item is None:
            _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message="Prenda no encontrada.")
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="REJECTED",
                error_message="Prenda no encontrada.",
            )
        if op.base_version is not None and op.base_version != server_item.version:
            conflict = {
                "conflict_type": "VERSION_CONFLICT",
                "conflicting_fields": ["status"],
                "message": "La prenda cambió en el servidor antes de archivarse.",
                "server_version": server_item.version,
                "server_values": {"status": server_item.status},
                "client_values": {"status": "ARCHIVED"},
            }
            _save_sync_operation(db, op, auth, sync_status="CONFLICT", conflict_details=conflict)
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="CONFLICT",
                resulting_version=server_item.version,
                server_item=serialize_jewelry_item(server_item),
                conflict_details=conflict,
            )
        archived = archive_inventory_item(
            db,
            op.entity_id,
            base_version=op.base_version,
            reason=str(op.payload.get("reason", "Archivado offline")),
            user_id=auth.user.id,
            device_id=auth.device.id,
            operation_id=op.operation_id,
            client_timestamp=op.created_at,
        )
        loaded = load_item_with_relations(db, archived.id)
        _save_sync_operation(db, op, auth, sync_status="ACCEPTED", resulting_version=archived.version)
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="ACCEPTED",
            resulting_version=archived.version,
            server_item=serialize_jewelry_item(loaded) if loaded else None,
        )

    # 3. UPDATE and RESOLVE_CONFLICT
    if op.operation_type in {"UPDATE", "RESOLVE_CONFLICT"}:
        server_item = load_item_with_relations(db, op.entity_id)
        if server_item is None:
            _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message="Prenda no encontrada en servidor.")
            return SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="REJECTED",
                error_message="Prenda no encontrada en servidor.",
            )

        updates, client_touched = _extract_client_changes(op, server_item)
        materials_raw = op.payload.get("materials")
        stones_raw = op.payload.get("stones")
        has_explicit_fields = isinstance(op.payload.get("changed_fields"), list) or isinstance(op.payload.get("changes"), dict)

        # Check code uniqueness if code changed
        if "code" in updates and updates["code"] is not None:
            norm_code = str(updates["code"]).strip().upper()
            owner = db.scalar(select(JewelryItem).where(func.upper(JewelryItem.code) == norm_code))
            if owner is not None and owner.id != server_item.id:
                conflict = {
                    "conflict_type": "CODE_DUPLICATE",
                    "conflicting_fields": ["code"],
                    "message": f"El código '{norm_code}' ya pertenece a otra prenda.",
                    "server_version": server_item.version,
                    "server_values": {"code": server_item.code},
                    "client_values": {"code": norm_code},
                }
                _save_sync_operation(db, op, auth, sync_status="CONFLICT", conflict_details=conflict)
                return SyncOperationResultOut(
                    operation_id=op.operation_id,
                    entity_id=op.entity_id,
                    entity_type=op.entity_type,
                    sync_status="CONFLICT",
                    resulting_version=server_item.version,
                    server_item=serialize_jewelry_item(server_item),
                    conflict_details=conflict,
                )

        is_stale = op.base_version is not None and op.base_version != server_item.version
        sync_outcome = "ACCEPTED"

        if is_stale:
            if op.operation_type == "RESOLVE_CONFLICT":
                conflict = {
                    "conflict_type": "STALE_RESOLUTION",
                    "conflicting_fields": sorted(client_touched),
                    "message": "El servidor recibió una nueva versión mientras resolvías el conflicto. Revisa los valores actuales.",
                    "server_version": server_item.version,
                    "server_values": {f: _get_field_value(server_item, f) for f in client_touched if f in SCALAR_TRACKED_FIELDS},
                    "client_values": updates,
                }
                _save_sync_operation(db, op, auth, sync_status="CONFLICT", conflict_details=conflict)
                return SyncOperationResultOut(
                    operation_id=op.operation_id,
                    entity_id=op.entity_id,
                    entity_type=op.entity_type,
                    sync_status="CONFLICT",
                    resulting_version=server_item.version,
                    server_item=serialize_jewelry_item(server_item),
                    conflict_details=conflict,
                )

            server_touched = _get_server_modified_fields_since_version(db, server_item.id, op.base_version or 0)
            overlap = (client_touched & server_touched)

            # Safe auto-merge ONLY when client declared changed_fields/changes AND fields are strictly disjoint
            # AND neither modifies conflicting status concurrently
            can_auto_merge = (
                has_explicit_fields
                and len(overlap) == 0
                and "materials" not in client_touched
                and "stones" not in client_touched
                and not ("status" in client_touched and "status" in server_touched)
            )

            if not can_auto_merge:
                conflicting_fields = sorted(overlap if overlap else client_touched or {"version"})
                conflict = {
                    "conflict_type": "FIELD_CONFLICT",
                    "conflicting_fields": conflicting_fields,
                    "message": "Dos dispositivos modificaron campos incompatibles sobre una versión anterior. Se requiere resolución manual.",
                    "base_version": op.base_version,
                    "server_version": server_item.version,
                    "server_values": {
                        f: _get_field_value(server_item, f)
                        for f in conflicting_fields
                        if f in SCALAR_TRACKED_FIELDS
                    },
                    "client_values": {
                        f: updates.get(f)
                        for f in conflicting_fields
                        if f in updates
                    },
                }
                _save_sync_operation(db, op, auth, sync_status="CONFLICT", conflict_details=conflict)
                record_audit(
                    db,
                    entity_type="jewelry_item",
                    entity_id=server_item.id,
                    action="CONFLICT",
                    field_name=",".join(conflicting_fields)[:80],
                    old_value=conflict["server_values"],
                    new_value=conflict["client_values"],
                    user_id=auth.user.id,
                    device_id=auth.device.id,
                    operation_id=op.operation_id,
                    sync_result="CONFLICT",
                    client_timestamp=op.created_at,
                )
                return SyncOperationResultOut(
                    operation_id=op.operation_id,
                    entity_id=op.entity_id,
                    entity_type=op.entity_type,
                    sync_status="CONFLICT",
                    resulting_version=server_item.version,
                    server_item=serialize_jewelry_item(server_item),
                    conflict_details=conflict,
                )

            sync_outcome = "MERGED"

        # Apply approved scalar updates (and materials/stones when not auto-merging stale scalar diff)
        now = utc_now()
        prev_status = server_item.status
        action_name = (
            "CONFLICT_RESOLVED"
            if op.operation_type == "RESOLVE_CONFLICT"
            else ("AUTO_MERGED" if sync_outcome == "MERGED" else "UPDATE")
        )

        for field, new_val in updates.items():
            old_val = _get_field_value(server_item, field)
            if old_val != new_val:
                _set_field_value(server_item, field, new_val)
                record_audit(
                    db,
                    entity_type="jewelry_item",
                    entity_id=server_item.id,
                    action=action_name,
                    field_name=field,
                    old_value=old_val,
                    new_value=new_val,
                    user_id=auth.user.id,
                    device_id=auth.device.id,
                    operation_id=op.operation_id,
                    sync_result=sync_outcome,
                    client_timestamp=op.created_at,
                )

        if sync_outcome != "MERGED" and (materials_raw is not None or stones_raw is not None):
            mat_dtos = [JewelryMaterialIn(**m) for m in materials_raw] if isinstance(materials_raw, list) else None
            stone_dtos = [JewelryStoneIn(**s) for s in stones_raw] if isinstance(stones_raw, list) else None
            if mat_dtos is not None:
                validate_catalog_references(db, server_item.category_id, mat_dtos)
            replace_child_materials_and_stones(db, server_item.id, mat_dtos, stone_dtos)

        if server_item.status != prev_status:
            db.add(
                InventoryMovement(
                    id=new_uuid(),
                    jewelry_item_id=server_item.id,
                    movement_type="ARCHIVED" if server_item.status == "ARCHIVED" else "STATUS_CHANGE",
                    previous_status=prev_status,
                    new_status=server_item.status,
                    reason=f"Sincronización ({action_name})",
                    user_id=auth.user.id,
                    device_id=auth.device.id,
                    operation_id=op.operation_id,
                    client_timestamp=op.created_at,
                    server_timestamp=now,
                )
            )

        server_item.version += 1
        server_item.updated_at = now
        if server_item.status == "ARCHIVED" and server_item.deleted_at is None:
            server_item.deleted_at = now
        elif server_item.status != "ARCHIVED":
            server_item.deleted_at = None

        db.flush()
        loaded = load_item_with_relations(db, server_item.id)
        _save_sync_operation(db, op, auth, sync_status=sync_outcome, resulting_version=server_item.version)
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status=sync_outcome,  # type: ignore[arg-type]
            resulting_version=server_item.version,
            server_item=serialize_jewelry_item(loaded) if loaded else None,
        )

    _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message=f"Tipo de operación no soportado: {op.operation_type}")
    return SyncOperationResultOut(
        operation_id=op.operation_id,
        entity_id=op.entity_id,
        entity_type=op.entity_type,
        sync_status="REJECTED",
        error_message=f"Tipo de operación no soportado: {op.operation_type}",
    )


def _process_photo_meta_op(db: Session, op: SyncOperationIn, auth: AuthContext) -> SyncOperationResultOut:
    if auth.user.role == "READ_ONLY":
        _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message="Permisos insuficientes.")
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="REJECTED",
            error_message="Permisos insuficientes.",
        )

    if op.operation_type == "PHOTO_DELETE":
        photo = db.get(JewelryPhoto, op.entity_id)
        if photo is not None and photo.deleted_at is None:
            photo.deleted_at = utc_now()
        _save_sync_operation(db, op, auth, sync_status="ACCEPTED")
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="ACCEPTED",
        )

    # Reorder or create metadata
    ordered_ids = op.payload.get("ordered_photo_ids")
    if isinstance(ordered_ids, list):
        for idx, pid in enumerate(ordered_ids):
            photo = db.get(JewelryPhoto, pid)
            if photo is not None:
                photo.display_order = idx
        _save_sync_operation(db, op, auth, sync_status="ACCEPTED")
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="ACCEPTED",
        )

    photo_id = op.payload.get("photo_id", op.entity_id)
    item_id = op.payload.get("jewelry_item_id")
    if not item_id or db.get(JewelryItem, item_id) is None:
        _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message="Prenda padre aún no existe en servidor.")
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="REJECTED",
            error_message="Prenda padre aún no existe en servidor.",
        )

    existing = db.get(JewelryPhoto, photo_id)
    if existing is None:
        db.add(
            JewelryPhoto(
                id=photo_id,
                jewelry_item_id=item_id,
                file_hash=str(op.payload["file_hash"]),
                file_size=int(op.payload["file_size"]),
                display_order=int(op.payload.get("display_order", 0)),
                sync_status="PENDING",
            )
        )
    _save_sync_operation(db, op, auth, sync_status="ACCEPTED")
    return SyncOperationResultOut(
        operation_id=op.operation_id,
        entity_id=op.entity_id,
        entity_type=op.entity_type,
        sync_status="ACCEPTED",
    )


def _process_catalog_op(db: Session, op: SyncOperationIn, auth: AuthContext) -> SyncOperationResultOut:
    if auth.user.role != "ADMIN":
        _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message="Solo ADMIN puede modificar catálogos.")
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="REJECTED",
            error_message="Solo ADMIN puede modificar catálogos.",
        )

    model_map = {
        "category": Category,
        "material": Material,
        "purity": Purity,
        "material_finish": MaterialFinish,
        "stone_type": StoneType,
    }
    model_cls = model_map.get(op.entity_type)
    if model_cls is None:
        _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message="Catálogo desconocido.")
        return SyncOperationResultOut(
            operation_id=op.operation_id,
            entity_id=op.entity_id,
            entity_type=op.entity_type,
            sync_status="REJECTED",
            error_message="Catálogo desconocido.",
        )

    existing = db.get(model_cls, op.entity_id)
    if op.operation_type == "CREATE" and existing is None:
        p = op.payload
        if model_cls is Category:
            db.add(Category(id=op.entity_id, name=p["name"], code_prefix=p.get("code_prefix"), dimension_config=p["dimension_config"], is_active=p.get("is_active", True)))
        elif model_cls is Material:
            db.add(Material(id=op.entity_id, name=p["name"], is_active=p.get("is_active", True)))
        elif model_cls is Purity:
            db.add(Purity(id=op.entity_id, material_id=p["material_id"], label=p["label"], is_active=p.get("is_active", True)))
        elif model_cls is MaterialFinish:
            db.add(MaterialFinish(id=op.entity_id, material_id=p.get("material_id"), name=p["name"], is_active=p.get("is_active", True)))
        elif model_cls is StoneType:
            db.add(StoneType(id=op.entity_id, name=p["name"], is_active=p.get("is_active", True)))
    elif existing is not None and op.operation_type == "UPDATE":
        for k, v in op.payload.items():
            if hasattr(existing, k) and k not in {"id", "created_at"}:
                setattr(existing, k, v)
        existing.version += 1
        existing.updated_at = utc_now()

    _save_sync_operation(db, op, auth, sync_status="ACCEPTED")
    return SyncOperationResultOut(
        operation_id=op.operation_id,
        entity_id=op.entity_id,
        entity_type=op.entity_type,
        sync_status="ACCEPTED",
    )


def process_push_operations(
    db: Session,
    auth: AuthContext,
    operations: list[SyncOperationIn],
) -> list[SyncOperationResultOut]:
    results: list[SyncOperationResultOut] = []

    for op in operations:
        # Strict idempotency check first: never duplicate an already processed operation_id
        previous = db.get(SyncOperation, op.operation_id)
        if previous is not None:
            server_item = None
            if previous.entity_type == "jewelry_item":
                loaded = load_item_with_relations(db, previous.entity_id)
                if loaded is not None:
                    server_item = serialize_jewelry_item(loaded)
            results.append(
                SyncOperationResultOut(
                    operation_id=previous.operation_id,
                    entity_id=previous.entity_id,
                    entity_type=previous.entity_type,
                    sync_status=previous.sync_status,  # type: ignore[arg-type]
                    resulting_version=previous.resulting_version,
                    server_item=server_item,
                    conflict_details=previous.conflict_details,
                    error_message=previous.error_message,
                    idempotent_replay=True,
                )
            )
            continue

        if op.entity_type == "jewelry_item":
            res = _process_single_jewelry_op(db, op, auth)
        elif op.entity_type == "jewelry_photo":
            res = _process_photo_meta_op(db, op, auth)
        elif op.entity_type in {"category", "material", "purity", "material_finish", "stone_type"}:
            res = _process_catalog_op(db, op, auth)
        else:
            _save_sync_operation(db, op, auth, sync_status="REJECTED", error_message=f"Entidad no soportada: {op.entity_type}")
            res = SyncOperationResultOut(
                operation_id=op.operation_id,
                entity_id=op.entity_id,
                entity_type=op.entity_type,
                sync_status="REJECTED",
                error_message=f"Entidad no soportada: {op.entity_type}",
            )
        results.append(res)

    auth.device.last_sync_at = utc_now()
    db.commit()
    return results


def pull_incremental_changes(
    db: Session,
    *,
    since: datetime | None,
    limit: int,
) -> tuple[list[JewelryItem], datetime, bool]:
    stmt = (
        select(JewelryItem)
        .options(
            selectinload(JewelryItem.materials),
            selectinload(JewelryItem.stones),
            selectinload(JewelryItem.photos),
        )
        .order_by(JewelryItem.updated_at.asc(), JewelryItem.id.asc())
        .limit(limit + 1)
    )
    if since is not None:
        stmt = stmt.where(JewelryItem.updated_at > since)

    rows = list(db.scalars(stmt))
    has_more = len(rows) > limit
    page_rows = rows[:limit]
    next_cursor = page_rows[-1].updated_at if page_rows else (since or utc_now())
    return page_rows, next_cursor, has_more
