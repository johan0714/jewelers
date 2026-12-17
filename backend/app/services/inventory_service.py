from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import utc_now
from app.core.exceptions import ApiError
from app.models import (
    AuditLog,
    Category,
    InventoryMovement,
    JewelryItem,
    JewelryMaterial,
    JewelryPhoto,
    JewelryStone,
    MaterialFinish,
    Purity,
    new_uuid,
)
from app.schemas.dto import (
    JewelryItemCreateIn,
    JewelryItemOut,
    JewelryItemPatchIn,
    JewelryMaterialIn,
    JewelryMaterialOut,
    JewelryPhotoOut,
    JewelryStoneIn,
    JewelryStoneOut,
)

CARAT_TO_GRAMS = 0.2


def calculate_stone_group_ct(quantity: int, mode: str, weight_ct: float) -> float:
    if mode == "PER_STONE":
        return round(quantity * weight_ct, 4)
    return round(weight_ct, 4)


def serialize_jewelry_item(item: JewelryItem) -> JewelryItemOut:
    active_materials = [m for m in item.materials if m.deleted_at is None]
    active_stones = [s for s in item.stones if s.deleted_at is None]
    active_photos = sorted(
        [p for p in item.photos if p.deleted_at is None],
        key=lambda p: p.display_order,
    )

    mat_outs = [
        JewelryMaterialOut(
            id=m.id,
            jewelry_item_id=m.jewelry_item_id,
            material_id=m.material_id,
            purity_id=m.purity_id,
            finish_id=m.finish_id,
            net_metal_weight_g=float(m.net_metal_weight_g),
        )
        for m in active_materials
    ]

    stone_outs: list[JewelryStoneOut] = []
    total_stones_ct = 0.0
    for s in active_stones:
        ct = calculate_stone_group_ct(s.quantity, s.weight_entry_mode, float(s.weight_ct_value))
        grams = round(ct * CARAT_TO_GRAMS, 4)
        total_stones_ct += ct
        stone_outs.append(
            JewelryStoneOut(
                id=s.id,
                jewelry_item_id=s.jewelry_item_id,
                stone_type_id=s.stone_type_id,
                quantity=s.quantity,
                weight_entry_mode=s.weight_entry_mode,  # type: ignore[arg-type]
                weight_ct_value=float(s.weight_ct_value),
                calculated_total_ct=ct,
                calculated_total_g=grams,
                length_mm=float(s.length_mm) if s.length_mm is not None else None,
                width_mm=float(s.width_mm) if s.width_mm is not None else None,
                diameter_mm=float(s.diameter_mm) if s.diameter_mm is not None else None,
                depth_mm=float(s.depth_mm) if s.depth_mm is not None else None,
            )
        )

    photo_outs = [
        JewelryPhotoOut(
            id=p.id,
            jewelry_item_id=p.jewelry_item_id,
            storage_key=p.storage_key,
            thumbnail_key=p.thumbnail_key,
            file_hash=p.file_hash,
            file_size=p.file_size,
            display_order=p.display_order,
            sync_status=p.sync_status,
            created_at=p.created_at,
        )
        for p in active_photos
    ]

    total_net_metal_g = round(sum(m.net_metal_weight_g for m in mat_outs), 3)
    total_stones_ct = round(total_stones_ct, 4)
    total_stones_g = round(total_stones_ct * CARAT_TO_GRAMS, 3)

    return JewelryItemOut(
        id=item.id,
        code=item.code,
        category_id=item.category_id,
        gross_weight_g=float(item.gross_weight_g),
        length_cm=float(item.length_cm) if item.length_cm is not None else None,
        width_mm=float(item.width_mm) if item.width_mm is not None else None,
        height_mm=float(item.height_mm) if item.height_mm is not None else None,
        diameter_mm=float(item.diameter_mm) if item.diameter_mm is not None else None,
        ring_size=float(item.ring_size) if item.ring_size is not None else None,
        ring_size_system=item.ring_size_system,
        observations=item.observations,
        status=item.status,  # type: ignore[arg-type]
        version=item.version,
        created_by=item.created_by,
        device_id=item.device_id,
        created_at=item.created_at,
        updated_at=item.updated_at,
        deleted_at=item.deleted_at,
        materials=mat_outs,
        stones=stone_outs,
        photos=photo_outs,
        total_net_metal_g=total_net_metal_g,
        total_stones_ct=total_stones_ct,
        total_stones_g=total_stones_g,
    )


