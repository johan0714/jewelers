import csv
import hashlib
import io
from typing import Any

from openpyxl import load_workbook
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.security import AuthContext
from app.core.database import utc_now
from app.core.exceptions import ApiError
from app.models import (
    Category,
    ImportBatch,
    InventoryMovement,
    JewelryItem,
    Material,
    MaterialFinish,
    Purity,
    StoneType,
    new_uuid,
)
from app.schemas.dto import JewelryItemCreateIn, JewelryMaterialIn, JewelryStoneIn
from app.services.inventory_service import create_inventory_item, record_audit

HEADER_SYNONYMS: dict[str, list[str]] = {
    "code": ["code", "codigo", "código", "sku", "referencia", "ref"],
    "category": ["category", "categoria", "categoría", "tipo"],
    "material": ["material", "metal"],
    "purity": ["purity", "pureza", "ley", "kilataje"],
    "finish": ["finish", "acabado", "color", "bano", "baño"],
    "gross_weight_g": ["gross_weight_g", "peso_bruto", "peso bruto", "peso_bruto_g", "bruto"],
    "net_metal_weight_g": ["net_metal_weight_g", "peso_neto", "peso neto", "peso_metal", "metal_g"],
    "status": ["status", "estado"],
    "ring_size": ["ring_size", "talla", "talla_anillo"],
    "ring_size_system": ["ring_size_system", "sistema_talla"],
    "length_cm": ["length_cm", "largo_cm", "largo"],
    "width_mm": ["width_mm", "ancho_mm", "ancho"],
    "height_mm": ["height_mm", "alto_mm", "alto"],
    "diameter_mm": ["diameter_mm", "diametro_mm", "diámetro_mm", "diametro"],
    "observations": ["observations", "observaciones", "notas", "comentario"],
    "stone_type": ["stone_type", "piedra", "tipo_piedra"],
    "stone_quantity": ["stone_quantity", "cantidad_piedras", "piedra_cantidad"],
    "stone_weight_mode": ["stone_weight_mode", "modo_piedra", "modalidad_piedra"],
    "stone_weight_ct": ["stone_weight_ct", "peso_piedra_ct", "quilates", "ct"],
}

STATUS_MAP = {
    "AVAILABLE": "AVAILABLE",
    "DISPONIBLE": "AVAILABLE",
    "SOLD": "SOLD",
    "VENDIDA": "SOLD",
    "VENDIDO": "SOLD",
    "RESERVED": "RESERVED",
    "RESERVADA": "RESERVED",
    "RESERVADO": "RESERVED",
    "ARCHIVED": "ARCHIVED",
    "ARCHIVADA": "ARCHIVED",
    "ARCHIVADO": "ARCHIVED",
}


def _norm_key(value: Any) -> str:
    return str(value or "").strip().lower()


def _parse_optional_float(value: Any) -> float | None:
    if value is None:
        return None
    s = str(value).strip().replace(",", ".")
    if s == "":
        return None
    return float(s)


def parse_tabular_file(filename: str, data: bytes) -> tuple[list[str], list[dict[str, Any]]]:
    lower = filename.lower()
    if lower.endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        ws = wb.active
        if ws is None:
            raise ApiError(400, "EMPTY_WORKBOOK", "El archivo Excel no contiene hojas activas.")
        rows_iter = ws.iter_rows(values_only=True)
        try:
            raw_headers = next(rows_iter)
        except StopIteration as exc:
            raise ApiError(400, "EMPTY_FILE", "El archivo Excel está vacío.") from exc
        headers = [str(h).strip() if h is not None else f"col_{i+1}" for i, h in enumerate(raw_headers)]
        rows: list[dict[str, Any]] = []
        for raw in rows_iter:
            if all(v is None or str(v).strip() == "" for v in raw):
                continue
            rows.append({headers[i]: (raw[i] if i < len(raw) else None) for i in range(len(headers))})
        return headers, rows

    if lower.endswith(".csv"):
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("latin-1")
        sample = text[:2048]
        delimiter = ";" if sample.count(";") > sample.count(",") else ","
        reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
        if not reader.fieldnames:
            raise ApiError(400, "EMPTY_FILE", "El archivo CSV no contiene encabezados.")
        headers = [h.strip() for h in reader.fieldnames if h is not None]
        rows = []
        for row in reader:
            cleaned = {k.strip(): v for k, v in row.items() if k is not None}
            if all(v is None or str(v).strip() == "" for v in cleaned.values()):
                continue
            rows.append(cleaned)
        return headers, rows

    raise ApiError(400, "UNSUPPORTED_FILE_FORMAT", "Solo se admiten archivos .xlsx o .csv.")


