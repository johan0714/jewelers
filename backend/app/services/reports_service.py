import io
from collections import defaultdict
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import utc_now
from app.models import Category, JewelryItem, Material, MaterialFinish, Purity
from app.services.inventory_service import CARAT_TO_GRAMS, calculate_stone_group_ct

STATUS_LABELS_ES = {
    "AVAILABLE": "Disponible",
    "RESERVED": "Reservada",
    "SOLD": "Vendida",
    "ARCHIVED": "Archivada",
}


def build_inventory_report(db: Session) -> dict[str, Any]:
    """
    Generates operational inventory summary (NO economic/monetary valuation per Section 22).
    """
    items = list(
        db.scalars(
            select(JewelryItem).options(
                selectinload(JewelryItem.materials),
                selectinload(JewelryItem.stones),
            )
        )
    )
    cat_map = {c.id: c.name for c in db.scalars(select(Category))}
    mat_map = {m.id: m.name for m in db.scalars(select(Material))}
    pur_map = {p.id: p.label for p in db.scalars(select(Purity))}
    fin_map = {f.id: f.name for f in db.scalars(select(MaterialFinish))}

    by_status = {k: {"status": k, "label": v, "count": 0, "net_metal_g": 0.0, "stones_ct": 0.0, "stones_g": 0.0} for k, v in STATUS_LABELS_ES.items()}
    by_category: dict[str, dict[str, Any]] = {}
    by_material: dict[str, dict[str, Any]] = {}
    by_purity: dict[str, dict[str, Any]] = {}
    by_finish: dict[str, dict[str, Any]] = {}

    total_net_metal_g = 0.0
    total_stones_ct = 0.0
    detail_rows: list[dict[str, Any]] = []

    mat_items_seen: dict[str, set[str]] = defaultdict(set)
    pur_items_seen: dict[str, set[str]] = defaultdict(set)
    fin_items_seen: dict[str, set[str]] = defaultdict(set)

    for item in items:
        active_mats = [m for m in item.materials if m.deleted_at is None]
        active_stones = [s for s in item.stones if s.deleted_at is None]

        item_metal_g = sum(float(m.net_metal_weight_g) for m in active_mats)
        item_stones_ct = sum(
            calculate_stone_group_ct(s.quantity, s.weight_entry_mode, float(s.weight_ct_value))
            for s in active_stones
        )
        item_stones_g = item_stones_ct * CARAT_TO_GRAMS

        total_net_metal_g += item_metal_g
        total_stones_ct += item_stones_ct

        st_row = by_status[item.status]
        st_row["count"] += 1
        st_row["net_metal_g"] = round(st_row["net_metal_g"] + item_metal_g, 3)
        st_row["stones_ct"] = round(st_row["stones_ct"] + item_stones_ct, 4)
        st_row["stones_g"] = round(st_row["stones_g"] + item_stones_g, 3)

        cat_name = cat_map.get(item.category_id, "Sin categoría")
        cat_row = by_category.setdefault(
            item.category_id,
            {"category_id": item.category_id, "category_name": cat_name, "count": 0, "net_metal_g": 0.0, "stones_ct": 0.0, "stones_g": 0.0},
        )
        cat_row["count"] += 1
        cat_row["net_metal_g"] = round(cat_row["net_metal_g"] + item_metal_g, 3)
        cat_row["stones_ct"] = round(cat_row["stones_ct"] + item_stones_ct, 4)
        cat_row["stones_g"] = round(cat_row["stones_g"] + item_stones_g, 3)

        primary_mat_label = "—"
        for idx, m in enumerate(active_mats):
            m_name = mat_map.get(m.material_id, "Desconocido")
            p_label = pur_map.get(m.purity_id, "No aplica") if m.purity_id else "No aplica"
            f_name = fin_map.get(m.finish_id, "—")
            w = float(m.net_metal_weight_g)
            if idx == 0:
                primary_mat_label = f"{m_name} · {p_label} · {f_name}"

            m_row = by_material.setdefault(
                m.material_id,
                {"material_id": m.material_id, "material_name": m_name, "count": 0, "net_metal_g": 0.0},
            )
            if item.id not in mat_items_seen[m.material_id]:
                mat_items_seen[m.material_id].add(item.id)
                m_row["count"] += 1
            m_row["net_metal_g"] = round(m_row["net_metal_g"] + w, 3)

            pkey = f"{m.material_id}|{m.purity_id or 'NA'}"
            p_row = by_purity.setdefault(
                pkey,
                {"material_name": m_name, "purity_label": p_label, "count": 0, "net_metal_g": 0.0},
            )
            if item.id not in pur_items_seen[pkey]:
                pur_items_seen[pkey].add(item.id)
                p_row["count"] += 1
            p_row["net_metal_g"] = round(p_row["net_metal_g"] + w, 3)

            fkey = f"{m.material_id}|{m.finish_id}"
            f_row = by_finish.setdefault(
                fkey,
                {"material_name": m_name, "finish_name": f_name, "count": 0, "net_metal_g": 0.0},
            )
            if item.id not in fin_items_seen[fkey]:
                fin_items_seen[fkey].add(item.id)
                f_row["count"] += 1
            f_row["net_metal_g"] = round(f_row["net_metal_g"] + w, 3)

        detail_rows.append(
            {
                "code": item.code,
                "category": cat_name,
                "composition": primary_mat_label,
                "status": STATUS_LABELS_ES.get(item.status, item.status),
                "gross_weight_g": round(float(item.gross_weight_g), 3),
                "net_metal_weight_g": round(item_metal_g, 3),
                "stones_ct": round(item_stones_ct, 4),
                "stones_g": round(item_stones_g, 3),
                "ring_size": float(item.ring_size) if item.ring_size is not None else None,
            }
        )

    total_stones_ct = round(total_stones_ct, 4)
    total_stones_g = round(total_stones_ct * CARAT_TO_GRAMS, 3)

    return {
        "generated_at": utc_now().isoformat(),
        "total_items": len(items),
        "total_net_metal_g": round(total_net_metal_g, 3),
        "total_stones_ct": total_stones_ct,
        "total_stones_g": total_stones_g,
        "by_status": list(by_status.values()),
        "by_category": sorted(by_category.values(), key=lambda x: x["count"], reverse=True),
        "by_material": sorted(by_material.values(), key=lambda x: x["count"], reverse=True),
        "by_purity": sorted(by_purity.values(), key=lambda x: x["count"], reverse=True),
        "by_finish": sorted(by_finish.values(), key=lambda x: x["count"], reverse=True),
        "details": detail_rows,
    }


