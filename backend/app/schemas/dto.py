from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

ItemStatus = Literal["AVAILABLE", "SOLD", "RESERVED", "ARCHIVED"]
WeightEntryMode = Literal["PER_STONE", "GROUP_TOTAL"]
UserRole = Literal["ADMIN", "EMPLOYEE", "READ_ONLY"]


class LoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)
    device_id: str | None = None
    device_name: str = Field(default="Dispositivo Web", min_length=1, max_length=120)
    platform: str = Field(default="WINDOWS", max_length=40)
    app_version: str = Field(default="0.2.0", max_length=32)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    username: str
    email: str | None
    full_name: str
    role: UserRole
    is_active: bool


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    device_name: str
    platform: str
    app_version: str
    auth_status: str
    last_sync_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    offline_session_expires_at: datetime
    user: UserOut
    device: DeviceOut


class UserCreateIn(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    email: str | None = Field(default=None, max_length=255)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole = "EMPLOYEE"


class UserPatchIn(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    role: UserRole | None = None
    is_active: bool | None = None


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=4, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class AdminResetPasswordIn(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    code_prefix: str | None
    dimension_config: dict[str, bool]
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime


class MaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime


class PurityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    material_id: str
    label: str
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime


class MaterialFinishOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    material_id: str | None
    name: str
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime


class StoneTypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime


class CatalogBundleOut(BaseModel):
    categories: list[CategoryOut]
    materials: list[MaterialOut]
    purities: list[PurityOut]
    finishes: list[MaterialFinishOut]
    stone_types: list[StoneTypeOut]
    server_time: datetime


class JewelryMaterialIn(BaseModel):
    id: str | None = None
    material_id: str
    purity_id: str | None = None
    finish_id: str
    net_metal_weight_g: float = Field(ge=0)


class JewelryStoneIn(BaseModel):
    id: str | None = None
    stone_type_id: str
    quantity: int = Field(ge=1)
    weight_entry_mode: WeightEntryMode
    weight_ct_value: float = Field(ge=0)
    length_mm: float | None = Field(default=None, gt=0)
    width_mm: float | None = Field(default=None, gt=0)
    diameter_mm: float | None = Field(default=None, gt=0)
    depth_mm: float | None = Field(default=None, gt=0)


class JewelryItemCreateIn(BaseModel):
    id: str | None = None
    code: str = Field(min_length=2, max_length=64)
    category_id: str
    gross_weight_g: float = Field(ge=0)
    length_cm: float | None = Field(default=None, gt=0)
    width_mm: float | None = Field(default=None, gt=0)
    height_mm: float | None = Field(default=None, gt=0)
    diameter_mm: float | None = Field(default=None, gt=0)
    ring_size: float | None = Field(default=None, ge=3, le=16)
    ring_size_system: str | None = Field(default=None, max_length=30)
    observations: str | None = None
    status: ItemStatus = "AVAILABLE"
    materials: list[JewelryMaterialIn] = Field(min_length=1)
    stones: list[JewelryStoneIn] = Field(default_factory=list)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        clean = v.strip().upper()
        if len(clean) < 2:
            raise ValueError("El código debe tener al menos 2 caracteres.")
        return clean


class JewelryItemPatchIn(BaseModel):
    base_version: int = Field(ge=1)
    code: str | None = Field(default=None, min_length=2, max_length=64)
    category_id: str | None = None
    gross_weight_g: float | None = Field(default=None, ge=0)
    length_cm: float | None = Field(default=None, gt=0)
    width_mm: float | None = Field(default=None, gt=0)
    height_mm: float | None = Field(default=None, gt=0)
    diameter_mm: float | None = Field(default=None, gt=0)
    ring_size: float | None = Field(default=None, ge=3, le=16)
    ring_size_system: str | None = Field(default=None, max_length=30)
    observations: str | None = None
    status: ItemStatus | None = None
    materials: list[JewelryMaterialIn] | None = None
    stones: list[JewelryStoneIn] | None = None


class ArchiveIn(BaseModel):
    base_version: int | None = Field(default=None, ge=1)
    reason: str = Field(default="Archivado por administrador", max_length=500)


class JewelryMaterialOut(BaseModel):
    id: str
    jewelry_item_id: str
    material_id: str
    purity_id: str | None
    finish_id: str
    net_metal_weight_g: float


class JewelryStoneOut(BaseModel):
    id: str
    jewelry_item_id: str
    stone_type_id: str
    quantity: int
    weight_entry_mode: WeightEntryMode
    weight_ct_value: float
    calculated_total_ct: float
    calculated_total_g: float
    length_mm: float | None
    width_mm: float | None
    diameter_mm: float | None
    depth_mm: float | None


class JewelryPhotoOut(BaseModel):
    id: str
    jewelry_item_id: str
    storage_key: str | None
    thumbnail_key: str | None
    file_hash: str
    file_size: int
    display_order: int
    sync_status: str
    created_at: datetime


class JewelryItemOut(BaseModel):
    id: str
    code: str
    category_id: str
    gross_weight_g: float
    length_cm: float | None
    width_mm: float | None
    height_mm: float | None
    diameter_mm: float | None
    ring_size: float | None
    ring_size_system: str | None
    observations: str | None
    status: ItemStatus
    version: int
    created_by: str
    device_id: str
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None
    materials: list[JewelryMaterialOut]
    stones: list[JewelryStoneOut]
    photos: list[JewelryPhotoOut]
    total_net_metal_g: float
    total_stones_ct: float
    total_stones_g: float


class InventoryListOut(BaseModel):
    items: list[JewelryItemOut]
    total: int
    page: int
    page_size: int


class SyncOperationIn(BaseModel):
    operation_id: str
    entity_id: str
    entity_type: str
    operation_type: str
    base_version: int | None = None
    payload: dict[str, Any]
    created_at: datetime

    @field_validator("operation_id", "entity_id")
    @classmethod
    def check_uuid(cls, v: str) -> str:
        return str(UUID(v))


class SyncPushRequest(BaseModel):
    operations: list[SyncOperationIn] = Field(max_length=200)


class SyncOperationResultOut(BaseModel):
    operation_id: str
    entity_id: str
    entity_type: str
    sync_status: Literal["ACCEPTED", "MERGED", "CONFLICT", "REJECTED"]
    resulting_version: int | None = None
    server_item: JewelryItemOut | None = None
    conflict_details: dict[str, Any] | None = None
    error_message: str | None = None
    idempotent_replay: bool = False


class SyncPushResponse(BaseModel):
    results: list[SyncOperationResultOut]
    server_time: datetime


class SyncPullResponse(BaseModel):
    items: list[JewelryItemOut]
    catalogs: CatalogBundleOut
    next_cursor: datetime
    has_more: bool


class PhotoUploadResponse(BaseModel):
    photo: JewelryPhotoOut
    idempotent_replay: bool = False


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    entity_type: str
    entity_id: str
    action: str
    field_name: str | None
    old_value: Any | None
    new_value: Any | None
    user_id: str
    device_id: str | None
    operation_id: str | None
    sync_result: str
    client_timestamp: datetime | None
    server_timestamp: datetime


class BackupConfigUpdateIn(BaseModel):
    target_dir: str = Field(min_length=1, max_length=500)
    retention_days: int = Field(default=30, ge=1, le=3650)


class BackupPickFolderIn(BaseModel):
    initial_dir: str | None = Field(default=None, max_length=500)