def suggest_column_mapping(headers: list[str]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    lower_headers = {_norm_key(h): h for h in headers}
    for target_field, synonyms in HEADER_SYNONYMS.items():
        for syn in synonyms:
            if syn in lower_headers:
                mapping[target_field] = lower_headers[syn]
                break
    return mapping


def _build_validated_rows(
    db: Session,
    rows: list[dict[str, Any]],
    mapping: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    categories = {_norm_key(c.name): c for c in db.scalars(select(Category))}
    materials = {_norm_key(m.name): m for m in db.scalars(select(Material))}
    purities = list(db.scalars(select(Purity)))
    finishes = list(db.scalars(select(MaterialFinish)))
    stone_types = {_norm_key(s.name): s for s in db.scalars(select(StoneType))}
    existing_codes = {c.upper() for c in db.scalars(select(JewelryItem.code))}

    seen_in_file: set[str] = set()
    preview_rows: list[dict[str, Any]] = []
    valid_dtos: list[dict[str, Any]] = []

    def get_val(row: dict[str, Any], field: str) -> Any:
        col = mapping.get(field)
        return row.get(col) if col else None

    for idx, row in enumerate(rows, start=2):  # Row 1 = header
        errors: list[str] = []
        raw_code = str(get_val(row, "code") or "").strip().upper()
        if len(raw_code) < 2:
            errors.append("Código vacío o menor a 2 caracteres.")

        is_dup = False
        if raw_code:
            if raw_code in existing_codes:
                is_dup = True
                errors.append(f"Duplicado: el código '{raw_code}' ya existe en el inventario.")
            elif raw_code in seen_in_file:
                is_dup = True
                errors.append(f"Duplicado dentro del archivo: '{raw_code}'.")
            else:
                seen_in_file.add(raw_code)

        cat = categories.get(_norm_key(get_val(row, "category")))
        if cat is None:
            errors.append(f"Categoría no encontrada: '{get_val(row, 'category') or ''}'.")

        mat = materials.get(_norm_key(get_val(row, "material")))
        if mat is None:
            errors.append(f"Material no encontrado: '{get_val(row, 'material') or ''}'.")

        purity_obj = None
        finish_obj = None
        if mat is not None:
            pur_txt = _norm_key(get_val(row, "purity"))
            if pur_txt:
                purity_obj = next(
                    (p for p in purities if p.material_id == mat.id and _norm_key(p.label) == pur_txt),
                    None,
                )
                if purity_obj is None:
                    errors.append(f"Pureza '{get_val(row, 'purity')}' no válida para {mat.name}.")
            else:
                purity_obj = next((p for p in purities if p.material_id == mat.id), None)

            fin_txt = _norm_key(get_val(row, "finish"))
            finish_obj = next(
                (
                    f
                    for f in finishes
                    if (f.material_id == mat.id or f.material_id is None) and _norm_key(f.name) == fin_txt
                ),
                None,
            )
            if finish_obj is None:
                errors.append(f"Acabado '{get_val(row, 'finish') or ''}' no válido para {mat.name}.")

        try:
            gross_w = _parse_optional_float(get_val(row, "gross_weight_g"))
            if gross_w is None or gross_w < 0:
                errors.append("Peso bruto inválido o negativo.")
        except ValueError:
            gross_w = None
            errors.append("Peso bruto no numérico.")

        try:
            net_w = _parse_optional_float(get_val(row, "net_metal_weight_g"))
            if net_w is None or net_w < 0:
                errors.append("Peso neto de metal inválido o negativo.")
        except ValueError:
            net_w = None
            errors.append("Peso neto de metal no numérico.")

        raw_status = str(get_val(row, "status") or "AVAILABLE").strip().upper()
        mapped_status = STATUS_MAP.get(raw_status)
        if mapped_status is None:
            errors.append(f"Estado inválido: '{raw_status}'.")
            mapped_status = "AVAILABLE"

        ring_size = None
        try:
            ring_size = _parse_optional_float(get_val(row, "ring_size"))
            if ring_size is not None and (ring_size < 3 or ring_size > 16):
                errors.append("Talla de anillo fuera del rango 3–16.")
        except ValueError:
            errors.append("Talla de anillo no numérica.")

        dims: dict[str, float | None] = {}
        for df in ("length_cm", "width_mm", "height_mm", "diameter_mm"):
            try:
                val = _parse_optional_float(get_val(row, df))
                if val is not None and val <= 0:
                    errors.append(f"Dimensión {df} debe ser > 0.")
                dims[df] = val
            except ValueError:
                errors.append(f"Dimensión {df} no numérica.")
                dims[df] = None

        stones: list[JewelryStoneIn] = []
        stone_name = _norm_key(get_val(row, "stone_type"))
        if stone_name:
            st_obj = stone_types.get(stone_name)
            if st_obj is None:
                errors.append(f"Tipo de piedra no encontrado: '{get_val(row, 'stone_type')}'.")
            else:
                try:
                    sqty = int(float(str(get_val(row, "stone_quantity") or 1).replace(",", ".")))
                    sweight = _parse_optional_float(get_val(row, "stone_weight_ct")) or 0.0
                    smode_raw = str(get_val(row, "stone_weight_mode") or "GROUP_TOTAL").strip().upper()
                    smode = "PER_STONE" if smode_raw in {"PER_STONE", "POR_PIEDRA"} else "GROUP_TOTAL"
                    if sqty < 1 or sweight < 0:
                        errors.append("Cantidad o peso de piedra inválido.")
                    else:
                        stones.append(
                            JewelryStoneIn(
                                stone_type_id=st_obj.id,
                                quantity=sqty,
                                weight_entry_mode=smode,  # type: ignore[arg-type]
                                weight_ct_value=sweight,
                            )
                        )
                except ValueError:
                    errors.append("Valores de piedra no numéricos.")

        row_status = "DUPLICATE" if is_dup else ("ERROR" if errors else "VALID")
        preview_rows.append(
            {
                "row_number": idx,
                "code": raw_code,
                "category": cat.name if cat else str(get_val(row, "category") or ""),
                "material": mat.name if mat else str(get_val(row, "material") or ""),
                "gross_weight_g": gross_w,
                "net_metal_weight_g": net_w,
                "status": row_status,
                "errors": errors,
            }
        )

        if row_status == "VALID" and cat and mat and finish_obj and gross_w is not None and net_w is not None:
            valid_dtos.append(
                {
                    "row_number": idx,
                    "dto": JewelryItemCreateIn(
                        code=raw_code,
                        category_id=cat.id,
                        gross_weight_g=gross_w,
                        length_cm=dims["length_cm"],
                        width_mm=dims["width_mm"],
                        height_mm=dims["height_mm"],
                        diameter_mm=dims["diameter_mm"],
                        ring_size=ring_size,
                        ring_size_system=str(get_val(row, "ring_size_system") or "US") if ring_size is not None else None,
                        observations=str(get_val(row, "observations") or "").strip() or None,
                        status=mapped_status,  # type: ignore[arg-type]
                        materials=[
                            JewelryMaterialIn(
                                material_id=mat.id,
                                purity_id=purity_obj.id if purity_obj else None,
                                finish_id=finish_obj.id,
                                net_metal_weight_g=net_w,
                            )
                        ],
                        stones=stones,
                    ),
                }
            )

    return preview_rows, valid_dtos


def preview_mass_import(
    db: Session,
    *,
    filename: str,
    file_bytes: bytes,
    column_mapping: dict[str, str] | None = None,
) -> dict[str, Any]:
    file_hash = hashlib.sha256(file_bytes).hexdigest()
    existing_batch = db.scalar(select(ImportBatch).where(ImportBatch.file_hash == file_hash))
    headers, rows = parse_tabular_file(filename, file_bytes)
    mapping = column_mapping if column_mapping else suggest_column_mapping(headers)
    preview_rows, _valid = _build_validated_rows(db, rows, mapping)

    valid_count = sum(1 for r in preview_rows if r["status"] == "VALID")
    dup_count = sum(1 for r in preview_rows if r["status"] == "DUPLICATE")
    err_count = sum(1 for r in preview_rows if r["status"] == "ERROR")

    return {
        "file_hash": file_hash,
        "filename": filename,
        "already_imported": existing_batch is not None,
        "existing_batch_id": existing_batch.id if existing_batch else None,
        "detected_columns": headers,
        "column_mapping": mapping,
        "total_rows": len(rows),
        "valid_rows": valid_count,
        "duplicate_rows": dup_count,
        "error_rows": err_count,
        "rows": preview_rows[:200],
    }


def commit_mass_import(
    db: Session,
    auth: AuthContext,
    *,
    filename: str,
    file_bytes: bytes,
    column_mapping: dict[str, str] | None = None,
) -> dict[str, Any]:
    file_hash = hashlib.sha256(file_bytes).hexdigest()
    existing_batch = db.scalar(select(ImportBatch).where(ImportBatch.file_hash == file_hash))
    if existing_batch is not None:
        return {
            "batch_id": existing_batch.id,
            "file_hash": existing_batch.file_hash,
            "filename": existing_batch.filename,
            "total_rows": existing_batch.total_rows,
            "imported_rows": existing_batch.imported_rows,
            "skipped_rows": existing_batch.skipped_rows,
            "error_rows": existing_batch.error_rows,
            "idempotent_replay": True,
            "message": "Este archivo ya fue importado anteriormente. No se crearon duplicados.",
        }

    headers, rows = parse_tabular_file(filename, file_bytes)
    mapping = column_mapping if column_mapping else suggest_column_mapping(headers)
    preview_rows, valid_dtos = _build_validated_rows(db, rows, mapping)

    now = utc_now()
    imported = 0
    skipped = sum(1 for r in preview_rows if r["status"] == "DUPLICATE")
    errors = sum(1 for r in preview_rows if r["status"] == "ERROR")

    for entry in valid_dtos:
        dto: JewelryItemCreateIn = entry["dto"]
        # Re-check DB code uniqueness safely
        if db.scalar(select(JewelryItem.id).where(func.upper(JewelryItem.code) == dto.code)) is not None:
            skipped += 1
            continue
        item = create_inventory_item(
            db,
            dto,
            user_id=auth.user.id,
            device_id=auth.device.id,
            client_timestamp=now,
        )
        # Mark movement as IMPORTED
        db.add(
            InventoryMovement(
                id=new_uuid(),
                jewelry_item_id=item.id,
                movement_type="IMPORTED",
                previous_status=None,
                new_status=item.status,
                reason=f"Importación masiva: {filename}",
                user_id=auth.user.id,
                device_id=auth.device.id,
                operation_id=new_uuid(),
                client_timestamp=now,
                server_timestamp=now,
            )
        )
        imported += 1

    batch = ImportBatch(
        id=new_uuid(),
        file_hash=file_hash,
        filename=filename,
        total_rows=len(rows),
        imported_rows=imported,
        skipped_rows=skipped,
        error_rows=errors,
        column_mapping=mapping,
        user_id=auth.user.id,
        device_id=auth.device.id,
        created_at=now,
    )
    db.add(batch)
    record_audit(
        db,
        entity_type="import_batch",
        entity_id=batch.id,
        action="IMPORT",
        field_name="file_hash",
        old_value=None,
        new_value={
            "filename": filename,
            "file_hash": file_hash,
            "imported_rows": imported,
            "skipped_rows": skipped,
            "error_rows": errors,
        },
        user_id=auth.user.id,
        device_id=auth.device.id,
        operation_id=None,
        sync_result="DIRECT",
    )
    db.commit()

    return {
        "batch_id": batch.id,
        "file_hash": file_hash,
        "filename": filename,
        "total_rows": len(rows),
        "imported_rows": imported,
        "skipped_rows": skipped,
        "error_rows": errors,
        "idempotent_replay": False,
        "message": f"Importación completada: {imported} prenda(s) creada(s), {skipped} duplicada(s) omitida(s), {errors} con error.",
    }
