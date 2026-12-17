from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.core.config import get_settings
from app.models import Category, Material, MaterialFinish, Purity, StoneType, User

# Same deterministic UUIDs as frontend SEED_IDS so offline-created records match central catalogs seamlessly
SEED_IDS = {
    "MAT_ORO": "10000000-0000-4000-8000-000000000001",
    "MAT_PLATA": "10000000-0000-4000-8000-000000000002",
    "MAT_ACERO": "10000000-0000-4000-8000-000000000003",
    "PUR_ORO_18K": "20000000-0000-4000-8000-000000000001",
    "PUR_PLATA_925": "20000000-0000-4000-8000-000000000002",
    "PUR_ACERO_NA": "20000000-0000-4000-8000-000000000003",
    "FIN_ORO_AMARILLO": "30000000-0000-4000-8000-000000000001",
    "FIN_ORO_BLANCO": "30000000-0000-4000-8000-000000000002",
    "FIN_ORO_ROSA": "30000000-0000-4000-8000-000000000003",
    "FIN_PLATA_NATURAL": "30000000-0000-4000-8000-000000000004",
    "FIN_PLATA_BANO_DORADO": "30000000-0000-4000-8000-000000000005",
    "FIN_ACERO_NATURAL": "30000000-0000-4000-8000-000000000006",
    "FIN_ACERO_PULIDO": "30000000-0000-4000-8000-000000000007",
    "FIN_ACERO_MATE": "30000000-0000-4000-8000-000000000008",
    "FIN_ACERO_DORADO": "30000000-0000-4000-8000-000000000009",
    "CAT_ANILLO": "40000000-0000-4000-8000-000000000001",
    "CAT_CADENA": "40000000-0000-4000-8000-000000000002",
    "CAT_PULSERA": "40000000-0000-4000-8000-000000000003",
    "CAT_ARETES": "40000000-0000-4000-8000-000000000004",
    "CAT_DIJE": "40000000-0000-4000-8000-000000000005",
    "CAT_ARGOLLA": "40000000-0000-4000-8000-000000000006",
    "STONE_DIAMANTE": "50000000-0000-4000-8000-000000000001",
    "STONE_ESMERALDA": "50000000-0000-4000-8000-000000000002",
    "STONE_CIRCONIA": "50000000-0000-4000-8000-000000000003",
    "STONE_RUBI": "50000000-0000-4000-8000-000000000004",
    "STONE_ZAFIRO": "50000000-0000-4000-8000-000000000005",
    "STONE_PERLA": "50000000-0000-4000-8000-000000000006",
}