def load_item_with_relations(db: Session, item_id: str) -> JewelryItem | None:
    stmt = (
        select(JewelryItem)
        .options(
            selectinload(JewelryItem.materials),
            selectinload(JewelryItem.stones),
            selectinload(JewelryItem.photos),
        )
        .where(JewelryItem.id == item_id)
    )
    return db.scalar(stmt)


def validate_catalog_references(
    db: Session,
    category_id: str,
    materials: list[JewelryMaterialIn],
) -> None:
    if db.get(Category, category_id) is None:
        raise ApiError(422, "INVALID_CATEGORY", "La categoría especificada no existe.")

    for mat in materials:
        if mat.purity_id:
            purity = db.get(Purity, mat.purity_id)
            if purity is None or purity.material_id != mat.material_id:
                raise ApiError(422, "INVALID_PURITY", "La pureza no corresponde al material seleccionado.")
        finish = db.get(MaterialFinish, mat.finish_id)
        if finish is None or (finish.material_id is not None and finish.material_id != mat.material_id):
            raise ApiError(422, "INVALID_FINISH", "El acabado no corresponde al material seleccionado.")


def record_audit(
    db: Session,
    *,
    entity_type: str,
    entity_id: str,
    action: str,
    field_name: str | None,
    old_value: Any,
    new_value: Any,
    user_id: str,
    device_id: str | None,
    operation_id: str | None,
    sync_result: str,
    client_timestamp: datetime | None = None,
) -> None:
    db.add(
        AuditLog(
            id=new_uuid(),
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            field_name=field_name,
            old_value=old_value,
            new_value=new_value,
            user_id=user_id,
            device_id=device_id,
            operation_id=operation_id,
            sync_result=sync_result,
            client_timestamp=client_timestamp,
            server_timestamp=utc_now(),
        )
    )


def replace_child_materials_and_stones(
    db: Session,
    item_id: str,
    materials_in: list[JewelryMaterialIn] | None,
    stones_in: list[JewelryStoneIn] | None,
) -> None:
    now = utc_now()
    if materials_in is not None:
        existing_mats = list(
            db.scalars(
                select(JewelryMaterial).where(
                    JewelryMaterial.jewelry_item_id == item_id,
                    JewelryMaterial.deleted_at.is_(None),
                )
            )
        )
        incoming_ids = {m.id for m in materials_in if m.id}
        for em in existing_mats:
            if em.id not in incoming_ids:
                em.deleted_at = now
                em.updated_at = now

        existing_map = {m.id: m for m in existing_mats}
        for m in materials_in:
            if m.id and m.id in existing_map:
                row = existing_map[m.id]
                row.material_id = m.material_id
                row.purity_id = m.purity_id
                row.finish_id = m.finish_id
                row.net_metal_weight_g = Decimal(str(round(m.net_metal_weight_g, 3)))
                row.updated_at = now
                row.deleted_at = None
            else:
                db.add(
                    JewelryMaterial(
                        id=m.id or new_uuid(),
                        jewelry_item_id=item_id,
                        material_id=m.material_id,
                        purity_id=m.purity_id,
                        finish_id=m.finish_id,
                        net_metal_weight_g=Decimal(str(round(m.net_metal_weight_g, 3))),
                    )
                )

    if stones_in is not None:
        existing_stones = list(
            db.scalars(
                select(JewelryStone).where(
                    JewelryStone.jewelry_item_id == item_id,
                    JewelryStone.deleted_at.is_(None),
                )
            )
        )
        incoming_sids = {s.id for s in stones_in if s.id}
        for es in existing_stones:
            if es.id not in incoming_sids:
                es.deleted_at = now
                es.updated_at = now

        existing_smap = {s.id: s for s in existing_stones}
        for s in stones_in:
            if s.id and s.id in existing_smap:
                row = existing_smap[s.id]
                row.stone_type_id = s.stone_type_id
                row.quantity = s.quantity
                row.weight_entry_mode = s.weight_entry_mode
                row.weight_ct_value = Decimal(str(round(s.weight_ct_value, 4)))
                row.length_mm = Decimal(str(s.length_mm)) if s.length_mm is not None else None
                row.width_mm = Decimal(str(s.width_mm)) if s.width_mm is not None else None
                row.diameter_mm = Decimal(str(s.diameter_mm)) if s.diameter_mm is not None else None
                row.depth_mm = Decimal(str(s.depth_mm)) if s.depth_mm is not None else None
                row.updated_at = now
                row.deleted_at = None
            else:
                db.add(
                    JewelryStone(
                        id=s.id or new_uuid(),
                        jewelry_item_id=item_id,
                        stone_type_id=s.stone_type_id,
                        quantity=s.quantity,
                        weight_entry_mode=s.weight_entry_mode,
                        weight_ct_value=Decimal(str(round(s.weight_ct_value, 4))),
                        length_mm=Decimal(str(s.length_mm)) if s.length_mm is not None else None,
                        width_mm=Decimal(str(s.width_mm)) if s.width_mm is not None else None,
                        diameter_mm=Decimal(str(s.diameter_mm)) if s.diameter_mm is not None else None,
                        depth_mm=Decimal(str(s.depth_mm)) if s.depth_mm is not None else None,
                    )
                )