def _style_header(ws) -> None:
    fill = PatternFill(start_color="1E242B", end_color="1E242B", fill_type="solid")
    font = Font(color="FFFFFF", bold=True)
    for cell in ws[1]:
        cell.fill = fill
        cell.font = font


def export_inventory_report_xlsx(db: Session) -> bytes:
    report = build_inventory_report(db)
    wb = Workbook()

    ws_sum = wb.active
    assert ws_sum is not None
    ws_sum.title = "Resumen"
    ws_sum.append(["Métrica", "Valor"])
    _style_header(ws_sum)
    ws_sum.append(["Fecha generación (UTC)", report["generated_at"]])
    ws_sum.append(["Total prendas", report["total_items"]])
    ws_sum.append(["Peso neto total de metal (g)", report["total_net_metal_g"]])
    ws_sum.append(["Peso total de piedras (ct)", report["total_stones_ct"]])
    ws_sum.append(["Equivalente de piedras (g, 1 ct = 0,2 g)", report["total_stones_g"]])

    ws_st = wb.create_sheet("Por Estado")
    ws_st.append(["Estado", "Prendas", "Metal neto (g)", "Piedras (ct)", "Piedras (g)"])
    _style_header(ws_st)
    for r in report["by_status"]:
        ws_st.append([r["label"], r["count"], r["net_metal_g"], r["stones_ct"], r["stones_g"]])

    ws_cat = wb.create_sheet("Por Categoría")
    ws_cat.append(["Categoría", "Prendas", "Metal neto (g)", "Piedras (ct)", "Piedras (g)"])
    _style_header(ws_cat)
    for r in report["by_category"]:
        ws_cat.append([r["category_name"], r["count"], r["net_metal_g"], r["stones_ct"], r["stones_g"]])

    ws_mat = wb.create_sheet("Material Pureza Acabado")
    ws_mat.append(["Agrupación", "Material", "Detalle", "Prendas", "Metal neto (g)"])
    _style_header(ws_mat)
    for r in report["by_material"]:
        ws_mat.append(["Material", r["material_name"], "Todos", r["count"], r["net_metal_g"]])
    for r in report["by_purity"]:
        ws_mat.append(["Pureza", r["material_name"], r["purity_label"], r["count"], r["net_metal_g"]])
    for r in report["by_finish"]:
        ws_mat.append(["Acabado", r["material_name"], r["finish_name"], r["count"], r["net_metal_g"]])

    ws_det = wb.create_sheet("Detalle Prendas")
    ws_det.append(
        ["Código", "Categoría", "Composición", "Estado", "Peso bruto (g)", "Metal neto (g)", "Piedras (ct)", "Piedras (g)", "Talla"]
    )
    _style_header(ws_det)
    for d in report["details"]:
        ws_det.append(
            [
                d["code"],
                d["category"],
                d["composition"],
                d["status"],
                d["gross_weight_g"],
                d["net_metal_weight_g"],
                d["stones_ct"],
                d["stones_g"],
                d["ring_size"],
            ]
        )

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