def seed_initial_catalogs(db: Session) -> None:
    if db.scalar(select(Material.id).limit(1)) is None:
        db.add_all(
            [
                Material(id=SEED_IDS["MAT_ORO"], name="Oro"),
                Material(id=SEED_IDS["MAT_PLATA"], name="Plata"),
                Material(id=SEED_IDS["MAT_ACERO"], name="Acero quirúrgico"),
            ]
        )
        db.flush()

    if db.scalar(select(Purity.id).limit(1)) is None:
        db.add_all(
            [
                Purity(id=SEED_IDS["PUR_ORO_18K"], material_id=SEED_IDS["MAT_ORO"], label="18K"),
                Purity(id=SEED_IDS["PUR_PLATA_925"], material_id=SEED_IDS["MAT_PLATA"], label="925"),
                Purity(id=SEED_IDS["PUR_ACERO_NA"], material_id=SEED_IDS["MAT_ACERO"], label="No aplica"),
            ]
        )

    if db.scalar(select(MaterialFinish.id).limit(1)) is None:
        db.add_all(
            [
                MaterialFinish(id=SEED_IDS["FIN_ORO_AMARILLO"], material_id=SEED_IDS["MAT_ORO"], name="Amarillo"),
                MaterialFinish(id=SEED_IDS["FIN_ORO_BLANCO"], material_id=SEED_IDS["MAT_ORO"], name="Blanco"),
                MaterialFinish(id=SEED_IDS["FIN_ORO_ROSA"], material_id=SEED_IDS["MAT_ORO"], name="Rosa"),
                MaterialFinish(id=SEED_IDS["FIN_PLATA_NATURAL"], material_id=SEED_IDS["MAT_PLATA"], name="Natural"),
                MaterialFinish(id=SEED_IDS["FIN_PLATA_BANO_DORADO"], material_id=SEED_IDS["MAT_PLATA"], name="Baño dorado"),
                MaterialFinish(id=SEED_IDS["FIN_ACERO_NATURAL"], material_id=SEED_IDS["MAT_ACERO"], name="Natural"),
                MaterialFinish(id=SEED_IDS["FIN_ACERO_PULIDO"], material_id=SEED_IDS["MAT_ACERO"], name="Pulido"),
                MaterialFinish(id=SEED_IDS["FIN_ACERO_MATE"], material_id=SEED_IDS["MAT_ACERO"], name="Mate"),
                MaterialFinish(id=SEED_IDS["FIN_ACERO_DORADO"], material_id=SEED_IDS["MAT_ACERO"], name="Dorado"),
            ]
        )

    if db.scalar(select(Category.id).limit(1)) is None:
        db.add_all(
            [
                Category(
                    id=SEED_IDS["CAT_ANILLO"],
                    name="Anillo",
                    code_prefix="ANI",
                    dimension_config={"length_cm": False, "width_mm": True, "height_mm": True, "diameter_mm": True, "ring_size": True},
                ),
                Category(
                    id=SEED_IDS["CAT_CADENA"],
                    name="Cadena / Collar",
                    code_prefix="CAD",
                    dimension_config={"length_cm": True, "width_mm": True, "height_mm": False, "diameter_mm": False, "ring_size": False},
                ),
                Category(
                    id=SEED_IDS["CAT_PULSERA"],
                    name="Pulsera / Brazalete",
                    code_prefix="PUL",
                    dimension_config={"length_cm": True, "width_mm": True, "height_mm": False, "diameter_mm": True, "ring_size": False},
                ),
                Category(
                    id=SEED_IDS["CAT_ARETES"],
                    name="Aretes / Topos",
                    code_prefix="ARE",
                    dimension_config={"length_cm": False, "width_mm": True, "height_mm": True, "diameter_mm": True, "ring_size": False},
                ),
                Category(
                    id=SEED_IDS["CAT_DIJE"],
                    name="Dije / Medalla",
                    code_prefix="DIJ",
                    dimension_config={"length_cm": False, "width_mm": True, "height_mm": True, "diameter_mm": True, "ring_size": False},
                ),
                Category(
                    id=SEED_IDS["CAT_ARGOLLA"],
                    name="Argolla / Candonga",
                    code_prefix="ARG",
                    dimension_config={"length_cm": False, "width_mm": True, "height_mm": False, "diameter_mm": True, "ring_size": False},
                ),
            ]
        )

    if db.scalar(select(StoneType.id).limit(1)) is None:
        db.add_all(
            [
                StoneType(id=SEED_IDS["STONE_DIAMANTE"], name="Diamante"),
                StoneType(id=SEED_IDS["STONE_ESMERALDA"], name="Esmeralda"),
                StoneType(id=SEED_IDS["STONE_CIRCONIA"], name="Circonia"),
                StoneType(id=SEED_IDS["STONE_RUBI"], name="Rubí"),
                StoneType(id=SEED_IDS["STONE_ZAFIRO"], name="Zafiro"),
                StoneType(id=SEED_IDS["STONE_PERLA"], name="Perla"),
            ]
        )

    settings = get_settings()
    if (
        db.scalar(select(User.id).limit(1)) is None
        and settings.bootstrap_admin_username
        and settings.bootstrap_admin_password
        and not settings.bootstrap_admin_password.startswith("CHANGE_ME")
    ):
        db.add(
            User(
                username=settings.bootstrap_admin_username.strip().lower(),
                email=settings.bootstrap_admin_email or None,
                full_name=settings.bootstrap_admin_full_name,
                password_hash=hash_password(settings.bootstrap_admin_password),
                role="ADMIN",
                is_active=True,
            )
        )

    db.commit()