def create_inventory_item(
    db: Session,
    data: JewelryItemCreateIn,
    *,
    user_id: str,
    device_id: str,
    operation_id: str | None = None,
    client_timestamp: datetime | None = None,
) -> JewelryItem:
    validate_catalog_references(db, data.category_id, data.materials)

    existing_code = db.scalar(select(JewelryItem).where(func.upper(JewelryItem.code) == data.code))
    if existing_code is not None:
        raise ApiError(
            409,
            "CODE_DUPLICATE",
            f"Ya existe una prenda con el código '{data.code}'.",
            {"existing_item_id": existing_code.id},
        )

    now = utc_now()
    item = JewelryItem(
        id=data.id or new_uuid(),
        code=data.code,
        category_id=data.category_id,
        gross_weight_g=Decimal(str(round(data.gross_weight_g, 3))),
        length_cm=Decimal(str(data.length_cm)) if data.length_cm is not None else None,
        width_mm=Decimal(str(data.width_mm)) if data.width_mm is not None else None,
        height_mm=Decimal(str(data.height_mm)) if data.height_mm is not None else None,
        diameter_mm=Decimal(str(data.diameter_mm)) if data.diameter_mm is not None else None,
        ring_size=Decimal(str(data.ring_size)) if data.ring_size is not None else None,
        ring_size_system=data.ring_size_system if data.ring_size is not None else None,
        observations=data.observations,
        status=data.status,
        version=1,
        created_by=user_id,
        device_id=device_id,
        created_at=now,
        updated_at=now,
        deleted_at=now if data.status == "ARCHIVED" else None,
    )
    db.add(item)
    db.flush()

    replace_child_materials_and_stones(db, item.id, data.materials, data.stones)

    op_id = operation_id or new_uuid()
    db.add(
        InventoryMovement(
            id=new_uuid(),
            jewelry_item_id=item.id,
            movement_type="CREATED",
            previous_status=None,
            new_status=item.status,
            reason="Registro inicial de prenda",
            user_id=user_id,
            device_id=device_id,
            operation_id=op_id,
            client_timestamp=client_timestamp or now,
            server_timestamp=now,
        )
    )
    record_audit(
        db,
        entity_type="jewelry_item",
        entity_id=item.id,
        action="CREATE",
        field_name=None,
        old_value=None,
        new_value={"code": item.code, "status": item.status, "gross_weight_g": float(item.gross_weight_g), "version": 1},
        user_id=user_id,
        device_id=device_id,
        operation_id=operation_id,
        sync_result="ACCEPTED" if operation_id else "DIRECT",
        client_timestamp=client_timestamp,
    )
    db.flush()
    return item


