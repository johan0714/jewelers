export type ItemStatus = 'AVAILABLE' | 'SOLD' | 'RESERVED' | 'ARCHIVED';

export type SyncStatus = 'PENDING' | 'SYNCED' | 'CONFLICT' | 'ERROR';

export type PhotoSyncStatus = 'PENDING' | 'THUMB_UPLOADED' | 'SYNCED' | 'ERROR';

export type WeightEntryMode = 'PER_STONE' | 'GROUP_TOTAL';

export type OutboxEntityType =
  | 'jewelry_item'
  | 'jewelry_photo'
  | 'category'
  | 'material'
  | 'purity'
  | 'material_finish'
  | 'stone_type';

export type OutboxOperationType =
  | 'CREATE'
  | 'UPDATE'
  | 'ARCHIVE'
  | 'RESOLVE_CONFLICT'
  | 'PHOTO_META'
  | 'PHOTO_DELETE';

export type UserRole = 'ADMIN' | 'EMPLOYEE' | 'READ_ONLY';

export interface AuthUserInfo {
  id: string;
  username: string;
  email: string | null;
  full_name: string;
  role: UserRole;
  is_active: boolean;
}

export interface DeviceInfo {
  id: string;
  user_id: string;
  device_name: string;
  platform: string;
  app_version: string;
  auth_status: 'AUTHORIZED' | 'REVOKED';
  last_sync_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuthSession {
  api_base_url: string;
  access_token: string;
  expires_at: string;
  offline_session_expires_at: string;
  user: AuthUserInfo;
  device: DeviceInfo;
  device_revoked: boolean;
}

export interface SyncConflictRecord {
  operation_id: string;
  entity_id: string;
  entity_type: string;
  conflict_type: string;
  message: string;
  base_version: number | null;
  server_version: number | null;
  conflicting_fields: string[];
  server_values: Record<string, unknown>;
  client_values: Record<string, unknown>;
  server_item: Record<string, unknown> | null;
  detected_at: string;
  resolved: boolean;
}

export interface DimensionConfig {
  length_cm: boolean;
  width_mm: boolean;
  height_mm: boolean;
  diameter_mm: boolean;
  ring_size: boolean;
}

export interface Category {
  id: string;
  name: string;
  code_prefix: string | null;
  dimension_config: DimensionConfig;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface Material {
  id: string;
  name: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface Purity {
  id: string;
  material_id: string;
  label: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface MaterialFinish {
  id: string;
  material_id: string | null;
  name: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StoneType {
  id: string;
  name: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface JewelryItem {
  id: string;
  code: string;
  code_normalized: string;
  category_id: string;
  gross_weight_g: number;
  length_cm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  diameter_mm: number | null;
  ring_size: number | null;
  ring_size_system: string | null;
  observations: string | null;
  status: ItemStatus;
  version: number;
  created_by: string;
  device_id: string;
  sync_status: SyncStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface JewelryMaterial {
  id: string;
  jewelry_item_id: string;
  material_id: string;
  purity_id: string | null;
  finish_id: string;
  net_metal_weight_g: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface JewelryStone {
  id: string;
  jewelry_item_id: string;
  stone_type_id: string;
  quantity: number;
  weight_entry_mode: WeightEntryMode;
  weight_ct_value: number;
  length_mm: number | null;
  width_mm: number | null;
  diameter_mm: number | null;
  depth_mm: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface JewelryPhoto {
  id: string;
  jewelry_item_id: string;
  storage_key: string | null;
  thumbnail_key: string | null;
  file_hash: string;
  file_size: number;
  display_order: number;
  sync_status: PhotoSyncStatus;
  created_at: string;
  deleted_at: string | null;
}

export interface PhotoBlobRecord {
  photo_id: string;
  full_blob: Blob;
  thumb_blob: Blob;
  size_bytes: number;
  thumb_size_bytes?: number;
  updated_at: string;
}

export interface OutboxOperation {
  operation_id: string;
  entity_id: string;
  entity_type: OutboxEntityType;
  operation_type: OutboxOperationType;
  user_id: string;
  device_id: string;
  base_version: number | null;
  payload: Record<string, unknown>;
  created_at: string;
  sync_status: SyncStatus;
  retry_count: number;
  last_error: string | null;
}

export interface LocalAuditEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  field_name: string | null;
  old_value: unknown;
  new_value: unknown;
  user_id: string;
  device_id: string;
  operation_id: string | null;
  sync_result: 'LOCAL_PENDING' | 'ACCEPTED' | 'MERGED' | 'CONFLICT' | 'REJECTED';
  client_timestamp: string;
}

export interface AppConfig {
  ring_size_system: string;
  max_photos_per_item: number;
  weight_tolerance_abs_g: number;
  weight_tolerance_pct: number;
  device_id: string;
  device_name: string;
  local_user_id: string;
  local_user_name: string;
}

export interface SyncMetaRecord {
  key: string;
  value: unknown;
  updated_at: string;
}

export interface JewelryMaterialDraft {
  id?: string;
  material_id: string;
  purity_id: string | null;
  finish_id: string;
  net_metal_weight_g: number;
}

export interface JewelryStoneDraft {
  id?: string;
  stone_type_id: string;
  quantity: number;
  weight_entry_mode: WeightEntryMode;
  weight_ct_value: number;
  length_mm: number | null;
  width_mm: number | null;
  diameter_mm: number | null;
  depth_mm: number | null;
}

export interface JewelryItemDraft {
  code: string;
  category_id: string;
  gross_weight_g: number;
  length_cm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  diameter_mm: number | null;
  ring_size: number | null;
  ring_size_system: string | null;
  observations: string | null;
  status: ItemStatus;
  materials: JewelryMaterialDraft[];
  stones: JewelryStoneDraft[];
}

export interface JewelryItemSummary {
  item: JewelryItem;
  materials: JewelryMaterial[];
  stones: JewelryStone[];
  photoCount: number;
  coverPhotoId: string | null;
  totalNetMetalG: number;
  totalStonesCt: number;
  totalStonesG: number;
}

export interface InventoryFilterParams {
  search?: string;
  categoryId?: string;
  materialId?: string;
  purityId?: string;
  finishId?: string;
  status?: ItemStatus | '';
  syncStatus?: SyncStatus | '';
  minWeightG?: number | null;
  maxWeightG?: number | null;
}

export interface CatalogBundle {
  categories: Category[];
  materials: Material[];
  purities: Purity[];
  finishes: MaterialFinish[];
  stoneTypes: StoneType[];
}
