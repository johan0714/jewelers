import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CHAR,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from app.core.database import Base, utc_now


class GUID(TypeDecorator):
    """Platform-independent UUID type: native PostgreSQL UUID, CHAR(36) on SQLite."""

    impl = CHAR(36)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=False))
        return dialect.type_descriptor(CHAR(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return str(uuid.UUID(str(value)))

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return str(value)


JSONType = JSON().with_variant(JSONB(), "postgresql")


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('ADMIN', 'EMPLOYEE', 'READ_ONLY')", name="ck_users_role"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True, unique=True)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="EMPLOYEE")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)

    devices: Mapped[list["Device"]] = relationship(back_populates="user")


class Device(Base):
    __tablename__ = "devices"
    __table_args__ = (
        CheckConstraint("auth_status IN ('AUTHORIZED', 'REVOKED')", name="ck_devices_auth_status"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(GUID(), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    device_name: Mapped[str] = mapped_column(String(120), nullable=False)
    platform: Mapped[str] = mapped_column(String(40), nullable=False, default="OTHER")
    app_version: Mapped[str] = mapped_column(String(32), nullable=False, default="0.2.0")
    auth_status: Mapped[str] = mapped_column(String(20), nullable=False, default="AUTHORIZED")
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    user: Mapped["User"] = relationship(back_populates="devices")


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    code_prefix: Mapped[str | None] = mapped_column(String(10), nullable=True)
    dimension_config: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class Material(Base):
    __tablename__ = "materials"

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class Purity(Base):
    __tablename__ = "purities"
    __table_args__ = (UniqueConstraint("material_id", "label", name="uq_purities_material_label"),)

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    material_id: Mapped[str] = mapped_column(GUID(), ForeignKey("materials.id", ondelete="RESTRICT"), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(40), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class MaterialFinish(Base):
    __tablename__ = "material_finishes"
    __table_args__ = (UniqueConstraint("material_id", "name", name="uq_finishes_material_name"),)

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    material_id: Mapped[str | None] = mapped_column(GUID(), ForeignKey("materials.id", ondelete="RESTRICT"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class StoneType(Base):
    __tablename__ = "stone_types"

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)


class JewelryItem(Base):
    __tablename__ = "jewelry_items"
    __table_args__ = (
        CheckConstraint("gross_weight_g >= 0", name="ck_jewelry_gross_weight"),
        CheckConstraint("length_cm IS NULL OR length_cm > 0", name="ck_jewelry_length_cm"),
        CheckConstraint("width_mm IS NULL OR width_mm > 0", name="ck_jewelry_width_mm"),
        CheckConstraint("height_mm IS NULL OR height_mm > 0", name="ck_jewelry_height_mm"),
        CheckConstraint("diameter_mm IS NULL OR diameter_mm > 0", name="ck_jewelry_diameter_mm"),
        CheckConstraint("ring_size IS NULL OR (ring_size >= 3 AND ring_size <= 16)", name="ck_jewelry_ring_size"),
        CheckConstraint("status IN ('AVAILABLE', 'SOLD', 'RESERVED', 'ARCHIVED')", name="ck_jewelry_status"),
        CheckConstraint("version >= 1", name="ck_jewelry_version"),
        Index("ix_jewelry_status_category_updated", "status", "category_id", "updated_at"),
        Index("ix_jewelry_updated_id", "updated_at", "id"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    category_id: Mapped[str] = mapped_column(GUID(), ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False)
    gross_weight_g: Mapped[Decimal] = mapped_column(Numeric(10, 3), nullable=False)
    length_cm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    width_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    height_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    diameter_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    ring_size: Mapped[Decimal | None] = mapped_column(Numeric(4, 1), nullable=True)
    ring_size_system: Mapped[str | None] = mapped_column(String(30), nullable=True)
    observations: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="AVAILABLE")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by: Mapped[str] = mapped_column(GUID(), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    device_id: Mapped[str] = mapped_column(GUID(), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    materials: Mapped[list["JewelryMaterial"]] = relationship(back_populates="jewelry_item")
    stones: Mapped[list["JewelryStone"]] = relationship(back_populates="jewelry_item")
    photos: Mapped[list["JewelryPhoto"]] = relationship(back_populates="jewelry_item")


class JewelryMaterial(Base):
    __tablename__ = "jewelry_materials"
    __table_args__ = (
        CheckConstraint("net_metal_weight_g >= 0", name="ck_jmat_net_weight"),
        Index("ix_jmat_lookup", "material_id", "purity_id", "finish_id"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    jewelry_item_id: Mapped[str] = mapped_column(GUID(), ForeignKey("jewelry_items.id", ondelete="RESTRICT"), nullable=False, index=True)
    material_id: Mapped[str] = mapped_column(GUID(), ForeignKey("materials.id", ondelete="RESTRICT"), nullable=False)
    purity_id: Mapped[str | None] = mapped_column(GUID(), ForeignKey("purities.id", ondelete="RESTRICT"), nullable=True)
    finish_id: Mapped[str] = mapped_column(GUID(), ForeignKey("material_finishes.id", ondelete="RESTRICT"), nullable=False)
    net_metal_weight_g: Mapped[Decimal] = mapped_column(Numeric(10, 3), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    jewelry_item: Mapped["JewelryItem"] = relationship(back_populates="materials")


class JewelryStone(Base):
    __tablename__ = "jewelry_stones"
    __table_args__ = (
        CheckConstraint("quantity >= 1", name="ck_jstone_quantity"),
        CheckConstraint("weight_entry_mode IN ('PER_STONE', 'GROUP_TOTAL')", name="ck_jstone_mode"),
        CheckConstraint("weight_ct_value >= 0", name="ck_jstone_weight"),
        CheckConstraint("length_mm IS NULL OR length_mm > 0", name="ck_jstone_length"),
        CheckConstraint("width_mm IS NULL OR width_mm > 0", name="ck_jstone_width"),
        CheckConstraint("diameter_mm IS NULL OR diameter_mm > 0", name="ck_jstone_diameter"),
        CheckConstraint("depth_mm IS NULL OR depth_mm > 0", name="ck_jstone_depth"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    jewelry_item_id: Mapped[str] = mapped_column(GUID(), ForeignKey("jewelry_items.id", ondelete="RESTRICT"), nullable=False, index=True)
    stone_type_id: Mapped[str] = mapped_column(GUID(), ForeignKey("stone_types.id", ondelete="RESTRICT"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    weight_entry_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="PER_STONE")
    weight_ct_value: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False)
    length_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    width_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    diameter_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    depth_mm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    jewelry_item: Mapped["JewelryItem"] = relationship(back_populates="stones")


class JewelryPhoto(Base):
    __tablename__ = "jewelry_photos"
    __table_args__ = (
        CheckConstraint("file_size > 0", name="ck_jphoto_size"),
        CheckConstraint("display_order >= 0", name="ck_jphoto_order"),
        CheckConstraint("sync_status IN ('PENDING', 'THUMB_UPLOADED', 'SYNCED', 'ERROR')", name="ck_jphoto_sync_status"),
        Index("ix_jphoto_item_order", "jewelry_item_id", "display_order"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    jewelry_item_id: Mapped[str] = mapped_column(GUID(), ForeignKey("jewelry_items.id", ondelete="RESTRICT"), nullable=False)
    storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True, unique=True)
    thumbnail_key: Mapped[str | None] = mapped_column(String(512), nullable=True, unique=True)
    file_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False, index=True)
    file_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    display_order: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    sync_status: Mapped[str] = mapped_column(String(20), nullable=False, default="PENDING")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    jewelry_item: Mapped["JewelryItem"] = relationship(back_populates="photos")


class InventoryMovement(Base):
    __tablename__ = "inventory_movements"
    __table_args__ = (
        CheckConstraint(
            "movement_type IN ('CREATED', 'STATUS_CHANGE', 'ARCHIVED', 'RESTORED', 'IMPORTED')",
            name="ck_inv_mov_type",
        ),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    jewelry_item_id: Mapped[str] = mapped_column(GUID(), ForeignKey("jewelry_items.id", ondelete="RESTRICT"), nullable=False, index=True)
    movement_type: Mapped[str] = mapped_column(String(30), nullable=False)
    previous_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    new_status: Mapped[str] = mapped_column(String(20), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    user_id: Mapped[str] = mapped_column(GUID(), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    device_id: Mapped[str] = mapped_column(GUID(), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=False)
    operation_id: Mapped[str] = mapped_column(GUID(), nullable=False, unique=True)
    client_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    server_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class AuditLog(Base):
    """Append-only central audit log. Updates/deletes are blocked by DB trigger & permissions."""

    __tablename__ = "audit_log"
    __table_args__ = (
        Index("ix_audit_entity_time", "entity_type", "entity_id", "server_timestamp"),
    )

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    entity_type: Mapped[str] = mapped_column(String(50), nullable=False)
    entity_id: Mapped[str] = mapped_column(GUID(), nullable=False)
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    field_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    old_value: Mapped[Any | None] = mapped_column(JSONType, nullable=True)
    new_value: Mapped[Any | None] = mapped_column(JSONType, nullable=True)
    user_id: Mapped[str] = mapped_column(GUID(), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    device_id: Mapped[str | None] = mapped_column(GUID(), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=True)
    operation_id: Mapped[str | None] = mapped_column(GUID(), nullable=True, index=True)
    sync_result: Mapped[str] = mapped_column(String(30), nullable=False)
    client_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    server_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class SyncOperation(Base):
    __tablename__ = "sync_operations"
    __table_args__ = (
        CheckConstraint(
            "sync_status IN ('ACCEPTED', 'MERGED', 'CONFLICT', 'REJECTED')",
            name="ck_sync_op_status",
        ),
        Index("ix_sync_op_device_time", "device_id", "processed_at"),
        Index("ix_sync_op_entity_time", "entity_id", "processed_at"),
    )

    operation_id: Mapped[str] = mapped_column(GUID(), primary_key=True)
    entity_type: Mapped[str] = mapped_column(String(50), nullable=False)
    entity_id: Mapped[str] = mapped_column(GUID(), nullable=False)
    operation_type: Mapped[str] = mapped_column(String(30), nullable=False)
    user_id: Mapped[str] = mapped_column(GUID(), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    device_id: Mapped[str] = mapped_column(GUID(), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=False)
    base_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    resulting_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    sync_status: Mapped[str] = mapped_column(String(20), nullable=False)
    conflict_details: Mapped[dict[str, Any] | None] = mapped_column(JSONType, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    client_created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class ImportBatch(Base):
    """Tracks mass CSV/Excel imports by file SHA-256 hash to guarantee strict idempotency."""

    __tablename__ = "import_batches"

    id: Mapped[str] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    file_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False, unique=True, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    total_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    imported_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    skipped_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    column_mapping: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False)
    user_id: Mapped[str] = mapped_column(GUID(), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    device_id: Mapped[str] = mapped_column(GUID(), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