def patch_inventory_item(
    db: Session,
    item_id: str,
    patch: JewelryItemPatchIn,
    *,
    user_id: str,
    device_id: str,
) -> JewelryItem:
    item = load_item_with_relations(db, item_id)
    if item is None:
        raise ApiError(404, "ITEM_NOT_FOUND", "La prenda solicitada no existe.")

    if patch.base_version != item.version:
        raise ApiError(
            409,
            "VERSION_CONFLICT",
            f"Conflicto de versión: enviaste v{patch.base_version}, pero el servidor tiene v{item.version}.",
            {
                "server_version": item.version,
                "server_item": serialize_jewelry_item(item).model_dump(mode="json"),
            },
        )

    updates = patch.model_dump(exclude_unset=True, exclude={"base_version", "materials", "stones"})
    if "code" in updates and updates["code"] is not None:
        updates["code"] = updates["code"].strip().upper()
        owner = db.scalar(select(JewelryItem).where(func.upper(JewelryItem.code) == updates["code"]))
        if owner is not None and owner.id != item.id:
            raise ApiError(409, "CODE_DUPLICATE", f"El código '{updates['code']}' pertenece a otra prenda.")

    if patch.materials is not None:
        validate_catalog_references(db, updates.get("category_id", item.category_id), patch.materials)

    now = utc_now()
    prev_status = item.status
    for field, new_val in updates.items():
        old_val = getattr(item, field)
        old_serial = float(old_val) if isinstance(old_val, Decimal) else old_val
        if old_serial != new_val:
            if field in {"gross_weight_g", "length_cm", "width_mm", "height_mm", "diameter_mm", "ring_size"} and new_val is not None:
                setattr(item, field, Decimal(str(new_val)))
            else:
                setattr(item, field, new_val)
            record_audit(
                db,
                entity_type="jewelry_item",
                entity_id=item.id,
                action="UPDATE",
                field_name=field,
                old_value=old_serial,
                new_value=new_val,
                user_id=user_id,
                device_id=device_id,
                operation_id=None,
                sync_result="DIRECT",
            )

    if patch.materials is not None or patch.stones is not None:
        replace_child_materials_and_stones(db, item.id, patch.materials, patch.stones)

    if item.status != prev_status:
        db.add(
            InventoryMovement(
                id=new_uuid(),
                jewelry_item_id=item.id,
                movement_type="ARCHIVED" if item.status == "ARCHIVED" else "STATUS_CHANGE",
                previous_status=prev_status,
                new_status=item.status,
                reason="Actualización directa vía API",
                user_id=user_id,
                device_id=device_id,
                operation_id=new_uuid(),
                client_timestamp=now,
                server_timestamp=now,
            )
        )

    item.version += 1
    item.updated_at = now
    if item.status == "ARCHIVED" and item.deleted_at is None:
        item.deleted_at = now
    elif item.status != "ARCHIVED":
        item.deleted_at = None

    db.flush()
    return load_item_with_relations(db, item.id)  # type: ignore[return-value]


def archive_inventory_item(
    db: Session,
    item_id: str,
    *,
    base_version: int | None,
    reason: str,
    user_id: str,
    device_id: str,
    operation_id: str | None = None,
    client_timestamp: datetime | None = None,
) -> JewelryItem:
    item = load_item_with_relations(db, item_id)
    if item is None:
        raise ApiError(404, "ITEM_NOT_FOUND", "La prenda solicitada no existe.")

    if base_version is not None and base_version != item.version:
        raise ApiError(
            409,
            "VERSION_CONFLICT",
            f"Conflicto al archivar: versión base v{base_version}, actual v{item.version}.",
            {"server_version": item.version, "server_item": serialize_jewelry_item(item).model_dump(mode="json")},
        )

    now = utc_now()
    prev_status = item.status
    item.status = "ARCHIVED"
    item.deleted_at = now
    item.version += 1
    item.updated_at = now

    db.add(
        InventoryMovement(
            id=new_uuid(),
            jewelry_item_id=item.id,
            movement_type="ARCHIVED",
            previous_status=prev_status,
            new_status="ARCHIVED",
            reason=reason,
            user_id=user_id,
            device_id=device_id,
            operation_id=operation_id or new_uuid(),
            client_timestamp=client_timestamp or now,
            server_timestamp=now,
        )
    )
    record_audit(
        db,
        entity_type="jewelry_item",
        entity_id=item.id,
        action="ARCHIVE",
        field_name="status",
        old_value=prev_status,
        new_value="ARCHIVED",
        user_id=user_id,
        device_id=device_id,
        operation_id=operation_id,
        sync_result="ACCEPTED" if operation_id else "DIRECT",
        client_timestamp=client_timestamp,
    )
    db.flush()
    return item
